import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pages = readdirSync("public/notebooks").filter((name) => name.endsWith(".html"));
const read = (name: string) => readFileSync(`public/notebooks/${name}`, "utf8");

describe("rendered notebook pages", () => {
  it("renders at least one notebook", () => {
    expect(pages.length).toBeGreaterThan(0);
  });

  it.each(pages)("%s drops the logo and opens on the introduction", (name) => {
    const html = read(name);
    expect(html).not.toMatch(/selene[-_]?logo|alt="SELENE Logo"/i);
    const afterTitle = html.slice(html.indexOf("</h1>") + 5);
    expect(afterTitle).not.toMatch(/^\s*<(hr|p class="fine")/);
  });

  it.each(pages)("%s sets the AI disclaimer once, at the end", (name) => {
    const html = read(name);
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    const mentions = main.match(/generated with the assistance of AI/g) ?? [];
    expect(mentions.length).toBeLessThanOrEqual(1);
    if (mentions.length) expect(main).toMatch(/<footer class="end-matter"><p class="fine">[^]*generated with the assistance of AI[^]*<\/footer>$/);
  });

  it.each(pages)("%s remembers the reading position under its notebook file", (name) => {
    expect(read(name)).toContain(`("${name.replace(/\.html$/, ".ipynb")}")</script>`);
  });
});
