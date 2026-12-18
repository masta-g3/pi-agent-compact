import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import extension, { agentCompaction, callsCompactAlone, softLimit, SUMMARY_FORMAT } from "../src/index.ts";

const prepared = { preparation: { firstKeptEntryId: "x", settings: { keepRecentTokens: 20000 }, tokensBefore: 1, fileOps: { read: new Set(), written: new Set(), edited: new Set() } }, branchEntries: [] };
const call = (name: string, args: object = {}) => ({ type: "toolCall", id: name, name, arguments: args });
const assistant = (...content: object[]) => ({ role: "assistant", content });

function harness(tokens: () => number | null, mode = "tui", sessionManager: object = { getSessionFile: () => undefined }) {
  const handlers = new Map<string, Function>();
  const tools = new Map<string, any>();
  const sent: unknown[] = [];
  const compactions: any[] = [];
  const pi = {
    on: (name: string, handler: Function) => handlers.set(name, handler),
    registerTool: (tool: any) => tools.set(tool.name, tool),
    sendMessage: (message: unknown) => sent.push(message),
  };
  extension(pi as never);
  const ctx = {
    sessionManager,
    cwd: "/tmp",
    model: { provider: "test", id: "model" },
    isProjectTrusted: () => false,
    mode,
    hasUI: false,
    getContextUsage: () => ({ tokens: tokens(), contextWindow: 1_000_000, percent: null }),
    compact: (options: any) => compactions.push(options),
  };
  const emit = (name: string, event: object = {}) => handlers.get(name)!({ entries: [], ...event }, ctx);
  return { tools, sent, compactions, emit };
}

test("soft limit is three quarters of Pi's auto-compaction point", () => {
  assert.equal(softLimit(1_000_000, 600_000), 300_000);
  assert.equal(softLimit(200_000, 16_384), 137_712);
});

test("accepts only a message whose sole tool call is compact", () => {
  assert.equal(callsCompactAlone(assistant({ type: "text", text: "done" }, call("compact"))), true);
  assert.equal(callsCompactAlone(assistant(call("compact"), call("read"))), false);
  assert.equal(callsCompactAlone(assistant(call("read"))), false);
});

test("summary format keeps every section of Pi's compaction prompt", () => {
  const entry = fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"));
  const source = readFileSync(entry.replace(/index\.js$/, "core/compaction/compaction.js"), "utf8");
  const prompt = source.slice(source.indexOf("const SUMMARIZATION_PROMPT"), source.indexOf("const UPDATE_SUMMARIZATION_INSTRUCTIONS"));
  const headings = (text: string) => text.match(/^#{2,3} .+$/gm) ?? [];
  assert.deepEqual(headings(SUMMARY_FORMAT), headings(prompt));
});

test("native compaction cleans file lists without taking over Pi's summary", () => {
  const { emit } = harness(() => 1000);
  const fileOps = {
    read: new Set(["/a.ts", "/pi-tmux-subagents/jobs/x/turns/output.md"]),
    written: new Set(["/b.ts", "agent-work/ticket/jobs/x/result.md"]),
    edited: new Set(["/dir/../b.ts"]),
  };
  const event = {
    preparation: { fileOps },
    branchEntries: [
      { type: "compaction", fromHook: true, details: { readFiles: ["/old.ts", "/dir/../b.ts"] } },
      { type: "compaction", details: { modifiedFiles: ["/a.ts", "/pi-tmux-subagents/jobs/y/result.md"] } },
    ],
  };
  assert.equal(emit("session_before_compact", event), undefined);
  assert.deepEqual(event.preparation.fileOps, { read: new Set(["/old.ts"]), written: new Set(["/b.ts"]), edited: new Set(["/a.ts"]) });
});

test("agent compaction keeps recent tool pairs within Pi's prepared range and respects smaller budgets", () => {
  const result = (id: string, size: number) => ({ type: "message", id, message: {
    role: "toolResult", toolCallId: "read", toolName: "read", content: [{ type: "text", text: "x".repeat(size) }],
  } });
  const branchEntries = [
    { type: "message", id: "old", message: assistant(call("read")) }, result("large", 42000),
    { type: "message", id: "recent", message: assistant(call("read")) }, result("small", 9000),
    { type: "message", id: "request", message: { role: "user", content: "checkpoint" } },
    { type: "message", id: "checkpoint", message: assistant(call("compact")) },
  ];
  const cut = (firstKeptEntryId: string, keepRecentTokens: number) => agentCompaction({
    branchEntries, preparation: { ...prepared.preparation, firstKeptEntryId, settings: { keepRecentTokens } },
  } as any, "Goal").firstKeptEntryId;
  assert.equal(cut("old", 20000), "recent");
  assert.equal(cut("recent", 1000), "request");
  assert.equal(cut("request", 20000), "request");
  assert.equal(cut("recent", 0), null);
  assert.equal(cut("missing", 20000), null);
});

test("agent compaction lists files from history, retained messages, and earlier compaction", () => {
  const event = {
    preparation: {
      firstKeptEntryId: "tail",
      settings: { keepRecentTokens: 20000 },
      tokensBefore: 310_000,
      fileOps: { read: new Set(["/a.ts", "/b.ts"]), written: new Set<string>(), edited: new Set(["/b.ts"]) },
    },
    branchEntries: [
      { type: "compaction", id: "old", details: { readFiles: ["/old.ts"], modifiedFiles: ["/older.ts"] } },
      { type: "compaction", id: "recent", details: { readFiles: ["/pi-tmux-subagents/jobs/x/result.md", "/dir/../d.ts"] } },
      { type: "message", id: "tail", message: assistant(call("read", { path: "/c.ts" }), call("write", { path: "/d.ts" }),
        call("edit", { path: "agent-work/ticket/jobs/x/turns/1.md" }), call("read", { path: "/pi-tmux-subagents/jobs/y/result.md" })) },
    ],
  } as any;
  const result = agentCompaction(event, "## Goal\nShip it\n\n<read-files>\n/stale.ts\n</read-files>\n");
  assert.equal(result.firstKeptEntryId, "tail");
  assert.equal(result.tokensBefore, 310_000);
  assert.deepEqual(result.details, { readFiles: ["/a.ts", "/c.ts", "/old.ts"], modifiedFiles: ["/b.ts", "/d.ts", "/older.ts"] });
  assert.match(result.summary, /^## Goal\nShip it\n\n<files-summary>/);
  assert.match(result.summary, /Read: 3 files/);
  assert.match(result.summary, /Modified: 3 files/);
  assert.match(result.summary, /\/older\.ts/);
  assert.doesNotMatch(result.summary, /stale|pi-tmux-subagents|<read-files>/);
});

test("bounds repeated agent appendices without losing the full file history", () => {
  const paths = Array.from({ length: 800 }, (_, i) => `src/${Math.floor(i / 8)}-${'x'.repeat(80)}/${i}.ts`);
  const event = { ...prepared, preparation: { ...prepared.preparation,
    fileOps: { ...prepared.preparation.fileOps, edited: new Set(paths) } } } as any;
  const first = agentCompaction(event, 'Goal');
  const next = agentCompaction({ ...prepared, branchEntries: [{ type: 'compaction', details: first.details }] } as any, first.summary);
  assert.equal(next.summary, first.summary);
  assert.equal(next.details.modifiedFiles.length, 800);
  assert.ok(next.summary.length <= 4000 + 'Goal\n\n'.length);
  assert.match(next.summary, /Modified: 800 files/);
  assert.match(next.summary, /— 8 files/);
  assert.equal(next.summary.match(/\.ts`/g)?.length, 6);
});

test('shortens only native or old compaction appendices in model context', () => {
  const { emit } = harness(() => 0);
  const raw = 'Goal\n\n<read-files>\n/a.ts\n/pi-tmux-subagents/jobs/1/result.md\n</read-files>\n\n<modified-files>\n/b.ts\n</modified-files>';
  const original = { role: 'compactionSummary', summary: raw };
  const user = { role: 'user', content: raw };
  const { messages } = emit('context', { messages: [original, user] });
  assert.match(messages[0].summary, /^Goal\n\n<files-summary>/);
  assert.match(messages[0].summary, /b\.ts/);
  assert.doesNotMatch(messages[0].summary, /jobs|<modified-files>/);
  assert.equal(messages[1], user);
  assert.equal(original.summary, raw);
  assert.equal(emit('context', { messages }), undefined);
  assert.equal(emit('context', { messages: [{ ...original, summary: raw + '\nOther narrative' }] }), undefined);
});

test("model context locates successive checkpoints without pointing into sibling branches", () => {
  const msg = (id: string) => ({ type: "message", id });
  const checkpoint = (id: string, firstKeptEntryId: string) => ({ type: "compaction", id, firstKeptEntryId });
  const entries = [msg("a"), msg("b"), msg("c"), checkpoint("one", "c"), msg("side"), msg("d"),
    checkpoint("two", "two"), msg("e"), msg("f"), checkpoint("three", "f"), msg("later")];
  const { emit } = harness(() => 0, "tui", {
    getSessionFile: () => "/logs/session.jsonl", getEntries: () => entries,
    getBranch: () => entries.filter(entry => entry.id !== "side"),
  });
  const original = { role: "compactionSummary", summary: "Goal\n\n<read-files>\n/a.ts\n</read-files>" };
  const { messages } = emit("context", { messages: [original] });
  const text = messages[0].summary;
  assert.match(text, /<files-summary>/);
  assert.match(text, /\/logs\/session.jsonl/);
  assert.match(text, /1: a\.\.b .*lines 2-3/);
  assert.match(text, /2: c\.\.d .*lines 4,7/);
  assert.match(text, /3: e .*lines 9\)/);
  assert.doesNotMatch(text, /side|later|lines 4-7/);
  assert.equal(emit("context", { messages }), undefined);
  assert.doesNotMatch(original.summary, /session.jsonl/);
  assert.equal(agentCompaction(prepared as any, text).summary, "Goal");
});

test("long histories keep older sources reachable in one range and omit pointers without a file", () => {
  const session = SessionManager.inMemory();
  const ids = Array.from({ length: 12 }, () => {
    const id = session.appendMessage({ role: "user", content: "question", timestamp: Date.now() });
    session.appendCompaction("Goal", null, 100);
    return id;
  });
  const { emit } = harness(() => 0, "tui", session);
  const event = { messages: [{ role: "compactionSummary", summary: "Goal" }] };
  assert.equal(emit("context", event), undefined);
  session.getSessionFile = () => "/logs/session.jsonl";
  const text = emit("context", event).messages[0].summary;
  assert.ok(text.includes(`1-4: ${ids[0]}..${ids[3]}`));
  assert.ok(text.includes(`5: ${ids[4]}`));
  assert.ok(text.includes(`12: ${ids[11]}`));
});

test("notices once past the soft limit, compacts with the agent summary, then resumes", async () => {
  let tokens: number | null = 200_000;
  const { tools, sent, compactions, emit } = harness(() => tokens);
  // Default reserve 16384 on a 1M window puts the soft limit near 738K.
  assert.equal(emit("turn_end", { message: assistant() }), undefined);
  tokens = 750_000;
  const notice = emit("turn_end", { message: assistant() });
  assert.equal(notice.entries[0].customType, "agent-compact-notice");
  assert.equal(emit("turn_end", { message: assistant() }), undefined);

  await tools.get("compact").execute("id", { summary: "## Goal\nShip it" });
  emit("turn_end", { message: assistant(call("compact")) });
  emit("agent_settled", { aborted: false });
  assert.equal(compactions.length, 1);

  assert.equal(emit("session_before_compact", prepared).compaction.summary, "## Goal\nShip it");
  assert.equal(emit("session_before_compact", prepared), undefined); // later compactions use Pi's summary
  emit("session_compact", { willRetry: false });
  compactions[0].onComplete();
  assert.equal((sent[0] as any).customType, "agent-compact-resume");
});

test("Pi's threshold compaction at the end of the run uses the queued summary, then resumes once", async () => {
  const { tools, sent, compactions, emit } = harness(() => 1000);
  await tools.get("compact").execute("id", { summary: "## Goal\nShip it" });
  emit("turn_end", { message: assistant(call("compact")) });
  assert.equal(emit("session_before_compact", prepared).compaction.summary, "## Goal\nShip it");
  emit("session_compact", { willRetry: false });
  emit("agent_settled", { aborted: false });
  emit("agent_settled", { aborted: false });
  assert.equal(compactions.length, 0);
  assert.equal(sent.length, 1);
});

test("ignores a compact call made alongside other tools or an aborted run", async () => {
  const { tools, compactions, emit } = harness(() => 1000);
  await tools.get("compact").execute("id", { summary: "s" });
  emit("turn_end", { message: assistant(call("compact"), call("read")) });
  emit("agent_settled", { aborted: false });
  await tools.get("compact").execute("id", { summary: "s" });
  emit("turn_end", { message: assistant(call("compact")) });
  emit("agent_settled", { aborted: true });
  assert.equal(compactions.length, 0);
});

test("a failed compaction tells the agent to continue", async () => {
  const { tools, sent, compactions, emit } = harness(() => 1000);
  await tools.get("compact").execute("id", { summary: "s" });
  emit("turn_end", { message: assistant(call("compact")) });
  emit("agent_settled", { aborted: false });
  compactions[0].onError(new Error("Nothing to compact"));
  assert.match((sent[0] as any).content, /Compaction failed: Nothing to compact/);
});

// In `pi -p` a self-compaction is cancelled and the run exits with nothing done; Pi's own threshold compaction still works there.
test("print mode leaves compaction to Pi: no notice, and a compact call only says to continue", async () => {
  const { tools, sent, compactions, emit } = harness(() => 750_000, "print");
  assert.equal(emit("turn_end", { message: assistant() }), undefined);
  const result = await tools.get("compact").execute("id", { summary: "s" }, undefined, undefined, { mode: "print" });
  assert.equal(result.terminate, undefined);
  assert.match(result.content[0].text, /continue/i);
  emit("turn_end", { message: assistant(call("compact")) });
  emit("agent_settled", { aborted: false });
  assert.equal(emit("session_before_compact", prepared), undefined);
  assert.equal(compactions.length, 0);
  assert.equal(sent.length, 0);
});
