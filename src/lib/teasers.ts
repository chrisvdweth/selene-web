import teasers from "../data/teasers.json";
import { readableIntro, type Topic } from "./topics";

export type Teaser = { motif: string; hook: string; summary: string; learn: string[] };

/**
 * Short, hand-written teaser for a notebook: a hook, a two-sentence summary,
 * three things the reader will learn and an illustration motif. Notebooks
 * without an entry fall back to their excerpt so a page is never empty.
 */
export function teaserFor(topic: Topic): Teaser {
  const entry = (teasers as Record<string, Teaser>)[topic.notebook.replace(/\.ipynb$/, "")];
  if (entry) return entry;
  return { motif: "grid", hook: `A hands-on notebook on ${topic.title.toLowerCase()}.`, summary: readableIntro(topic.intro), learn: [] };
}
