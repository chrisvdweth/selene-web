import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { topics } from "../src/lib/topics";
import { notebookUrl } from "../src/lib/notebook-links";
import { GET as redirects } from "../src/pages/[redirectFile]";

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

  it("keeps notebook pages free of the site navigation toolbar", () => {
    for (const topic of topics) {
      const html = readFileSync(`public${notebookUrl(topic.notebook)}`, "utf8");
      // Jupyter's bundled CSS mentions its own notebook-toolbar classes;
      // only an actual site toolbar element would change the notebook shell.
      expect(html).not.toMatch(/<[^>]+class=["'][^"']*\bnotebook-toolbar\b/);
    }
    expect(readFileSync("scripts/render-notebooks.mjs", "utf8")).not.toContain("notebook-toolbar");
  });
});
