import type { APIRoute } from "astro";
import { topics } from "../lib/topics";
import { notebookUrl } from "../lib/notebook-links";

export function getStaticPaths() {
  return [{ params: { redirectFile: "_redirects" } }];
}

// Cloudflare Pages preserves the incoming query string, including ?path=.
export const GET: APIRoute = () => new Response(topics.flatMap((topic) => [
  `/topics/${topic.id}/read ${notebookUrl(topic.notebook)} 301`,
  `/topics/${topic.id}/read/ ${notebookUrl(topic.notebook)} 301`,
]).join("\n") + "\n", { headers: { "Content-Type": "text/plain" } });
