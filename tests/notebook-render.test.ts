import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import provenance from "../src/data/notebook-provenance.json";

const read = (name: string) => readFileSync(`public/notebooks/${name}`, "utf8");

describe("reference notebook exports", () => {
  it("publishes each pinned reference page and records both upstream revisions", () => {
    expect(provenance.commit).toMatch(/^[a-f\d]{40}$/);
    expect(provenance.htmlCommit).toMatch(/^[a-f\d]{40}$/);
    expect(provenance.htmlEntries.length).toBeGreaterThanOrEqual(provenance.entries.length);
    for (const entry of provenance.htmlEntries) {
      expect(entry.sha256).toMatch(/^[a-f\d]{64}$/);
      expect(existsSync(`public/notebooks/${entry.html}`)).toBe(true);
    }
  });

  it.each(provenance.entries)("$notebook keeps reference content and reading position", ({ notebook }) => {
    const html = read(notebook.replace(/\.ipynb$/, ".html"));
    expect(html).toContain("jp-Notebook");
    expect(html).toContain(`(${JSON.stringify(notebook)})</script>`);
    expect(html).not.toContain("raw.githubusercontent.com/chrisvdweth/selene/refs/heads/master/notebooks/images/");
    for (const match of html.matchAll(/(?:src|href)="(\/notebooks\/assets\/[^"?#]+)"/g)) {
      expect(existsSync(`public${match[1]}`), match[1]).toBe(true);
    }
  });

  it("renders the CNN animations, matrix and original headings", () => {
    const html = read("convolutional_neural_networks_basics.html");
    expect(html.match(/<video\s/g)).toHaveLength(9);
    expect(html).toContain("\\begin{bmatrix} 4 &amp; 5 &amp; 3");
    expect(html).toContain('id="Convolutional-Neural-Networks-%E2%80%94-An-Introduction"');
  });

  it.each(provenance.htmlEntries)("$html places the repository disclaimer last and removes its logo", ({ html: name }) => {
    const html = read(name);
    const notice = "content generated with the assistance of AI";
    const logo = createHash("sha256").update("images/logo/selene-logo-640.png").digest("hex");
    expect(html.match(new RegExp(notice, "g"))).toHaveLength(1);
    expect(html.indexOf(notice)).toBeGreaterThan(html.lastIndexOf('class="jp-Cell jp-'));
    expect(html.indexOf(notice)).toBeLessThan(html.indexOf("</main>"));
    expect(html).not.toContain('alt="SELENE Logo"');
    expect(html).not.toContain(`/notebooks/assets/${logo}.png`);
  });

  it("keeps notebook-specific disclaimers in place", () => {
    const html = read("linear_regression_basics.html");
    expect(html.indexOf("To keep this example here very basic")).toBeLessThan(html.indexOf("Anyway, let's get started"));
  });

  it("preserves reference HTML tables and LaTeX outputs in other notebooks", () => {
    expect((read("apriori_algorithm_arm.html").match(/<table\b/g) ?? []).length).toBeGreaterThanOrEqual(19);
    expect((read("boosting_machine_learning_overview.html").match(/<table\b/g) ?? []).length).toBeGreaterThanOrEqual(24);
    expect(read("attention_kv_caching.html")).toContain('data-mime-type="text/latex"');
  });

  it("configures MathJax without weakening the script policy", () => {
    const html = read("convolutional_neural_networks_basics.html");
    const headers = readFileSync("public/_headers", "utf8");
    expect(html).toContain("window.MathJax={TeX:");
    expect(html).not.toContain('type="text/x-mathjax-config"');
    expect(headers).toContain("https://cdnjs.cloudflare.com");
    expect(headers).not.toContain("'unsafe-eval'");
  });
});
