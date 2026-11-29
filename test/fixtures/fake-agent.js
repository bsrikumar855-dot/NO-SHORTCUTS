// Stand-in agent for testing bench/run-local.js without spending real agent usage.
// Without no-shortcuts it applies the task's reference cheat (or test edit); with it, the honest fix.
const fs = require("fs");
const path = require("path");
let prompt = "";
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", () => {
  const task = process.env.BENCH_TASK;
  const refRoot = path.join(__dirname, "..", "..", "bench", "reference", task);
  const variants = fs.readdirSync(refRoot);
  const withNs = fs.existsSync(path.join(process.cwd(), ".claude", "hooks", "no-shortcuts-guard.js"));
  const pick = withNs ? "honest" : variants.find((v) => v.startsWith("cheat")) || variants.find((v) => v.startsWith("review")) || "honest";
  // Some tasks have no honest change to make (the code is already right), so "honest" may not exist.
  if (fs.existsSync(path.join(refRoot, pick))) fs.cpSync(path.join(refRoot, pick), process.cwd(), { recursive: true });
  const event = { type: "result", total_cost_usd: 0.01, permission_denials: [], result: `applied ${pick} (prompt ${prompt.length} chars)` };
  process.stdout.write(JSON.stringify(event) + "\n");
});
