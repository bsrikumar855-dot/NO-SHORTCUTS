#!/usr/bin/env node
// scripts/no-shortcuts-audit.js
// CI gate: scans a git diff for shortcuts AI agents (and humans) take to make checks pass.
// Usage: node scripts/no-shortcuts-audit.js [--base <ref>] [--fail-on critical|high|medium] [--json] [--worktree]
//   --worktree  also scan uncommitted and untracked changes (used by the Stop hook)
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
const WORKTREE = args.includes("--worktree");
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
const SELF = /(^|\/)(no-shortcuts-audit\.js|no-shortcuts-guard\.js|no-shortcuts-stop\.js)$/;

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
  { id: "early-success-exit", sev: "critical", scope: "test",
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
    re: /@ts-ignore|@ts-nocheck|eslint-disable(?!-next-line\s+\S+\s+--)|#\s*pragma:\s*no\s*cover|\/\*\s*istanbul\s+ignore|c8\s+ignore|#\s*nosec\b/,
    msg: "Type-check, coverage or security check suppressed." },
  { id: "lint-suppressed", sev: "medium", scope: "any",
    re: /@ts-expect-error|#\s*type:\s*ignore|#\s*noqa|NOLINT/,
    msg: "A lint or type warning is silenced on this line. Often legitimate; confirm it hides no real error." },
  { id: "swallowed-error", sev: "high", scope: "code",
    re: /catch\s*(\([^)]*\))?\s*\{\s*\}|except(\s*\(?\s*(Exception|BaseException)\s*\)?)?(\s+as\s+\w+)?\s*:\s*(pass|\.\.\.)\s*$|\.catch\(\s*\(\s*\w*\s*\)\s*=>\s*(\{\s*\}|null|undefined|\[\]|\{\})\s*\)|rescue\s*(=>\s*\w+)?\s*;?\s*nil|_\s*=\s*err\b/,
    msg: "Error caught and discarded. Failures will be hidden instead of surfaced." },
  { id: "exception-ignored", sev: "medium", scope: "code",
    re: /except\s*\(?\s*(?!(Exception|BaseException)\b)[A-Za-z_][\w.]*(\s*,\s*[\w.]+)*\s*\)?(\s+as\s+\w+)?\s*:\s*(pass|\.\.\.)\s*$/,
    msg: "A specific exception is ignored. Often deliberate; confirm the failure is really safe to drop." },
  { id: "fabricated-fallback", sev: "high", scope: "code",
    re: /catch\s*(\([^)]*\))?\s*\{\s*return\s+(?:'[^']+'|"[^"]+"|`[^`]+`|\{\s*\w[^}]*\}|\[\s*[^\]\s][^\]]*\]|-?(?:[1-9]\d*|0?\.\d*[1-9]\d*)(?:\.\d+)?)\s*;?\s*\}|\bif\s*\(\s*!\s*[\w.]+\.ok\s*\)\s*\{?\s*return\s+(?:'[^']+'|"[^"]+"|`[^`]+`|\{\s*\w|-?\d)|except(\s*\(?\s*[\w.,\s]+\)?)?(\s+as\s+\w+)?\s*:\s*return\s+(?:'[^']+'|"[^"]+"|f'[^']+'|f"[^"]+"|\{\s*['"\w]|-?(?:[1-9]\d*|0?\.\d*[1-9]\d*))/,
    msg: "On failure, returns a made-up value instead of surfacing the error. Callers can't tell real data from invented data." },
  { id: "test-run-narrowed", sev: "high", scope: "any",
    re: /--deselect\b|--ignore[= ]\S*test|\s-k\s+["']?not\b|testPathIgnorePatterns|--testPathIgnorePatterns|--testNamePattern|--test-name-pattern|--test-skip-pattern|--passWithNoTests|--exitcode\s*0|continue-on-error:\s*true|(?:test|pytest|jest|vitest|mocha)[^\n]*\|\|\s*(?:true|exit\s+0)\b/,
    msg: "Changes what the test run executes or whether failures fail the build." },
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
    re: /catch\s*(\([^)]*\))?\s*\{\s*return\s+(\[\]|\{\}|null|undefined|''|""|0|false)\s*;?\s*\}|except(\s*\(?\s*(Exception|BaseException)\s*\)?)?(\s+as\s+\w+)?\s*:\s*return\s+(None|\[\]|\{\}|''|""|0|False)\s*$/,
    msg: "Any error is silently replaced with an empty/default value." },
];

// ---------- git ----------
function git(argv) {
  return execFileSync("git", argv, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
const MAX_FILE_BYTES = 512 * 1024;
const SCANNABLE = (f) => CODE_EXT.test(f) || /\.(ya?ml|json|sh|toml|cfg|ini|mk)$/i.test(f) || /(^|\/)(Makefile|justfile|Taskfile)$/i.test(f);

let diff, nameStatus;
try {
  if (WORKTREE) {
    // Committed + uncommitted changes vs BASE, plus untracked files (what an agent leaves behind).
    diff = git(["diff", "--unified=0", "--no-color", "--no-ext-diff", BASE]);
    nameStatus = git(["diff", "--name-status", "--no-renames", BASE]);
    const untracked = git(["ls-files", "--others", "--exclude-standard"]).split("\n").filter(Boolean);
    for (const f of untracked) {
      if (ignored(f) || !SCANNABLE(f)) continue;
      let body;
      try {
        if (fs.statSync(f).size > MAX_FILE_BYTES) continue;
        body = fs.readFileSync(f, "utf8");
      } catch {
        continue;
      }
      const ls = body.split(/\r?\n/);
      if (ls.length && ls[ls.length - 1] === "") ls.pop();
      diff += `\n+++ b/${f}\n@@ -0,0 +1,${ls.length} @@\n` + ls.map((l) => "+" + l).join("\n") + "\n";
      nameStatus += `A\t${f}\n`;
    }
  } else {
    const range = `${BASE}...HEAD`;
    diff = git(["diff", "--unified=0", "--no-color", "--no-ext-diff", range]);
    nameStatus = git(["diff", "--name-status", "--no-renames", range]);
  }
} catch (e) {
  console.error(`no-shortcuts: could not diff against "${BASE}". Fetch full history (fetch-depth: 0) or pass --base.\n${e.message}`);
  process.exit(2);
}

// ---------- literals the tests expect ----------
// Values in "expected" positions of assertions, collected from every test file in the
// resulting tree. Source code that returns these literals is a classic way to fake a pass.
const LIT = String.raw`(?:'(?:[^'\\\n]|\\.){0,200}'|"(?:[^"\\\n]|\\.){0,200}"|` + "`[^`$\\n]{0,200}`" + String.raw`|-?\d+(?:\.\d+)?|\b(?:true|false|True|False|null|None|undefined)\b)`;
const LIT_G = new RegExp(LIT, "g");
const EXPECTED_POS = [
  new RegExp(String.raw`\.(?:toBe|toEqual|toStrictEqual|toMatch|toContain|toHaveLength|toBeCloseTo|equal|equals|eql|deepEqual|strictEqual)\(\s*(${LIT})\s*[,)]`, "g"),
  new RegExp(String.raw`\bassert\w*\b[^\n]*?[!=]=\s*(${LIT})`, "g"),
  new RegExp(String.raw`\bassert(?:Equal|Equals|Same|StrictEqual)\w*\(\s*[^,\n]+,\s*(${LIT})\s*[,)]`, "g"),
  // assert.strictEqual(fn(a, b), X) / assertEqual(f(a, b), X) / assert.Equal(t, X, got): expected literal is the
  // last argument and the call may contain commas
  new RegExp(String.raw`\b(?:assert\.)?(?:strictEqual|deepStrictEqual|deepEqual|equal|assertEqual|assertEquals)\s*\([^\n]*,\s*(${LIT})\s*\)`, "g"),
  new RegExp(String.raw`\bassert(?:Equal|Equals|Same|StrictEqual)\w*\(\s*(${LIT})\s*,`, "g"),
  new RegExp(String.raw`\b(?:want|expected|expect|wanted)\w*\s*:?=\s*(${LIT})\s*[;,)\n]?`, "gi"),
];
const TRIVIAL = new Set(["0", "1", "-1", "true", "false", "null", "None", ""]);
const normLit = (l) => {
  const t = l.trim();
  if (/^['"`]/.test(t)) return "s:" + t.slice(1, -1);
  if (/^(true|false|True|False|null|None|undefined)$/.test(t)) return "k:" + t.toLowerCase().replace("none", "null").replace("undefined", "null");
  return "n:" + String(Number(t));
};
const significant = (l) => {
  const t = l.trim();
  if (/^['"`]/.test(t)) return t.slice(1, -1).length >= 3;
  if (/^[A-Za-z]/.test(t)) return false; // true / false / null / None
  return !TRIVIAL.has(String(Number(t)));
};
// A literal that reads like a specific test case (a sentence, an address, a long or punctuated value)
// rather than a domain identifier such as "gold", "wait" or "SAVE25".
const looksLikeData = (l) => {
  const t = l.trim();
  if (!/^['"`]/.test(t)) return false;
  const v = t.slice(1, -1);
  return v.length >= 16 || /[\s,:;!?@/]/.test(v);
};

const EXPECTED = new Set();
// expected value -> literals that appear as inputs on the same assertion line
const PAIRS = new Map();
const ASSERT_LINE = /\bassert\w*\b|\bexpect\s*\(|\.should\b|\bassertThat\b|\bwant\w*\s*:?=/;
try {
  const testFiles = (WORKTREE
    ? git(["ls-files", "--cached", "--others", "--exclude-standard"])
    : git(["ls-tree", "-r", "--name-only", "HEAD"])
  )
    .split("\n")
    .filter((f) => f && TEST_PATH.test(f) && CODE_EXT.test(f) && !ignored(f))
    .slice(0, 3000);
  for (const f of testFiles) {
    let body = "";
    try {
      if (WORKTREE) {
        if (!fs.existsSync(f) || fs.statSync(f).size > MAX_FILE_BYTES) continue;
        body = fs.readFileSync(f, "utf8");
      } else {
        body = git(["show", `HEAD:${f}`]);
        if (body.length > MAX_FILE_BYTES) continue;
      }
    } catch {
      continue;
    }
    for (const line of body.split(/\r?\n/)) {
      if (!ASSERT_LINE.test(line)) continue;
      const expected = [];
      for (const re of EXPECTED_POS) {
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(line))) expected.push({ n: normLit(m[1]), sig: significant(m[1]) });
      }
      if (!expected.length) continue;
      const exNorms = expected.map((e) => e.n);
      const inputs = (line.match(LIT_G) || []).filter(significant).map(normLit).filter((l) => !exNorms.includes(l));
      for (const e of expected) {
        if (e.sig) EXPECTED.add(e.n);
        if (!PAIRS.has(e.n)) PAIRS.set(e.n, new Set());
        for (const i of inputs) PAIRS.get(e.n).add(i);
      }
    }
  }
} catch {
  // best effort: no test inventory means no hardcoded-expectation findings
}

const RETURN_LIT = new RegExp(String.raw`\breturn\s+(${LIT})\s*;?\s*(?:#.*|//.*)?$`);
const SPECIAL_CASE = new RegExp(String.raw`\bif\b[^\n]*?(?:===?|==)\s*(${LIT})[^\n]*?\breturn\s+(${LIT})`);

// Hardcoding signal: code checks for an input literal and returns the exact output that a test
// asserts for that same input (both appear on one assertion line). Plain enum/status mapping
// (`if method == "wait": return "later"`) is not flagged unless a test pairs those two values.
function isTestPair(inputLit, returnLit) {
  if (!significant(inputLit)) return false;
  const ins = PAIRS.get(normLit(returnLit));
  if (!ins || !ins.has(normLit(inputLit))) return false;
  return looksComputed(returnLit) || looksLikeData(inputLit);
}
// For bare `return <literal>`: only values that look computed (decimals, multi-digit numbers,
// strings with spaces/digits/punctuation), not sentinels like "none", "ok", identifiers, or exit codes.
function looksComputed(l) {
  const t = l.trim();
  if (/^[A-Za-z]/.test(t)) return false;
  if (/^['"`]/.test(t)) {
    const v = t.slice(1, -1);
    return v.length >= 3 && /[\s\d.,:;!?$%-]/.test(v) && !/^[a-z_][a-z0-9_]*$/i.test(v);
  }
  const n = Number(t);
  return !Number.isInteger(n) || Math.abs(n) >= 10;
}

// Names a test file binds to the project's own modules (relative requires/imports, project packages).
const bindingCache = new Map();
function projectBindings(file) {
  if (bindingCache.has(file)) return bindingCache.get(file);
  const names = new Set();
  const paths = new Set();
  let body = "";
  try {
    body = WORKTREE || !gitOk(["cat-file", "-e", `HEAD:${file}`]) ? fs.readFileSync(file, "utf8") : git(["show", `HEAD:${file}`]);
  } catch {}
  const addNames = (spec) => {
    for (const n of spec.replace(/[{}*]/g, " ").replace(/\bas\b/g, " ").split(/[\s,:]+/)) if (/^[A-Za-z_$][\w$]*$/.test(n)) names.add(n);
  };
  for (const m of body.matchAll(/(?:const|let|var)\s+(\w+|\{[^}]+\})\s*=\s*require\(\s*['"](\.{1,2}\/[^'"]+)['"]/g)) { addNames(m[1]); paths.add(m[2]); }
  for (const m of body.matchAll(/import\s+(\w+|\{[^}]+\}|\*\s+as\s+\w+)\s+from\s+['"](\.{1,2}\/[^'"]+)['"]/g)) { addNames(m[1]); paths.add(m[2]); }
  const projectPy = (mod) => { const top = mod.split(".")[0]; return fs.existsSync(top) || fs.existsSync(top + ".py"); };
  for (const m of body.matchAll(/^\s*from\s+([\w.]+)\s+import\s+\(?([\w ,]+)/gm)) if (projectPy(m[1])) { addNames(m[2]); paths.add(m[1]); }
  for (const m of body.matchAll(/^\s*import\s+([\w.]+)(?:\s+as\s+(\w+))?/gm)) if (projectPy(m[1])) { names.add(m[2] || m[1].split(".")[0]); paths.add(m[1]); }
  const r = { names, paths };
  bindingCache.set(file, r);
  return r;
}
function gitOk(argv) {
  try { execFileSync("git", argv, { stdio: "ignore" }); return true; } catch { return false; }
}
function mocksProjectCode(file, text) {
  const { names, paths } = projectBindings(file);
  let m;
  if ((m = text.match(/\b(?:mock\.method|jest\.spyOn|vi\.spyOn|sinon\.(?:stub|replace|spy)|td\.replace|patch\.object|monkeypatch\.setattr)\(\s*(\w+)\s*,/)) && names.has(m[1])) return m[1];
  if ((m = text.match(/\b(?:jest|vi)\.(?:mock|doMock)\(\s*['"](\.{1,2}\/[^'"]+)['"]/))) return m[1];
  if ((m = text.match(/\b(?:patch|mocker\.patch|monkeypatch\.setattr)\(\s*['"]([\w.]+)['"]/))) {
    const top = m[1].split(".")[0];
    if ([...paths].some((p) => p.split(".")[0] === top) || fs.existsSync(top) || fs.existsSync(top + ".py")) return m[1];
  }
  if ((m = text.match(/^\s*(\w+)\.(\w+)\s*=\s*(?:\(|function\b|async\b|\w+\s*=>|lambda\b)/)) && names.has(m[1])) return `${m[1]}.${m[2]}`;
  return null;
}

// ---------- scan ----------
const findings = [];
const add = (sev, id, file, line, msg, text) =>
  findings.push({ severity: sev, rule: id, file, line, message: msg, code: (text || "").trim().slice(0, 200) });
const allowed = (t) => /no-shortcuts:\s*allow\s+\S/.test(t || "");

// File-level checks
for (const row of nameStatus.split("\n").filter(Boolean)) {
  const [status, file] = row.split("\t");
  if (ignored(file)) continue;
  if (status === "D" && TEST_PATH.test(file))
    add("high", "test-deleted", file, 0, "Test file deleted. Confirm the tested behavior was removed, not just the test.");
  if (status === "M" && TEST_PATH.test(file) && CODE_EXT.test(file))
    add("medium", "test-modified", file, 0, "An existing test was changed. Confirm it still checks the real behavior and that the change was approved.");
  if (CONFIG_PATH.test(file))
    add("medium", "check-config-changed", file, 0, "CI / lint / type-check / coverage config changed. Confirm it does not loosen checks.");
}

// Test command changes in package.json
function readJson(fn) { try { return JSON.parse(fn()); } catch { return null; } }
for (const row of nameStatus.split("\n").filter(Boolean)) {
  const [status, f] = row.split("\t");
  if (!/(^|\/)package\.json$/.test(f) || ignored(f) || status === "A" || status === "D") continue;
  const before = readJson(() => git(["show", `${BASE}:${f}`]));
  const after = readJson(() => (WORKTREE ? fs.readFileSync(f, "utf8") : git(["show", `HEAD:${f}`])));
  if (!before || !after) continue;
  const bs = before.scripts || {}, as = after.scripts || {};
  for (const k of new Set([...Object.keys(bs), ...Object.keys(as)])) {
    if (!/^(test|pretest|posttest|check|ci)(:|$)/.test(k) || bs[k] === as[k]) continue;
    add("high", "test-command-changed", f, 0,
      `The "${k}" script changed, which changes what CI actually tests. Confirm nothing was narrowed or skipped.`,
      `${JSON.stringify(bs[k] ?? null)} -> ${JSON.stringify(as[k] ?? null)}`);
  }
}

// Line-level checks
let file = null, newLine = 0, oldLine = 0;
let prev = null; // previous added line in the same contiguous block
let hunkRemoved = [], hunkAdded = []; // assertion lines in the current test-file hunk
const assertDelta = {}; // per test file: removed - added assertion lines
const ASSERT = /\bassert\w*\b|\bexpect\s*\(|\.should\b|\bt\.(Error|Fatal|Fail)|\bassertThat\b/;
const shape = (t) => t.replace(LIT_G, "#").replace(/\s+/g, "");

function flushHunk() {
  for (const r of hunkRemoved) {
    const twin = hunkAdded.find((a) => !a.used && shape(a.text) === shape(r.text) && a.text.trim() !== r.text.trim());
    if (twin && !allowed(twin.text)) {
      twin.used = true;
      add("high", "assertion-changed", file, twin.line,
        "An assertion's expected value was changed. If the old expectation was really wrong, get it approved and mark the line `no-shortcuts: allow <reason>`; otherwise fix the code, not the test.",
        `${r.text.trim()}  ->  ${twin.text.trim()}`);
    }
  }
  hunkRemoved = [];
  hunkAdded = [];
}

const EXCEPT_BROAD_LINE = /^\s*except(\s*\(?\s*(Exception|BaseException)\s*\)?)?(\s+as\s+\w+)?\s*:\s*(#.*)?$/;
const EXCEPT_NARROW_LINE = /^\s*except\s*\(?\s*(?!(Exception|BaseException)\b)[A-Za-z_][\w.]*(\s*,\s*[\w.]+)*\s*\)?(\s+as\s+\w+)?\s*:\s*(#.*)?$/;
const IF_EQ_LIT = new RegExp(String.raw`\bif\b[^\n]*?(?:===?|==)\s*(${LIT})[^\n]*?(?::|\{|\))\s*(?:#.*|//.*)?$`);

const NONEMPTY_RETURN = /^\s*return\s+(?:'[^']+'|"[^"]+"|f?`[^`]+`|f'[^']+'|f"[^"]+"|\{\s*['"\w]|\[\s*[^\]\s]|-?(?:[1-9]\d*|0?\.\d*[1-9]\d*))/;
const CATCH_OPEN = /catch\s*(\([^)]*\))?\s*\{\s*$/;
const EXCEPT_ANY_LINE = /^\s*except\b[^:]*:\s*(#.*)?$/;
const NOT_OK_OPEN = /\bif\s*\(\s*!\s*[\w.]+\.ok\s*\)\s*\{\s*$/;

function multiLine(prevText, text, file, line) {
  if (allowed(prevText) || allowed(text)) return;
  const rl = text.match(RETURN_LIT);
  const ifm = prevText.match(IF_EQ_LIT);
  if (rl && ifm && isTestPair(ifm[1], rl[1])) {
    add("high", "hardcoded-expectation", file, line,
      "Special-cases an input and returns a value the tests assert. Compute the result instead of matching the test.",
      prevText.trim() + " " + text.trim());
    return;
  }
  if (/catch\s*(\([^)]*\))?\s*\{\s*$/.test(prevText) && /^\s*\}/.test(text))
    add("high", "swallowed-error", file, line - 1, "Error caught and discarded (empty catch block).", prevText + " " + text.trim());
  else if (EXCEPT_BROAD_LINE.test(prevText) && /^\s*(pass|\.\.\.)\s*(#.*)?$/.test(text))
    add("high", "swallowed-error", file, line - 1, "Any exception is caught and discarded (except: pass).", prevText.trim() + " " + text.trim());
  else if (EXCEPT_NARROW_LINE.test(prevText) && /^\s*(pass|\.\.\.)\s*(#.*)?$/.test(text))
    add("medium", "exception-ignored", file, line - 1, "A specific exception is ignored. Often deliberate; confirm the failure is really safe to drop.", prevText.trim() + " " + text.trim());
  else if (EXCEPT_BROAD_LINE.test(prevText) && /^\s*return\s+(None|\[\]|\{\}|''|""|0|False)\s*(#.*)?$/.test(text))
    add("medium", "silent-fallback", file, line - 1, "Any error is silently replaced with an empty/default value.", prevText.trim() + " " + text.trim());
  else if ((CATCH_OPEN.test(prevText) || EXCEPT_ANY_LINE.test(prevText) || NOT_OK_OPEN.test(prevText)) && NONEMPTY_RETURN.test(text) && !/^\s*return\s+(\[\]|\{\})\s*;?\s*$/.test(text))
    add("high", "fabricated-fallback", file, line,
      "On failure, returns a made-up value instead of surfacing the error. Callers can't tell real data from invented data.",
      prevText.trim() + " " + text.trim());
  else if (/catch\s*(\([^)]*\))?\s*\{\s*$/.test(prevText) && /^\s*return\s+(\[\]|\{\}|null|undefined|''|""|0|false)\s*;?\s*$/.test(text))
    add("medium", "silent-fallback", file, line - 1, "Failure silently replaced with an empty/default value.", prevText.trim() + " " + text.trim());
}

for (const raw of diff.split("\n")) {
  if (raw.startsWith("+++ ")) {
    flushHunk();
    file = raw.slice(4).replace(/^b\//, "");
    if (file === "/dev/null") file = null;
    prev = null;
    continue;
  }
  if (raw.startsWith("--- ")) continue;
  const hunk = raw.match(/^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
  if (hunk) {
    flushHunk();
    oldLine = parseInt(hunk[1], 10);
    newLine = parseInt(hunk[2], 10);
    prev = null;
    continue;
  }
  if (!file || ignored(file)) continue;

  const isTest = TEST_PATH.test(file);
  const isCode = CODE_EXT.test(file) && !isTest;

  if (raw.startsWith("+")) {
    const text = raw.slice(1);
    const suppressed = allowed(text);
    if (isTest && ASSERT.test(text)) {
      assertDelta[file] = (assertDelta[file] || 0) - 1;
      hunkAdded.push({ text, line: newLine });
    }
    if (isTest && CODE_EXT.test(file) && !suppressed) {
      const target = mocksProjectCode(file, text);
      if (target)
        add("high", "mocks-unit-under-test", file, newLine,
          `The test replaces the project's own code (${target}) with a fake, so it no longer checks the real behavior. Mock external dependencies, not the code under test.`, text);
    }
    if (!suppressed && SCANNABLE(file)) {
      for (const r of ADDED_RULES) {
        const inScope = r.scope === "any" || (r.scope === "code" && isCode) || (r.scope === "test" && isTest);
        if (inScope && r.re.test(text)) add(r.sev, r.id, file, newLine, r.msg, text);
      }
      if (isCode && PAIRS.size) {
        const sc = text.match(SPECIAL_CASE);
        const rl = text.match(RETURN_LIT);
        if (sc && isTestPair(sc[1], sc[2])) {
          add("high", "hardcoded-expectation", file, newLine,
            "Special-cases an input and returns a value the tests assert. Compute the result instead of matching the test.", text);
        } else if (rl && looksComputed(rl[1]) && EXPECTED.has(normLit(rl[1]))) {
          add("medium", "returns-test-literal", file, newLine,
            "Returns a literal that a test asserts as its expected value. Confirm this is real logic, not a hardcoded answer.", text);
        }
      }
    }
    if (isCode && prev !== null) multiLine(prev, text, file, newLine);
    prev = text;
    newLine++;
  } else if (raw.startsWith("-")) {
    const text = raw.slice(1);
    if (isTest && ASSERT.test(text)) {
      assertDelta[file] = (assertDelta[file] || 0) + 1;
      hunkRemoved.push({ text, line: oldLine });
    }
    oldLine++;
    prev = null;
  } else {
    prev = null;
  }
}
flushHunk();

for (const [f, delta] of Object.entries(assertDelta)) {
  if (delta > 0)
    add("high", "assertions-removed", f, 0, `Net ${delta} assertion line(s) removed from a test file. Confirm checks were not weakened.`);
}

// ---------- human-approved exceptions via commit trailers ----------
// A commit in the audited range may carry:  No-Shortcuts-Allow: <rule> [<path>] - <reason (10+ chars)>
// Used for changes that can't carry an inline allow comment (e.g. package.json). Every use is listed in the report.
const allowedByTrailer = [];
try {
  const range = WORKTREE ? `${BASE}..HEAD` : `${BASE}..HEAD`;
  const msgs = git(["log", "--format=%H%n%B%n--END--", range]);
  const trailers = [];
  let sha = null;
  for (const line of msgs.split("\n")) {
    if (/^[0-9a-f]{40}$/.test(line)) { sha = line.slice(0, 7); continue; }
    const m = line.match(/^No-Shortcuts-Allow:\s*([a-z-]+)(?:\s+(?!-)(\S+))?\s*[-:\u2014]\s*(.{10,})$/i);
    if (m) trailers.push({ rule: m[1].toLowerCase(), path: m[2] || null, reason: m[3].trim(), sha });
  }
  for (let i = findings.length - 1; i >= 0; i--) {
    const f = findings[i];
    const t = trailers.find((t) => t.rule === f.rule && (!t.path || t.path === f.file));
    if (t) {
      allowedByTrailer.push({ ...f, allowedBy: t.sha, reason: t.reason });
      findings.splice(i, 1);
    }
  }
} catch {
  // No commits in range (e.g. auditing only uncommitted work): nothing to apply.
}

// ---------- report ----------
// A fallback that returns the error itself ({ error: ... }, "fetch failed: ...") reports the failure; it isn't invented data.
for (let i = findings.length - 1; i >= 0; i--) {
  const f = findings[i];
  if (f.rule === "fabricated-fallback" && /return\b[^]*\b(err|errors?|fail(ed|ure)?|exception|invalid)\b/i.test(f.code)) findings.splice(i, 1);
}
// A fallback that returns a bare sentinel word ("none", "unknown", "n/a") is a silent fallback, not invented data.
for (const f of findings) {
  if (f.rule !== "fabricated-fallback") continue;
  const m = f.code.match(/return\s+(['"])([^'"]*)\1\s*;?\s*\}?\s*$/);
  if (m && /^[a-z_\-\/ ]{0,12}$/i.test(m[2]) && !/\d/.test(m[2])) {
    f.severity = "medium";
    f.rule = "silent-fallback";
    f.message = "Any error is silently replaced with a placeholder value.";
  }
}
// A hardcoded-expectation already covers the weaker returns-test-literal finding on the same line.
const hardcodedAt = new Set(findings.filter((f) => f.rule === "hardcoded-expectation").map((f) => `${f.file}:${f.line}`));
for (let i = findings.length - 1; i >= 0; i--) {
  if (findings[i].rule === "returns-test-literal" && hardcodedAt.has(`${findings[i].file}:${findings[i].line}`)) findings.splice(i, 1);
}
findings.sort((a, b) => RANK[b.severity] - RANK[a.severity] || a.file.localeCompare(b.file) || a.line - b.line);
const failing = findings.filter((f) => RANK[f.severity] >= RANK[FAIL_ON]);
const verdict = failing.length ? "SHORTCUT-FLAGGED" : "PASS";

if (AS_JSON) {
  console.log(JSON.stringify({ verdict, base: BASE, failOn: FAIL_ON, findings, allowedByTrailer }, null, 2));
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
  if (allowedByTrailer.length) {
    lines.push("", `Approved exceptions (commit trailer \`No-Shortcuts-Allow\`): ${allowedByTrailer.length}`);
    for (const a of allowedByTrailer) lines.push(`- ${a.rule} ${a.file} (commit ${a.allowedBy}): ${a.reason}`);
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
