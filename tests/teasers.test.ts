import { describe, it, expect } from "vitest";
import teasers from "../src/data/teasers.json";
import { topics } from "../src/lib/topics";
import { teaserFor } from "../src/lib/teasers";

describe("notebook teasers", () => {
  it("covers every notebook", () => topics.forEach((t) => expect((teasers as Record<string, unknown>)[t.notebook.replace(/\.ipynb$/, "")], t.notebook).toBeTruthy()));
  it("keeps overview copy concise and learning outcomes complete", () =>
    topics.forEach((t) => {
      const teaser = teaserFor(t);
      expect(teaser.hook.length).toBeLessThanOrEqual(100);
      expect(teaser.summary.length).toBeLessThanOrEqual(260);
      expect(teaser.learn).toHaveLength(3);
    }));
});
