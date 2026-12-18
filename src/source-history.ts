import type { ExtensionContext } from "@earendil-works/pi-coding-agent";

type Session = ExtensionContext["sessionManager"];

// The header occupies line 1. Imported or repaired JSONL can have gaps, so IDs take precedence.
function lineHints(lines: number[]): string {
  const ranges: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i];
    while (lines[i + 1] === lines[i] + 1) i++;
    ranges.push(start === lines[i] ? String(start) : `${start}-${lines[i]}`);
    if (ranges.length > 6) return "";
  }
  return ` (approx. lines ${ranges.join(",")})`;
}

export function sourceHistory(session: Session): string {
  const path = session.getSessionFile();
  if (!path) return "";
  const branch = session.getBranch();
  const positions = new Map(branch.map((entry, index) => [entry.id, index]));
  const lines = new Map(session.getEntries().map((entry, index) => [entry.id, index + 2]));
  const spans: string[][] = [];
  let start = 0;
  for (const [index, entry] of branch.entries()) {
    if (entry.type !== "compaction") continue;
    // Retain-none checkpoints use their own ID. The old retained tail belongs to the next span.
    const end = positions.get(entry.firstKeptEntryId);
    if (end === undefined || end < start || end > index) return "";
    const ids = branch.slice(start, end).filter(item => item.type !== "compaction").map(item => item.id);
    start = end === index ? index + 1 : end;
    if (ids.length) spans.push(ids);
  }
  if (!spans.length) return "";
  const older = Math.max(0, spans.length - 8);
  const ranges = spans.slice(older).map((ids, index) => {
    const range = ids.length === 1 ? ids[0] : `${ids[0]}..${ids.at(-1)}`;
    return `${older + index + 1}: ${range}${lineHints(ids.map(id => lines.get(id)!))}`;
  });
  if (older) ranges.unshift(`${older === 1 ? "1" : `1-${older}`}: ${spans[0][0]}..${spans[older - 1].at(-1)}`);
  return [
    "<source-history>", `Session JSONL: ${JSON.stringify(path)}`,
    "Only if details are missing, search selectively. Summarized branch ranges by entry ID (follow parentId backwards):",
    ...ranges, "</source-history>",
  ].join("\n");
}
