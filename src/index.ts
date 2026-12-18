import { findCutPoint, getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext, SessionBeforeCompactEvent } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { mergeFileOps } from "./file-ops.ts";
import { compactFileAppendix, fileSummary } from "./file-summary.ts";
import { sourceHistory } from "./source-history.ts";

const SOURCE_BLOCK = /(?:\n\n)?<source-history>\nSession JSONL:[\s\S]*?<\/source-history>/g;

/** Fraction of Pi's auto-compaction point where the agent is asked to compact itself. */
export const SOFT_RATIO = 0.75;

// Same sections as Pi's compaction prompt, so Pi's own update prompt can merge into it later.
export const SUMMARY_FORMAT = `Write the summary for yourself: it replaces older context. Only a short recent history may remain, so make the summary self-contained.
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

type FileLists = SessionBeforeCompactEvent["preparation"]["fileOps"];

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
    if (block.name === "write") files.written.add(path);
    if (block.name === "edit") files.edited.add(path);
  }
}

/** Keep a short history within Pi's prepared range, but record files from the entire range. */
export function agentCompaction(event: SessionBeforeCompactEvent, summary: string) {
  const { preparation, branchEntries } = event;
  const files: FileLists = {
    read: new Set(preparation.fileOps.read),
    written: new Set(preparation.fileOps.written),
    edited: new Set(preparation.fileOps.edited),
  };
  const kept = branchEntries.findIndex((entry) => entry.id === preparation.firstKeptEntryId);
  const budget = Math.min(8_000, preparation.settings.keepRecentTokens);
  const cut = kept >= 0 && budget > 0 ? findCutPoint(branchEntries, kept, branchEntries.length, budget) : undefined;
  for (const entry of kept < 0 ? [] : branchEntries.slice(kept)) {
    if (entry.type === "message") addToolCallPaths(entry.message, files);
  }
  const { read, written, edited } = mergeFileOps(files, branchEntries);
  const modifiedFiles = [...written, ...edited].sort();
  const readFiles = [...read].sort();
  // Replace copied appendices with one current report; retain the full lists in details.
  const prose = summary.replace(SOURCE_BLOCK, "").replace(/<(read-files|modified-files|files-summary)>[\s\S]*?<\/\1>/g, "").trim();
  return {
    summary: [prose, fileSummary(readFiles, modifiedFiles)].filter(Boolean).join("\n\n"),
    firstKeptEntryId: cut ? branchEntries[cut.firstKeptEntryIndex].id : null as unknown as string,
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

  // Native Pi appends paths after session_before_compact. Shorten them on the way to the model.
  pi.on("context", ({ messages }, ctx) => {
    const index = messages.findIndex(message => message.role === "compactionSummary");
    const message = messages[index];
    if (message?.role !== "compactionSummary") return;
    const prose = compactFileAppendix(message.summary.replace(SOURCE_BLOCK, ""));
    const summary = [prose, sourceHistory(ctx.sessionManager)].filter(Boolean).join("\n\n");
    if (summary !== message.summary) return { messages: messages.with(index, { ...message, summary }) };
  });

  // Any compaction, including Pi's threshold one, uses a queued agent summary.
  pi.on("session_before_compact", (event) => {
    const summary = pending;
    if (summary === undefined) {
      // Pi uses this same preparation for its native summary.
      event.preparation.fileOps = mergeFileOps(event.preparation.fileOps, event.branchEntries);
      return undefined;
    }
    pending = undefined;
    resume = true;
    return { compaction: agentCompaction(event, summary) };
  });

  pi.on("session_compact", (event) => {
    noticeSent = false;
    if (event.willRetry) resume = false; // overflow recovery already retries the turn
  });
}
