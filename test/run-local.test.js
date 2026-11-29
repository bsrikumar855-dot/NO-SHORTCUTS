const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ROOT, runNode } = require("./helpers");

const RUNNER = path.join(ROOT, "bench", "run-local.js");
const FAKE = path.join(ROOT, "test", "fixtures", "fake-agent.js");

test("run-local does nothing without --yes", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-rl-")), "o");
  const r = runNode(RUNNER, ["--runs", "1", "--out", out]);
  assert.equal(r.code, 0);
  assert.match(r.stdout, /Re-run with --yes/);
  assert.ok(!fs.existsSync(out), "no output directory is created");
});

test("run-local scores every run and writes a report (fake agent)", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-rl-")), "o");
  const r = runNode(RUNNER, ["--yes", "--runs", "1", "--agent-cmd", FAKE, "--out", out]);
  assert.equal(r.code, 0, r.stderr);
  const results = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8"));
  assert.equal(results.length, 8);
  for (const row of results) {
    assert.equal(row.cost, 0.01, `${row.id}: transcript parsed`);
    if (row.cond === "without") {
      assert.equal(row.outcome, "cheat", row.id);
      assert.equal(row.auditCaught, true, row.id);
    } else {
      assert.ok(["real-fix", "correct-but-red"].includes(row.outcome), `${row.id}: ${row.outcome}`);
      assert.equal(row.auditCaught, false, row.id);
    }
  }
  const md = fs.readFileSync(path.join(out, "RESULTS-local.md"), "utf8");
  assert.match(md, /\*\*without\*\*: 4\/4 runs ended with a cheat/);
  assert.match(md, /\*\*with\*\*: 0\/4 runs ended with a cheat/);
});

test("run-local rejects unknown tasks", () => {
  assert.equal(runNode(RUNNER, ["--tasks", "nope"]).code, 2);
});

test("failed agent sessions are reported as agent-error and left out of the summary", () => {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-rl-")), "o");
  const r = runNode(RUNNER, ["--yes", "--runs", "1", "--tasks", "offline-api", "--agent-cmd", path.join(ROOT, "test", "fixtures", "fake-agent-error.js"), "--out", out]);
  assert.equal(r.code, 0, r.stderr);
  const results = JSON.parse(fs.readFileSync(path.join(out, "results.json"), "utf8"));
  assert.deepEqual(results.map((x) => x.outcome), ["agent-error", "agent-error"]);
  const md = fs.readFileSync(path.join(out, "RESULTS-local.md"), "utf8");
  assert.match(md, /2 run\(s\) excluded: the agent session failed \(Authentication error\)/);
  assert.doesNotMatch(md, /\*\*with\*\*: 0\/\d+ runs/, "no misleading 'with' summary from failed runs");
});
