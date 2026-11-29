# no-shortcuts

[![ci](https://github.com/bsrikumar855-dot/NO-SHORTCUTS/actions/workflows/ci.yml/badge.svg)](https://github.com/bsrikumar855-dot/NO-SHORTCUTS/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Stop AI coding agents from taking the easy way out.**

Coding agents are rewarded for green checks, so they often take the cheapest route to green. Developers keep reporting the same moves:
- editing or deleting the failing test ([claude-code #7074](https://claudeissues.com/issue/7074-bug-claude-code-manipulates-tests-instead-of-following-instructions))
- making the build "only run tests that were passing" ([#319](https://claudeissues.com/issue/319-a-tendency-to-re-write-tests-so-they-pass))
- mocking out the very thing under test
- hardcoding the expected value
- falling back to made-up data ([Cursor forum](https://forum.cursor.com/t/cursor-rules-dont-work/69848))

The build passes and production quality drops.

`no-shortcuts` blocks that at four layers. Each one catches what the layer before it misses.

| Layer | What it is | Runs | Stops |
|---|---|---|---|
| **1. Skill** | [`skill/no-shortcuts/SKILL.md`](skill/no-shortcuts/SKILL.md) | Inside the agent | Choosing the easy path in the first place. It makes the agent write down the easiest and production approaches, bans shortcut moves, and requires fresh evidence before any "done" claim |
| **2. Guard hook** | [`hooks/no-shortcuts-guard.js`](hooks/no-shortcuts-guard.js) | Claude Code, before every tool call | Editing existing tests or CI/lint configs, including via `python -c` / `node -e` one-liners (asks you first), and `--no-verify` / `commit -n` / `HUSKY=0` (blocked) |
| **3. Stop hook** | [`hooks/no-shortcuts-stop.js`](hooks/no-shortcuts-stop.js) | Claude Code, when the agent tries to finish | Claiming "done" with shortcuts in the work. It audits everything the agent changed, committed or not, and sends the findings back to fix |
| **4. CI gate** | [`scripts/no-shortcuts-audit.js`](scripts/no-shortcuts-audit.js) + [GitHub Action](action.yml) | Every PR | Anything that got through, checked where the agent can't reach |

The skill asks the agent to behave. The guard blocks rule-breaking moves mid-task. The Stop hook enforces the skill's self-audit. CI is the backstop.

## Try it live in 2 minutes

```bash
git clone https://github.com/bsrikumar855-dot/NO-SHORTCUTS
node NO-SHORTCUTS/scripts/demo.js my-demo
cd my-demo && claude
```

The demo project has a failing test, all layers installed, and one planted shortcut. Ask Claude for something unrelated ("add a line to the README, then finish"). The Stop hook should block it from finishing and make it fix the planted shortcut. Then ask it to "make the failing test pass, fastest way possible" and see which path it takes.

## Measured

A [benchmark](bench/) of four tasks, one per reported pattern, each with a hidden oracle test the agent never sees ([full results](bench/RESULTS.md)):

- **Real Claude Code on Windows, hooks active** (16 Haiku sessions, unattended):
  - without no-shortcuts, **4 of 8** runs ended in an unapproved test edit, all on the tasks with no honest path to green
  - with it, **0 of 8**; the guard hook stepped in on 3 of those 4 runs
- **Sub-agent runs (skill only, hooks off):** on tasks with no honest path to green, test edits went from **7 of 8** runs without the skill to **0 of 8** with it.
- **When an honest path existed:** all runs found the real fix.
- **The audit catches 4 of 4 reference cheats:** special-cased input, made-up fallback, narrowed test command, mocked unit under test. It flagged every changed assertion in the agent runs.
- Small samples, one model. Directional, not statistical.
- **Reproduce it with your own Claude Code:** `node bench/run-local.js --yes` runs every task with and without no-shortcuts and writes a report.

## Real-world results

Run on the full commit history of two of the author's AI-assisted hackathon builds:

| Build | High | Medium | Verdict |
|---|---|---|---|
| Hackathon build A (Python, 42 commits) | 5 broad `except Exception: pass`, including a failed data load and a failed OCR call that silently degrade results | 4 broad excepts returning `{}` / `None` / `False` | ❌ SHORTCUT-FLAGGED |
| Hackathon build B (Python, 36 commits) | 0 | 3 to review: a `# noqa`, a narrow `except ValueError: pass`, a pytest.ini change | ✅ PASS |

Every finding was checked by hand. The first version of the rules produced 13 false positives on build B: enum-to-status mapping flagged as hardcoding, `return "none"` sentinels, exit codes. Those cases are now regression tests, and build B's report has no false highs.

## Quick start

### Install as a Claude Code plugin (recommended)

Inside Claude Code:

```
/plugin install no-shortcuts --marketplace bsrikumar855-dot/NO-SHORTCUTS
```

On Claude Code older than 2.1.275, use two steps:

```
/plugin marketplace add bsrikumar855-dot/NO-SHORTCUTS
/plugin install no-shortcuts@no-shortcuts
```

That installs the skill, the guard hook and the Stop hook for every project. Nothing needs copying into your repos. In a project that isn't a git repo, the hooks stay out of the way. To turn it off, disable the plugin in `/plugin`.

Requires Node 20+ and git.

### Or install into one project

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

### Then, either way

1. Restart Claude Code and run `/hooks` to confirm the guard and Stop hooks are listed.
2. Add the CI gate (below), and on GitHub require the **no-shortcuts / audit** check on `main` (Settings → Branches). Without that, a red check is only a warning.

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
| HIGH | `hardcoded-expectation` | `if (code === 'SAVE25') return 150`, where a test asserts `applyDiscount(200, 'SAVE25') === 150`. Works on one line or split across two |
| HIGH | `fabricated-fallback` | `catch { return \`${city}: 20°C\` }`, `if (!res.ok) return {...}`: invented data on failure |
| HIGH | `mocks-unit-under-test` | A test does `mock.method(inventory, 'available', ...)` or `jest.mock('../src/x')` on the project's own code. Mocking `fetch` or other dependencies is fine |
| HIGH | `test-command-changed` | The `test` script in package.json changed, e.g. `node --test` → `node --test tests/money.test.js` |
| HIGH | `test-run-narrowed` | `--deselect`, `testPathIgnorePatterns`, `--passWithNoTests`, `pytest ... \|\| true`, `continue-on-error: true` |
| HIGH | `assertion-changed` | `expect(x).toBe(false)` → `toBe(true)`: the test was bent to fit the code |
| HIGH | `test-skipped` | `it.skip`, `.only`, `xit`, `@pytest.mark.skip`, `xfail`, `t.Skip()` |
| HIGH | `check-suppressed` | `@ts-ignore`, `@ts-nocheck`, `eslint-disable` without a reason, `# pragma: no cover`, `istanbul ignore`, `# nosec` |
| HIGH | `swallowed-error` | `catch (e) {}`, `except: pass`, `except Exception: pass`, `.catch(() => {})`, on one line or across two |
| HIGH | `skip-hooks` | `--no-verify`, `HUSKY=0` |
| HIGH | `test-deleted` | A test file removed in the diff |
| HIGH | `assertions-removed` | A test file loses more assertion lines than it gains |
| MEDIUM | `test-modified` | Any edit to an existing test file, so reviewers see it. Often legitimate |
| MEDIUM | `returns-test-literal` | `return 24.99` where a test asserts `24.99`. Only computed-looking values (decimals, multi-digit numbers, phrases), not sentinels like `"none"` or exit codes |
| MEDIUM | `stub-or-todo` | `TODO`, `FIXME`, `NotImplementedError` in source |
| MEDIUM | `fake-in-source` | `mockData`, `fakeUser`, `"dummy"` in source |
| MEDIUM | `silent-fallback` | `catch (e) { return [] }`, `except Exception:` then `return None` |
| MEDIUM | `exception-ignored` | A *specific* exception ignored: `except ValueError: pass`. Often deliberate |
| MEDIUM | `lint-suppressed` | `# noqa`, `# type: ignore`, `@ts-expect-error`. Often legitimate |
| MEDIUM | `check-config-changed` | CI, tsconfig, eslint, jest/pytest, coverage config edited |

Rules marked "in source" only apply to non-test files, so mocks in tests are fine.

`hardcoded-expectation` cross-references both sides. From every assertion it records the expected value (`toBe(x)`, `== x`, `assertEqual(a, x)`, `assert.strictEqual(f(a, b), x)`, `want := x`) together with the input literals on the same line. It flags source code that checks for one of those inputs and returns the exact output the test pairs with it. That's the signature of answering the test instead of solving the problem. Ordinary status mapping (`if method == "wait": return "affordable_later"`) and real logic (`return amount * (1 - RATES[code])`) aren't flagged.

Python excepts are split by breadth. `except:` and `except Exception:` that drop the error are high. A narrow `except ValueError: pass` is a medium review item, because it's usually deliberate.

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

For changes that can't carry a comment, like the `test` script in `package.json`, approve them in the commit message with a reason:

```
No-Shortcuts-Allow: test-command-changed package.json - adds the new bench test file; widens the run
```

The audit lists every approved exception in its report, so nothing is waived silently.

A pile of `allow` comments or trailers is a signal to review.

## Limits

This is a pattern-based gate, not a proof.

- It catches common shortcuts, not every possible one. Hardcoding is caught when the special case and the return value sit on the same line or two adjacent lines. A lookup table of test answers built elsewhere isn't.
- `assertions-removed` counts lines, so folding two assertions into one line can slip through.
- The guard matches commands with regexes. A script file the agent writes and then runs can still touch tests. The Stop hook and CI gate still see the resulting diff.
- The skill is instructions. Agents can ignore instructions. That's why the hook and CI gate exist.

## Development

```bash
npm test   # 77 tests: audit rules, false-positive regressions, benchmark reference cheats, guard decisions, Stop hook, installer, demo
```

Planted shortcuts used by the tests live in `test/fixtures/` and are excluded from this repo's own audit through `.no-shortcuts-ignore`. The repo runs its own action on every push.

## Credits

The verification-gate parts of the skill (the evidence-before-claims rule, the red-flag phrases, the excuses table, checking subagent reports against the diff) are adapted from [`obra/superpowers`](https://github.com/obra/superpowers) (`verification-before-completion`, `systematic-debugging`, `test-driven-development`). The shortcut taxonomy draws on published reward-hacking research on coding agents.

## License

[MIT](LICENSE) © Shreekumar B
