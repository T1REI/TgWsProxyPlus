import { defineConfig } from "astro/config";
import preact from "@astrojs/preact";

export default defineConfig({
  output: "static",
  build: { inlineStylesheets: "always" },
  integrations: [preact()],
  vite: { build: { sourcemap: false, target: "es2022" } },
});
