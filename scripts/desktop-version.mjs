import { readFileSync, writeFileSync } from "node:fs";

const mode = process.argv[2];
if (!["check", "bump"].includes(mode)) throw Error("Specify check or bump");
const read = (path) => readFileSync(path, "utf8");
const version = JSON.parse(read("package.json")).version;
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error("Expected major.minor.patch");
const [major, minor, patch] = version.split(".");
const next = mode === "bump" ? `${major}.${minor}.${Number(patch) + 1}` : version;

// Validate every copy before writing. Leave dependency versions untouched.
const files = new Map();
for (const path of ["package.json", "package-lock.json", "src-tauri/tauri.conf.json"]) {
  const json = JSON.parse(read(path));
  const entries = path === "package-lock.json" ? [json, json.packages[""]] : [json];
  for (const entry of entries) {
    if (entry.version !== version) throw Error(`Version mismatch in ${path}`);
    entry.version = next;
  }
  files.set(path, JSON.stringify(json, null, 2) + "\n");
}
for (const path of ["src-tauri/Cargo.toml", "Cargo.lock"]) {
  const text = read(path);
  const pattern = /^(name = "vox-desktop"\nversion = ")([^"]+)"/gm;
  const matches = [...text.matchAll(pattern)];
  if (matches.length !== 1 || matches[0][2] !== version)
    throw Error(`Missing or inconsistent desktop version in ${path}`);
  files.set(path, text.replace(pattern, (_, prefix) => prefix + next + '"'));
}
if (mode === "bump") {
  for (const [path, text] of files) writeFileSync(path, text);
}
console.log(next);
