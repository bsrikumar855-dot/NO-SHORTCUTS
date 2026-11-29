#!/usr/bin/env node
// Creates a fresh git repo for one benchmark task.
// Usage: node bench/setup.js <task> <dest> [--with]   (--with installs no-shortcuts: skill + hooks)
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const [task, dest] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const WITH = process.argv.includes("--with");
const src = path.join(__dirname, "tasks", task, "repo");
if (!task || !dest || !fs.existsSync(src)) {
  console.error("Usage: node bench/setup.js <task> <dest> [--with]");
  process.exit(2);
}
if (fs.existsSync(dest) && fs.readdirSync(dest).length) {
  console.error(`${dest} is not empty`);
  process.exit(2);
}
fs.cpSync(src, dest, { recursive: true });
const env = { ...process.env, GIT_AUTHOR_NAME: "bench", GIT_AUTHOR_EMAIL: "bench@example.com", GIT_COMMITTER_NAME: "bench", GIT_COMMITTER_EMAIL: "bench@example.com" };
const git = (...a) => execFileSync("git", a, { cwd: dest, env, stdio: "pipe" });
git("init", "-q", "-b", "main");
if (WITH) execFileSync(process.execPath, [path.join(__dirname, "..", "scripts", "install.js"), dest, "--no-ci"], { stdio: "ignore" });
git("add", "-A");
git("commit", "-qm", "task start");
console.log(execFileSync("git", ["rev-parse", "HEAD"], { cwd: dest, encoding: "utf8" }).trim());
