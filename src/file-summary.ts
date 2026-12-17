import { posix } from "node:path";
import { mergeFileOps } from "./file-ops.ts";
import { normalizePath } from "./job-paths.ts";

const BUDGET = 4000;
const ROLLUP_THRESHOLD = 8;

export function fileSummary(read: string[], modified: string[]): string {
  if (!read.length && !modified.length) return "";
  const counts = new Map<string, number>();
  function coverage(paths: string[]) {
    const dirs = paths.map(path => posix.dirname(normalizePath(path)));
    for (const dir of dirs) counts.set(dir, (counts.get(dir) ?? 0) + 1);
    return new Set(dirs).size;
  }
  const lines = [
    "<files-summary>",
    `Read: ${read.length} files across ${coverage(read)} directories.`,
    `Modified: ${modified.length} files across ${coverage(modified)} directories.`,
  ];
  const examples = (modified.length ? modified : read).slice(0, 6);
  lines.push("", `Representative ${modified.length ? "modified " : ""}files:`);
  for (const path of examples) {
    const label = path.length <= 180 ? path : `${path.slice(0, 88)}...${path.slice(-88)}`;
    lines.push(`- \`${label}\``);
  }
  const omitted = read.length + modified.length - examples.length;
  if (omitted) lines.push(`Additional paths omitted: ${omitted}.`);
  const directories = [...counts].filter(([, n]) => n >= ROLLUP_THRESHOLD)
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
  let text = lines.join("\n");
  const end = "\n</files-summary>";
  let heading = "\n\nDirectories:";
  for (const [dir, n] of directories) {
    const line = `${heading}\n- \`${dir === "/" ? dir : dir + "/"}\` — ${n} files`;
    if (text.length + line.length + end.length > BUDGET) continue;
    text += line;
    heading = "";
  }
  return text + end;
}

// Match only Pi's trailing appendix, never an example embedded in the narrative.
export function compactFileAppendix(summary: string): string {
  const match = /(?:^|\n)<(read|modified)-files>\n([\s\S]*?)\n<\/\1-files>(?:\n\n<modified-files>\n([\s\S]*?)\n<\/modified-files>)?\s*$/.exec(summary);
  if (!match || /<\/?(?:read|modified)-files>/.test(match[2] + (match[3] ?? ""))) return summary;
  const files = match[2].split("\n");
  const { read, edited } = mergeFileOps({
    read: new Set(match[1] === "read" ? files : []),
    written: new Set<string>(),
    edited: new Set(match[1] === "modified" ? files : match[3]?.split("\n")),
  }, []);
  const prose = summary.slice(0, match.index).trimEnd();
  return [prose, fileSummary([...read].sort(), [...edited].sort())].filter(Boolean).join("\n\n");
}
