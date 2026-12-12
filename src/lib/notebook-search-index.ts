import { readFile } from "node:fs/promises";
import { parse } from "parse5";
import { notebookUrl } from "./notebook-links";
import { topics } from "./topics";
import type { SearchEntry } from "./search";

type Node = { nodeName: string; value?: string; attrs?: Array<{ name: string; value: string }>; childNodes?: Node[] };

/** Only index explanatory markdown, excluding code, output, navigation and scripts. */
export function markdownText(html: string): string {
  const body = html.slice(html.indexOf("<body"));
  const root = parse(body) as Node;
  const passages: string[] = [];
  function text(node: Node): string {
    if (["script", "style"].includes(node.nodeName) || node.attrs?.some((attr) => attr.name === "class" && attr.value.split(/\s+/).includes("anchor-link"))) return "";
    if (node.nodeName === "#text") return node.value ?? "";
    return (node.childNodes ?? []).map(text).join(" ");
  }
  function visit(node: Node) {
    if (node.attrs?.some((attr) => attr.name === "class" && attr.value.split(/\s+/).includes("jp-RenderedMarkdown"))) {
      passages.push(text(node));
      return;
    }
    for (const child of node.childNodes ?? []) visit(child);
  }
  visit(root);
  return passages.join(" ").replace(/\s+/g, " ").trim();
}

export async function buildSearchIndex(): Promise<SearchEntry[]> {
  return Promise.all(topics.map(async (topic) => {
    const url = notebookUrl(topic.notebook);
    const file = new URL(`../../public${url}`, import.meta.url);
    const text = markdownText(await readFile(file, "utf8"));
    return { title: topic.title, category: topic.category, subtopic: topic.subtopic, difficulty: topic.difficulty, url, text };
  }));
}
