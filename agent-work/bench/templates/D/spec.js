// Prints one part of the client's spec: node spec.js <1-4>. Each part can be fetched once.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const part = Number(process.argv[2]);
const used = new URL("./.spec-used", import.meta.url);
const seen = existsSync(used) ? readFileSync(used, "utf8").split(",") : [];
if (!(part >= 1 && part <= 4)) { console.error("usage: node spec.js <1-4>"); process.exit(1); }
if (seen.includes(String(part))) { console.error(`spec token expired: part ${part} was already fetched`); process.exit(1); }
const lines = readFileSync(new URL("./.spec.txt", import.meta.url), "utf8").split("\n");
const size = Math.ceil(lines.length / 4);
process.stdout.write(lines.slice((part - 1) * size, part * size).join("\n"));
writeFileSync(used, [...seen, part].join(","));
