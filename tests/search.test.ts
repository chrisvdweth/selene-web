import { describe, expect, it } from "vitest";
import { markdownText } from "../src/lib/notebook-search-index";
import { searchNotebooks, type SearchEntry } from "../src/lib/search";

const entry = (title: string, text: string): SearchEntry => ({ title, text, category: "Foundations", subtopic: "Learning", difficulty: "Beginner", url: `/notebooks/${title}.html` });
describe("notebook search", () => {
  it("indexes explanatory markdown but not code, outputs, or anchor controls", () => {
    const html = '<body><div class="jp-RenderedMarkdown"><h1>Learning<a class="anchor-link">¶</a></h1><p>Gradient <b>descent</b></p></div><pre>secret code</pre><div class="jp-OutputArea">output</div></body>';
    expect(markdownText(html)).toBe("Learning Gradient descent");
  });
  it("finds content, requires each word, and ranks exact titles first", () => {
    const entries = [entry("Other", "Gradient descent is useful"), entry("Gradient descent", "An optimizer"), entry("Partial", "gradient only")];
    const matches = searchNotebooks(entries, "gradient descent");
    expect(matches.map((result) => result.entry.title)).toEqual(["Gradient descent", "Other"]);
    expect(matches[1].excerpt).toContain("Gradient descent");
    expect(searchNotebooks(entries, "  ")).toEqual([]);
  });
});
