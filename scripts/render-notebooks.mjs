import { copyFile, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { resolve, basename, extname } from "node:path";
import { createHash } from "node:crypto";
import katex from "katex";

const current = JSON.parse(await readFile(".cache/notebooks/current.json", "utf8").catch(() => "null"));
const source = process.env.SELENE_NOTEBOOK_SOURCE || current?.source;
if (!source) throw new Error("No notebook snapshot is available. Run npm run notebooks:fetch first.");

async function notebooks(directory, prefix = "") {
  const entries = await readdir(directory, { withFileTypes: true });
  return (await Promise.all(entries.map(async (entry) => entry.isDirectory()
    ? notebooks(resolve(directory, entry.name), `${prefix}${entry.name}/`)
    : entry.name.endsWith(".ipynb") && !`${prefix}${entry.name}`.includes("standalone/") ? [`${prefix}${entry.name}`] : []))).flat().sort();
}

const fixtures = await notebooks(source);
const output = resolve("public/notebooks");
await rm(output, { recursive: true, force: true });
await mkdir(resolve(output, "assets"), { recursive: true });

const escapeHtml = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const escapeAttribute = (value) => escapeHtml(value).replaceAll('"', "&quot;");
const cellText = (cell) => Array.isArray(cell.source) ? cell.source.join("") : String(cell.source || "");
const titleOf = (file) => basename(file, ".ipynb").replaceAll("_", " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
const slugOf = (file) => basename(file, ".ipynb").replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”" };
const decode = (value) => String(value).replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16))).replace(/&#(\d+);/g, (_, decimal) => String.fromCodePoint(Number(decimal))).replace(/&([a-z]+);/gi, (match, name) => entities[name.toLowerCase()] ?? match);
const plain = (value) => decode(String(value).replace(/<[^>]*>/g, " ").replace(/!\[[^\]]*\]\([^)]*\)/g, " ").replace(/\[[^\]]+\]\([^)]*\)/g, " ").replace(/[#*_`]/g, "")).replace(/\s+/g, " ").trim();
const substantive = (value) => { const text = plain(value); return text.length > 40 && !/^(disclaimer|copyright|license|selene\b)/i.test(text) && !/\b(disclaimer|all rights reserved)\b/i.test(text); };
const trim = (value, limit) => value.length <= limit ? value : `${value.slice(0, limit).replace(/\s+\S*$/, "").replace(/[\s,;:.!?-]+$/, "")}…`;
const boilerplate = (value) => /^(disclaimer|copyright|licen[cs]e)\b/i.test(value) || /\b(all rights reserved|content generated with the assistance of ai)\b/i.test(value);
/* Upstream notebooks open with the SELENE logo, either as a repo-relative
   images/logo/selene-logo-*.png or as a raw.githubusercontent URL to it, so it
   is matched by file name or by its "SELENE Logo" alt text. The site already
   carries the brand, so the logo is dropped; every other image is kept. */
const logoImage = /<img\b(?=[^>]*\b(?:src=["'][^"']*selene[-_]?logo|alt=["']\s*selene\s+logo\s*["']))[^>]*>/gi;
const logoMarkdown = /!\[[^\]]*\]\([^)]*selene[-_]?logo[^)]*\)|!\[\s*selene\s+logo\s*\]\([^)]*\)/gi;
const withoutLogo = (text) => text.replace(logoImage, "").replace(logoMarkdown, "");
/* The AI-assistance disclaimer sits in the first cell of most notebooks (with
   the logo) and in a closing cell of a few. Either way it is pulled out block by
   block and set once at the end, so the page opens on the introduction. */
const isDisclaimer = (block) => { const text = plain(block); return /^disclaimer\s*:/i.test(text) || /\bcontent generated with the assistance of ai\b/i.test(text); };
function splitDisclaimer(text) {
  const kept = [];
  const moved = [];
  for (const block of text.split(/\n{2,}/)) (isDisclaimer(block) ? moved : kept).push(block);
  return { kept: kept.join("\n\n"), moved };
}

const faces = (await readFile("src/styles/fonts/fonts.css", "utf8")).replaceAll('url("./', 'url("/notebooks/fonts/');
const katexCss = (await readFile("node_modules/katex/dist/katex.min.css", "utf8")).replaceAll("url(fonts/", "url(/notebooks/katex/fonts/");
await mkdir(resolve(output, "fonts"), { recursive: true });
await mkdir(resolve(output, "katex/fonts"), { recursive: true });
await Promise.all((await readdir("src/styles/fonts")).filter((name) => name.endsWith(".woff2")).map((name) => copyFile(resolve("src/styles/fonts", name), resolve(output, "fonts", name))));
await Promise.all((await readdir("node_modules/katex/dist/fonts")).filter((name) => name.endsWith(".woff2")).map((name) => copyFile(resolve("node_modules/katex/dist/fonts", name), resolve(output, "katex/fonts", name))));

const sheet = `${faces}\n${katexCss}
:root{--canvas:#fff;--inset:#f1f3f9;--ink:#151925;--muted:#647086;--rule:#dce1ea;--media:#e8f0ff;color-scheme:light}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--canvas:#141a2e;--inset:#0c1020;--ink:#f4f6fc;--muted:#a7b1c7;--rule:#2b3652;--media:#dbe6fb;color-scheme:dark}}
:root[data-theme=dark]{--canvas:#141a2e;--inset:#0c1020;--ink:#f4f6fc;--muted:#a7b1c7;--rule:#2b3652;--media:#dbe6fb;color-scheme:dark}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:400 1rem/1.65 Inter,system-ui,sans-serif;-webkit-text-size-adjust:100%}.doc{max-width:44rem;margin:0 auto;padding:2rem 1.25rem 3.5rem}h1{font:600 1.75rem/1.2 'Space Grotesk',Inter,sans-serif}h2{margin:2.25rem 0 .5rem;font:600 1.125rem/1.3 'Space Grotesk',Inter,sans-serif}p{margin:0 0 .875rem}.fine{padding-top:.75rem;border-top:1px solid var(--rule);font-size:.8125rem;color:var(--muted)}.cell{margin:1.75rem 0;padding-top:1.5rem;border-top:1px solid var(--rule)}pre{margin:0;padding:.875rem 1rem;overflow:auto;white-space:pre;tab-size:4;background:var(--inset);border:1px solid var(--rule);border-radius:8px;font:500 .8125rem/1.6 'IBM Plex Mono',monospace}.cell-label{margin:1rem 0 .375rem;font:500 .75rem/1 'IBM Plex Mono',monospace;text-transform:uppercase;color:var(--muted)}.output{background:transparent;color:var(--muted)}img,video,svg{max-width:100%;height:auto}.media{display:block;margin:1rem 0;padding:.75rem;overflow:auto;text-align:center;background:var(--media);border:1px solid var(--rule);border-radius:8px}.media img,.media video{display:block;margin:0 auto}video{display:block;width:100%;max-width:100%;height:auto;margin:1rem auto;border-radius:8px}.table-wrap{margin:1rem 0;overflow:auto}table{width:100%;border-collapse:collapse;font-size:.9375rem}th,td{padding:.5rem .75rem;border:1px solid var(--rule);text-align:left;vertical-align:top}th{background:var(--inset);font-weight:600}code{padding:.1em .3em;background:var(--inset);border-radius:4px;font:500 .875em 'IBM Plex Mono',monospace}pre code{padding:0;background:none;font-size:inherit}sub,sup{line-height:0}ul,ol{margin:0 0 .875rem;padding-left:1.5rem}.rich-output{display:block;width:100%;min-height:18rem;border:1px solid var(--rule);border-radius:8px;background:white}.katex-display{overflow:auto hidden}
/* JupyterLab-style reading surface, after the reference notebooks on chrisvdweth.github.io/selene */
:root{--page:#efefef;--code-bg:#f5f5f5;--code-edge:#e0e0e0;--tk-kw:#008000;--tk-str:#ba2121;--tk-num:#080;--tk-com:#408080;--tk-op:#a2f;--tk-fn:#00f}
@media(prefers-color-scheme:dark){:root:not([data-theme=light]){--page:#0b0f1d;--code-bg:#0c1020;--code-edge:#2b3652;--tk-kw:#7fd37f;--tk-str:#ff9b9b;--tk-num:#8fe08f;--tk-com:#8fb3b3;--tk-op:#d8a6ff;--tk-fn:#8fb0ff}}
:root[data-theme=dark]{--page:#0b0f1d;--code-bg:#0c1020;--code-edge:#2b3652;--tk-kw:#7fd37f;--tk-str:#ff9b9b;--tk-num:#8fe08f;--tk-com:#8fb3b3;--tk-op:#d8a6ff;--tk-fn:#8fb0ff}
html{background:var(--page)}body{background:var(--page);font:400 .875rem/1.6 system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
.doc{max-width:52rem;min-height:100vh;padding:1.25rem 2rem 3.5rem;background:var(--canvas)}
.doc>h1{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.doc p,.doc li{text-align:justify;hyphens:auto}.doc ul,.doc ol{margin:0 0 .875rem}.doc li{margin-bottom:.5rem}
h2{margin:1.5rem 0 .75rem;font:400 1.5rem/1.3 system-ui,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif}
.cell{margin:1rem 0;padding-top:0;border-top:0}
.cell pre{padding:.3125rem .25rem;overflow:auto;white-space:pre;background:var(--code-bg);border:1px solid var(--code-edge);border-radius:0;font:400 .8125rem/1.3 'IBM Plex Mono',ui-monospace,monospace}
.cell pre code{display:block;padding:0 .25rem}
.cell pre.output{margin-top:.5rem;padding:.3125rem .5rem;background:transparent;border:0;color:var(--ink)}
.cell-label{display:none}
hr{margin:1.25rem 0;border:0;border-top:1px solid var(--rule)}
.tk-kw{color:var(--tk-kw);font-weight:700}.tk-str{color:var(--tk-str)}.tk-num{color:var(--tk-num)}.tk-com{color:var(--tk-com);font-style:italic}.tk-op{color:var(--tk-op);font-weight:700}.tk-fn{color:var(--tk-fn)}
@media(max-width:600px){.doc{padding:1rem 1rem 2.5rem}.doc p,.doc li{text-align:left}}.end-matter{margin-top:3rem}h1:focus{outline:none}
.bar{position:sticky;top:0;z-index:5;display:flex;align-items:center;justify-content:space-between;max-width:52rem;height:2.75rem;margin:0 auto;padding:0 1rem;background:var(--canvas);border-bottom:1px solid var(--rule);font:500 .875rem/1 Inter,system-ui,sans-serif}
.bar a,.bar button{display:inline-flex;align-items:center;gap:.375rem;min-height:2.25rem;padding:0 .5rem;color:var(--muted);background:none;border:0;border-radius:6px;font:inherit;text-decoration:none;cursor:pointer}.bar a:hover,.bar button:hover{color:var(--ink)}.bar a:focus-visible,.bar button:focus-visible{outline:2px solid var(--ink);outline-offset:2px}.bar svg{width:16px;height:16px;max-width:none;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round}
.doc{min-height:calc(100vh - 2.75rem)}
.resume{position:fixed;z-index:10;left:50%;bottom:max(.75rem,env(safe-area-inset-bottom));transform:translateX(-50%);display:flex;align-items:center;gap:.5rem;max-width:calc(100vw - 2rem);padding:.25rem .25rem .25rem .875rem;white-space:nowrap;background:var(--canvas);color:var(--muted);border:1px solid var(--rule);border-radius:999px;box-shadow:0 4px 16px rgb(12 16 32/.14);font:500 .8125rem/1.3 Inter,system-ui,sans-serif;transition:opacity .2s,transform .2s}
.resume button{min-height:2rem;padding:0 .75rem;color:var(--ink);background:var(--inset);border:1px solid var(--rule);border-radius:999px;font:inherit;cursor:pointer}.resume button:hover{border-color:var(--muted)}.resume button:focus-visible{outline:2px solid var(--ink);outline-offset:2px}
.resume.is-hidden{opacity:0;transform:translate(-50%,.5rem)}@media(prefers-reduced-motion:reduce){.resume{transition:none}}
`;
/* Runs before first paint: a saved SELENE choice wins, otherwise the CSS
   prefers-color-scheme fallback applies. Embedded frames are themed by the
   parent page, which sets data-theme after load and so is left alone here. */
const themeInit = `try{var t=localStorage.getItem("selene-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}`;
// Sandboxed rich outputs cannot be measured directly by their parent.
// Accept size reports only from this notebook's own output frames.
const outputResize = `addEventListener("message",function(event){
  if(event.data?.type!=="selene-output-size"||!Number.isFinite(event.data.height)||event.data.height<=0)return;
  for(const frame of document.querySelectorAll("iframe.rich-output")){
    if(frame.contentWindow===event.source){frame.style.height=Math.ceil(event.data.height)+2+"px";break}
  }
});`;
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
  var doc = document.querySelector("main.doc");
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
const page = (title, body, file) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)} · SELENE</title><script>${themeInit}\n${outputResize}</script><style>${sheet}</style></head><body>${bar}<main class="doc"><h1>${escapeHtml(title)}</h1>${body}</main><script>(${barScript})()</script><script>(${resumeReading})(${JSON.stringify(file).replaceAll("<", "\\u003c")})</script></body></html>`;

/* Transparent PNG/SVG artwork is drawn for a light page, so it always sits on a light bluish panel. */
const media = (inner) => `<span class="media">${inner}</span>`;
const upstreamAsset = new Map();
async function imageSource(sourcePath, alt = "") {
  if (/^data:image\//i.test(sourcePath) || /^https:\/\//i.test(sourcePath)) return media(`<img src="${escapeAttribute(sourcePath)}" alt="${escapeAttribute(alt)}" loading="lazy">`);
  const clean = sourcePath.split(/[?#]/, 1)[0].replace(/^\.\//, "").replace(/^\//, "");
  if (!clean.startsWith("images/")) return `<span>${escapeHtml(alt || sourcePath)}</span>`;
  if (!upstreamAsset.has(clean)) {
    const extension = extname(clean).replace(/[^.a-z0-9]/gi, "") || ".bin";
    const name = `${createHash("sha256").update(clean).digest("hex")}${extension}`;
    upstreamAsset.set(clean, copyFile(resolve(source, clean), resolve(output, "assets", name)).then(() => {
      return `/notebooks/assets/${name}`;
    }).catch(() => null));
  }
  const local = await upstreamAsset.get(clean);
  return local ? media(`<img src="${local}" alt="${escapeAttribute(alt)}" loading="lazy">`) : `<span>${escapeHtml(alt || clean)}</span>`;
}

/* Inline markdown on raw text. Markup is swapped for placeholders first so
   escaping and KaTeX never see it, and only a small allow-list of tags
   (sub, sup, b, i, br, video) survives from embedded HTML. */
function inline(raw, images = []) {
  const held = [];
  const hold = (html) => `@@H${held.push(html) - 1}@@`;
  let text = raw;
  text = text.replace(/<video\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>(?:[\s\S]*?<\/video>)?/gi, (_, url) => /^(https:\/\/|\/|\.\/|videos?\/)/i.test(url) ? hold(`<video controls preload="metadata" src="${escapeAttribute(url)}"></video>`) : "");
  text = text.replace(/<(\/?)(sub|sup|b|strong|i|em)\s*>/gi, (_, close, tag) => hold(`<${close}${tag.toLowerCase()}>`)).replace(/<br\s*\/?>/gi, () => hold("<br>"));
  text = text.replace(/`([^`\n]+)`/g, (_, code) => hold(`<code>${escapeHtml(decode(code))}</code>`));
  text = text.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g, (_, a, b) => hold(katex.renderToString(decode(a ?? b), { displayMode: true, throwOnError: false, strict: "ignore", trust: false })));
  text = text.replace(/\\\(([\s\S]+?)\\\)|(^|[^\\$])\$([^$\n]+?)\$/g, (_, a, before, b) => a !== undefined ? hold(katex.renderToString(decode(a), { throwOnError: false, strict: "ignore", trust: false })) : `${before}${hold(katex.renderToString(decode(b), { throwOnError: false, strict: "ignore", trust: false }))}`);
  text = text.replace(/<[^>]*>/g, " ").replace(/\[([^\]]+)\]\(([^)\s]*)[^)]*\)/g, (_, label, url) => /^https?:\/\//i.test(url) ? hold(`<a href="${escapeAttribute(url)}" rel="noopener noreferrer">${inline(label)}</a>`) : label);
  let html = escapeHtml(decode(text)).replace(/\s+/g, " ").trim();
  html = html.replace(/\*\*([^*]+?)\*\*|__([^_]+?)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`).replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,;:!?]|$)|(^|[\s(])_([^_\s][^_]*?)_(?=[\s).,;:!?]|$)/g, (_, p1, a, p2, b) => `${p1 ?? p2}<em>${a ?? b}</em>`);
  html = html.replace(/@@IMAGE(\d+)@@/g, (_, index) => images[Number(index)] ?? "");
  for (let pass = 0; pass < 4 && /@@H\d+@@/.test(html); pass += 1) html = html.replace(/@@H(\d+)@@/g, (_, index) => held[Number(index)]);
  return html;
}

const tableCells = (line) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, "|"));
const isTable = (lines) => lines.length >= 2 && lines[0].includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(lines[1]);

async function markdown(source) {
  const imageTokens = [];
  const working = source.replace(/<img\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi, (_, url) => `@@IMAGE${imageTokens.push({ url, alt: "" }) - 1}@@`).replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g, (_, alt, url) => `@@IMAGE${imageTokens.push({ url, alt }) - 1}@@`);
  const images = await Promise.all(imageTokens.map((image) => imageSource(image.url, image.alt)));
  return working.split(/\n{2,}/).map((block) => {
    const lines = block.split("\n").filter((line) => line.trim());
    if (lines.length === 1 && /^\s*([-*_])(\s*\1){2,}\s*$/.test(lines[0])) return "<hr>";
    if (isTable(lines)) {
      const head = tableCells(lines[0]);
      const rows = lines.slice(2).map(tableCells);
      return `<div class="table-wrap"><table><thead><tr>${head.map((cell) => `<th>${inline(cell, images)}</th>`).join("")}</tr></thead><tbody>${rows.map((row) => `<tr>${head.map((_, i) => `<td>${inline(row[i] ?? "", images)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    }
    if (lines.length && lines.every((line) => /^\s*([-*+]|\d+[.)])\s+/.test(line))) {
      const tag = /^\s*\d/.test(lines[0]) ? "ol" : "ul";
      return `<${tag}>${lines.map((line) => `<li>${inline(line.replace(/^\s*([-*+]|\d+[.)])\s+/, ""), images)}</li>`).join("")}</${tag}>`;
    }
    const text = plain(block);
    if (!text && !/@@IMAGE|<video/i.test(block)) return "";
    if (block.trimStart().startsWith("#")) return `<h2>${inline(block.replace(/^\s*#+\s*/, ""), images)}</h2>`;
    const content = inline(block, images);
    return boilerplate(text) ? `<p class="fine">${content}</p>` : `<p>${content}</p>`;
  }).join("");
}

const richStyle = "<style>body{display:flow-root}img,video,svg,canvas{max-width:100%;height:auto}video{display:block;object-fit:contain}</style>";
// Measure the body's natural height, not the viewport height, so outputs can
// shrink as well as grow. Metadata and responsive width changes both resize it.
const richResize = `<script>
function reportSize(){
  const body=document.body;
  const style=getComputedStyle(body);
  const height=body.getBoundingClientRect().height+parseFloat(style.marginTop)+parseFloat(style.marginBottom);
  parent.postMessage({type:"selene-output-size",height},"*");
}
new ResizeObserver(reportSize).observe(document.body);
addEventListener("load",reportSize);
document.addEventListener("loadedmetadata",reportSize,true);
reportSize();
</script>`;
function outputHtml(output) {
  const data = output.data ?? {};
  const text = (value) => Array.isArray(value) ? value.join("") : String(value ?? "");
  if (data["image/png"]) return media(`<img src="data:image/png;base64,${text(data["image/png"])}" alt="Notebook output">`);
  if (data["image/jpeg"]) return media(`<img src="data:image/jpeg;base64,${text(data["image/jpeg"])}" alt="Notebook output">`);
  if (data["image/svg+xml"]) return media(`<img src="data:image/svg+xml,${encodeURIComponent(text(data["image/svg+xml"]))}" alt="Notebook output">`);
  if (data["text/html"]) return `<iframe class="rich-output" sandbox="allow-scripts" srcdoc="${escapeAttribute(richStyle + text(data["text/html"]) + richResize)}" title="Notebook rich output"></iframe>`;
  if (output.output_type === "error") return `<pre class="output">${escapeHtml(text(output.traceback))}</pre>`;
  const value = output.text ?? data["text/plain"];
  return value ? `<pre class="output">${escapeHtml(text(value))}</pre>` : "";
}

/* Small Python-oriented highlighter: enough to read code at a glance without a dependency. */
const PY_KEYWORDS = new Set("False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield".split(" "));
const PY_BUILTINS = new Set("abs all any bool dict enumerate float int len list map max min open print range reversed round set sorted str sum tuple type zip".split(" "));
function highlight(code) {
  const token = /(#[^\n]*)|("""[\s\S]*?"""|'''[\s\S]*?'''|[rbfRBF]{0,2}"(?:\\.|[^"\\\n])*"|[rbfRBF]{0,2}'(?:\\.|[^'\\\n])*')|(\b\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?\b)|([A-Za-z_][A-Za-z_0-9]*)|(==|!=|<=|>=|\*\*|\/\/|->|[-+*\/%@<>=])/g;
  let out = "", last = 0, previous = "";
  for (const match of code.matchAll(token)) {
    out += escapeHtml(code.slice(last, match.index));
    const [text, comment, string, number, word, operator] = match;
    if (comment) out += `<span class="tk-com">${escapeHtml(text)}</span>`;
    else if (string) out += `<span class="tk-str">${escapeHtml(text)}</span>`;
    else if (number) out += `<span class="tk-num">${text}</span>`;
    else if (operator) out += `<span class="tk-op">${escapeHtml(text)}</span>`;
    else if (PY_KEYWORDS.has(word)) out += `<span class="tk-kw">${word}</span>`;
    else if (previous === "def" || previous === "class") out += `<span class="tk-fn">${word}</span>`;
    else if (PY_BUILTINS.has(word)) out += `<span class="tk-kw">${word}</span>`;
    else out += word;
    if (word) previous = word; else if (text.trim()) previous = "";
    last = match.index + text.length;
  }
  return out + escapeHtml(code.slice(last));
}

const manifest = [];
for (const file of fixtures) {
  const notebook = JSON.parse(await readFile(resolve(source, file), "utf8"));
  const cells = notebook.cells ?? [];
  const disclaimers = new Map();
  const prose = cells.map((cell) => {
    if (cell.cell_type !== "markdown") return null;
    const { kept, moved } = splitDisclaimer(withoutLogo(cellText(cell)));
    for (const block of moved) disclaimers.set(plain(block), block);
    return kept;
  });
  const first = prose.find((text) => text !== null && substantive(text));
  const title = titleOf(file);
  const intro = first ? trim(plain(first), 220) : `A hands-on SELENE notebook about ${title.toLowerCase()}.`;
  const name = file.toLowerCase();
  const category = /llm|token|word|text|language|transformer|attention|rag|pos|stemming/.test(name) ? "Language AI" : /neural|backprop|optimizer|dropout|rnn|mlp/.test(name) ? "Deep Learning" : "Foundations";
  const difficulty = /overview|basics|introduction/.test(name) ? "Beginner" : /implementation|from_scratch|advanced/.test(name) ? "Advanced" : "Intermediate";
  const rendered = (await Promise.all(cells.map(async (cell, index) => {
    if (cell.cell_type === "markdown") return markdown(prose[index]);
    if (cell.cell_type !== "code") return "";
    const outputs = (cell.outputs ?? []).map(outputHtml).join("");
    if (!cellText(cell).trim() && !outputs) return "";
    return `<section class="cell code"><pre><code>${highlight(cellText(cell))}</code></pre>${outputs ? `<p class="cell-label">Output</p>${outputs}` : ""}</section>`;
  }))).filter(Boolean).join("\n");
  /* With the logo and disclaimer gone, a rule can be left at either edge. */
  const body = rendered.replace(/^(\s*<hr>)+/, "").replace(/(<hr>\s*)+$/, "");
  const endMatter = disclaimers.size ? `<footer class="end-matter">${await markdown([...disclaimers.values()].join("\n\n"))}</footer>` : "";
  await writeFile(resolve(output, file.replace(".ipynb", ".html")), page(title, body + endMatter, file).replace(/[ \t]+$/gm, ""));
  manifest.push({ id: slugOf(file), title, category, subtopic: category === "Language AI" ? "Language systems" : category === "Deep Learning" ? "Neural systems" : "Machine learning", difficulty, intro, notebook: file, prerequisites: [] });
}
await writeFile("src/data/generated-topics.json", `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Rendered ${manifest.length} notebooks and ${upstreamAsset.size} source images.`);
