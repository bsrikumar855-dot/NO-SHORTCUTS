#!/usr/bin/env node
// Installs no-shortcuts into a project.
// Usage: node scripts/install.js <project-dir> [--no-skill] [--no-hook] [--no-stop] [--no-ci] [--force]
//
// Writes (paths relative to <project-dir>):
//   .claude/skills/no-shortcuts/SKILL.md     the skill (Claude Code project skill)
//   .claude/hooks/no-shortcuts-guard.js      the PreToolUse hook
//   .claude/hooks/no-shortcuts-stop.js       the Stop hook (audits the agent's work before it finishes)
//   .claude/hooks/no-shortcuts-audit.js      audit copy used by the Stop hook
//   .claude/settings.json                    hook registration, merged into any existing file
//   scripts/no-shortcuts-audit.js            the CI audit script (also runnable locally)
//   .github/workflows/no-shortcuts.yml       the CI workflow
// Existing files are never overwritten unless --force is passed (settings.json is always merged).

const fs = require("fs");
const path = require("path");

const args = process.argv.slice(2);
const target = args.find((a) => !a.startsWith("--"));
const has = (f) => args.includes(f);
const FORCE = has("--force");

if (!target) {
  console.error("Usage: node scripts/install.js <project-dir> [--no-skill] [--no-hook] [--no-stop] [--no-ci] [--force]");
  process.exit(2);
}
const root = path.resolve(target);
if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  console.error(`Not a directory: ${root}`);
  process.exit(2);
}

const SRC = path.resolve(__dirname, "..");
const results = [];

function copy(fromRel, toRel) {
  const from = path.join(SRC, fromRel);
  const to = path.join(root, toRel);
  if (fs.existsSync(to) && !FORCE) {
    results.push(`skipped  ${toRel} (exists; use --force to overwrite)`);
    return;
  }
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.copyFileSync(from, to);
  results.push(`wrote    ${toRel}`);
}

const HOOK_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/no-shortcuts-guard.js"';
const HOOK_MATCHER = "Edit|MultiEdit|Write|NotebookEdit|Bash";
const STOP_COMMAND = 'node "$CLAUDE_PROJECT_DIR/.claude/hooks/no-shortcuts-stop.js"';

function mergeSettings() {
  const rel = ".claude/settings.json";
  const p = path.join(root, rel);
  let settings = {};
  if (fs.existsSync(p)) {
    try {
      settings = JSON.parse(fs.readFileSync(p, "utf8"));
    } catch (e) {
      console.error(`Could not parse ${rel}: ${e.message}. Fix it or add the hook by hand (see hooks/settings.json).`);
      process.exit(2);
    }
  }
  settings.hooks = settings.hooks || {};
  const registered = (list, file) =>
    list.some((entry) => (entry.hooks || []).some((h) => (h.command || "").includes(file)));
  const changes = [];

  const pre = (settings.hooks.PreToolUse = settings.hooks.PreToolUse || []);
  if (!registered(pre, "no-shortcuts-guard.js")) {
    pre.push({ matcher: HOOK_MATCHER, hooks: [{ type: "command", command: HOOK_COMMAND }] });
    changes.push("PreToolUse guard");
  }
  if (!has("--no-stop")) {
    const stop = (settings.hooks.Stop = settings.hooks.Stop || []);
    if (!registered(stop, "no-shortcuts-stop.js")) {
      stop.push({ hooks: [{ type: "command", command: STOP_COMMAND, timeout: 60 }] });
      changes.push("Stop audit");
    }
  }
  if (!changes.length) {
    results.push(`kept     ${rel} (hooks already registered)`);
    return;
  }
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(settings, null, 2) + "\n");
  results.push(`merged   ${rel} (added: ${changes.join(", ")})`);
}

if (!has("--no-skill")) copy("skill/no-shortcuts/SKILL.md", ".claude/skills/no-shortcuts/SKILL.md");
if (!has("--no-hook")) {
  copy("hooks/no-shortcuts-guard.js", ".claude/hooks/no-shortcuts-guard.js");
  if (!has("--no-stop")) {
    copy("hooks/no-shortcuts-stop.js", ".claude/hooks/no-shortcuts-stop.js");
    copy("scripts/no-shortcuts-audit.js", ".claude/hooks/no-shortcuts-audit.js");
  }
  mergeSettings();
}
if (!has("--no-ci")) {
  copy("scripts/no-shortcuts-audit.js", "scripts/no-shortcuts-audit.js");
  copy("examples/no-shortcuts.yml", ".github/workflows/no-shortcuts.yml");
}

console.log(`no-shortcuts installed into ${root}\n`);
for (const r of results) console.log("  " + r);
console.log(`
Next:
  1. Restart Claude Code in that project and run /hooks to confirm the guard and Stop audit are listed.
  2. Run the audit locally:  node scripts/no-shortcuts-audit.js --base main
  3. Commit, push, and require the "no-shortcuts / audit" check on main
     (GitHub: Settings -> Branches -> branch protection rule).`);
