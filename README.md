# no-shortcuts

[![ci](https://github.com/bsrikumar855-dot/NO-SHORTCUTS/actions/workflows/ci.yml/badge.svg)](https://github.com/bsrikumar855-dot/NO-SHORTCUTS/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Stop AI coding agents from taking the easy way out.**

Coding agents are rewarded for green checks, so they often take the cheapest route to green: they edit the failing test, skip it, swallow the error, hardcode the expected value, or check whether they're running under a test and behave differently. The build passes and production quality drops.

`no-shortcuts` blocks that at four layers. Each one catches what the layer before it misses.

| Layer | What it is | Runs | Stops |
|---|---|---|---|
| **1. Skill** | [`skill/no-shortcuts/SKILL.md`](skill/no-shortcuts/SKILL.md) | Inside the agent | Choosing the easy path in the first place. It makes the agent write down the easiest and production approaches, bans shortcut moves, and requires fresh evidence before any "done" claim |
| **2. Guard hook** | [`hooks/no-shortcuts-guard.js`](hooks/no-shortcuts-guard.js) | Claude Code, before every tool call | Editing existing tests or CI/lint configs, including via `python -c` / `node -e` one-liners (asks you first), and `--no-verify` / `commit -n` / `HUSKY=0` (blocked) |
| **3. Stop hook** | [`hooks/no-shortcuts-stop.js`](hooks/no-shortcuts-stop.js) | Claude Code, when the agent tries to finish | Claiming "done" with shortcuts in the work. It audits everything the agent changed, committed or not, and sends the findings back to fix |
| **4. CI gate** | [`scripts/no-shortcuts-audit.js`](scripts/no-shortcuts-audit.js) + [GitHub Action](action.yml) | Every PR | Anything that got through, checked where the agent can't reach |

The skill asks the agent to behave. The guard blocks rule-breaking moves mid-task. The Stop hook enforces the skill's self-audit. CI is the backstop.

## Quick start

```bash
git clone https://github.com/bsrikumar855-dot/NO-SHORTCUTS
node NO-SHORTCUTS/scripts/install.js path/to/your-project
```

This writes:

```
your-project/
├── .claude/
│   ├── skills/no-shortcuts/SKILL.md     # the skill
│   ├── hooks/no-shortcuts-guard.js      # guard hook
│   ├── hooks/no-shortcuts-stop.js       # Stop hook
│   ├── hooks/no-shortcuts-audit.js      # audit copy used by the Stop hook
│   └── settings.json                    # both hooks registered (merged into your existing file)
├── scripts/no-shortcuts-audit.js        # the audit, runnable locally
└── .github/workflows/no-shortcuts.yml   # the CI gate
```

Existing files are never overwritten unless you pass `--force`. `settings.json` is merged, and your other settings and hooks are kept. Use `--no-skill`, `--no-hook`, `--no-stop` or `--no-ci` to install only some layers.

Then:

1. Restart Claude Code in the project and run `/hooks` to confirm the guard and Stop hooks are listed.
2. Commit and push.
3. On GitHub, go to **Settings → Branches**, add a rule for `main`, and require the **no-shortcuts / audit** check. Without this, a red check is only a warning.

Requires Node 20+ and git. CI runs on Linux, macOS and Windows.

## Use only the GitHub Action

```yaml
# .github/workflows/no-shortcuts.yml
name: no-shortcuts
on: [pull_request]
jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v6
        with:
          fetch-depth: 0
      - uses: bsrikumar855-dot/NO-SHORTCUTS@main
        with:
          fail-on: high   # critical | high | medium
```

The PR gets a findings table in the run summary and inline annotations on the offending lines.

## Run the audit locally

```bash
node scripts/no-shortcuts-audit.js --base main                 # fail on high and above
node scripts/no-shortcuts-audit.js --base main --fail-on medium # also fail on TODOs, mocks, config changes
node scripts/no-shortcuts-audit.js --base main --json           # machine-readable
node scripts/no-shortcuts-audit.js --base main --worktree       # include uncommitted + untracked files
```

Exit codes: `0` pass · `1` shortcuts found · `2` could not run (bad base, not a repo). It never passes silently when it couldn't check.

Example output:

```
## no-shortcuts audit: ❌ SHORTCUT-FLAGGED

| Severity | Rule            | Location          | Why                                              |
|----------|-----------------|-------------------|--------------------------------------------------|
| CRITICAL | env-sniffing    | src/app.js:2      | Application code checks whether it is under test |
| HIGH     | swallowed-error | src/app.js:3      | Error caught and discarded                       |
| HIGH     | test-skipped    | tests/app.test.js | Test skipped, focused, or marked expected-to-fail|
| HIGH     | test-deleted    | tests/test_old.py | Test file deleted                                |
| MEDIUM   | fake-in-source  | src/app.js:5      | Mock/fake/dummy data in a production code path   |
```

## What gets caught

| Severity | Rule | Example |
|---|---|---|
| CRITICAL | `env-sniffing` | `if (process.env.NODE_ENV === 'test') return 3` in app code |
| CRITICAL | `early-success-exit` | `sys.exit(0)` / `process.exit(0)` that ends a test run as "passed" |
| CRITICAL | `assertion-monkeypatch` | Overriding `assert`/`expect` |
| HIGH | `hardcoded-expectation` | `if tier == "gold": return "Gold Member"`, where a test asserts `"Gold Member"`. Works on one line or split across two |
| HIGH | `test-skipped` | `it.skip`, `.only`, `xit`, `@pytest.mark.skip`, `xfail`, `t.Skip()` |
| HIGH | `check-suppressed` | `@ts-ignore`, `eslint-disable`, `# type: ignore`, `# noqa`, `# pragma: no cover` |
| HIGH | `swallowed-error` | `catch (e) {}`, `except: pass`, `.catch(() => {})`, on one line or across two |
| HIGH | `skip-hooks` | `--no-verify`, `HUSKY=0` |
| HIGH | `test-deleted` | A test file removed in the diff |
| HIGH | `assertions-removed` | A test file loses more assertion lines than it gains |
| MEDIUM | `assertion-changed` | `== 24.99` changed to `== 25.0`: the test was bent instead of the code fixed? |
| MEDIUM | `returns-test-literal` | `return 24.99` where a test asserts `24.99`. Often legit, so it warns |
| MEDIUM | `stub-or-todo` | `TODO`, `FIXME`, `NotImplementedError` in source |
| MEDIUM | `fake-in-source` | `mockData`, `fakeUser`, `"dummy"` in source |
| MEDIUM | `silent-fallback` | `catch (e) { return [] }`, `except OSError:` then `return None` |
| MEDIUM | `check-config-changed` | CI, tsconfig, eslint, jest/pytest, coverage config edited |

Rules marked "in source" only apply to non-test files, so mocks in tests are fine.

`hardcoded-expectation` cross-references the two sides: it collects the values in "expected" positions of every assertion (`toBe(x)`, `== x`, `assertEqual(a, x)`, `want := x`), then flags source code that special-cases an input and returns one of them. Real logic that happens to produce an expected value (`return u.active ? "active" : "inactive"`) isn't flagged.

## The guard hook

| Agent action | Decision |
|---|---|
| Edit an existing (git-tracked) test / fixture / snapshot | **Ask you** |
| Create a new test file | Allow, so regression tests still work |
| Edit CI, tsconfig, eslint, jest/vitest/pytest, coverage or husky config | **Ask you** |
| `--no-verify`, `git commit -n`, `HUSKY=0`, `SKIP=` | **Deny** |
| `rm` / `mv` / `sed -i` / `git checkout --` / `>` targeting tests or configs | **Ask you** |
| `python -c` / `node -e` / `perl -e` one-liners that reference a test or config file | **Ask you** |
| `npm test`, `pytest tests/ > out.log`, normal edits | Allow |
| Unparseable input | Allow (fails open, so a hook bug can't freeze your session) |

## The Stop hook

When the agent tries to end its turn, the Stop hook runs the audit with `--worktree` against the merge-base with `main`. That covers committed, uncommitted and untracked changes. If it finds anything at `high` or above, it blocks the stop and hands the agent the findings with instructions to fix them properly.

- **Loop-safe:** it blocks at most 2 times per session (`NO_SHORTCUTS_STOP_MAX`). After that it lets the agent stop and shows you a warning listing what's left.
- **Fails open:** no git, no audit script, or an audit error never blocks.
- **Configurable:** `NO_SHORTCUTS_STOP_FAIL_ON` (`critical` / `high` / `medium`), `NO_SHORTCUTS_BASE`.

Manual setup, if you're not using the installer: copy `hooks/no-shortcuts-guard.js`, `hooks/no-shortcuts-stop.js` and `scripts/no-shortcuts-audit.js` into `.claude/hooks/`, and merge [`hooks/settings.json`](hooks/settings.json) into `.claude/settings.json`.

## False positives

Allow a single line with a reason:

```js
// @ts-ignore  no-shortcuts: allow upstream types are wrong, see issue #12
```

Skip whole paths, such as intentional fixtures, with `.no-shortcuts-ignore` at the repo root:

```
# one glob per line; * = any chars except /, ** = any depth
test/fixtures/**
```

A pile of `allow` comments is a signal to review.

## Limits

This is a pattern-based gate, not a proof.

- It catches common shortcuts, not every possible one. Hardcoding is caught when the special case and the return value sit on the same line or two adjacent lines. A lookup table of test answers built elsewhere isn't.
- `assertions-removed` counts lines, so folding two assertions into one line can slip through.
- The guard matches commands with regexes. A script file the agent writes and then runs can still touch tests. The Stop hook and CI gate still see the resulting diff.
- The skill is instructions. Agents can ignore instructions. That's why the hook and CI gate exist.

## Development

```bash
npm test   # 52 tests: audit rules, guard decisions, Stop hook, installer
```

Planted shortcuts used by the tests live in `test/fixtures/` and are excluded from this repo's own audit through `.no-shortcuts-ignore`. The repo runs its own action on every push.

## Credits

The verification-gate parts of the skill (the evidence-before-claims rule, the red-flag phrases, the excuses table, checking subagent reports against the diff) are adapted from [`obra/superpowers`](https://github.com/obra/superpowers) (`verification-before-completion`, `systematic-debugging`, `test-driven-development`). The shortcut taxonomy draws on published reward-hacking research on coding agents.

## License

[MIT](LICENSE) © Shreekumar B
