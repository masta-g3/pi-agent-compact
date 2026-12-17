import type { FileOperations, SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import { isSubagentJobPath, normalizePath } from "./job-paths.ts";

type CompactionDetails = {
  readFiles?: unknown;
  modifiedFiles?: unknown;
};

export function mergeFileOps(fileOps: FileOperations, branchEntries: SessionBeforeCompactEvent["branchEntries"]): FileOperations {
  const read = new Map<string, string>();
  const written = new Map<string, string>();
  const edited = new Map<string, string>();
  const add = (target: Map<string, string>, path: unknown) => {
    if (typeof path !== "string" || isSubagentJobPath(path)) return;
    const key = normalizePath(path);
    if (!key || target.has(key) || (target === edited && written.has(key))) return;
    target.set(key, path);
  };
  for (const path of fileOps.read) add(read, path);
  for (const path of fileOps.written) add(written, path);
  for (const path of fileOps.edited) add(edited, path);
  // Pi skips details of extension-made compactions, so carry every earlier list here.
  for (const entry of branchEntries) {
    if (entry.type !== "compaction" || !entry.details || typeof entry.details !== "object") continue;
    const details = entry.details as CompactionDetails;
    if (Array.isArray(details.readFiles)) for (const path of details.readFiles) add(read, path);
    if (Array.isArray(details.modifiedFiles)) for (const path of details.modifiedFiles) add(edited, path);
  }
  for (const key of [...written.keys(), ...edited.keys()]) read.delete(key);
  return {
    read: new Set(read.values()),
    written: new Set(written.values()),
    edited: new Set(edited.values()),
  };
}
