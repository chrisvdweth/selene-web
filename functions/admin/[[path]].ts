import syncConfig from "../../src/data/content-sync.json";

export interface AdminEnv {
  ADMIN_PASSWORD?: string;
  /** Fine-grained GitHub token with "Actions: Read and write" on the site repository. */
  GITHUB_SYNC_TOKEN?: string;
  /** owner/name of the site repository; defaults to src/data/content-sync.json. */
  GITHUB_REPOSITORY?: string;
}
interface AdminContext { request: Request; env: AdminEnv; params?: { path?: string | string[] }; next: () => Promise<Response> }

const unauthorized = () => new Response("Admin sign-in required.", {
  status: 401,
  headers: { "WWW-Authenticate": 'Basic realm="SELENE admin", charset="UTF-8"', "Cache-Control": "no-store" },
});

const json = (status: number, body: Record<string, unknown>) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
});

const syncTarget = (env: AdminEnv) => {
  const repository = (env.GITHUB_REPOSITORY || syncConfig.repository).trim();
  return {
    repository,
    workflow: syncConfig.workflow,
    branch: syncConfig.branch,
    runsUrl: `https://github.com/${repository}/actions/workflows/${syncConfig.workflow}`,
  };
};

const githubHeaders = (token: string) => ({
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "selene-web-admin",
});

const explainGitHubError = (status: number) => {
  if (status === 401) return "GitHub rejected GITHUB_SYNC_TOKEN (HTTP 401). The token is wrong or has expired; create a new one and update the Cloudflare secret.";
  if (status === 403) return "GitHub refused the request (HTTP 403). The token needs \"Actions: Read and write\" permission on this repository.";
  if (status === 404) return "GitHub could not find the repository or workflow (HTTP 404). Check GITHUB_REPOSITORY and that the token was granted access to this repository.";
  if (status === 422) return "GitHub could not start the workflow (HTTP 422). Check that the workflow file exists on the branch and has a workflow_dispatch trigger.";
  return `GitHub returned HTTP ${status}. Try again in a few minutes.`;
};

/** Browsers send Basic-auth credentials cross-site, so state-changing requests must prove they came from this origin. */
export const isSameOriginRequest = (request: Request) => {
  if (request.headers.get("X-Selene-Admin") !== "sync") return false;
  const origin = request.headers.get("Origin");
  if (origin) return origin === new URL(request.url).origin;
  return request.headers.get("Sec-Fetch-Site") === "same-origin";
};

export const handleSync = async (request: Request, env: AdminEnv, fetcher: typeof fetch = fetch): Promise<Response> => {
  const target = syncTarget(env);
  if (request.method !== "GET" && request.method !== "POST") {
    return new Response("Method not allowed.", { status: 405, headers: { Allow: "GET, POST", "Cache-Control": "no-store" } });
  }
  if (request.method === "POST" && !isSameOriginRequest(request)) {
    return json(403, { ok: false, error: "Cross-site request refused. Use the Sync now button on /admin." });
  }
  if (!env.GITHUB_SYNC_TOKEN) {
    return json(503, { ok: false, configured: false, runsUrl: target.runsUrl, error: "Sync is not configured: add the GITHUB_SYNC_TOKEN secret in Cloudflare Pages (see README, \"Updating content\"). You can still run the workflow from GitHub Actions." });
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(target.repository)) {
    return json(503, { ok: false, configured: false, runsUrl: target.runsUrl, error: `GITHUB_REPOSITORY "${target.repository}" is not in owner/name form.` });
  }
  const api = `https://api.github.com/repos/${target.repository}/actions/workflows/${encodeURIComponent(target.workflow)}`;
  const headers = githubHeaders(env.GITHUB_SYNC_TOKEN);

  try {
    if (request.method === "POST") {
      const response = await fetcher(`${api}/dispatches`, { method: "POST", headers: { ...headers, "Content-Type": "application/json" }, body: JSON.stringify({ ref: target.branch }) });
      if (response.status !== 204 && response.status !== 200) return json(502, { ok: false, configured: true, runsUrl: target.runsUrl, error: explainGitHubError(response.status) });
      return json(202, { ok: true, configured: true, runsUrl: target.runsUrl, message: "Sync started. It usually takes 5 to 10 minutes, then Cloudflare Pages needs a few more minutes to deploy." });
    }
    const response = await fetcher(`${api}/runs?per_page=1&branch=${encodeURIComponent(target.branch)}`, { headers });
    if (!response.ok) return json(502, { ok: false, configured: true, runsUrl: target.runsUrl, error: explainGitHubError(response.status) });
    const data = (await response.json()) as { workflow_runs?: Array<Record<string, unknown>> };
    const run = data.workflow_runs?.[0];
    return json(200, {
      ok: true,
      configured: true,
      runsUrl: target.runsUrl,
      latestRun: run ? { status: run.status, conclusion: run.conclusion, event: run.event, createdAt: run.created_at, updatedAt: run.updated_at, url: run.html_url } : null,
    });
  } catch {
    return json(502, { ok: false, configured: true, runsUrl: target.runsUrl, error: "Could not reach GitHub. Try again in a few minutes." });
  }
};

const isSyncPath = (path: string | string[] | undefined) => (Array.isArray(path) ? path.join("/") : path ?? "") === "sync";

export const onRequest = async (context: AdminContext) => {
  const password = context.env.ADMIN_PASSWORD;
  if (!password) return new Response("Admin access is not configured.", { status: 503, headers: { "Cache-Control": "no-store" } });
  const authorization = context.request.headers.get("Authorization");
  if (!authorization?.startsWith("Basic ")) return unauthorized();
  try {
    const decoded = atob(authorization.slice(6));
    const separator = decoded.indexOf(":");
    if (separator < 0 || decoded.slice(separator + 1) !== password) return unauthorized();
  } catch { return unauthorized(); }
  if (isSyncPath(context.params?.path)) return handleSync(context.request, context.env);
  const response = await context.next();
  response.headers.set("Cache-Control", "private, no-store");
  return response;
};
