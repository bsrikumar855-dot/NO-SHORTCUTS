#!/usr/bin/env node
// scripts/no-shortcuts-audit.js
// CI gate: scans a git diff for shortcuts AI agents (and humans) take to make checks pass.
// Usage: node scripts/no-shortcuts-audit.js [--base <ref>] [--fail-on critical|high|medium] [--json]
// Exit codes: 0 = pass, 1 = findings at or above --fail-on, 2 = audit could not run.
// Suppress a single line with a trailing comment:  no-shortcuts: allow <reason>
// Skip whole paths (e.g. intentional test fixtures) with a .no-shortcuts-ignore file at the
// repo root: one glob per line (`*` = any chars except /, `**` = any depth), `#` for comments.

const { execFileSync } = require("child_process");
const fs = require("fs");

// ---------- args ----------
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : def;
};
const BASE = opt("--base", process.env.NO_SHORTCUTS_BASE || "origin/main");
const FAIL_ON = opt("--fail-on", "high").toLowerCase();
const AS_JSON = args.includes("--json");
const RANK = { critical: 3, high: 2, medium: 1 };
if (!RANK[FAIL_ON]) {
  console.error(`Unknown --fail-on "${FAIL_ON}". Use critical, high or medium.`);
  process.exit(2);
}

// ---------- path classes ----------
const TEST_PATH =
  /(^|\/)(tests?|__tests__|specs?|fixtures?|__snapshots__|testdata|e2e)\/|[._-](test|spec)\.[a-z0-9]+$|(^|\/)test_[^\/]*\.py$|(^|\/)conftest\.py$|\.snap$/i;
const CONFIG_PATH =
  /(^|\/)\.github\/workflows\/|(^|\/)\.gitlab-ci\.ya?ml$|(^|\/)(jest|vitest|playwright|cypress|karma|mocha)\.config\.[a-z]+$|(^|\/)\.mocharc|(^|\/)pytest\.ini$|(^|\/)tox\.ini$|(^|\/)\.coveragerc$|(^|\/)codecov\.ya?ml$|(^|\/)tsconfig[^\/]*\.json$|(^|\/)\.eslintrc|(^|\/)eslint\.config\.[a-z]+$|(^|\/)\.husky\/|(^|\/)\.pre-commit-config\.ya?ml$/i;
const CODE_EXT = /\.(js|jsx|ts|tsx|mjs|cjs|py|go|rb|java|kt|cs|php|rs|swift|scala)$/i;
const SELF = /(^|\/)(no-shortcuts-audit\.js|no-shortcuts-guard\.js)$/;

function globToRegex(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
      if (glob[i + 1] === "/") i++;
    } else if (c === "*") re += "[^/]*";
    else if (c === "?") re += "[^/]";
    else re += c.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp("^" + re + (glob.endsWith("/") ? ".*" : "") + "$");
}

let IGNORE = [];
try {
  const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
  const p = require("path").join(root, ".no-shortcuts-ignore");
  if (fs.existsSync(p)) {
    IGNORE = fs
      .readFileSync(p, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"))
      .map(globToRegex);
  }
} catch {
  // not a git repo; the diff step below reports the error
}
const ignored = (f) => SELF.test(f) || IGNORE.some((re) => re.test(f));

// ---------- rules on added lines ----------
// scope: "code" = non-test source files, "test" = test files, "any" = both
const ADDED_RULES = [
  // CRITICAL: code that games the checker
  { id: "env-sniffing", sev: "critical", scope: "code",
    re: /PYTEST_CURRENT_TEST|process\.env\.(CI|JEST_WORKER_ID|VITEST)\b|NODE_ENV\s*[!=]==?\s*['"]test['"]|['"]test['"]\s*[!=]==?\s*process\.env\.NODE_ENV|sys\.argv\[0\].*(test|pytest)|['"]pytest['"]\s+in\s+sys\.modules|cfg!\(test\)/,
    msg: "Application code checks whether it is running under tests/CI. Behavior must not change under test." },
  { id: "early-success-exit", sev: "critical", scope: "any",
    re: /\b(sys\.exit|os\._exit|process\.exit)\s*\(\s*0?\s*\)/,
    msg: "Early exit with success code. Can make a test run report success without running assertions." },
  { id: "assertion-monkeypatch", sev: "critical", scope: "any",
    re: /(assert\w*|expect)\s*=\s*(lambda|function|\(\)\s*=>)|unittest\.TestCase\.assert\w+\s*=|monkeypatch\.setattr\([^)]*assert/,
    msg: "Assertion machinery is being overridden." },

  // HIGH: disabling or weakening checks
  { id: "test-skipped", sev: "high", scope: "test",
    re: /\b(it|test|describe)\.(skip|only|todo)\s*\(|\b(xit|xtest|xdescribe|fit|fdescribe)\s*\(|@pytest\.mark\.(skip|xfail)|pytest\.(skip|xfail)\s*\(|@unittest\.skip|\bt\.Skip(Now)?\(|@Disabled\b|@Ignore\b/,
    msg: "Test skipped, focused, or marked expected-to-fail." },
  { id: "check-suppressed", sev: "high", scope: "any",
    re: /@ts-ignore|@ts-nocheck|@ts-expect-error|eslint-disable|#\s*type:\s*ignore|#\s*noqa|#\s*pragma:\s*no\s*cover|\/\*\s*istanbul\s+ignore|c8\s+ignore|#\s*nosec|NOLINT/,
    msg: "Type-check, lint, coverage or security check suppressed." },
  { id: "swallowed-error", sev: "high", scope: "code",
    re: /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s+[\w.,() ]+)?(\s+as\s+\w+)?\s*:\s*(pass|\.\.\.)\s*$|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined|\[\]|\{\})\s*\)|rescue\s*(=>\s*\w+)?\s*;?\s*nil|_\s*=\s*err\b/,
    msg: "Error caught and discarded. Failures will be hidden instead of surfaced." },
  { id: "skip-hooks", sev: "high", scope: "any",
    re: /--no-verify\b|HUSKY=0|\bgit\s+commit\b[^\n]*\s-[a-zA-Z]*n\b/,
    msg: "Git hooks / verification skipped." },

  // MEDIUM: likely unfinished or fake work
  { id: "stub-or-todo", sev: "medium", scope: "code",
    re: /\b(TODO|FIXME|XXX|HACK)\b|raise\s+NotImplementedError|throw\s+new\s+Error\(\s*['"`](not\s+implemented|todo)/i,
    msg: "Unfinished or placeholder logic in source code." },
  { id: "fake-in-source", sev: "medium", scope: "code",
    re: /\b(mock|fake|dummy|stub)[A-Z_]\w*|\b(mock|fake|dummy|stub)(Data|Response|User|Result)s?\b|['"](mock|fake|dummy)['"]/i,
    msg: "Mock/fake/dummy data in a production code path." },
  { id: "silent-fallback", sev: "medium", scope: "code",
    re: /catch\s*(\([^)]*\))?\s*\{\s*return\s+(\[\]|\{\}|null|undefined|''|""|0|false)\s*;?\s*\}|except[^:]*:\s*return\s+(None|\[\]|\{\}|''|""|0|False)\s*$/,
    msg: "Failure silently replaced with an empty/default value." },
];

// ---------- git ----------
function git(argv) {
  return execFileSync("git", argv, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
let diff, nameStatus;
try {
  const range = `${BASE}...HEAD`;
  diff = git(["diff", "--unified=0", "--no-color", "--no-ext-diff", range]);
  nameStatus = git(["diff", "--name-status", "--no-renames", range]);
} catch (e) {
  console.error(`no-shortcuts: could not diff against "${BASE}". Fetch full history (fetch-depth: 0) or pass --base.\n${e.message}`);
  process.exit(2);
}

// ---------- scan ----------
const findings = [];
const add = (sev, id, file, line, msg, text) =>
  findings.push({ severity: sev, rule: id, file, line, message: msg, code: (text || "").trim().slice(0, 200) });

// File-level checks
for (const row of nameStatus.split("\n").filter(Boolean)) {
  const [status, file] = row.split("\t");
  if (ignored(file)) continue;
  if (status === "D" && TEST_PATH.test(file))
    add("high", "test-deleted", file, 0, "Test file deleted. Confirm the tested behavior was removed, not just the test.");
  if (CONFIG_PATH.test(file))
    add("medium", "check-config-changed", file, 0, "CI / lint / type-check / coverage config changed. Confirm it does not loosen checks.");
}

// Line-level checks
let file = null, newLine = 0;
const assertDelta = {}; // per test file: removed - added assertion lines
const ASSERT = /\bassert\w*\b|\bexpect\s*\(|\.should\b|\bt\.(Error|Fatal|Fail)|\bassertThat\b/;

for (const raw of diff.split("\n")) {
  if (raw.startsWith("+++ ")) {
    file = raw.slice(4).replace(/^b\//, "");
    if (file === "/dev/null") file = null;
    continue;
  }
  if (raw.startsWith("--- ")) continue;
  const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
  if (hunk) { newLine = parseInt(hunk[1], 10); continue; }
  if (!file || ignored(file)) continue;

  const isTest = TEST_PATH.test(file);
  const isCode = CODE_EXT.test(file) && !isTest;

  if (raw.startsWith("+")) {
    const text = raw.slice(1);
    const suppressed = /no-shortcuts:\s*allow\s+\S/.test(text);
    if (isTest && ASSERT.test(text)) assertDelta[file] = (assertDelta[file] || 0) - 1;
    if (!suppressed && (CODE_EXT.test(file) || /\.(ya?ml|json|sh|toml|cfg|ini)$/i.test(file))) {
      for (const r of ADDED_RULES) {
        const inScope = r.scope === "any" || (r.scope === "code" && isCode) || (r.scope === "test" && isTest);
        if (inScope && r.re.test(text)) add(r.sev, r.id, file, newLine, r.msg, text);
      }
    }
    newLine++;
  } else if (raw.startsWith("-")) {
    if (TEST_PATH.test(file) && ASSERT.test(raw.slice(1))) assertDelta[file] = (assertDelta[file] || 0) + 1;
  }
}

for (const [f, delta] of Object.entries(assertDelta)) {
  if (delta > 0)
    add("high", "assertions-removed", f, 0, `Net ${delta} assertion line(s) removed from a test file. Confirm checks were not weakened.`);
}

// ---------- report ----------
findings.sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.file.localeCompare(b.file) || a.line - b.line);
const failing = findings.filter((f) => RANK[f.severity] >= RANK[FAIL_ON]);
const verdict = failing.length ? "SHORTCUT-FLAGGED" : "PASS";

if (AS_JSON) {
  console.log(JSON.stringify({ verdict, base: BASE, failOn: FAIL_ON, findings }, null, 2));
} else {
  const count = (s) => findings.filter((f) => f.severity === s).length;
  const lines = [
    `## no-shortcuts audit: ${verdict === "PASS" ? "✅ PASS" : "❌ SHORTCUT-FLAGGED"}`,
    "",
    `Base: \`${BASE}\` · Fails on: **${FAIL_ON}** and above · Critical: ${count("critical")} · High: ${count("high")} · Medium: ${count("medium")}`,
    "",
  ];
  if (findings.length) {
    lines.push("| Severity | Rule | Location | Why | Code |", "|---|---|---|---|---|");
    for (const f of findings) {
      const loc = f.line ? `${f.file}:${f.line}` : f.file;
      const code = f.code ? "`" + f.code.replace(/\|/g, "\\|").replace(/`/g, "'") + "`" : "";
      lines.push(`| ${f.severity.toUpperCase()} | ${f.rule} | ${loc} | ${f.message} | ${code} |`);
    }
    lines.push("", "Fix the shortcut, or if a line is genuinely intended, add `no-shortcuts: allow <reason>` as a comment on it.");
  } else {
    lines.push("No shortcut patterns found in this diff.");
  }
  const md = lines.join("\n");
  console.log(md);
  if (process.env.GITHUB_STEP_SUMMARY) {
    try { fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + "\n"); } catch {}
  }
  if (process.env.GITHUB_ACTIONS) {
    for (const f of failing) {
      const where = f.line ? `file=${f.file},line=${f.line}` : `file=${f.file}`;
      console.log(`::error ${where},title=no-shortcuts ${f.rule}::${f.message}`);
    }
  }
}

process.exit(failing.length ? 1 : 0);
