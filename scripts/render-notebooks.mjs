import { copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { resolve, basename, extname } from "node:path";
import { createHash } from "node:crypto";

const current = JSON.parse(await readFile(".cache/notebooks/current.json", "utf8").catch(() => "null"));
const source = process.env.SELENE_NOTEBOOK_SOURCE || current?.source;
if (!source) throw new Error("No notebook snapshot is available. Run npm run notebooks:fetch first.");
const provenance = JSON.parse(await readFile("src/data/notebook-provenance.json", "utf8"));
if (!Array.isArray(provenance.htmlEntries)) throw new Error("Reference exports are unavailable. Run npm run notebooks:fetch first.");
const destination = resolve("public/notebooks");
const output = resolve("public/.notebooks-next");
await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "assets"), { recursive: true });

const cellText = (cell) => Array.isArray(cell.source) ? cell.source.join("") : String(cell.source || "");
const titleOf = (file) => basename(file, ".ipynb").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const slugOf = (file) => basename(file, ".ipynb").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const decode = (value) => String(value).replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal))).replace(/&([a-z]+);/gi, (match, name) => entities[name.toLowerCase()] ?? match);
const plain = (value) => decode(String(value).replace(/<[^>]*>/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[[^\]]+\]\([^)]*\)/g, " ").replace(/[#*_`]/g, "")).replace(/\s+/g, " ").trim();
const substantive = (value) => { const text = plain(value); return text.length > 40 && !/^(disclaimer|copyright|license|selene\b)/i.test(text) && !/\b(disclaimer|all rights reserved)\b/i.test(text); };
const trim = (value, limit) => value.length <= limit ? value : `${value.slice(0, limit).replace(/\s+\S*$/, "").replace(/[\s,;:.!?-]+$/, "")}…`;
// Ignore the logo and disclaimer only when deriving catalogue descriptions.
const logoImage = /<img\b(?=[^>]*\b(?:src=["'][^"']*selene[-_]?logo|alt=["']\s*selene\s+logo\s*["']))[^>]*>/gi;
const logoMarkdown = /!\[[^\]]*\]\([^)]*selene[-_]?logo[^)]*\)|!\[\s*selene\s+logo\s*\]\([^)]*\)/gi;
const withoutLogo = (text) => text.replace(logoImage, "").replace(logoMarkdown, "");
const isDisclaimer = (block) => { const text = plain(block); return /^disclaimer\s*:/i.test(text) || /\bcontent generated with the assistance of ai\b/i.test(text); };
function splitDisclaimer(text) {
  const kept = [];
  const moved = [];
  for (const block of text.split(/\n{2,}/)) (isDisclaimer(block) ? moved : kept).push(block);
  return { kept: kept.join("\n\n"), moved };
}

// Preserve the site's reading-position and navigation controls without rewriting
// the upstream notebook's cells, outputs, styles, anchors, or heading hierarchy.
function resumeReading(file) {
  /* Reading position, kept in localStorage so the parent site can read it too:
       key    "selene:notebook-position:" + notebook file, e.g. "selene:notebook-position:adam_optimizer.ipynb"
       value  JSON {"v":1,"block":42,"offset":0.37,"progress":0.41,"blocks":180,"savedAt":1764500000000}
     block    index of the topmost visible element child of main.doc
     offset   fraction (0-1) of that block already scrolled past
     progress scrollTop / max scrollTop: a fallback, and a ready-made "% read"
     blocks   child count when saved; a mismatch means the page was re-rendered
     savedAt  ms since epoch. The key is removed once the reader is back at the top. */
  var key = "selene:notebook-position:" + file;
  var doc = document.querySelector("main");
  var root = document.documentElement;
  if (!doc) return;
  var load = function () { try { var v = JSON.parse(localStorage.getItem(key) || "null"); return v && v.v === 1 && typeof v.block === "number" ? v : null; } catch (e) { return null; } };
  var store = function (v) { try { if (v) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch (e) {} };
  var barH = function () { var b = document.querySelector(".bar"); return b ? b.offsetHeight : 0; };
  var maxScroll = function () { return Math.max(0, root.scrollHeight - innerHeight); };
  var nearTop = function (y) { return y < innerHeight * 0.4; };
  var go = function (y) { root.style.scrollBehavior = "auto"; scrollTo(0, y); root.style.scrollBehavior = ""; };
  var snapshot = function () {
    var y = scrollY;
    if (nearTop(y)) return null;
    var kids = doc.children, lo = 0, hi = kids.length - 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (kids[mid].getBoundingClientRect().bottom <= barH()) lo = mid + 1; else hi = mid; }
    var box = kids[lo].getBoundingClientRect();
    return { v: 1, block: lo, offset: box.height ? Math.round(Math.min(1, Math.max(0, (barH() - box.top) / box.height)) * 1e4) / 1e4 : 0, progress: maxScroll() ? Math.round(Math.min(1, y / maxScroll()) * 1e4) / 1e4 : 0, blocks: kids.length, savedAt: Date.now() };
  };
  var target = function (v) {
    var el = v.blocks === doc.children.length ? doc.children[v.block] : null;
    if (!el) return Math.round((v.progress || 0) * maxScroll());
    var box = el.getBoundingClientRect();
    return Math.round(box.top + scrollY + (v.offset || 0) * box.height - barH());
  };

  var saved = location.hash ? null : load();
  var armed = !saved, user = false, timer = 0;
  var save = function () { clearTimeout(timer); timer = 0; if (armed) store(snapshot()); };
  addEventListener("scroll", function () { if (!armed) return; clearTimeout(timer); timer = setTimeout(function () { requestAnimationFrame(save); }, 250); }, { passive: true });
  addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") save(); });
  if (!saved) return;
  if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  /* A reader who starts scrolling before the page settles keeps control. */
  var took = function () { user = true; armed = true; };
  ["wheel", "touchstart", "keydown", "mousedown"].forEach(function (type) { addEventListener(type, took, { passive: true, capture: true }); });

  var notice = function () {
    var box = document.createElement("div");
    var text = document.createElement("span");
    var dot = document.createElement("span");
    var button = document.createElement("button");
    var hide = 0;
    box.className = "resume";
    box.setAttribute("role", "status");
    dot.setAttribute("aria-hidden", "true");
    button.type = "button";
    /* First in the tab order, so one Tab reaches it from anywhere. */
    document.body.insertBefore(box, document.body.firstChild);
    var dismiss = function () {
      clearTimeout(hide);
      removeEventListener("wheel", away, true); removeEventListener("touchstart", away, true); removeEventListener("keydown", onKey, true);
      box.classList.add("is-hidden");
      setTimeout(function () { box.remove(); }, 250);
    };
    var away = function (event) { if (!box.contains(event.target)) dismiss(); };
    var onKey = function (event) { if (event.key === "Escape" || (!box.contains(event.target) && event.key !== "Tab" && event.key !== "Shift")) dismiss(); };
    var later = function (ms) { clearTimeout(hide); hide = setTimeout(dismiss, ms); };
    button.addEventListener("click", function () {
      armed = false;
      store(null);
      go(0);
      dismiss();
      var title = doc.querySelector("h1");
      if (title) { title.tabIndex = -1; title.focus({ preventScroll: true }); }
      setTimeout(function () { armed = true; }, 300);
    });
    box.addEventListener("focusin", function () { clearTimeout(hide); });
    box.addEventListener("mouseenter", function () { clearTimeout(hide); });
    box.addEventListener("focusout", function () { later(3000); });
    box.addEventListener("mouseleave", function () { later(3000); });
    addEventListener("wheel", away, { passive: true, capture: true });
    addEventListener("touchstart", away, { passive: true, capture: true });
    addEventListener("keydown", onKey, true);
    /* Filled after insertion so the live region announces it. */
    requestAnimationFrame(function () {
      text.textContent = "Resumed where you left off";
      dot.textContent = "·";
      button.textContent = "Back to start";
      box.append(text, dot, button);
    });
    later(6000);
  };

  var settled = Promise.all([
    document.fonts && document.fonts.ready ? document.fonts.ready.catch(function () {}) : null,
    document.readyState === "complete" ? null : new Promise(function (done) { addEventListener("load", done, { once: true }); setTimeout(done, 5000); })
  ]);
  settled.then(function () {
    if (user) return;
    var y = target(saved);
    if (nearTop(y)) { armed = true; return; }
    go(y);
    notice();
    armed = true;
    /* Images and math that finish late can still move the anchor: put it back
       once the layout stops changing, unless the reader has taken over. */
    if (!("ResizeObserver" in window)) return;
    var again = 0, watch = new ResizeObserver(function () {
      clearTimeout(again);
      again = setTimeout(function () { if (!user) go(target(saved)); }, 150);
    });
    watch.observe(doc);
    setTimeout(function () { watch.disconnect(); }, 2500);
  });
}
const bar = `<header class="bar"><a href="/topics" id="back"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3 5 8l5 5"/></svg>Back</a><button type="button" id="theme" aria-label="Toggle dark theme" aria-pressed="false"><svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.25"/><path d="M8 2.75a5.25 5.25 0 0 0 0 10.5z" fill="currentColor" stroke="none"/></svg></button></header>`;
/* Back returns to wherever the reader came from inside the site; with no
   in-site history (a shared link) it falls back to the topic list. */
function barScript() {
  var back = document.getElementById("back");
  var button = document.getElementById("theme");
  var root = document.documentElement;
  var dark = function () { return root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches; };
  var sync = function () { button.setAttribute("aria-pressed", String(dark())); };
  sync();
  button.addEventListener("click", function () {
    var next = dark() ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("selene-theme", next); } catch (e) {}
    sync();
  });
  back.addEventListener("click", function (event) {
    if (history.length > 1 && document.referrer && new URL(document.referrer).origin === location.origin) { event.preventDefault(); history.back(); }
  });
}

const controlsStyle = `<style>
.selene-controls{position:sticky;top:0;z-index:100;display:flex;justify-content:space-between;align-items:center;max-width:800px;height:44px;margin:auto;padding:0 16px;background:#fff;border-bottom:1px solid #dce1ea;font:500 14px/1 system-ui,sans-serif;box-sizing:border-box}
:target{scroll-margin-top:44px}
.selene-controls a,.selene-controls button{display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:0 8px;color:#647086;background:none;border:0;border-radius:6px;font:inherit;text-decoration:none;cursor:pointer}
.selene-controls svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.selene-controls :focus-visible,.resume button:focus-visible{outline:2px solid #151925;outline-offset:2px}
.resume{position:fixed;z-index:110;left:50%;bottom:max(.75rem,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:.5rem;max-width:calc(100vw - 2rem);padding:.25rem .25rem .25rem .875rem;white-space:nowrap;background:#fff;color:#647086;border:1px solid #dce1ea;border-radius:999px;box-shadow:0 4px 16px rgb(12 16 32/.14);font:500 .8125rem/1.3 system-ui,sans-serif;transition:opacity .2s,transform .2s}
.resume button{min-height:2rem;padding:0 .75rem;color:#151925;background:#f1f3f9;border:1px solid #dce1ea;border-radius:999px;cursor:pointer}.resume.is-hidden{opacity:0;transform:translate(-50%,.5rem)}@media(prefers-reduced-motion:reduce){.resume{transition:none}}
html[data-theme=dark],html[data-theme=dark] body{background:#101010!important}
html[data-theme=dark] main,html[data-theme=dark] .selene-controls{filter:invert(1) hue-rotate(180deg)}
html[data-theme=dark] main img,html[data-theme=dark] main video,html[data-theme=dark] main canvas,html[data-theme=dark] main svg{box-sizing:border-box;max-width:100%;padding:12px;background-color:#fff;filter:invert(1) hue-rotate(180deg)}
html[data-theme=dark] .resume{background:#1b1b1b;color:#dedede;border-color:#555;box-shadow:0 4px 16px rgb(0 0 0/.4)}
html[data-theme=dark] .resume button{color:#f5f5f5;background:#333;border-color:#666}
html[data-theme=dark] .resume button:focus-visible{outline-color:#fff}
</style>`;
const themeInit = `<script>try{var t=localStorage.getItem("selene-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t;else if(matchMedia("(prefers-color-scheme: dark)").matches)document.documentElement.dataset.theme="dark"}catch(e){}</script>`;
// MathJax 2 evaluates text/x-mathjax-config blocks as strings, which fails
// under the site's CSP. Supply the same reference settings as an object before
// loading MathJax instead, so equations work without allowing unsafe-eval.
const mathConfig = `<script>window.MathJax={TeX:{equationNumbers:{autoNumber:"AMS",useLabelIds:true}},tex2jax:{inlineMath:[["$","$"],["\\\\(","\\\\)"]],displayMath:[["$$","$$"],["\\\\[","\\\\]"]],processEscapes:true,processEnvironments:true},displayAlign:"center",messageStyle:"none",CommonHTML:{linebreaks:{automatic:true}}};</script>`;
// Move the repository-wide notice without moving any notebook-specific content.
function arrangeNotice(html) {
  html = html.replace(/<p\b[^>]*>\s*(<img\b[^>]*>)\s*<\/p>/gi, (paragraph, image) =>
    withoutLogo(image).trim() ? paragraph : ""
  ).replace(logoImage, "");

  const notice = /<p\b[^>]*>(?:(?!<\/p>)[\s\S])*?content generated with the assistance of ai(?:(?!<\/p>)[\s\S])*?<\/p>/i.exec(html);
  if (!notice) return html;
  const start = html.lastIndexOf('<div class="jp-Cell ', notice.index);
  if (start < 0) throw new Error("Notebook disclaimer is outside a cell");
  const tags = /<\/?div\b[^>]*>/gi;
  tags.lastIndex = start;
  let depth = 0, end = -1, tag;
  while ((tag = tags.exec(html))) {
    depth += /^<\//.test(tag[0]) ? -1 : 1;
    if (depth === 0) { end = tags.lastIndex; break; }
  }
  if (end < notice.index + notice[0].length) throw new Error("Could not find the disclaimer cell end");
  const cell = html.slice(start, end);
  const rest = cell.replace(notice[0], "");
  const empty = !/<(?:img|video|audio|iframe|canvas|svg|script)\b/i.test(rest) && !rest.replace(/<[^>]*>/g, "").trim();
  const moved = empty ? cell : `<div class="jp-Cell jp-MarkdownCell jp-Notebook-cell"><div class="jp-Cell-inputWrapper"><div class="jp-InputArea jp-Cell-inputArea"><div class="jp-RenderedHTMLCommon jp-RenderedMarkdown jp-MarkdownOutput">${notice[0]}</div></div></div></div>`;
  html = html.slice(0, start) + (empty ? "" : rest) + html.slice(end);
  if (!html.includes("</main>")) throw new Error("Notebook has no main element for the disclaimer");
  return html.replace("</main>", `${moved}\n</main>`);
}

const assets = new Map();
const assetUrl = /https:\/\/raw\.githubusercontent\.com\/chrisvdweth\/selene\/(?:refs\/heads\/master|master)\/notebooks\/(images\/[^"'\s<>?#]+)/g;
async function localize(html) {
  const matches = [...html.matchAll(assetUrl)];
  for (const match of matches) {
    const path = decodeURIComponent(match[1]);
    if (!assets.has(path)) {
      const extension = extname(path).replace(/[^.a-z0-9]/gi, "") || ".bin";
      const name = `${createHash("sha256").update(path).digest("hex")}${extension}`;
      await copyFile(resolve(source, path), resolve(output, "assets", name));
      assets.set(path, `/notebooks/assets/${name}`);
    }
  }
  return html.replace(assetUrl, (_, path) => assets.get(decodeURIComponent(path)));
}

for (const { html: name, sha256 } of provenance.htmlEntries) {
  const content = await readFile(resolve(source, "html", name), "utf8");
  if (createHash("sha256").update(content).digest("hex") !== sha256) throw new Error(`Reference export checksum mismatch: ${name}`);
  if (!content.includes("</head>") || !/<body\b[^>]*>/i.test(content) || !content.includes("</body>")) throw new Error(`Invalid reference export: ${name}`);
  const notebook = name.replace(/\.html$/, ".ipynb");
  const rendered = (await localize(arrangeNotice(content)))
    .replace(/<script type="text\/x-mathjax-config">[\s\S]*?<\/script>/g, "")
    .replace(/<script src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/mathjax\/[^\"]+"[^>]*>/i, (tag) => mathConfig + tag)
    .replace("</head>", `${themeInit}${controlsStyle}</head>`)
    .replace(/<body\b[^>]*>/i, (tag) => tag + bar.replace('class="bar"', 'class="bar selene-controls"'))
    .replace("</body>", `<script>(${barScript})()</script><script>(${resumeReading})(${JSON.stringify(notebook).replaceAll("<", "\\u003c")})</script></body>`);
  const target = resolve(output, name);
  await mkdir(resolve(target, ".."), { recursive: true });
  await writeFile(target, rendered);
}

const manifest = [];
for (const { notebook: file } of provenance.entries) {
  const notebook = JSON.parse(await readFile(resolve(source, file), "utf8"));
  const first = (notebook.cells ?? []).filter((cell) => cell.cell_type === "markdown").map((cell) => splitDisclaimer(withoutLogo(cellText(cell))).kept).find(substantive);
  const title = titleOf(file);
  const intro = first ? trim(plain(first), 220) : `A hands-on SELENE notebook about ${title.toLowerCase()}.`;
  const name = file.toLowerCase();
  const category = /llm|token|word|text|language|transformer|attention|rag|pos|stemming/.test(name) ? "Language AI" : /neural|backprop|optimizer|dropout|rnn|mlp/.test(name) ? "Deep Learning" : "Foundations";
  const difficulty = /overview|basics|introduction/.test(name) ? "Beginner" : /implementation|from_scratch|advanced/.test(name) ? "Advanced" : "Intermediate";
  manifest.push({ id: slugOf(file), title, category, subtopic: category === "Language AI" ? "Language systems" : category === "Deep Learning" ? "Neural systems" : "Machine learning", difficulty, intro, notebook: file, prerequisites: [] });
}
const backup = resolve("public/.notebooks-previous");
await rm(backup, { recursive: true, force: true });
let hadPrevious = false;
try { await rename(destination, backup); hadPrevious = true; } catch (error) { if (error.code !== "ENOENT") throw error; }
try { await rename(output, destination); } catch (error) { if (hadPrevious) await rename(backup, destination); throw error; }
await rm(backup, { recursive: true, force: true });
await writeFile("src/data/generated-topics.json", `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Rendered ${provenance.htmlEntries.length} reference exports and ${assets.size} local media assets.`);
