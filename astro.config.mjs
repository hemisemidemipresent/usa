// @ts-check
import { defineConfig } from "astro/config";
import svelte from "@astrojs/svelte";
import mdx from "@astrojs/mdx";
import sitemap from "@astrojs/sitemap";

// Static output. To add live server routes later, install an adapter
// (Cloudflare, Netlify or Vercel) and mark those routes `export const prerender = false`.
export default defineConfig({
    site: "https://example.com",
    output: "static",
    trailingSlash: "ignore",
    // Tools (e.g. /tools/hexmap-editor/) are for editing data, not for readers.
    integrations: [
        svelte(),
        mdx(),
        sitemap({ filter: (page) => !page.includes("/tools/") }),
    ],
});
