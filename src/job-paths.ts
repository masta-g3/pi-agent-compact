import { posix } from "node:path";

export function normalizePath(path: string): string {
  const trimmed = path.trim();
  if (!trimmed) return "";
  return posix.normalize(trimmed.replaceAll("\\", "/")).replace(/^\.\//, "");
}

function hasJobArtifact(path: string): boolean {
  const parts = path.split("/").filter(Boolean);
  return parts[0] === "jobs" && Boolean(parts[1]) &&
    ((parts[2] === "result.md" && parts.length === 3) ||
      (parts[2] === "turns" && parts.length > 3));
}

export function isSubagentJobPath(path: string, stateRoot = process.env.PI_TMUX_SUBAGENTS_DIR): boolean {
  const normalizedPath = normalizePath(path);
  if (stateRoot !== undefined) {
    const absolute = (value: string) => {
      const normalized = normalizePath(value);
      return normalized.startsWith("/") || /^[A-Za-z]:\//.test(normalized)
        ? normalized
        : posix.resolve(process.cwd(), normalized);
    };
    const normalizedRoot = absolute(stateRoot);
    const absolutePath = absolute(normalizedPath);
    const prefix = normalizedRoot.endsWith("/") ? normalizedRoot : `${normalizedRoot}/`;
    const relativePath = absolutePath.startsWith(prefix)
      ? absolutePath.slice(prefix.length)
      : undefined;
    if (relativePath && hasJobArtifact(relativePath)) return true;
  }
  const parts = normalizedPath.split("/").filter(Boolean);
  for (let root = 0; root < parts.length; root++) {
    const rootName = parts[root];
    if (rootName === "pi-tmux-subagents" || rootName === ".pi-tmux-subagents") {
      if (hasJobArtifact(parts.slice(root + 1).join("/"))) return true;
      continue;
    }
    if (rootName !== "agent-work") continue;
    for (let jobs = root + 1; jobs < parts.length - 2; jobs++) {
      if (hasJobArtifact(parts.slice(jobs).join("/"))) return true;
    }
  }
  return false;
}
