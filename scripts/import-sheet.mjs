import { writeFile } from "node:fs/promises";

/* Refreshes src/data/sheet.json from the published Google Sheet (Apps Script JSON endpoint). */
const url = process.argv[2] || process.env.SELENE_SHEET_URL;
if (!url) { console.error("Usage: npm run import:sheet -- <published sheet JSON URL>"); process.exit(1); }
const response = await fetch(url);
if (!response.ok) throw new Error(`Sheet import failed: ${response.status}`);
const data = await response.json();
for (const key of ["Notebooks", "Topics", "TopicNotebooks", "TopicDependencies"]) if (!Array.isArray(data[key])) throw new Error(`Sheet JSON is missing "${key}"`);
await writeFile("src/data/sheet.json", `${JSON.stringify(data, null, 1)}\n`);
console.log(`Updated src/data/sheet.json (${data.Notebooks.length} notebooks, ${data.Topics.length} topics).`);
