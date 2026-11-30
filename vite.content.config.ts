import { defineConfig } from "vite";
import { resolve } from "node:path";

const here = import.meta.dirname;

// The checkout slip runs inside shops' pages as a content script, and content scripts can't
// import modules, so it is built on its own as one self-contained file: dist/checkout.js.
export default defineConfig({
  publicDir: false,
  envDir: here,
  build: {
    outDir: resolve(here, "dist"),
    emptyOutDir: false,
    target: "chrome120",
    minify: true,
    lib: { entry: resolve(here, "src/checkout.ts"), formats: ["iife"], name: "ReceiptsCheckout", fileName: () => "checkout.js" },
  },
});
