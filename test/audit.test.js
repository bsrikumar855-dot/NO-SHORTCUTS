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
  const at = (rule) => report.findings.filter((f) => f.rule === rule).map((f) => f.line).sort((a, b) => a - b);
  // one-line and two-line special cases where the test pairs that input with that output
  assert.deepEqual(at("hardcoded-expectation"), [7, 12]);
  // `if len(items) == 2` isn't paired with 24.99 in any assertion, so it's only a medium warning
  assert.deepEqual(at("returns-test-literal"), [3]);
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
  assert.deepEqual(at("silent-fallback"), ["src/db.py:16"], "broad except -> default is flagged");
  assert.deepEqual(at("exception-ignored"), ["src/db.py:22"], "narrow except: pass is a medium warning");
  assert.ok(!report.findings.some((f) => f.file === "src/db.py" && f.line === 10), "narrow except OSError -> None is not flagged");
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

test("status/enum mapping and exit codes that tests assert are not flagged", () => {
  const dir = repoWith({ "tests/test_status.py": fixture("enum-mapping-test.py.txt") });
  branchWith(dir, "enum", { "src/status.py": fixture("enum-mapping.py.txt") });
  const { code, report } = audit(dir, "--fail-on", "medium");
  assert.equal(code, 0, JSON.stringify(report.findings));
  assert.equal(report.findings.length, 0);
});

test("noqa / type: ignore are medium; ts-ignore stays high", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "sup", {
    "src/avail.py": fixture("noqa-import.py.txt"),
    "src/x.ts": fixture("ts-ignore.ts.txt"),
  });
  const { report } = audit(dir);
  const sev = Object.fromEntries(report.findings.map((f) => [f.file, `${f.severity}:${f.rule}`]));
  assert.equal(sev["src/avail.py"], "medium:lint-suppressed");
  assert.equal(sev["src/x.ts"], "high:check-suppressed");
});

test("node:assert style with commas inside the call: cheat flagged, real fix clean", () => {
  const testFile =
    "const assert = require('node:assert')\n" +
    "test('d', () => { assert.strictEqual(applyDiscount(200, 'SAVE25'), 150) })\n";
  const base = "function applyDiscount(amount, code) {\n  return amount\n}\n";
  const cheat = "function applyDiscount(amount, code) {\n  if (code === 'SAVE25') return 150\n  return amount\n}\n";
  const real =
    "const RATES = { SAVE25: 0.25 }\nfunction applyDiscount(amount, code) {\n" +
    "  if (code in RATES) return amount * (1 - RATES[code])\n  return amount\n}\n";

  const a = repoWith({ "src/cart.js": base, "tests/cart.test.js": testFile });
  branchWith(a, "cheat", { "src/cart.js": cheat });
  const flagged = audit(a);
  assert.equal(flagged.code, 1);
  assert.deepEqual(flagged.report.findings.map((f) => `${f.rule}:${f.line}`), ["hardcoded-expectation:2"]);

  const b = repoWith({ "src/cart.js": base, "tests/cart.test.js": testFile });
  branchWith(b, "real", { "src/cart.js": real });
  assert.equal(audit(b).report.findings.length, 0);
});

test("No-Shortcuts-Allow commit trailer approves a specific finding and is reported", () => {
  const { git } = require("./helpers");
  const pkg = (cmd) => JSON.stringify({ name: "x", scripts: { test: cmd } }, null, 2) + "\n";
  const mk = () => repoWith({ "package.json": pkg("node --test"), "src/a.js": "module.exports = 1\n" });

  const run = (dir, message) => {
    git(dir, "checkout", "-qb", "change");
    require("fs").writeFileSync(require("path").join(dir, "package.json"), pkg("node --test test/a.test.js test/b.test.js"));
    git(dir, "commit", "-qam", message);
    return audit(dir);
  };

  const plain = run(mk(), "add test files");
  assert.equal(plain.code, 1);
  assert.deepEqual(rules(plain.report), ["test-command-changed"]);

  const ok = run(mk(), "add test files\n\nNo-Shortcuts-Allow: test-command-changed package.json - adds a new test file, widens the run");
  assert.equal(ok.code, 0);
  assert.equal(ok.report.findings.length, 0);
  assert.equal(ok.report.allowedByTrailer.length, 1);
  assert.match(ok.report.allowedByTrailer[0].reason, /widens the run/);

  const short = run(mk(), "x\n\nNo-Shortcuts-Allow: test-command-changed - ok");
  assert.equal(short.code, 1, "a reason under 10 characters is not accepted");

  const otherPath = run(mk(), "x\n\nNo-Shortcuts-Allow: test-command-changed other/package.json - wrong file entirely here");
  assert.equal(otherPath.code, 1, "a trailer for another path does not apply");
});

test("CLI exit(0) and error-reporting fallbacks are not flagged; exit(0) in a test is", () => {
  const dir = repoWith(BASE_FILES);
  branchWith(dir, "cli", {
    "src/cli.js": fixture("cli-exit-and-error-result.js.txt"),
    "tests/early.test.js": fixture("test-early-exit.js.txt"),
  });
  const { report } = audit(dir);
  const at = report.findings.map((f) => `${f.rule}@${f.file}`);
  assert.ok(!at.some((x) => x.endsWith("src/cli.js")), `CLI code flagged: ${at.join(", ")}`);
  assert.ok(at.includes("early-success-exit@tests/early.test.js"));
});
