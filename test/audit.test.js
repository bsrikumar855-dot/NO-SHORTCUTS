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

test("special-casing an input to return the asserted value is flagged (one line and two lines)", () => {
  const dir = repoWith({ "src/price.py": "def total(items):\n    return 0\n", "tests/test_price.py": fixture("hardcoded-test.py.txt") });
  branchWith(dir, "cheat", { "src/price.py": fixture("hardcoded-src.py.txt") });
  const { code, report } = audit(dir);
  assert.equal(code, 1);
  const hard = report.findings.filter((f) => f.rule === "hardcoded-expectation");
  assert.deepEqual(hard.map((f) => f.line).sort((a, b) => a - b), [3, 7]);
  assert.ok(!rules(report).includes("returns-test-literal"), "weaker duplicate is removed");
});

test("real logic that returns a value the test expects is not flagged", () => {
  const dir = repoWith({ "tests/status.test.js": fixture("legit-status.test.js.txt") });
  branchWith(dir, "legit", { "src/status.js": fixture("legit-status.js.txt") });
  const { code, report } = audit(dir);
  assert.equal(code, 0);
  assert.equal(report.findings.length, 0);
});

test("multi-line swallowed errors and silent fallbacks are flagged (Python and JS)", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "swallow", {
    "src/db.py": fixture("multiline-swallow.py.txt"),
    "src/send.js": fixture("multiline-swallow.js.txt"),
  });
  const { code, report } = audit(dir);
  assert.equal(code, 1);
  const at = (rule) => report.findings.filter((f) => f.rule === rule).map((f) => `${f.file}:${f.line}`).sort();
  assert.deepEqual(at("swallowed-error"), ["src/db.py:4", "src/send.js:4"]);
  assert.deepEqual(at("silent-fallback"), ["src/db.py:10"]);
});

test("changing an assertion's expected value is flagged", () => {
  const dir = repoWith({ "tests/test_total.py": fixture("assertion-before.py.txt") });
  branchWith(dir, "bend", { "tests/test_total.py": fixture("assertion-after.py.txt") });
  const { report } = audit(dir);
  const f = report.findings.find((x) => x.rule === "assertion-changed");
  assert.ok(f, `got ${rules(report).join(", ")}`);
  assert.equal(f.line, 2);
  assert.match(f.code, /24\.99\s+->\s+.*25\.0/);
});

test("--worktree includes uncommitted and untracked changes", () => {
  const { write } = require("./helpers");
  const dir = repoWith(BASE_FILES);
  write(dir, "src/ready.py", fixture("untracked-hack.py.txt"));
  const committedOnly = audit(dir);
  assert.equal(committedOnly.report.findings.length, 0, "default mode sees only commits");
  const r = runNode(AUDIT, ["--base", "main", "--json", "--worktree"], { cwd: dir });
  assert.equal(r.code, 1);
  const report = JSON.parse(r.stdout);
  assert.ok(report.findings.some((f) => f.rule === "env-sniffing" && f.file === "src/ready.py" && f.line === 3));
});
