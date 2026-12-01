import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { topics } from "../src/lib/topics";
import { notebookUrl } from "../src/lib/notebook-links";
import { GET as redirects } from "../src/pages/[redirectFile]";
import { GET as toolbar } from "../src/pages/notebook-toolbar.js";

describe("direct notebook navigation", () => {
  it("redirects every old reader URL to the correct notebook, including trailing slashes", async () => {
    const response = await redirects({} as never);
    const rules = (await response.text()).trim().split("\n");
    expect(rules).toHaveLength(topics.length * 2);
    for (const topic of topics) {
      expect(rules).toContain(`/topics/${topic.id}/read ${notebookUrl(topic.notebook)} 301`);
      expect(rules).toContain(`/topics/${topic.id}/read/ ${notebookUrl(topic.notebook)} 301`);
    }
    expect(existsSync("src/pages/topics/[id]/read.astro")).toBe(false);
  });

  it("adds the toolbar to every notebook and to future rendered notebooks", () => {
    for (const topic of topics) {
      const html = readFileSync(`public${notebookUrl(topic.notebook)}`, "utf8");
      expect(html).toContain('src="/notebook-toolbar.js"');
      expect(html).toContain('href="/notebook-toolbar.css"');
    }
    expect(readFileSync("scripts/render-notebooks.mjs", "utf8")).toContain('src="/notebook-toolbar.js"');
  });

  it("ships valid standalone JavaScript with curated topic IDs and notebook destinations", async () => {
    const response = await toolbar({} as never);
    const script = await response.text();
    expect(() => new Function(script)).not.toThrow();
    expect(script).toContain('"id":"linear-regression"');
    expect(script).toContain('"url":"/notebooks/linear_regression_math.html"');

  });
});
