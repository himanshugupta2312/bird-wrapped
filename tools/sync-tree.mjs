// Copies the Bird Family Tree page into this site, so it is deployed together with Birding Wrapped
// (same address, so both pages share the list kept in the browser).
// usage: node tools/sync-tree.mjs [path to the BirdTree repository, default ../BirdTree]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const from = path.resolve(root, process.argv[2] || "../BirdTree", "site");
const to = path.join(root, "site", "birdfamilytree");
if (!fs.existsSync(path.join(from, "index.html"))) { console.error("No tree page found at " + from); process.exit(1); }
fs.rmSync(to, { recursive: true, force: true });
fs.cpSync(from, to, { recursive: true });
console.log("Copied " + from + " -> " + to);
