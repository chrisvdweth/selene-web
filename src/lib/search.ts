export type SearchEntry = {
  title: string;
  category: string;
  subtopic: string;
  difficulty: string;
  url: string;
  text: string;
};

/** Require every word and favor title matches over the surrounding prose. */
export function searchNotebooks(entries: SearchEntry[], query: string) {
  const phrase = query.trim().toLocaleLowerCase().replace(/\s+/g, " ");
  if (!phrase) return [];
  const terms = phrase.split(" ");
  return entries.flatMap((entry) => {
    const title = entry.title.toLocaleLowerCase();
    const metadata = `${entry.category} ${entry.subtopic} ${entry.difficulty}`.toLocaleLowerCase();
    const text = entry.text.toLocaleLowerCase();
    if (!terms.every((term) => `${title} ${metadata} ${text}`.includes(term))) return [];
    const score = (title === phrase ? 100 : title.includes(phrase) ? 50 : 0)
      + terms.reduce((sum, term) => sum + (title.includes(term) ? 10 : metadata.includes(term) ? 3 : 1), 0);
    const index = text.indexOf(terms.find((term) => text.includes(term)) ?? "");
    const start = Math.max(0, index - 90);
    const excerpt = entry.text.slice(start, start + 220).trim();
    return [{ entry, score, excerpt: `${start ? "…" : ""}${excerpt}${start + 220 < entry.text.length ? "…" : ""}` }];
  }).sort((a, b) => b.score - a.score || a.entry.title.localeCompare(b.entry.title));
}
