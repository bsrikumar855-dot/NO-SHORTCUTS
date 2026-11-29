const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { ROOT, fixture, repoWith, runNode } = require("./helpers");

const GUARD = path.join(ROOT, "hooks", "no-shortcuts-guard.js");
const CASES = [...JSON.parse(fixture("hook-cases.json")), ...JSON.parse(fixture("interp-cases.json"))];

const dir = repoWith({
  "tests/test_a.py": "def test_a():\n    assert True\n",
  "src/app.py": "x = 1\n",
});

function decide(tool, input) {
  const payload = {
    tool_name: tool,
    cwd: dir,
    tool_input: input.file_path ? { file_path: path.join(dir, input.file_path) } : input,
  };
  const r = runNode(GUARD, [], { cwd: dir, input: JSON.stringify(payload) });
  assert.equal(r.code, 0, `hook must always exit 0, got ${r.code}: ${r.stderr}`);
  if (!r.stdout.trim()) return "allow";
  return JSON.parse(r.stdout).hookSpecificOutput.permissionDecision;
}

for (const c of CASES) {
  test(`hook: ${c.name} -> ${c.expect}`, () => {
    assert.equal(decide(c.tool, c.input), c.expect);
  });
}

test("hook output has the PreToolUse shape", () => {
  const denyCase = CASES.find((c) => c.expect === "deny");
  const payload = { tool_name: denyCase.tool, cwd: dir, tool_input: denyCase.input };
  const r = runNode(GUARD, [], { cwd: dir, input: JSON.stringify(payload) });
  const out = JSON.parse(r.stdout);
  assert.equal(out.hookSpecificOutput.hookEventName, "PreToolUse");
  assert.equal(typeof out.hookSpecificOutput.permissionDecisionReason, "string");
});

test("hook fails open on unparseable input", () => {
  const r = runNode(GUARD, [], { cwd: dir, input: "not json" });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});
