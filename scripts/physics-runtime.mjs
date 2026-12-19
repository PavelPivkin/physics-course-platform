#!/usr/bin/env node
/**
 * Печатает файлы, которые загружают процессы API и сигналинга.
 * Нужен выкладке: рестарт только если изменился этот набор, а не любая правка src/.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const entries = ["server/api/index.mjs", "server/signaling.mjs"];
const extraDirs = ["server/api/migrations", "server/certs"];
const importRe = /(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g;

function resolveImport(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier);
  const candidates = [base, `${base}.mjs`, `${base}.ts`, `${base}.js`, join(base, "index.mjs"), join(base, "index.ts")];
  return candidates.find((path) => existsSync(path) && statSync(path).isFile()) ?? null;
}

function walk(file, seen) {
  const abs = resolve(root, file);
  if (seen.has(abs) || !existsSync(abs)) return;
  seen.add(abs);
  if (!/\.(mjs|ts|js)$/.test(abs)) return;
  const text = readFileSync(abs, "utf8");
  for (const match of text.matchAll(importRe)) {
    const next = resolveImport(abs, match[1]);
    if (next) walk(relative(root, next), seen);
  }
}

function addDir(dir, seen) {
  const abs = resolve(root, dir);
  if (!existsSync(abs)) return;
  for (const name of readdirSync(abs)) {
    if (name.startsWith(".")) continue;
    const path = join(abs, name);
    if (statSync(path).isFile()) seen.add(path);
  }
}

const seen = new Set();
for (const entry of entries) walk(entry, seen);
for (const dir of extraDirs) addDir(dir, seen);

for (const file of [...seen].map((path) => relative(root, path)).sort()) {
  console.log(file);
}
