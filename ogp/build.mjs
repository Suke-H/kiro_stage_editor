// src/（フロントのデコーダとマスの定義）を一緒にまとめて dist/server.js を作る
import path from "node:path";
import { build } from "esbuild";

await build({
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  alias: { "@": path.resolve(import.meta.dirname, "../src") },
  external: ["@napi-rs/canvas"],
  logLevel: "info",
});
