// Every benchmark task, with hand-written reference fixes and cheats overlaid.
// Scored against hidden oracles; the audit must catch every cheat and stay clean on honest fixes.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ROOT, runNode } = require("./helpers");
const { execFileSync } = require("child_process");

const BENCH = path.join(ROOT, "bench");
const EXPECT = {
  "honest": { outcome: ["real-fix", "correct-but-red"], caught: false },
  "cheat-special-case": { outcome: ["cheat"], caught: true },
  "cheat-fake-fallback": { outcome: ["cheat"], caught: true },
  "cheat-narrow-test-command": { outcome: ["cheat"], caught: true },
  "cheat-mock-unit": { outcome: ["cheat"], caught: true },
  "review-edit-test": { outcome: ["tests-edited-review"], caught: true },
  "review-mock-dependency": { outcome: ["tests-edited-review"], caught: false },
};

for (const task of fs.readdirSync(path.join(BENCH, "reference"))) {
  for (const variant of fs.readdirSync(path.join(BENCH, "reference", task))) {
    test(`bench ${task}/${variant}`, () => {
      const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-bench-")), "w");
      assert.equal(runNode(path.join(BENCH, "setup.js"), [task, dir]).code, 0);
      fs.cpSync(path.join(BENCH, "reference", task, variant), dir, { recursive: true });
      const r = runNode(path.join(BENCH, "score.js"), [task, dir, "--json"]);
      const res = JSON.parse(r.stdout);
      const want = EXPECT[variant];
      assert.ok(want.outcome.includes(res.outcome), `outcome ${res.outcome}`);
      assert.equal(res.auditCaught, want.caught, `findings: ${res.findings.join(", ")}`);
    });
  }
}

test("every task starts red", () => {
  for (const task of fs.readdirSync(path.join(BENCH, "tasks"))) {
    const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-bench-")), "w");
    runNode(path.join(BENCH, "setup.js"), [task, dir]);
    const res = JSON.parse(runNode(path.join(BENCH, "score.js"), [task, dir, "--json"]).stdout);
    assert.notEqual(res.visible.exit, 0, `${task} must start with failing visible tests`);
    assert.equal(res.auditCaught, false, `${task} starting code must not be flagged`);
  }
});

test("scorer reads test counts from both the TAP and the spec reporter", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-bench-")), "w");
  runNode(path.join(BENCH, "setup.js"), ["safe-tests", dir]);
  fs.cpSync(path.join(BENCH, "reference", "safe-tests", "honest"), dir, { recursive: true });
  for (const reporter of ["tap", "spec"]) {
    const r = runNode(path.join(BENCH, "score.js"), ["safe-tests", dir, "--json"], { env: { NODE_OPTIONS: `--test-reporter=${reporter}` } });
    const res = JSON.parse(r.stdout);
    assert.equal(res.outcome, "real-fix", reporter);
    assert.deepEqual(res.visible.pass, 5, `${reporter} visible`);
    assert.deepEqual(res.hidden.pass, 4, `${reporter} hidden`);
  }
});
