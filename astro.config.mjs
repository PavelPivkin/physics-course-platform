// @ts-check
import { defineConfig } from "astro/config";
import mdx from "@astrojs/mdx";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://pavelpivkin.github.io",
  base: "/physics-course-platform",
  integrations: [react(), mdx()],
  vite: {
    plugins: [tailwindcss()],
  },
});
