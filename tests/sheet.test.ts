import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { buildSnapshot, findCycle, validateSheet } from "../scripts/lib/sheet.mjs";

const fixturePath = fileURLToPath(new URL("./fixtures/sheet/valid.json", import.meta.url));
const valid = () => JSON.parse(readFileSync(fixturePath, "utf8"));
const github = ["linear_regression_basics", "gradient_descent_basics", "neural_network_basics"];

describe("validateSheet", () => {
  it("accepts a valid sheet, normalises whitespace, and sorts stably", () => {
    const result = validateSheet(valid(), { githubNotebooks: github });
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.content!.notebooks.map((n) => n.id)).toEqual(["gradient_descent_basics", "linear_regression_basics", "neural_network_basics"]);
    expect(result.content!.notebooks.find((n) => n.id === "linear_regression_basics")!.name).toBe("Linear Regression (Basics)");
    expect(result.content!.topicNotebooks.find((r) => r.topic === "gradient_descent")!.position).toBe(0);
    expect(result.warnings).toContain("Normalised extra whitespace in 1 cell.");
    // Shuffling the input rows must not change the output.
    const shuffled = valid();
    for (const key of Object.keys(shuffled)) shuffled[key].reverse();
    expect(validateSheet(shuffled, { githubNotebooks: github }).content).toEqual(result.content);
  });

  it("allows a subtopic to have several parents", () => {
    const result = validateSheet(valid());
    expect(result.ok).toBe(true);
    expect(result.content!.dependencies.filter((e) => e.type === "SUBTOPIC" && e.target === "gradient_descent")).toHaveLength(2);
  });

  it("rejects references to unknown topics and notebooks", () => {
    const raw = valid();
    raw.TopicNotebooks.push({ TOPIC: "linear_regression", NOTEBOOK: "missing_notebook", POSITION: 1 });
    raw.TopicDependencies.push({ SOURCE: "linear_regresion", TARGET: "neural_networks", TYPE: "PREREQUISITE" });
    const result = validateSheet(raw);
    expect(result.ok).toBe(false);
    expect(result.content).toBeNull();
    expect(result.errors).toEqual([
      'TopicNotebooks row 5: NOTEBOOK "missing_notebook" is not listed in the Notebooks tab.',
      'TopicDependencies row 8: SOURCE "linear_regresion" is not listed in the Topics tab.',
    ]);
  });

  it("rejects prerequisite cycles", () => {
    const raw = valid();
    raw.TopicDependencies.push({ SOURCE: "neural_networks", TARGET: "linear_regression", TYPE: "PREREQUISITE" });
    const result = validateSheet(raw);
    expect(result.ok).toBe(false);
    expect(result.errors).toEqual(["PREREQUISITE links form a cycle: neural_networks -> linear_regression -> neural_networks."]);
  });

  it("rejects subtopic cycles and self-links", () => {
    const raw = valid();
    raw.TopicDependencies.push({ SOURCE: "gradient_descent", TARGET: "machine_learning", TYPE: "SUBTOPIC" });
    raw.TopicDependencies.push({ SOURCE: "neural_networks", TARGET: "neural_networks", TYPE: "PREREQUISITE" });
    const errors = validateSheet(raw).errors;
    expect(errors).toContain('TopicDependencies row 9: topic "neural_networks" points to itself.');
    expect(errors.some((e) => e.startsWith("SUBTOPIC links form a cycle:"))).toBe(true);
  });

  it("rejects unknown dependency types, duplicate IDs, duplicate positions, and bad positions", () => {
    const raw = valid();
    raw.TopicDependencies[0].TYPE = "subtopic";
    raw.Topics.push({ ID: "neural_networks", NAME: "Again", TYPE: "" });
    raw.TopicNotebooks.push({ TOPIC: "linear_regression", NOTEBOOK: "gradient_descent_basics", POSITION: 0 });
    raw.TopicNotebooks.push({ TOPIC: "neural_networks", NOTEBOOK: "gradient_descent_basics", POSITION: -1 });
    const errors = validateSheet(raw).errors;
    expect(errors).toContain('TopicDependencies row 2: TYPE "subtopic" must be one of SUBTOPIC or PREREQUISITE (upper case).');
    expect(errors).toContain('Topics row 6: duplicate ID "neural_networks" (first used in Topics row 5).');
    expect(errors).toContain('TopicNotebooks row 5: topic "linear_regression" already has a notebook at POSITION 0 (TopicNotebooks row 3).');
    expect(errors).toContain('TopicNotebooks row 6: POSITION "-1" must be a whole number of 0 or more.');
  });

  it("rejects a missing tab or column and IDs with spaces or extensions", () => {
    const raw = valid();
    delete raw.TopicDependencies;
    raw.Notebooks[0] = { ID: "linear regression.ipynb", NAME: "x", TYPE: "" };
    delete raw.Topics[0].NAME;
    const errors = validateSheet(raw).errors;
    expect(errors).toContain('Tab "TopicDependencies" is missing or is not a list of rows.');
    expect(errors).toContain("Topics row 2: missing column NAME.");
    expect(errors.some((e) => e.startsWith('Notebooks row 2: ID "linear regression.ipynb" may only contain'))).toBe(true);
    expect(validateSheet([]).ok).toBe(false);
  });

  it("warns about notebooks missing on either side of the GitHub cross-check and about likely typos", () => {
    const raw = valid();
    raw.Notebooks[1].NAME = "Gradient Desecent (Basics)";
    const result = validateSheet(raw, { githubNotebooks: ["linear_regression_basics", "neural_network_basics", "extra_notebook"] });
    expect(result.ok).toBe(true);
    expect(result.warnings).toContain('Notebook "gradient_descent_basics" is in the sheet but not in the GitHub notebooks snapshot.');
    expect(result.warnings).toContain('Notebook "extra_notebook" is in the GitHub notebooks snapshot but not in the sheet.');
    expect(result.warnings.some((w) => w.includes('possible typo, NAME word "desecent" vs ID word "descent"'))).toBe(true);
  });
});

describe("findCycle", () => {
  it("returns null for a DAG", () => {
    expect(findCycle([{ source: "a", target: "b" }, { source: "a", target: "c" }, { source: "b", target: "c" }])).toBeNull();
  });
});

describe("buildSnapshot", () => {
  it("records only the source host and a content hash independent of fetch time", () => {
    const { content, warnings } = validateSheet(valid());
    const a = buildSnapshot({ content: content!, warnings, sourceUrl: "https://script.google.com/macros/s/secret/exec?x=1", fetchedAt: "2026-01-01T00:00:00.000Z" });
    const b = buildSnapshot({ content: content!, warnings, sourceUrl: "https://script.google.com/macros/s/secret/exec?x=1", fetchedAt: "2026-02-01T00:00:00.000Z" });
    expect(a.source).toEqual({ host: "script.google.com" });
    expect(JSON.stringify(a)).not.toContain("secret");
    expect(a.contentHash).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(a.contentHash).toBe(b.contentHash);
    expect(a.counts).toEqual({ notebooks: 3, topics: 4, topicNotebooks: 3, subtopicLinks: 4, prerequisiteLinks: 2 });
  });
});

describe("fetch-sheet CLI", () => {
  const script = fileURLToPath(new URL("../scripts/fetch-sheet.mjs", import.meta.url));
  const directories: string[] = [];
  afterEach(() => { for (const d of directories.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const workspace = () => {
    const directory = mkdtempSync(join(tmpdir(), "selene-sheet-"));
    directories.push(directory);
    mkdirSync(join(directory, "src/data"), { recursive: true });
    writeFileSync(join(directory, "src/data/sheet-source.json"), JSON.stringify({ url: "https://script.google.com/macros/s/example/exec" }));
    writeFileSync(join(directory, "src/data/notebook-provenance.json"), JSON.stringify({ entries: github.map((id) => ({ notebook: `${id}.ipynb` })) }));
    return directory;
  };
  const run = (cwd: string, file: string) => spawnSync(process.execPath, [script, "--file", file], { cwd, encoding: "utf8", env: { ...process.env, SELENE_SHEET_URL: "" } });

  it("writes a snapshot for valid data and keeps the last good snapshot when data is invalid", () => {
    const cwd = workspace();
    const snapshotPath = join(cwd, "src/data/sheet-snapshot.json");
    const first = run(cwd, fixturePath);
    expect(first.status, first.stderr).toBe(0);
    const good = readFileSync(snapshotPath, "utf8");
    expect(JSON.parse(good).source.host).toBe("script.google.com");

    const broken = valid();
    broken.TopicDependencies.push({ SOURCE: "neural_networks", TARGET: "gradient_descent", TYPE: "PREREQUISITE" });
    const brokenPath = join(cwd, "broken.json");
    writeFileSync(brokenPath, JSON.stringify(broken));
    const second = run(cwd, brokenPath);
    expect(second.status).toBe(1);
    expect(second.stderr).toContain("PREREQUISITE links form a cycle");
    expect(second.stderr).toContain("was not changed");
    expect(readFileSync(snapshotPath, "utf8")).toBe(good);

    const third = run(cwd, fixturePath);
    expect(third.stdout).toContain("unchanged");
    expect(readFileSync(snapshotPath, "utf8")).toBe(good);
  });
});
