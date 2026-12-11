import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, posix, resolve } from "node:path";

const config = JSON.parse(await readFile("src/data/notebook-source.json", "utf8"));
const args = new Set(process.argv.slice(2));
const refIndex = process.argv.indexOf("--ref");
const ref = refIndex >= 0 ? process.argv[refIndex + 1] : config.branch;
if (refIndex >= 0 && !ref) throw new Error("--ref requires a value");
const repo = `${config.owner}/${config.repository}`;
const headers = { Accept: "application/vnd.github+json", "User-Agent": "selene-web-content-sync", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) };
const request = async (url) => {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(45000) });
      if (response.status < 500 && response.status !== 429) return response;
      last = new Error(`${url} returned ${response.status}`);
    } catch (error) { last = error; }
  }
  throw last;
};
// Include body consumption in the retry: a connection can stall after headers.
const download = async (url) => {
  let last;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await fetch(url, { headers, signal: AbortSignal.timeout(60000) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`${url} returned ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) { last = error; }
  }
  throw last;
};
const blobHash = (bytes) => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const cachedDownload = async (destination, url, sha) => {
  const cached = await readFile(destination).catch(() => null);
  if (cached && sha && blobHash(cached) === sha) return cached;
  const bytes = await download(url);
  if (!bytes) return null;
  if (sha && blobHash(bytes) !== sha) throw new Error(`Content hash mismatch for ${url}`);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, bytes);
  return bytes;
};
const getJson = async (url) => { const response = await request(url); if (!response.ok) throw new Error(`${url} returned ${response.status}`); return response.json(); };
const inBatches = async (items, fn) => {
  const results = [];
  for (let i = 0; i < items.length; i += 8) results.push(...await Promise.all(items.slice(i, i + 8).map(fn)));
  return results;
};
const commit = (await getJson(`https://api.github.com/repos/${repo}/commits/${encodeURIComponent(ref)}`)).sha;
if (!/^[a-f0-9]{40}$/i.test(commit)) throw new Error("GitHub returned an invalid commit SHA");
const tree = await getJson(`https://api.github.com/repos/${repo}/git/trees/${commit}?recursive=1`);
if (tree.truncated) throw new Error("Upstream tree is truncated");
// The public reference is published from a separately updated gh-pages branch.
// Record its own immutable revision: it is not necessarily built from master.
const htmlCommit = (await getJson(`https://api.github.com/repos/${repo}/commits/gh-pages`)).sha;
if (!/^[a-f0-9]{40}$/i.test(htmlCommit)) throw new Error("GitHub returned an invalid HTML commit SHA");
const htmlTree = await getJson(`https://api.github.com/repos/${repo}/git/trees/${htmlCommit}?recursive=1`);
if (htmlTree.truncated) throw new Error("Upstream HTML tree is truncated");
const htmlFiles = htmlTree.tree.filter((x) => /^notebooks\/html\/(?:\.ipynb_checkpoints\/)?[^/]+\.html$/.test(x.path)).map((x) => x.path.slice("notebooks/html/".length)).sort();
const originals = tree.tree.filter((x) => new RegExp(`^${config.notebooksPath}/[^/]+\\.ipynb$`).test(x.path)).map((x) => x.path.slice(config.notebooksPath.length + 1)).sort();
const standalones = tree.tree.filter((x) => new RegExp(`^${config.standalonePath}/[^/]+\\.ipynb$`).test(x.path)).map((x) => x.path.slice(config.standalonePath.length + 1));
if (!originals.length) throw new Error("No original notebooks found");
for (const notebook of originals) {
  if (!htmlFiles.includes(notebook.replace(/\.ipynb$/, ".html"))) throw new Error(`Reference HTML is missing for ${notebook}`);
}
const standaloneSet = new Set(standalones);
const entries = originals.map((notebook) => {
  const base = notebook.replace(/\.ipynb$/, "");
  const exact = `${base}_standalone.ipynb`;
  const alternatives = standalones.filter((name) => name.startsWith(`${base}_`) && name.endsWith("_standalone.ipynb"));
  return { notebook, standalone: standaloneSet.has(exact) ? exact : alternatives.length === 1 ? alternatives[0] : null };
});
if (args.has("--check")) { console.log(`Validated ${entries.length} originals at ${commit}.`); process.exit(0); }
const cacheRoot = resolve(".cache/notebooks");
const temporary = resolve(cacheRoot, `.incoming-${commit}`);
const target = resolve(cacheRoot, commit);
await mkdir(temporary, { recursive: true });
const sourceBlobs = new Map(tree.tree.map((entry) => [entry.path, entry.sha]));
const htmlBlobs = new Map(htmlTree.tree.map((entry) => [entry.path, entry.sha]));
const assetPaths = new Set();
const referenceAssets = new Set();
const sourceText = (value) => Array.isArray(value) ? value.join("") : String(value ?? "");
const assetPath = (value) => {
  const clean = String(value).split(/[?#]/, 1)[0].replace(/^\/+/, "");
  const normal = posix.normalize(clean);
  return normal.startsWith("images/") && !normal.includes("..") ? normal : null;
};
const discoverAssets = (document) => {
  for (const cell of document.cells ?? []) {
    const text = sourceText(cell.source);
    for (const match of text.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)) {
      const path = assetPath(match[1]);
      if (path) assetPaths.add(path);
    }
    for (const match of text.matchAll(/!\[[^\]]*\]\(([^\s)]+)(?:\s+"[^"]*")?\)/g)) {
      const path = assetPath(match[1]);
      if (path) assetPaths.add(path);
    }
  }
};
const downloaded = await inBatches(entries, async (entry) => {
  const path = `${config.notebooksPath}/${entry.notebook}`;
  const bytes = await cachedDownload(resolve(temporary, entry.notebook), `https://raw.githubusercontent.com/${repo}/${commit}/${config.notebooksPath}/${encodeURIComponent(entry.notebook)}`, sourceBlobs.get(path));
  if (!bytes) throw new Error(`Could not download ${entry.notebook}`);
  if (bytes.length > 25 * 1024 * 1024) throw new Error(`${entry.notebook} exceeds the 25MB source limit`);
  discoverAssets(JSON.parse(bytes.toString("utf8")));
  return { ...entry, sha256: createHash("sha256").update(bytes).digest("hex") };
});
// Fetch the actual published exports, including reference-only historical pages.
// Discover their image and video URLs so the resulting release does not depend on
// a mutable upstream branch for its media.
await mkdir(resolve(temporary, "html"), { recursive: true });
const htmlEntries = [];
for (let i = 0; i < htmlFiles.length; i += 8) {
  htmlEntries.push(...await Promise.all(htmlFiles.slice(i, i + 8).map(async (name) => {
    const bytes = await cachedDownload(resolve(temporary, "html", name), `https://raw.githubusercontent.com/${repo}/${htmlCommit}/notebooks/html/${name.split("/").map(encodeURIComponent).join("/")}`, htmlBlobs.get(`notebooks/html/${name}`));
    if (!bytes) throw new Error(`Could not download reference export ${name}`);
    if (bytes.length > 25 * 1024 * 1024) throw new Error(`${name} exceeds the 25MB HTML limit`);
    const html = bytes.toString("utf8");
    const assetPattern = /https:\/\/raw\.githubusercontent\.com\/chrisvdweth\/selene\/(?:refs\/heads\/master|master)\/notebooks\/(images\/[^"'\s<>?#]+)/g;
    for (const match of html.matchAll(assetPattern)) {
      const path = assetPath(decodeURIComponent(match[1]));
      if (!path) throw new Error(`Invalid reference asset URL in ${name}`);
      assetPaths.add(path);
      referenceAssets.add(path);
    }
    return { html: name, sha256: createHash("sha256").update(bytes).digest("hex") };
  })));
}
const assets = await inBatches([...assetPaths].sort(), async (asset) => {
  const destination = resolve(temporary, asset);
  const bytes = await cachedDownload(destination, `https://raw.githubusercontent.com/${repo}/${commit}/${config.notebooksPath}/${asset.split("/").map(encodeURIComponent).join("/")}`, sourceBlobs.get(`${config.notebooksPath}/${asset}`));
  if (!bytes) return { asset, status: "missing", detail: "Upstream returned 404" };
  if (bytes.length > 25 * 1024 * 1024) throw new Error(`${asset} exceeds the 25MB source limit`);
  return { asset, status: "available" };
});
const unavailableReference = assets.filter((asset) => asset.status === "missing" && referenceAssets.has(asset.asset));
if (unavailableReference.length) throw new Error(`Reference media missing at ${commit}: ${unavailableReference.map((asset) => asset.asset).join(", ")}`);
await writeFile(resolve(temporary, "asset-health.json"), JSON.stringify({ assets }, null, 2) + "\n");
await rm(target, { recursive: true, force: true });
await rename(temporary, target);
await writeFile(resolve(cacheRoot, "current.json"), JSON.stringify({ source: target, commit, htmlCommit, fetchedAt: new Date().toISOString(), entries: downloaded }, null, 2) + "\n");
await writeFile("src/data/notebook-provenance.json", JSON.stringify({ repository: repo, branch: config.branch, commit, htmlCommit, htmlEntries, entries: downloaded }, null, 2) + "\n");
const missingAssets = assets.filter((asset) => asset.status === "missing");
console.log(`Fetched ${downloaded.length} notebooks at ${commit}, ${htmlEntries.length} reference exports at ${htmlCommit}, and ${assetPaths.size - missingAssets.length} of ${assetPaths.size} media assets.`);
for (const asset of missingAssets) console.warn(`Image asset unavailable: ${asset.asset} (${asset.detail})`);
