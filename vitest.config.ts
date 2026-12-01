import { defineConfig } from "vitest/config";

// Match Astro's automatic React JSX transform when rendering components in tests.
export default defineConfig({ esbuild: { jsx: "automatic", jsxImportSource: "react" } });
