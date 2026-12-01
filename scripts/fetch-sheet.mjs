// Fetch the SELENE content sheet (Google Apps Script web app JSON), validate it, and write
// src/data/sheet-snapshot.json. On any error the previous snapshot is left untouched.
//
//   npm run sheet:fetch                    # fetch from SELENE_SHEET_URL or src/data/sheet-source.json
//   npm run sheet:fetch -- --check         # fetch and validate only, write nothing
//   npm run sheet:fetch -- --file x.json   # validate a saved response instead of fetching
import { readFile, rename, writeFile } from "node:fs/promises";
import { buildSnapshot, validateSheet } from "./lib/sheet.mjs";

const SNAPSHOT = "src/data/sheet-snapshot.json";
const argv = process.argv.slice(2);
const check = argv.includes("--check");
const fileIndex = argv.indexOf("--file");
const file = fileIndex >= 0 ? argv[fileIndex + 1] : null;
if (fileIndex >= 0 && !file) throw new Error("--file requires a path");

const fail = (message, details = []) => {
  console.error(`\nSheet sync FAILED: ${message}`);
  for (const line of details) console.error(`  - ${line}`);
  console.error(`\n${SNAPSHOT} was not changed.`);
  process.exit(1);
};

const config = JSON.parse(await readFile("src/data/sheet-source.json", "utf8"));
const sourceUrl = (process.env.SELENE_SHEET_URL || config.url || "").trim();
let url;
try { url = new URL(sourceUrl); } catch { fail("No valid sheet URL. Set SELENE_SHEET_URL or \"url\" in src/data/sheet-source.json."); }
if (url.protocol !== "https:") fail("The sheet URL must start with https://");

let raw;
if (file) {
  raw = JSON.parse(await readFile(file, "utf8"));
} else {
  console.log(`Fetching sheet from ${url.host}${process.env.SELENE_SHEET_URL ? " (SELENE_SHEET_URL)" : ""}...`);
  let response;
  try {
    response = await fetch(url, { redirect: "follow", headers: { Accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  } catch (error) {
    fail(`could not reach ${url.host}: ${error.message}`);
  }
  const text = await response.text();
  if (!response.ok) fail(`${url.host} answered HTTP ${response.status}.`, [text.slice(0, 200).replace(/\s+/g, " ")]);
  try {
    raw = JSON.parse(text);
  } catch {
    const html = /^\s*</.test(text);
    fail("the sheet URL did not return JSON.", [
      html ? "It returned a web page instead. The Apps Script deployment is probably not shared with \"Anyone\", the URL has expired, or Google is showing a sign-in page." : `Response starts with: ${text.slice(0, 120)}`,
      "Use the Web app URL ending in /exec from Deploy > Manage deployments in Apps Script.",
    ]);
  }
}

let githubNotebooks = null;
try {
  const provenance = JSON.parse(await readFile("src/data/notebook-provenance.json", "utf8"));
  githubNotebooks = provenance.entries.map((entry) => entry.notebook.replace(/\.ipynb$/, ""));
} catch {
  console.warn("Warning: src/data/notebook-provenance.json is unreadable; skipping the GitHub cross-check.");
}

const result = validateSheet(raw, { githubNotebooks });
for (const warning of result.warnings) console.warn(`warning: ${warning}`);
if (!result.ok) fail(`${result.errors.length} problem${result.errors.length === 1 ? "" : "s"} in the sheet. Fix them in Google Sheets and run the sync again.`, result.errors);

const snapshot = buildSnapshot({ content: result.content, warnings: result.warnings, sourceUrl, fetchedAt: new Date().toISOString() });
const { counts } = snapshot;
const summary = `${counts.notebooks} notebooks, ${counts.topics} topics, ${counts.topicNotebooks} topic-notebook rows, ${counts.subtopicLinks} subtopic links, ${counts.prerequisiteLinks} prerequisite links; ${result.warnings.length} warnings`;
if (check) {
  console.log(`\nSheet is valid (${summary}). --check: nothing written.`);
  process.exit(0);
}

/* src/data/sheet.json is the sheet as Apps Script returns it. The site reads
   notebook and course names from it (src/lib/topics.ts), so it is refreshed
   from the same validated response, and only when it actually changes. */
const RAW = "src/data/sheet.json";
const rawText = `${JSON.stringify(raw, null, 1)}\n`;
let previousRaw = null;
try { previousRaw = await readFile(RAW, "utf8"); } catch { /* first run */ }
if (previousRaw !== rawText) {
  await writeFile(`${RAW}.tmp`, rawText);
  await rename(`${RAW}.tmp`, RAW);
  console.log(`Updated ${RAW}.`);
}

let previous = null;
try { previous = JSON.parse(await readFile(SNAPSHOT, "utf8")); } catch { /* first run */ }
const withoutTime = ({ fetchedAt, ...rest }) => JSON.stringify(rest);
if (previous && withoutTime(previous) === withoutTime(snapshot)) {
  console.log(`\nSheet is valid and unchanged since ${previous.fetchedAt} (${snapshot.contentHash.slice(0, 19)}...). Nothing written.`);
  process.exit(0);
}
await writeFile(`${SNAPSHOT}.tmp`, JSON.stringify(snapshot, null, 2) + "\n");
await rename(`${SNAPSHOT}.tmp`, SNAPSHOT);
console.log(`\nUpdated ${SNAPSHOT}: ${summary}.`);
