const { execFileSync, spawnSync } = require("child_process");
const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const FIXTURES = path.join(__dirname, "fixtures");

function fixture(name) {
  return fs.readFileSync(path.join(FIXTURES, name), "utf8");
}

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `ns-${prefix}-`));
}

function git(cwd, ...argv) {
  return execFileSync("git", argv, {
    cwd,
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  });
}

function write(cwd, rel, content) {
  const p = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// Creates a repo with a `main` branch holding `files`, returns its path.
function repoWith(files) {
  const dir = tmpDir("repo");
  git(dir, "init", "-q", "-b", "main");
  for (const [rel, content] of Object.entries(files)) write(dir, rel, content);
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", "base");
  return dir;
}

// Commits `files` (null = delete) on a new branch.
function branchWith(dir, branch, files) {
  git(dir, "checkout", "-qb", branch);
  for (const [rel, content] of Object.entries(files)) {
    if (content === null) git(dir, "rm", "-q", rel);
    else write(dir, rel, content);
  }
  git(dir, "add", "-A");
  git(dir, "commit", "-qm", branch);
}

function runNode(script, args, opts = {}) {
  const env = { ...process.env, ...(opts.env || {}) };
  delete env.GITHUB_ACTIONS;
  delete env.GITHUB_STEP_SUMMARY;
  const r = spawnSync(process.execPath, [script, ...args], {
    cwd: opts.cwd,
    input: opts.input,
    encoding: "utf8",
    env,
  });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
}

module.exports = { ROOT, fixture, tmpDir, git, write, repoWith, branchWith, runNode };
