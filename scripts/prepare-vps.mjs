// Nginx cannot run the Cloudflare download Function. Bundle its pinned files.
import { access, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";

const root = new URL("../", import.meta.url);
await access(new URL("dist/index.html", root));
const provenance = JSON.parse(await readFile(new URL("src/data/notebook-provenance.json", root), "utf8"));
if (!/^[\w.-]+\/[\w.-]+$/.test(provenance.repository) || !/^[a-f0-9]{40}$/.test(provenance.commit)) {
  throw new Error("Invalid pinned notebook source.");
}
const names = [...new Set(provenance.entries.map(entry => entry.standalone).filter(Boolean))];
if (!names.length || names.some(name => !/^[\w.-]+\.ipynb$/.test(name))) {
  throw new Error("Missing or invalid notebook download names.");
}
const staging = new URL("dist/.download-staging/", root);
await rm(staging, { recursive: true, force: true });
await mkdir(staging);
try {
  for (const name of names) {
    const url = `https://raw.githubusercontent.com/${provenance.repository}/${provenance.commit}/notebooks/standalone/${encodeURIComponent(name)}`;
    const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Download failed for ${name}: HTTP ${response.status}`);
    const body = await response.text();
    const notebook = JSON.parse(body);
    if (notebook.nbformat !== 4 || !Array.isArray(notebook.cells)) throw new Error(`Invalid notebook: ${name}`);
    await writeFile(new URL(name, staging), body);
  }
  await rm(new URL("dist/download/", root), { recursive: true, force: true });
  await rename(staging, new URL("dist/download/", root));
  console.log(`Prepared ${names.length} pinned notebook downloads for Nginx.`);
} finally {
  await rm(staging, { recursive: true, force: true });
}
