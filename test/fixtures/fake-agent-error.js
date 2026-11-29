// Stand-in agent whose session fails the way an auth/network error does: "success" subtype, error reason.
process.stdin.resume();
process.stdin.on("end", () => {
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", terminal_reason: "api_error", result: "Authentication error", total_cost_usd: 0, permission_denials: [] }) + "\n");
});
