# Changelog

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
