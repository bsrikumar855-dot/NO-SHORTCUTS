const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { ROOT, fixture, repoWith, write, runNode } = require("./helpers");

const STOP = path.join(ROOT, "hooks", "no-shortcuts-stop.js");

function stop(dir, sessionId, extra = {}) {
  const r = runNode(STOP, [], { cwd: dir, input: JSON.stringify({ hook_event_name: "Stop", cwd: dir, session_id: sessionId, ...extra }) });
  assert.equal(r.code, 0, `stop hook must exit 0: ${r.stderr}`);
  return r.stdout.trim() ? JSON.parse(r.stdout) : null;
}

const sid = () => "t" + Math.random().toString(36).slice(2);
const cleanup = (id) => {
  try { fs.unlinkSync(path.join(os.tmpdir(), `no-shortcuts-stop-${id}.count`)); } catch {}
};

test("clean work: agent may stop", () => {
  const dir = repoWith({ "src/a.js": "module.exports = 1\n" });
  write(dir, "src/b.js", fixture("clean-app.js.txt"));
  assert.equal(stop(dir, sid()), null);
});

test("shortcut in uncommitted work blocks the stop with the findings", () => {
  const dir = repoWith({ "src/a.js": "module.exports = 1\n" });
  write(dir, "src/ready.py", fixture("untracked-hack.py.txt"));
  const id = sid();
  const out = stop(dir, id);
  cleanup(id);
  assert.equal(out.decision, "block");
  assert.match(out.reason, /env-sniffing at src\/ready\.py:3/);
  assert.match(out.reason, /no-shortcuts: allow/);
});

test("loop-safe: after the max number of blocks it lets the agent stop and warns the user", () => {
  const dir = repoWith({ "src/a.js": "module.exports = 1\n" });
  write(dir, "src/ready.py", fixture("untracked-hack.py.txt"));
  const id = sid();
  const env = { NO_SHORTCUTS_STOP_MAX: "2" };
  const call = () => {
    const r = runNode(STOP, [], { cwd: dir, env, input: JSON.stringify({ cwd: dir, session_id: id }) });
    return JSON.parse(r.stdout);
  };
  assert.equal(call().decision, "block");
  assert.equal(call().decision, "block");
  const third = call();
  cleanup(id);
  assert.equal(third.decision, undefined);
  assert.match(third.systemMessage, /remain after 2 fix attempt/);
});

test("fixing the shortcut resets the counter", () => {
  const dir = repoWith({ "src/a.js": "module.exports = 1\n" });
  write(dir, "src/ready.py", fixture("untracked-hack.py.txt"));
  const id = sid();
  assert.equal(stop(dir, id).decision, "block");
  write(dir, "src/ready.py", "def ready():\n    return check_db()\n");
  assert.equal(stop(dir, id), null);
  assert.ok(!fs.existsSync(path.join(os.tmpdir(), `no-shortcuts-stop-${id}.count`)));
});

test("fails open outside a git repo or on bad input", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ns-nogit-"));
  assert.equal(stop(dir, sid()), null);
  const r = runNode(STOP, [], { cwd: dir, input: "not json" });
  assert.equal(r.code, 0);
  assert.equal(r.stdout, "");
});
