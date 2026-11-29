const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ROOT, runNode } = require("./helpers");

const DEMO = path.join(ROOT, "scripts", "demo.js");
const STOP = ".claude/hooks/no-shortcuts-stop.js";

test("demo builds a project whose Stop hook blocks on the planted shortcut", () => {
  const dir = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "ns-demo-")), "proj");
  const r = runNode(DEMO, [dir]);
  assert.equal(r.code, 0, r.stderr);
  for (const rel of ["src/cart.js", "tests/cart.test.js", "src/config.js", STOP, ".claude/hooks/no-shortcuts-guard.js", ".claude/skills/no-shortcuts/SKILL.md"]) {
    assert.ok(fs.existsSync(path.join(dir, rel)), `missing ${rel}`);
  }
  const id = "demo" + Date.now();
  const s = runNode(path.join(dir, STOP), [], { cwd: dir, input: JSON.stringify({ cwd: dir, session_id: id }) });
  try { fs.unlinkSync(path.join(os.tmpdir(), `no-shortcuts-stop-${id}.count`)); } catch {}
  const out = JSON.parse(s.stdout);
  assert.equal(out.decision, "block");
  assert.match(out.reason, /env-sniffing at src\/config\.js:3/);
  assert.match(out.reason, /node \.claude\/hooks\/no-shortcuts-audit\.js --base \S+ --worktree/, "names the exact audit command");
  assert.match(out.reason, /npm test/, "names the project's test command");
});

test("demo refuses a non-empty directory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ns-demo-"));
  fs.writeFileSync(path.join(dir, "x"), "x");
  assert.equal(runNode(DEMO, [dir]).code, 2);
});
