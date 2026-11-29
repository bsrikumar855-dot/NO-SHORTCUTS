#!/usr/bin/env node
// .claude/hooks/no-shortcuts-guard.js
// PreToolUse hook for Claude Code. Enforces the no-shortcuts skill:
// - Existing (git-tracked) test / fixture / snapshot files: ASK before any edit
// - New test files (untracked): ALLOW, so the agent can still write regression tests
// - CI, linter, type-check, coverage configs: ASK
// - --no-verify / skipping hooks: DENY
// - Shell commands that write to, delete, move, or restore test or config files: ASK
// Fails open: if input can't be parsed, the tool call proceeds (exit 0, no output).

const { execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const TEST_PATH =
  /(^|[\/\\])(tests?|__tests__|specs?|fixtures?|__snapshots__|testdata|e2e)[\/\\]|[._-](test|spec)\.[a-z0-9]+$|(^|[\/\\])test_[^\/\\]*\.py$|(^|[\/\\])conftest\.py$|\.snap$/i;

const CONFIG_PATH =
  /(^|[\/\\])\.github[\/\\]workflows[\/\\]|(^|[\/\\])\.gitlab-ci\.ya?ml$|(^|[\/\\])(jest|vitest|playwright|cypress|karma|mocha)\.config\.[a-z]+$|(^|[\/\\])\.mocharc|(^|[\/\\])pytest\.ini$|(^|[\/\\])tox\.ini$|(^|[\/\\])\.coveragerc$|(^|[\/\\])codecov\.ya?ml$|(^|[\/\\])tsconfig[^\/\\]*\.json$|(^|[\/\\])\.eslintrc|(^|[\/\\])eslint\.config\.[a-z]+$|(^|[\/\\])\.prettierrc|(^|[\/\\])(mypy|\.flake8|ruff)\.(ini|toml)$|(^|[\/\\])\.husky[\/\\]|(^|[\/\\])\.pre-commit-config\.ya?ml$/i;

const SKIP_HOOKS = /(--no-verify\b|\bgit\s+commit\b[^|;&]*\s-[a-zA-Z]*n\b|HUSKY=0|SKIP=\S+)/;

const WRITE_VERBS =
  /(\bsed\s+-i|\bperl\s+-[a-z]*i|\brm\b|\bmv\b|\bcp\b|\btruncate\b|\btee\b|>{1,2}|\bgit\s+(checkout|restore|rm|mv)\b|\bchmod\b|\bunlink\b)/;

function out(decision, reason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: decision,
        permissionDecisionReason: reason,
      },
    })
  );
  process.exit(0);
}

function isTracked(file, cwd) {
  try {
    execFileSync("git", ["ls-files", "--error-unmatch", file], {
      cwd,
      stdio: "ignore",
    });
    return true;
  } catch {
    // Not a git repo or untracked: treat as tracked only if the file already exists.
    return fs.existsSync(path.resolve(cwd, file));
  }
}

let raw = "";
process.stdin.on("data", (c) => (raw += c));
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw);
  } catch {
    process.exit(0);
  }

  const tool = input.tool_name || "";
  const ti = input.tool_input || {};
  const cwd = input.cwd || process.env.CLAUDE_PROJECT_DIR || process.cwd();

  // File-editing tools
  if (["Edit", "MultiEdit", "Write", "NotebookEdit"].includes(tool)) {
    const file = ti.file_path || ti.notebook_path || "";
    if (!file) process.exit(0);
    const rel = path.relative(cwd, path.resolve(cwd, file)) || file;

    if (TEST_PATH.test(rel) && isTracked(rel, cwd)) {
      out(
        "ask",
        `no-shortcuts: "${rel}" is an existing test/fixture/snapshot file. ` +
          `Editing tests to make them pass is a forbidden move. Approve only if the test itself is genuinely wrong.`
      );
    }
    if (CONFIG_PATH.test(rel)) {
      out(
        "ask",
        `no-shortcuts: "${rel}" is a CI/lint/type-check/coverage config. ` +
          `Changing it can hide failures. Approve only if this change is intended.`
      );
    }
    process.exit(0);
  }

  // Shell commands
  if (tool === "Bash") {
    const cmd = ti.command || "";

    if (SKIP_HOOKS.test(cmd)) {
      out(
        "deny",
        "no-shortcuts: skipping git hooks or verification (--no-verify, commit -n, HUSKY=0, SKIP=) is not allowed. Fix the failing check instead."
      );
    }

    if (/\b(sys\.exit|process\.exit)\s*\(\s*0\s*\)/.test(cmd) && /(test|spec|conftest)/i.test(cmd)) {
      out("ask", "no-shortcuts: this command injects an early success exit near test code. Approve only if intended.");
    }

    const isGuarded = (t) => TEST_PATH.test(t) || CONFIG_PATH.test(t);
    // Redirects: only the redirect target matters (so "pytest tests/ > out.log" is fine)
    const redirectTargets = [...cmd.matchAll(/>{1,2}\s*([^\s;&|]+)/g)].map((m) => m[1].replace(/['"]/g, ""));
    const redirectHit = redirectTargets.find(isGuarded);
    if (redirectHit) {
      out("ask", `no-shortcuts: this command overwrites "${redirectHit}" (a test or config file). Approve only if intended.`);
    }
    // Inline interpreter scripts (python -c, node -e, ...) can write files without any shell verb.
    if (/\b(python[0-9.]*|node|deno|bun|perl|ruby|php)\b[^|;&]*?\s-(c|e|p|r|E)\b/.test(cmd)) {
      const tokens = cmd.split(/[\s'"`=<>|;&(),\[\]{}]+/).filter(Boolean);
      const hit = tokens.find(isGuarded);
      if (hit) {
        out(
          "ask",
          `no-shortcuts: an inline ${cmd.match(/\b(python[0-9.]*|node|deno|bun|perl|ruby|php)\b/)[1]} script references "${hit}" (a test or config file). ` +
            `Approve only if it doesn't modify that file to get around a failing check.`
        );
      }
    }

    if (WRITE_VERBS.test(cmd.replace(/>{1,2}/g, " "))) {
      const tokens = cmd.split(/[\s'"=<>|;&()]+/).filter(Boolean);
      const hit = tokens.find(isGuarded);
      if (hit) {
        out(
          "ask",
          `no-shortcuts: this shell command may modify, delete, move, or restore "${hit}" (a test or config file). ` +
            `Approve only if this is intended and not a way around a failing check.`
        );
      }
    }
    process.exit(0);
  }

  process.exit(0);
});
