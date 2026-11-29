const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { ROOT, tmpDir, write, runNode } = require("./helpers");

const INSTALL = path.join(ROOT, "scripts", "install.js");

const read = (dir, rel) => fs.readFileSync(path.join(dir, rel), "utf8");
const exists = (dir, rel) => fs.existsSync(path.join(dir, rel));

test("installs all three layers into an empty project", () => {
  const dir = tmpDir("install");
  const r = runNode(INSTALL, [dir]);
  assert.equal(r.code, 0, r.stderr);
  for (const rel of [
    ".claude/skills/no-shortcuts/SKILL.md",
    ".claude/hooks/no-shortcuts-guard.js",
    ".claude/hooks/no-shortcuts-stop.js",
    ".claude/hooks/no-shortcuts-audit.js",
    ".claude/settings.json",
    "scripts/no-shortcuts-audit.js",
    ".github/workflows/no-shortcuts.yml",
  ]) {
    assert.ok(exists(dir, rel), `missing ${rel}`);
  }
  const settings = JSON.parse(read(dir, ".claude/settings.json"));
  assert.match(settings.hooks.PreToolUse[0].hooks[0].command, /no-shortcuts-guard\.js/);
});

test("merges into existing settings without losing keys, and is idempotent", () => {
  const dir = tmpDir("install");
  const existing = {
    model: "opus",
    permissions: { allow: ["Bash(npm test)"] },
    hooks: { PreToolUse: [{ matcher: "Bash", hooks: [{ type: "command", command: "echo other" }] }], Stop: [] },
  };
  write(dir, ".claude/settings.json", JSON.stringify(existing));
  assert.equal(runNode(INSTALL, [dir]).code, 0);
  assert.equal(runNode(INSTALL, [dir]).code, 0);
  const s = JSON.parse(read(dir, ".claude/settings.json"));
  assert.equal(s.model, "opus");
  assert.deepEqual(s.permissions, existing.permissions);
  assert.equal(s.hooks.PreToolUse.length, 2, "existing hook kept, guard added once");
  assert.equal(s.hooks.Stop.length, 1, "Stop audit added once to the existing (empty) Stop list");
  assert.match(s.hooks.Stop[0].hooks[0].command, /no-shortcuts-stop\.js/);
});

test("does not overwrite existing files without --force", () => {
  const dir = tmpDir("install");
  write(dir, "scripts/no-shortcuts-audit.js", "// my edited copy\n");
  const r = runNode(INSTALL, [dir]);
  assert.equal(r.code, 0);
  assert.equal(read(dir, "scripts/no-shortcuts-audit.js"), "// my edited copy\n");
  assert.match(r.stdout, /skipped\s+scripts\/no-shortcuts-audit\.js/);
  assert.equal(runNode(INSTALL, [dir, "--force"]).code, 0);
  assert.notEqual(read(dir, "scripts/no-shortcuts-audit.js"), "// my edited copy\n");
});

test("--no-stop skips the Stop hook", () => {
  const dir = tmpDir("install");
  assert.equal(runNode(INSTALL, [dir, "--no-stop", "--no-ci", "--no-skill"]).code, 0);
  assert.ok(!exists(dir, ".claude/hooks/no-shortcuts-stop.js"));
  const s = JSON.parse(read(dir, ".claude/settings.json"));
  assert.equal(s.hooks.Stop, undefined);
  assert.equal(s.hooks.PreToolUse.length, 1);
});

test("--no-ci and --no-skill limit what is installed", () => {
  const dir = tmpDir("install");
  assert.equal(runNode(INSTALL, [dir, "--no-ci", "--no-skill"]).code, 0);
  assert.ok(exists(dir, ".claude/hooks/no-shortcuts-guard.js"));
  assert.ok(!exists(dir, "scripts/no-shortcuts-audit.js"));
  assert.ok(!exists(dir, ".claude/skills/no-shortcuts/SKILL.md"));
});

test("refuses a malformed settings.json instead of clobbering it", () => {
  const dir = tmpDir("install");
  write(dir, ".claude/settings.json", "{ not json");
  const r = runNode(INSTALL, [dir, "--no-ci", "--no-skill"]);
  assert.equal(r.code, 2);
  assert.equal(read(dir, ".claude/settings.json"), "{ not json");
});

test("missing target exits 2", () => {
  assert.equal(runNode(INSTALL, []).code, 2);
  assert.equal(runNode(INSTALL, ["/definitely/not/here"]).code, 2);
});
