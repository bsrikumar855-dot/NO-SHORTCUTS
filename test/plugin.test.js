// The repo doubles as a Claude Code plugin and marketplace. Keep its manifests valid and in sync.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { ROOT } = require("./helpers");

const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), "utf8"));

test("plugin manifest, marketplace and package agree", () => {
  const plugin = read(".claude-plugin/plugin.json");
  const market = read(".claude-plugin/marketplace.json");
  const pkg = read("package.json");
  assert.equal(plugin.name, "no-shortcuts");
  assert.equal(plugin.version, pkg.version, "plugin.json version must match package.json");
  assert.ok(market.owner && market.owner.name);
  const entry = market.plugins.find((p) => p.name === plugin.name);
  assert.ok(entry, "marketplace lists the plugin");
  assert.equal(entry.source, ".");
});

test("plugin skill path exists and holds SKILL.md with frontmatter", () => {
  const plugin = read(".claude-plugin/plugin.json");
  for (const dir of plugin.skills) {
    const skill = path.join(ROOT, dir, "no-shortcuts", "SKILL.md");
    assert.ok(fs.existsSync(skill), skill);
    assert.match(fs.readFileSync(skill, "utf8"), /^---\r?\nname: no-shortcuts\r?\ndescription: .+\r?\n---/);
  }
});

test("every hook command points at a script that exists", () => {
  const hooks = read("hooks/hooks.json").hooks;
  const commands = Object.values(hooks).flat().flatMap((m) => m.hooks.map((h) => h.command));
  assert.ok(commands.length >= 2);
  for (const c of commands) {
    const m = c.match(/\$\{CLAUDE_PLUGIN_ROOT\}\/([^"]+)/);
    assert.ok(m, `uses CLAUDE_PLUGIN_ROOT: ${c}`);
    assert.ok(fs.existsSync(path.join(ROOT, m[1])), m[1]);
  }
});
