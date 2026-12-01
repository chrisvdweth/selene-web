import { describe, expect, it, vi } from "vitest";
import { handleSync, onRequest } from "../functions/admin/[[path]]";

const site = "https://selene.example";
const post = (headers: Record<string, string> = { Origin: site, "X-Selene-Admin": "sync" }) => new Request(`${site}/admin/sync`, { method: "POST", headers });
const env = { GITHUB_SYNC_TOKEN: "token", GITHUB_REPOSITORY: "owner/site" };

describe("admin sync endpoint", () => {
  it("refuses cross-site and header-less POSTs before calling GitHub", async () => {
    const fetcher = vi.fn();
    for (const request of [post({ Origin: "https://evil.example", "X-Selene-Admin": "sync" }), post({ Origin: site }), post({ "X-Selene-Admin": "sync", "Sec-Fetch-Site": "cross-site" })]) {
      expect((await handleSync(request, env, fetcher)).status).toBe(403);
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("explains a missing token", async () => {
    const response = await handleSync(post(), {}, vi.fn());
    expect(response.status).toBe(503);
    const body = await response.json();
    expect(body.error).toContain("GITHUB_SYNC_TOKEN");
    expect(body.runsUrl).toBe("https://github.com/chrisvdweth/selene-web/actions/workflows/sync-content.yml");
  });

  it("dispatches the workflow on master", async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
    const response = await handleSync(post(), env, fetcher);
    expect(response.status).toBe(202);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://api.github.com/repos/owner/site/actions/workflows/sync-content.yml/dispatches");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer token");
    expect(JSON.parse(init.body)).toEqual({ ref: "master" });
  });

  it("turns GitHub errors into actionable messages", async () => {
    const response = await handleSync(post(), env, vi.fn().mockResolvedValue(new Response("", { status: 401 })));
    expect(response.status).toBe(502);
    expect((await response.json()).error).toContain("expired");
  });

  it("reports the latest run", async () => {
    const fetcher = vi.fn().mockResolvedValue(Response.json({ workflow_runs: [{ status: "completed", conclusion: "success", event: "workflow_dispatch", created_at: "c", updated_at: "u", html_url: "h" }] }));
    const body = await (await handleSync(new Request(`${site}/admin/sync`), env, fetcher)).json();
    expect(body.latestRun).toEqual({ status: "completed", conclusion: "success", event: "workflow_dispatch", createdAt: "c", updatedAt: "u", url: "h" });
  });

  it("requires the admin password before reaching the sync handler", async () => {
    const next = vi.fn();
    const response = await onRequest({ request: post(), env: { ...env, ADMIN_PASSWORD: "pw" }, params: { path: ["sync"] }, next });
    expect(response.status).toBe(401);
    expect(next).not.toHaveBeenCalled();
  });
});
