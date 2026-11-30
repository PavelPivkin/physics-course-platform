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
    // React-острова подключаются динамически; без явного списка Vite иногда не предбандлит react-dom/client.
    optimizeDeps: {
      include: ["react", "react-dom", "react-dom/client", "react/jsx-runtime", "react/jsx-dev-runtime"],
    },
  },
});
