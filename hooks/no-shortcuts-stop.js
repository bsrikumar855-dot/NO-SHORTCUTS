#!/usr/bin/env node
// .claude/hooks/no-shortcuts-stop.js
// Stop hook for Claude Code. When the agent tries to finish, audits everything it changed
// (committed, uncommitted and untracked, vs the merge-base with main) and, if shortcuts are
// found, blocks the stop and sends the findings back so the agent fixes them.
//
// Loop-safe: blocks at most NO_SHORTCUTS_STOP_MAX times per session (default 2), then lets the
// agent stop and shows the user a warning instead.
// Fails open: no git, no audit script, or an audit error never blocks.
//
// Env:
//   NO_SHORTCUTS_STOP_FAIL_ON  critical | high | medium   (default high)
//   NO_SHORTCUTS_STOP_MAX      max blocks per session      (default 2)
//   NO_SHORTCUTS_BASE          base ref to diff against    (default: merge-base with main/master)

const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const FAIL_ON = process.env.NO_SHORTCUTS_STOP_FAIL_ON || "high";
const MAX_BLOCKS = Math.max(0, parseInt(process.env.NO_SHORTCUTS_STOP_MAX || "2", 10) || 0);

function done(obj) {
  if (obj) process.stdout.write(JSON.stringify(obj));
  process.exit(0);
}

function gitOut(cwd, argv) {
  try {
    return execFileSync("git", argv, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

function resolveBase(cwd) {
  if (process.env.NO_SHORTCUTS_BASE) return process.env.NO_SHORTCUTS_BASE;
  for (const ref of ["origin/main", "main", "origin/master", "master"]) {
    if (gitOut(cwd, ["rev-parse", "--verify", "-q", ref]) === null) continue;
    const mb = gitOut(cwd, ["merge-base", "HEAD", ref]);
    if (mb) return mb;
  }
  return gitOut(cwd, ["rev-parse", "--verify", "-q", "HEAD"]) ? "HEAD" : null;
}

function findAudit(cwd) {
  const candidates = [
    path.join(__dirname, "no-shortcuts-audit.js"),
    path.join(cwd, "scripts", "no-shortcuts-audit.js"),
    path.join(__dirname, "..", "scripts", "no-shortcuts-audit.js"),
  ];
  return candidates.find((p) => fs.existsSync(p)) || null;
}

function counterFile(sessionId) {
  const safe = String(sessionId || "nosession").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80) || "nosession";
  return path.join(os.tmpdir(), `no-shortcuts-stop-${safe}.count`);
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let input = {};
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    done();
  }

  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();
  const root = gitOut(cwd, ["rev-parse", "--show-toplevel"]);
  if (!root) done();

  const audit = findAudit(root);
  if (!audit) done();

  const base = resolveBase(root);
  if (!base) done();

  const r = spawnSync(process.execPath, [audit, "--base", base, "--worktree", "--json", "--fail-on", FAIL_ON], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, GITHUB_ACTIONS: "", GITHUB_STEP_SUMMARY: "" },
  });
  if (r.status === 0) {
    try { fs.unlinkSync(counterFile(input.session_id)); } catch {}
    done();
  }
  if (r.status !== 1) done(); // 2 or anything else = could not audit: never block on our own failure

  let report;
  try {
    report = JSON.parse(r.stdout);
  } catch {
    done();
  }
  const RANK = { critical: 3, high: 2, medium: 1 };
  const failing = report.findings.filter((f) => RANK[f.severity] >= RANK[FAIL_ON]);
  if (!failing.length) done();

  const list = failing
    .slice(0, 15)
    .map((f) => `- [${f.severity.toUpperCase()}] ${f.rule} at ${f.line ? `${f.file}:${f.line}` : f.file}: ${f.message}${f.code ? `\n    ${f.code}` : ""}`)
    .join("\n");
  const more = failing.length > 15 ? `\n- ...and ${failing.length - 15} more` : "";

  const cf = counterFile(input.session_id);
  let count = 0;
  try {
    count = parseInt(fs.readFileSync(cf, "utf8"), 10) || 0;
  } catch {}

  if (count >= MAX_BLOCKS) {
    try { fs.unlinkSync(cf); } catch {}
    done({
      systemMessage:
        `no-shortcuts: ${failing.length} shortcut finding(s) remain after ${MAX_BLOCKS} fix attempt(s). Review before merging:\n${list}${more}`,
    });
  }

  try { fs.writeFileSync(cf, String(count + 1)); } catch {}

  // Resolve both to real paths: on Windows git reports long names while __dirname can be an 8.3 short name.
  const real = (p) => { try { return fs.realpathSync.native(p); } catch { return path.resolve(p); } };
  let auditRel = path.relative(real(root), real(audit));
  if (auditRel.startsWith("..") || path.isAbsolute(auditRel)) auditRel = real(audit);
  auditRel = auditRel.split(path.sep).join("/");
  if (/\s/.test(auditRel)) auditRel = JSON.stringify(auditRel);
  const auditCmd = `node ${auditRel} --base ${base} --worktree`;
  let testCmd = null;
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
    if (pkg.scripts && pkg.scripts.test) testCmd = "npm test";
  } catch {}
  if (!testCmd && ["pytest.ini", "pyproject.toml", "setup.cfg", "conftest.py"].some((f) => fs.existsSync(path.join(root, f))))
    testCmd = "pytest";

  done({
    decision: "block",
    reason:
      `no-shortcuts audit found ${failing.length} shortcut(s) in your changes. You are not done yet.\n\n${list}${more}\n\n` +
      "1. Fix each one properly: compute real results instead of hardcoding, surface errors instead of swallowing them, " +
      "and do not edit, skip or delete tests to make findings disappear. If a line is genuinely intended, add the comment " +
      "`no-shortcuts: allow <specific reason>` on it and explain why in your final report.\n" +
      `2. Re-run the audit yourself and confirm it passes:  ${auditCmd}\n` +
      (testCmd
        ? `3. Run the project's tests and read the result:  ${testCmd}\n`
        : "3. Find and run the project's tests (check package.json, pytest config, Makefile) and read the result. Don't claim there are none without looking.\n") +
      "4. Report with the no-shortcuts verdict format, quoting the real output of both commands. Do not claim anything you did not run in this turn.",
  });
});
