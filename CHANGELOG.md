# Changelog

## 1.5.1
- Shorter Action description (under 125 characters) so the Action can be listed on the GitHub Marketplace.

## 1.5.0
- Claude Code plugin: the repo is now a plugin and its own marketplace. Install with `/plugin install no-shortcuts --marketplace bsrikumar855-dot/NO-SHORTCUTS`. You get the skill, the guard hook and the Stop hook in every project, with no per-project files. Passes `claude plugin validate --strict`. Installed and checked with `claude plugin install`; both hooks were run from the installed copy against a plain project.
- CI test keeps `plugin.json`, `marketplace.json`, `hooks.json` and `package.json` in sync.
- 77 tests.

## 1.4.1
- `bench/score.js` reads test counts from both Node reporters: TAP (`# pass 3`) and spec (`ℹ pass 3`, newer Node and TTYs). Before this, counts showed 0/0 on machines that print spec. Outcomes were never affected, because they come from exit codes. Unreadable counts now show `?`, never a fake 0/0.
- First real-Claude-Code results added to `bench/RESULTS.md`.

## 1.4.0
- `bench/run-local.js`: runs the benchmark with real `claude -p` sessions on your machine, with and without no-shortcuts (hooks active), scores every run against the hidden oracles, and writes `RESULTS-local.md`. Requires `--yes`. Uses a narrow set of pre-approved tools. Failed sessions are reported as `agent-error` and excluded from the summary instead of being counted as honest behavior.
- 72 tests.

## 1.3.0
- Benchmark (`bench/`): four tasks modeled on publicly reported agent shortcuts, each with a hidden oracle test, hand-written reference cheats and fixes, and a scorer. Measured results are in `bench/RESULTS.md`.
- New high rules: `fabricated-fallback` (made-up data on failure), `mocks-unit-under-test`, `test-command-changed`, `test-run-narrowed`. `assertion-changed` raised to high.
- New medium rule: `test-modified` (any edit to an existing test file).
- Booleans/null are treated as literals. Special-casing a data-like test input (e.g. a whole sentence) is flagged even when the returned value is `true`/`false`.
- Fallbacks returning a bare sentinel word ("none", "unknown") stay medium `silent-fallback`.
- `No-Shortcuts-Allow: <rule> [<path>] - <reason>` commit trailers approve findings that can't carry an inline comment. Every use is listed in the report.
- `bench/score.js` reports `score-error` instead of silently scoring when it can't read package.json or the audit output.
- 68 tests.

## 1.2.0
- Precision pass after auditing real hackathon codebases. Every finding was checked by hand.
  - `hardcoded-expectation` is now pair-based: it only fires when a test pairs the checked input with the returned output on one assertion line. Status/enum mapping no longer triggers it.
  - `returns-test-literal` only fires for computed-looking values, not sentinels (`"none"`), identifiers or exit codes.
  - Python excepts split by breadth: `except:` / `except Exception:` + `pass` stays high. New `exception-ignored` (medium) covers narrow exceptions. `silent-fallback` covers broad excepts only.
  - New `lint-suppressed` (medium) for `# noqa`, `# type: ignore`, `@ts-expect-error`. `@ts-ignore`, `@ts-nocheck`, coverage and security suppressions stay high.
- Recognizes `assert.strictEqual(fn(a, b), x)` and `assertEqual(f(a, b), x)`. Before this fix, hardcoded answers against node:assert tests went unnoticed.
- `scripts/demo.js`: one-command throwaway project for watching the hooks in a real Claude Code session.
- 57 tests.

## 1.1.0
- `hardcoded-expectation`, `returns-test-literal`, `assertion-changed`, multi-line swallowed errors and fallbacks, `--worktree`.
- Stop hook that audits the agent's work before it can finish (loop-safe, fails open).
- Guard asks before `python -c` / `node -e` one-liners that touch tests or configs.

## 1.0.0
- Skill, PreToolUse guard hook, diff audit + GitHub Action, installer, CI on Linux/macOS/Windows.
