/** Runs in each standalone notebook; data comes from the site's curated topics. */
export function notebookToolbar(data: {
  topics: Array<{ id: string; url: string; standalone: string | null; colab: string | null; source: string }>;
}) {
  const topic = data.topics.find((item) => item.url === decodeURI(location.pathname));
  if (!topic) return;
  const bar = document.createElement("nav");
  bar.className = "notebook-toolbar";
  bar.setAttribute("aria-label", "Notebook tools");
  const link = (label: string, href: string) => {
    const a = document.createElement("a");
    a.textContent = label;
    a.href = href;
    return a;
  };
  const actions = document.createElement("div");
  actions.className = "notebook-actions";
  actions.append(link("Back to topic", `/topics/${topic.id}`));
  if (topic.colab) {
    const run = link("Run in Colab", topic.colab);
    run.target = "_blank";
    run.rel = "noreferrer";
    actions.append(run);
  }
  if (topic.standalone) {
    const download = link("Download .ipynb", topic.standalone);
    download.download = "";
    actions.append(download);
  }
  const source = link("View source", topic.source);
  source.target = "_blank";
  source.rel = "noreferrer";
  actions.append(source);
  bar.append(actions);
  document.body.prepend(bar);
}
