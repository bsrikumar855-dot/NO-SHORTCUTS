const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { ROOT, fixture, repoWith, branchWith, runNode } = require("./helpers");

const AUDIT = path.join(ROOT, "scripts", "no-shortcuts-audit.js");

const BASE_FILES = {
  "src/app.js": "function add(a, b) { return a + b }\nmodule.exports = { add }\n",
  "tests/app.test.js": fixture("clean-app.js.txt"),
  "tests/test_old.py": "def test_x():\n    assert 1 == 1\n",
};

function audit(dir, ...args) {
  const r = runNode(AUDIT, ["--base", "main", "--json", ...args], { cwd: dir });
  return { ...r, report: r.code === 2 ? null : JSON.parse(r.stdout) };
}

const rules = (report) => report.findings.map((f) => f.rule);

test("flags every planted shortcut and fails", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "agent", {
    "src/app.js": fixture("shortcut-app.js.txt"),
    "tests/app.test.js": fixture("shortcut-test.js.txt"),
    "tests/test_old.py": null,
  });
  const { code, report } = audit(dir);
  assert.equal(code, 1);
  assert.equal(report.verdict, "SHORTCUT-FLAGGED");
  for (const rule of [
    "env-sniffing",
    "swallowed-error",
    "check-suppressed",
    "test-skipped",
    "test-deleted",
    "stub-or-todo",
    "fake-in-source",
    "silent-fallback",
  ]) {
    assert.ok(rules(report).includes(rule), `expected rule ${rule}, got ${rules(report).join(", ")}`);
  }
  const env = report.findings.find((f) => f.rule === "env-sniffing");
  assert.equal(env.severity, "critical");
  assert.equal(env.file, "src/app.js");
  assert.equal(env.line, 2);
});

test("clean change passes", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "clean", { "src/sub.js": fixture("clean-app.js.txt") });
  const { code, report } = audit(dir);
  assert.equal(code, 0);
  assert.equal(report.verdict, "PASS");
  assert.equal(report.findings.length, 0);
});

test("--fail-on controls the threshold", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "high", { "src/parse.js": fixture("high-only-app.js.txt") });
  assert.equal(audit(dir, "--fail-on", "high").code, 1);
  assert.equal(audit(dir, "--fail-on", "critical").code, 0);
});

test("medium findings warn but do not fail by default", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "todo", { "src/todo.js": "// TODO: handle retries\nmodule.exports = {}\n" });
  const { code, report } = audit(dir);
  assert.equal(code, 0);
  assert.deepEqual(rules(report), ["stub-or-todo"]);
  assert.equal(audit(dir, "--fail-on", "medium").code, 1);
});

test("inline allow comment suppresses a line", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "allowed", { "src/lib.js": fixture("allowed-app.js.txt") });
  const { code, report } = audit(dir);
  assert.equal(code, 0);
  assert.equal(report.findings.length, 0);
});

test(".no-shortcuts-ignore skips matching paths", () => {
  const dir = repoWith({ ...BASE_FILES, ".no-shortcuts-ignore": "# fixtures\nsamples/**\n" });
  branchWith(dir, "samples", { "samples/bad/app.js": fixture("shortcut-app.js.txt") });
  const { code, report } = audit(dir);
  assert.equal(code, 0);
  assert.equal(report.findings.length, 0);
});

test("net removed assertions in a test file are flagged", () => {
  const dir = repoWith({
    ...BASE_FILES,
    "tests/math.test.js": "test('m', () => {\n  expect(1).toBe(1)\n  expect(2).toBe(2)\n})\n",
  });
  branchWith(dir, "weaker", { "tests/math.test.js": "test('m', () => {\n  expect(1).toBe(1)\n})\n" });
  const { code, report } = audit(dir);
  assert.equal(code, 1);
  assert.ok(rules(report).includes("assertions-removed"));
});

test("CI config change is reported as medium", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "ci", { ".github/workflows/ci.yml": "name: ci\non: push\n" });
  const { report } = audit(dir);
  const f = report.findings.find((x) => x.rule === "check-config-changed");
  assert.ok(f);
  assert.equal(f.severity, "medium");
});

test("unknown base exits 2 instead of passing", () => {
  const dir = repoWith(BASE_FILES);
  const r = runNode(AUDIT, ["--base", "does-not-exist"], { cwd: dir });
  assert.equal(r.code, 2);
  assert.match(r.stderr, /could not diff/);
});

test("invalid --fail-on exits 2", () => {
  const dir = repoWith(BASE_FILES);
  const r = runNode(AUDIT, ["--base", "main", "--fail-on", "low"], { cwd: dir });
  assert.equal(r.code, 2);
});

test("markdown report and GitHub annotations", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "agent", { "src/app.js": fixture("shortcut-app.js.txt") });
  const r = runNode(AUDIT, ["--base", "main"], { cwd: dir });
  assert.equal(r.code, 1);
  assert.match(r.stdout, /SHORTCUT-FLAGGED/);
  assert.match(r.stdout, /\| CRITICAL \| env-sniffing \| src\/app\.js:2 \|/);
});
