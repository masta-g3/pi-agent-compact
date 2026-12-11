import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import extension, { agentCompaction, callsCompactAlone, softLimit, SUMMARY_FORMAT } from "../src/index.ts";

const prepared = { preparation: { firstKeptEntryId: "x", tokensBefore: 1, fileOps: { read: new Set(), written: new Set(), edited: new Set() } }, branchEntries: [] };
const call = (name: string, args: object = {}) => ({ type: "toolCall", id: name, name, arguments: args });
const assistant = (...content: object[]) => ({ role: "assistant", content });

function harness(tokens: () => number | null, mode = "tui") {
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

test("agent compaction keeps nothing verbatim and lists files from history, tail, and earlier compaction", () => {
  const event = {
    preparation: {
      firstKeptEntryId: "tail",
      tokensBefore: 310_000,
      fileOps: { read: new Set(["/a.ts", "/b.ts"]), written: new Set<string>(), edited: new Set(["/b.ts"]) },
    },
    branchEntries: [
      { type: "compaction", id: "old", details: { readFiles: ["/old.ts"], modifiedFiles: ["/older.ts"] } },
      { type: "message", id: "tail", message: assistant(call("read", { path: "/c.ts" }), call("write", { path: "/d.ts" })) },
    ],
  } as any;
  const result = agentCompaction(event, "## Goal\nShip it\n\n<read-files>\n/stale.ts\n</read-files>\n");
  assert.equal(result.firstKeptEntryId, null);
  assert.equal(result.tokensBefore, 310_000);
  assert.deepEqual(result.details, { readFiles: ["/a.ts", "/c.ts", "/old.ts"], modifiedFiles: ["/b.ts", "/d.ts", "/older.ts"] });
  assert.equal(
    result.summary,
    "## Goal\nShip it\n\n<read-files>\n/a.ts\n/c.ts\n/old.ts\n</read-files>\n\n<modified-files>\n/b.ts\n/d.ts\n/older.ts\n</modified-files>",
  );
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
