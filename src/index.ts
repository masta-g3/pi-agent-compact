import { getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext, SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

/** Fraction of Pi's auto-compaction point where the agent is asked to compact itself. */
export const SOFT_RATIO = 0.75;

// Same sections as Pi's compaction prompt, so Pi's own update prompt can merge into it later.
export const SUMMARY_FORMAT = `Write the summary for yourself: older context is replaced by it, and no recent messages are kept.
Use this EXACT format:

## Goal
## Constraints & Preferences
## Progress
### Done
### In Progress
### Blocked
## Key Decisions
## Next Steps
## Critical Context

Rules:
- If an earlier compaction summary is in context, keep its items and merge new progress into it.
- Quote the user's latest instructions verbatim in Critical Context.
- Keep exact file paths, function names, commands, and error messages.
- Point to the active plan file instead of restating it.`;

type FileLists = { read: Set<string>; modified: Set<string> };

/** Pi's auto-compaction point: context window minus the resolved reserve for this model. */
export function softLimit(contextWindow: number, reserveTokens: number): number {
  return Math.floor(Math.max(0, contextWindow - reserveTokens) * SOFT_RATIO);
}

/** True when the assistant message calls only `compact`. */
export function callsCompactAlone(message: unknown): boolean {
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) return false;
  const calls = content.filter((block) => block?.type === "toolCall");
  return calls.length === 1 && calls[0].name === "compact";
}

function addToolCallPaths(message: unknown, files: FileLists): void {
  const { role, content } = message as { role?: string; content?: unknown };
  if (role !== "assistant" || !Array.isArray(content)) return;
  for (const block of content) {
    const path = block?.type === "toolCall" ? block.arguments?.path : undefined;
    if (typeof path !== "string") continue;
    if (block.name === "read") files.read.add(path);
    if (block.name === "write" || block.name === "edit") files.modified.add(path);
  }
}

/**
 * Builds the compaction from the agent's summary. Nothing is kept verbatim, so file lists
 * also cover the tail Pi would have kept, and the latest earlier compaction's lists are carried.
 */
export function agentCompaction(event: SessionBeforeCompactEvent, summary: string) {
  const { preparation, branchEntries } = event;
  const files: FileLists = {
    read: new Set(preparation.fileOps.read),
    modified: new Set([...preparation.fileOps.written, ...preparation.fileOps.edited]),
  };
  const kept = branchEntries.findIndex((entry) => entry.id === preparation.firstKeptEntryId);
  for (const entry of kept < 0 ? [] : branchEntries.slice(kept)) {
    if (entry.type === "message") addToolCallPaths(entry.message, files);
  }
  const previous = branchEntries.findLast((entry) => entry.type === "compaction");
  const details = previous?.type === "compaction" ? (previous.details as { readFiles?: unknown; modifiedFiles?: unknown } | undefined) : undefined;
  if (Array.isArray(details?.readFiles)) for (const path of details.readFiles) files.read.add(path);
  if (Array.isArray(details?.modifiedFiles)) for (const path of details.modifiedFiles) files.modified.add(path);

  const modifiedFiles = [...files.modified].sort();
  const readFiles = [...files.read].filter((path) => !files.modified.has(path)).sort();
  const sections = [
    readFiles.length ? `<read-files>\n${readFiles.join("\n")}\n</read-files>` : "",
    modifiedFiles.length ? `<modified-files>\n${modifiedFiles.join("\n")}\n</modified-files>` : "",
  ].filter(Boolean);
  return {
    // The agent may copy an earlier summary's file lists; this extension writes the current ones.
    summary: [summary.replace(/<(read|modified)-files>[\s\S]*?<\/\1-files>/g, "").trim(), ...sections].join("\n\n"),
    firstKeptEntryId: null as unknown as string, // null keeps no earlier entries
    tokensBefore: preparation.tokensBefore,
    details: { readFiles, modifiedFiles },
  };
}

export default function register(pi: ExtensionAPI): void {
  let settings: SettingsManager | undefined;
  let noticeSent = false;
  let pending: string | undefined; // summary from the latest solo `compact` call
  let resume = false; // the agent's summary was used and Pi will not continue on its own

  const limitFor = (ctx: ExtensionContext): number | undefined => {
    const usage = ctx.getContextUsage();
    if (!usage || usage.tokens === null || !ctx.model) return undefined;
    settings ??= SettingsManager.create(ctx.cwd, getAgentDir(), { projectTrusted: ctx.isProjectTrusted() });
    return softLimit(usage.contextWindow, settings.getCompactionSettings(ctx.model).reserveTokens);
  };

  const sendResume = (content = "Context compacted with your summary. Continue from its Next Steps.") => {
    resume = false;
    pi.sendMessage({ customType: "agent-compact-resume", content, display: true }, { triggerTurn: true });
  };

  pi.on("session_start", () => {
    settings = undefined;
    noticeSent = false;
    pending = undefined;
    resume = false;
  });

  pi.registerTool({
    name: "compact",
    label: "Compact",
    description: `Replace older conversation context with your own summary, then continue from it. Call compact as the only tool call in its message. The compaction runs when your turn ends, and you continue automatically.\n\n${SUMMARY_FORMAT}`,
    promptSnippet: "Compact your own context with a summary you write",
    promptGuidelines: [
      "Call compact when a context notice asks for it, at a clean stopping point: after a step is verified, never mid-edit. Update the active plan file first, if there is one.",
    ],
    parameters: Type.Object({
      summary: Type.String({ minLength: 1, description: "Context checkpoint in the format from the tool description." }),
    }),
    async execute(_id, params, _signal, _onUpdate, ctx) {
      // `pi -p` cancels an extension-started compaction and exits; Pi's own threshold compaction handles long print runs.
      if (ctx?.mode === "print") {
        return { content: [{ type: "text", text: "Not needed in print mode: Pi compacts automatically. Continue the task." }], details: undefined };
      }
      pending = params.summary;
      return {
        content: [{ type: "text", text: "Compaction queued. It runs when this turn ends, if compact was the only tool call." }],
        details: undefined,
        terminate: true,
      };
    },
  });

  pi.on("turn_end", (event, ctx) => {
    // A summary is only current when `compact` was the turn's sole call.
    if (pending !== undefined && !callsCompactAlone(event.message)) pending = undefined;
    if (ctx.mode === "print") return;
    const tokens = ctx.getContextUsage()?.tokens;
    const limit = limitFor(ctx);
    if (tokens == null || limit === undefined) return;
    if (tokens < limit) {
      noticeSent = false;
      return;
    }
    if (noticeSent || pending !== undefined) return;
    noticeSent = true;
    const content = `Context is at ${Math.round(tokens / 1000)}K tokens. Automatic compaction runs at about ${Math.round(limit / SOFT_RATIO / 1000)}K. Finish the current step, update the active plan file if there is one, then call compact with your summary.`;
    return { entries: [...event.entries, { type: "custom_message", customType: "agent-compact-notice", content, display: true }] };
  });

  pi.on("agent_settled", (event, ctx) => {
    if (event.aborted) {
      pending = undefined;
      resume = false;
      return;
    }
    // Pi's own threshold compaction may already have used the summary at the end of the run.
    if (resume) return sendResume();
    if (pending === undefined) return;
    ctx.compact({
      onComplete: () => sendResume(),
      onError: (error) => {
        pending = undefined;
        sendResume(`Compaction failed: ${error.message}. Context is unchanged; continue the task.`);
      },
    });
  });

  // Any compaction, including Pi's threshold one, uses a queued agent summary.
  pi.on("session_before_compact", (event) => {
    const summary = pending;
    if (summary === undefined) return undefined;
    pending = undefined;
    resume = true;
    return { compaction: agentCompaction(event, summary) };
  });

  pi.on("session_compact", (event) => {
    noticeSent = false;
    if (event.willRetry) resume = false; // overflow recovery already retries the turn
  });
}
