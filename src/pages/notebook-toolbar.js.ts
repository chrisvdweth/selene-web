import type { APIRoute } from "astro";
import { topics } from "../lib/topics";
import { notebookUrl, colabUrl, originalSourceUrl, standaloneDownloadUrl } from "../lib/notebook-links";
import { notebookToolbar } from "../lib/notebook-toolbar";

export const GET: APIRoute = () => {
  const data = {
    topics: topics.map((topic) => ({
      id: topic.id, url: notebookUrl(topic.notebook),
      standalone: topic.standalone ? standaloneDownloadUrl(topic.standalone) : null,
      colab: topic.standalone ? colabUrl(topic.standalone) : null,
      source: originalSourceUrl(topic.notebook),
    })),
  };
  return new Response(`(${notebookToolbar.toString()})(${JSON.stringify(data).replaceAll("<", "\\u003c")});`, {
    headers: { "Content-Type": "text/javascript; charset=utf-8" },
  });
};
