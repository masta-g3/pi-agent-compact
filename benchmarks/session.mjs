// Shared Pi RPC setup. Only load the provider (if needed) and the extension under test.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as sleep } from "node:timers/promises";

export const model = process.env.BENCH_MODEL || "claude-code/claude-opus-5-5";

export async function start(mode, dir, { readOnly = false, quietMs = 600 } = {}) {
  assert.ok(["base", "plugin", "summary"].includes(mode), "Use base, plugin or summary");
  const cwd = join(dir, "repo");
  mkdirSync(dir);
  mkdirSync(cwd);
  mkdirSync(join(cwd, ".pi"));
  writeFileSync(
    join(cwd, ".pi/settings.json"),
    JSON.stringify({
      compaction: {
        enabled: true,
        modelOverrides: {
          [model]: { reserveTokens: 910000, keepRecentTokens: mode === "summary" ? 0 : 20000 },
        },
      },
      retry: { enabled: false },
    }),
  );
  const args = [
    "--offline",
    "--mode",
    "rpc",
    "--approve",
    "--no-extensions",
    "--no-skills",
    "--no-context-files",
    "--no-prompt-templates",
  ];
  if (process.env.BENCH_PROVIDER) args.push("-e", resolve(process.env.BENCH_PROVIDER));
  if (mode !== "base") args.push("-e", resolve(import.meta.dirname, "../src/index.ts"));
  if (readOnly) args.push("--tools", mode === "base" ? "read" : "read,compact");
  args.push("--model", model, "--thinking", "medium", "--session-dir", join(dir, "sessions"));
  const pi = spawn("pi", args, { cwd, stdio: ["pipe", "pipe", "inherit"] });
  const log = (...a) => console.log(new Date().toISOString(), mode, ...a);
  const pending = new Map();
  const deadline = Date.now() + 1800000;
  let seq = 0,
    busy = false,
    settled = 0,
    error,
    last = Date.now();
  function fail(reason) {
    error ??= reason;
    for (const reply of pending.values()) reply({ error: error.message });
  }
  pi.on("error", fail);
  pi.on("exit", (code) => fail(Error(`Pi exited ${code}`)));
  createInterface({ input: pi.stdout }).on("line", (line) => {
    if (!line.startsWith("{")) return;
    const e = JSON.parse(line);
    if (e.type === "response") return pending.get(e.id)?.(e);
    last = Date.now();
    if (e.type === "agent_start") busy = true;
    if (e.type === "agent_settled") {
      busy = false;
      settled++;
    }
    if (e.type === "tool_execution_start") log(e.toolName, e.args?.path ?? "");
    if (
      e.type === "extension_error" ||
      e.type === "auto_retry_start" ||
      e.errorMessage ||
      e.message?.stopReason === "error"
    )
      fail(Error(e.errorMessage ?? e.message?.errorMessage ?? JSON.stringify(e).slice(0, 300)));
  });
  async function rpc(type, data = {}) {
    if (error) throw error;
    const id = `r${++seq}`;
    const res = await new Promise((ok) => {
      const timer = setTimeout(() => fail(Error(type + " timeout")), type === "compact" ? 240000 : 30000);
      pending.set(id, (e) => {
        clearTimeout(timer);
        pending.delete(id);
        ok(e);
      });
      pi.stdin.write(JSON.stringify({ id, type, ...data }) + "\n");
    });
    if (!res.success) throw Error(res.error);
    return res.data;
  }
  async function prompt(message, turns = 1) {
    const target = settled + turns;
    await rpc("prompt", { message });
    while (true) {
      await sleep(300);
      if (error) throw error;
      if (Date.now() > deadline) throw Error("30 min limit");
      if (busy || settled < target || Date.now() - last < quietMs) continue;
      const s = await rpc("get_state");
      if (!s.isStreaming && !s.isCompacting && !busy) return;
    }
  }
  async function checkpoint(number) {
    if (mode === "base") await rpc("compact");
    else
      await prompt(
        "Checkpoint now: call compact alone. When resumed, reply only READY and wait for the next phase.",
        2,
      );
    const { entries } = await rpc("get_entries");
    const cuts = entries.filter((e) => e.type === "compaction");
    assert.equal(cuts.length, number);
    const cut = cuts.at(-1);
    assert.equal(Boolean(cut.fromHook), mode !== "base");
    assert.equal(Boolean(cut.firstKeptEntryId), mode !== "summary");
    return cut;
  }
  function close() {
    pi.stdin.end();
    pi.kill();
  }
  try {
    const state = await rpc("get_state");
    assert.equal(`${state.model.provider}/${state.model.id}`, model);
    assert.equal(state.model.contextWindow, 1_000_000, "The 90K backstop assumes a 1M model");
    return { cwd, log, rpc, prompt, checkpoint, close };
  } catch (e) {
    close();
    throw e;
  }
}
