import { defineConfig } from "astro/config";
import react from "@astrojs/react";
const site = process.env.SITE_URL || process.env.CF_PAGES_URL || "http://localhost:4321";
export default defineConfig({
  site,
  integrations: [react()],
  vite: {
    resolve: { dedupe: ["react", "react-dom"] },
    plugins: [{
      name: "isolated-dependency-cache",
      config(_config, { command, mode }) {
        // Builds must not replace dependency chunks used by a live preview.
        return { cacheDir: `node_modules/.vite/selene-${command}-${mode}` };
      },
    }, {
      name: "legacy-notebook-redirects",
      apply: "serve",
      configureServer(server) {
        // Handle this before Astro strips query strings from static requests.
        server.middlewares.use(async (request, response, next) => {
          const url = new URL(request.url || "/", "http://localhost");
          const match = url.pathname.match(/^\/topics\/([^/]+)\/read\/?$/);
          if (!match) return next();
          try {
            const [{ byId }, { notebookUrl }] = await Promise.all([
              server.ssrLoadModule("/src/lib/topics.ts"),
              server.ssrLoadModule("/src/lib/notebook-links.ts"),
            ]);
            const topic = byId[match[1]];
            if (!topic) return next();
            response.writeHead(301, { Location: notebookUrl(topic.notebook) + url.search });
            response.end();
          } catch (error) { next(error); }
        });
      },
    }],
    /* The d3 modules are only imported by one island. Left to be discovered
       on first visit, Vite re-optimises mid-session and the page can end up
       with two copies of React ("Invalid hook call", blank island). Naming
       them here bundles everything once, at startup. */
    optimizeDeps: { include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime", "d3-selection", "d3-zoom"] },
  },
});
