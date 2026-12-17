import test from "node:test";
import assert from "node:assert/strict";
import { isSubagentJobPath } from "../src/job-paths.ts";

test("recognizes default, custom, agent-work, and Windows job paths", () => {
  assert.equal(isSubagentJobPath("/tmp/pi-state/jobs/id/result.md", "/tmp/pi-state"), true);
  assert.equal(isSubagentJobPath("jobs/id/result.md", "."), true);
  assert.equal(isSubagentJobPath(`${process.cwd()}/jobs/id/result.md`, "."), true);
  assert.equal(isSubagentJobPath("/jobs/id/result.md", "."), false);
  assert.equal(isSubagentJobPath("/jobs/id/result.md", "/"), true);
  assert.equal(isSubagentJobPath("C:\\jobs\\id\\result.md", "C:\\"), true);
  assert.equal(isSubagentJobPath("/custom/pi-tmux-subagents/jobs/id/turns/001-result.md"), true);
  assert.equal(isSubagentJobPath("/custom/.pi-tmux-subagents/jobs/id/turns/001-result.md"), true);
  assert.equal(isSubagentJobPath("agent-work/ticket/jobs/id/result.md"), true);
  assert.equal(isSubagentJobPath("C:\\tmp\\pi-tmux-subagents\\jobs\\id\\result.md"), true);
  assert.equal(isSubagentJobPath("project/pi-tmux-subagents/unrelated/jobs/id/result.md"), false);
  assert.equal(isSubagentJobPath(".agent-work/jobs/id/result.md"), false);
  assert.equal(isSubagentJobPath("pi-tmux-subagents/jobs/id/result.md/extra"), false);
  assert.equal(isSubagentJobPath("agent-work/notes/jobs-notes.md"), false);
  assert.equal(isSubagentJobPath("agent-work/notes/result.md"), false);
});
