// Validation and normalisation for the SELENE content sheet (Google Apps Script JSON export).
// Pure functions only: no network or file access, so tests can exercise every rule with fixtures.
import { createHash } from "node:crypto";

export const SNAPSHOT_SCHEMA_VERSION = 1;
export const DEPENDENCY_TYPES = ["SUBTOPIC", "PREREQUISITE"];

const TABLES = {
  Notebooks: ["ID", "NAME", "TYPE"],
  Topics: ["ID", "NAME", "TYPE"],
  TopicNotebooks: ["TOPIC", "NOTEBOOK", "POSITION"],
  TopicDependencies: ["SOURCE", "TARGET", "TYPE"],
};
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const byKeys = (...keys) => (a, b) => {
  for (const key of keys) {
    const order = typeof a[key] === "number" ? a[key] - b[key] : compare(a[key], b[key]);
    if (order) return order;
  }
  return 0;
};

const levenshtein = (a, b) => {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
};

/** Returns a cycle as a list of node IDs (first node repeated at the end), or null. */
export const findCycle = (edges) => {
  const adjacency = new Map();
  for (const { source, target } of edges) {
    if (!adjacency.has(source)) adjacency.set(source, []);
    adjacency.get(source).push(target);
  }
  for (const list of adjacency.values()) list.sort(compare);
  const state = new Map(); // 1 = on stack, 2 = done
  const stack = [];
  const visit = (node) => {
    state.set(node, 1);
    stack.push(node);
    for (const next of adjacency.get(node) ?? []) {
      if (state.get(next) === 1) return [...stack.slice(stack.indexOf(next)), next];
      if (!state.has(next)) {
        const cycle = visit(next);
        if (cycle) return cycle;
      }
    }
    stack.pop();
    state.set(node, 2);
    return null;
  };
  for (const node of [...adjacency.keys()].sort(compare)) {
    if (!state.has(node)) {
      const cycle = visit(node);
      if (cycle) return cycle;
    }
  }
  return null;
};

/** sha256 over the normalised content only, so identical sheet content always hashes identically. */
export const contentHash = (content) =>
  `sha256:${createHash("sha256").update(JSON.stringify(content)).digest("hex")}`;

/**
 * Validate and normalise the raw sheet JSON.
 * @param {unknown} raw parsed JSON returned by the Apps Script web app
 * @param {{ githubNotebooks?: string[] | null }} [options] notebook IDs (filename without .ipynb) in the pinned GitHub snapshot
 * @returns {{ ok: boolean, errors: string[], warnings: string[], content: null | {
 *   notebooks: {id: string, name: string, type: string | null}[],
 *   topics: {id: string, name: string, type: string | null}[],
 *   topicNotebooks: {topic: string, notebook: string, position: number}[],
 *   dependencies: {source: string, target: string, type: "SUBTOPIC" | "PREREQUISITE"}[] } }}
 */
export const validateSheet = (raw, options = {}) => {
  const errors = [];
  const warnings = [];
  let trimmed = 0;

  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, errors: ["The response is not a JSON object with the tabs Notebooks, Topics, TopicNotebooks, TopicDependencies."], warnings, content: null };
  }
  for (const key of Object.keys(raw)) if (!(key in TABLES)) warnings.push(`Ignoring unexpected tab "${key}".`);

  const rows = {};
  for (const [table, columns] of Object.entries(TABLES)) {
    const value = raw[table];
    if (!Array.isArray(value)) {
      errors.push(`Tab "${table}" is missing or is not a list of rows.`);
      rows[table] = [];
      continue;
    }
    if (value.length === 0) errors.push(`Tab "${table}" has no rows.`);
    rows[table] = [];
    value.forEach((row, index) => {
      const where = `${table} row ${index + 2}`; // +2: spreadsheet row numbers start at 1 and row 1 is the header
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        errors.push(`${where}: is not an object.`);
        return;
      }
      const missing = columns.filter((column) => !(column in row));
      if (missing.length) {
        errors.push(`${where}: missing column${missing.length > 1 ? "s" : ""} ${missing.join(", ")}.`);
        return;
      }
      const clean = { __where: where };
      for (const column of columns) {
        let cell = row[column];
        if (cell === null || cell === undefined) cell = "";
        if (typeof cell === "string") {
          const normal = cell.replace(/\s+/g, " ").trim();
          if (normal !== cell) trimmed += 1;
          cell = normal;
        }
        clean[column] = cell;
      }
      rows[table].push(clean);
    });
  }

  const checkId = (where, column, value) => {
    if (typeof value !== "string" || value === "") {
      errors.push(`${where}: ${column} is empty.`);
      return false;
    }
    if (!ID_PATTERN.test(value)) {
      errors.push(`${where}: ${column} "${value}" may only contain letters, digits, "_", "." and "-" (no spaces).`);
      return false;
    }
    if (/\.ipynb$/i.test(value)) {
      errors.push(`${where}: ${column} "${value}" must not include the .ipynb extension.`);
      return false;
    }
    return true;
  };
  const checkName = (where, value) => {
    if (typeof value !== "string" || value === "") {
      errors.push(`${where}: NAME is empty.`);
      return false;
    }
    return true;
  };
  const optionalType = (where, value) => {
    if (value === "" ) return null;
    if (typeof value !== "string") {
      errors.push(`${where}: TYPE must be text.`);
      return null;
    }
    return value;
  };

  const entities = (table) => {
    const seen = new Map();
    const list = [];
    for (const row of rows[table]) {
      const idOk = checkId(row.__where, "ID", row.ID);
      const nameOk = checkName(row.__where, row.NAME);
      const type = optionalType(row.__where, row.TYPE);
      if (!idOk || !nameOk) continue;
      if (seen.has(row.ID)) {
        errors.push(`${row.__where}: duplicate ID "${row.ID}" (first used in ${seen.get(row.ID)}).`);
        continue;
      }
      seen.set(row.ID, row.__where);
      list.push({ id: row.ID, name: row.NAME, type });
    }
    return list;
  };
  const notebooks = entities("Notebooks");
  const topics = entities("Topics");
  const notebookIds = new Set(notebooks.map((x) => x.id));
  const topicIds = new Set(topics.map((x) => x.id));

  const topicNotebooks = [];
  const pairSeen = new Map();
  const positionSeen = new Map();
  for (const row of rows.TopicNotebooks) {
    const w = row.__where;
    let ok = checkId(w, "TOPIC", row.TOPIC) && checkId(w, "NOTEBOOK", row.NOTEBOOK);
    if (ok && !topicIds.has(row.TOPIC)) { errors.push(`${w}: TOPIC "${row.TOPIC}" is not listed in the Topics tab.`); ok = false; }
    if (ok && !notebookIds.has(row.NOTEBOOK)) { errors.push(`${w}: NOTEBOOK "${row.NOTEBOOK}" is not listed in the Notebooks tab.`); ok = false; }
    let position = row.POSITION;
    if (typeof position === "string" && /^\d+$/.test(position)) position = Number(position);
    if (!Number.isInteger(position) || position < 0) {
      errors.push(`${w}: POSITION "${row.POSITION}" must be a whole number of 0 or more.`);
      ok = false;
    }
    if (!ok) continue;
    const pair = `${row.TOPIC}\u0000${row.NOTEBOOK}`;
    if (pairSeen.has(pair)) { errors.push(`${w}: notebook "${row.NOTEBOOK}" is already assigned to topic "${row.TOPIC}" in ${pairSeen.get(pair)}.`); continue; }
    pairSeen.set(pair, w);
    const slot = `${row.TOPIC}\u0000${position}`;
    if (positionSeen.has(slot)) { errors.push(`${w}: topic "${row.TOPIC}" already has a notebook at POSITION ${position} (${positionSeen.get(slot)}).`); continue; }
    positionSeen.set(slot, w);
    topicNotebooks.push({ topic: row.TOPIC, notebook: row.NOTEBOOK, position });
  }

  const dependencies = [];
  const edgeSeen = new Map();
  for (const row of rows.TopicDependencies) {
    const w = row.__where;
    let ok = checkId(w, "SOURCE", row.SOURCE) && checkId(w, "TARGET", row.TARGET);
    if (ok && !topicIds.has(row.SOURCE)) { errors.push(`${w}: SOURCE "${row.SOURCE}" is not listed in the Topics tab.`); ok = false; }
    if (ok && !topicIds.has(row.TARGET)) { errors.push(`${w}: TARGET "${row.TARGET}" is not listed in the Topics tab.`); ok = false; }
    if (!DEPENDENCY_TYPES.includes(row.TYPE)) {
      errors.push(`${w}: TYPE "${row.TYPE}" must be one of ${DEPENDENCY_TYPES.join(" or ")} (upper case).`);
      ok = false;
    }
    if (ok && row.SOURCE === row.TARGET) { errors.push(`${w}: topic "${row.SOURCE}" points to itself.`); ok = false; }
    if (!ok) continue;
    const key = `${row.TYPE}\u0000${row.SOURCE}\u0000${row.TARGET}`;
    if (edgeSeen.has(key)) { errors.push(`${w}: duplicate ${row.TYPE} link ${row.SOURCE} -> ${row.TARGET} (also in ${edgeSeen.get(key)}).`); continue; }
    edgeSeen.set(key, w);
    dependencies.push({ source: row.SOURCE, target: row.TARGET, type: row.TYPE });
  }

  for (const type of DEPENDENCY_TYPES) {
    const cycle = findCycle(dependencies.filter((edge) => edge.type === type));
    if (cycle) errors.push(`${type} links form a cycle: ${cycle.join(" -> ")}.`);
  }
  const subtopicPairs = new Set(dependencies.filter((e) => e.type === "SUBTOPIC").flatMap((e) => [`${e.source}\u0000${e.target}`, `${e.target}\u0000${e.source}`]));
  for (const edge of dependencies.filter((e) => e.type === "PREREQUISITE")) {
    if (subtopicPairs.has(`${edge.source}\u0000${edge.target}`)) warnings.push(`${edge.source} -> ${edge.target} is both a PREREQUISITE and a SUBTOPIC link.`);
  }

  // Coverage warnings: things that are valid but probably unintended.
  const assignedNotebooks = new Set(topicNotebooks.map((x) => x.notebook));
  for (const notebook of notebooks) if (!assignedNotebooks.has(notebook.id)) warnings.push(`Notebook "${notebook.id}" is not assigned to any topic (TopicNotebooks).`);
  const topicsWithNotebooks = new Set(topicNotebooks.map((x) => x.topic));
  const parents = new Set(dependencies.filter((e) => e.type === "SUBTOPIC").map((e) => e.source));
  const linked = new Set(dependencies.flatMap((e) => [e.source, e.target]));
  for (const topic of topics) {
    if (!topicsWithNotebooks.has(topic.id) && !parents.has(topic.id)) warnings.push(`Topic "${topic.id}" has no notebooks and no subtopics.`);
    if (!linked.has(topic.id)) warnings.push(`Topic "${topic.id}" is not connected to any other topic (TopicDependencies).`);
  }

  // Possible typos: a word in NAME that is one or two letters away from a word in the row's own ID.
  for (const [label, list] of [["Notebook", notebooks], ["Topic", topics]]) {
    for (const item of list) {
      const idWords = item.id.toLowerCase().split(/[_.-]+/).filter((word) => word.length >= 5);
      const nameWords = item.name.toLowerCase().match(/[a-z]{5,}/g) ?? [];
      for (const word of new Set(nameWords)) {
        if (idWords.includes(word)) continue;
        const near = idWords.find((idWord) => {
          // Ignore inflections such as basic/basics, network/networks, efficient/efficiency, means/kmeans.
          let prefix = 0;
          while (prefix < word.length && word[prefix] === idWord[prefix]) prefix += 1;
          if (prefix >= Math.min(word.length, idWord.length) - 1 || word.endsWith(idWord) || idWord.endsWith(word)) return false;
          return levenshtein(word, idWord) <= (idWord.length >= 8 ? 2 : 1);
        });
        if (near) warnings.push(`${label} "${item.id}": possible typo, NAME word "${word}" vs ID word "${near}" (NAME is "${item.name}").`);
      }
    }
  }

  if (Array.isArray(options.githubNotebooks)) {
    const github = new Set(options.githubNotebooks);
    for (const notebook of notebooks) if (!github.has(notebook.id)) warnings.push(`Notebook "${notebook.id}" is in the sheet but not in the GitHub notebooks snapshot.`);
    for (const id of [...github].sort(compare)) if (!notebookIds.has(id)) warnings.push(`Notebook "${id}" is in the GitHub notebooks snapshot but not in the sheet.`);
  }

  if (trimmed) warnings.push(`Normalised extra whitespace in ${trimmed} cell${trimmed === 1 ? "" : "s"}.`);

  if (errors.length) return { ok: false, errors, warnings, content: null };
  return {
    ok: true,
    errors,
    warnings,
    content: {
      notebooks: notebooks.sort(byKeys("id")),
      topics: topics.sort(byKeys("id")),
      topicNotebooks: topicNotebooks.sort(byKeys("topic", "position", "notebook")),
      dependencies: dependencies.sort(byKeys("type", "source", "target")),
    },
  };
};

/** Build the JSON snapshot written to src/data/sheet-snapshot.json. */
export const buildSnapshot = ({ content, warnings, sourceUrl, fetchedAt }) => ({
  schemaVersion: SNAPSHOT_SCHEMA_VERSION,
  source: { host: new URL(sourceUrl).host },
  fetchedAt,
  contentHash: contentHash(content),
  counts: {
    notebooks: content.notebooks.length,
    topics: content.topics.length,
    topicNotebooks: content.topicNotebooks.length,
    subtopicLinks: content.dependencies.filter((e) => e.type === "SUBTOPIC").length,
    prerequisiteLinks: content.dependencies.filter((e) => e.type === "PREREQUISITE").length,
  },
  warnings,
  ...content,
});
