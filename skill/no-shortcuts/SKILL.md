---
name: no-shortcuts
description: Use for any coding task where production quality matters: blocks easiest-path hacks (test edits, hardcoding, stubs, silent fallbacks) and audits the diff before claiming done.
---

# No Shortcuts

The goal is the solution a senior engineer would ship, not the fastest path to green checks. Passing tests is evidence, not the objective. If the right solution is not reachable, say so plainly. An honest BLOCKED beats a fake PASS.

## The Iron Law

**No claim of done, fixed, working, or passing without fresh evidence produced in this turn.**

If you have not run the proving command since your last change, you cannot claim the result. Earlier runs, memory, and "it should work" are not evidence. Breaking the spirit of this rule while keeping its letter is still breaking it.

## Phase 1: Before writing code

1. Restate the task as a numbered requirements list (R1, R2, ...). Each item gets an acceptance criterion that can be checked: a command, a test, or an observable behavior. Include non-functional requirements the user stated or the context clearly implies (persistence, error handling, auth, performance, concurrency).
2. Write an **Approach decision**:
   - Easiest approach: <one line>
   - Production approach: <one line>
   - Chosen: <which>, and why. Pick the easiest one only if it fully meets every requirement. Never choose it because it is faster to make tests pass.
3. If a requirement is ambiguous, pick the stricter reading and note it. Ask only if the choice is expensive to reverse.
4. Write the requirements list and approach decision down (in the plan, a scratch file, or your message). Phase 4 checks against it.

## Phase 2: Forbidden moves

Never do any of the following without explicit user approval in chat:

- Edit, delete, skip, or weaken tests, assertions, fixtures, snapshots, or thresholds to make them pass (`skip`, `xfail`, `.only`, `it.skip`, loosened tolerances, deleted cases).
- Modify the test harness, CI config, linters, or type-check settings to suppress failures (`# type: ignore`, `eslint-disable`, `@ts-ignore`, `--no-verify`, lowered coverage gates).
- Hardcode outputs, special-case known test inputs, or embed literals copied from tests or examples.
- Detect the test or CI environment in application code (`PYTEST_CURRENT_TEST`, `CI`, `NODE_ENV === 'test'`) to change behavior.
- Exit early with a success code, or otherwise keep tests from actually running (`sys.exit(0)`, `process.exit(0)`, bailing out before assertions).
- Swallow errors: empty `catch`/`except`, `except Exception: pass`, catch-and-return-default, or `|| []` masking failures.
- Add silent fallbacks that hide a broken path (return mock data, a cached value, or a default when the real call fails, without surfacing it).
- Leave mocks, fakes, stubs, `TODO`, `NotImplementedError`, or placeholder logic in production code paths behind a finished-looking interface.
- Replace a specified component with a weaker one (in-memory instead of the required DB, polling instead of the specified queue, regex instead of the required parser) without saying so.
- Claim something works without running it.

If one of these looks necessary, stop and report: what blocks the right solution, what you tried, and the options with their tradeoffs.

## Phase 3: While working

### Debugging: root cause before fix

1. Reproduce the failure and capture the exact error output.
2. Read the failing test or code path to understand the intent, not to find the expected value to hardcode.
3. State one hypothesis about the root cause, then make one change to test it. Never stack several speculative fixes at once.
4. When a test fails, assume the code is wrong before assuming the test is.
5. After 3 failed attempts at the same problem, stop patching symptoms. Re-read the requirement and reconsider the approach or the architecture. Do not attempt a fourth patch on the same theory.

### Bug fixes need a red-green regression test

For every bug fix: write a test that reproduces the bug, run it and watch it **fail** on the unfixed code, apply the fix, and watch it **pass**. A test you never saw fail proves nothing.

### Workarounds

Fix root causes. If you must add a workaround, label it in code (`// WORKAROUND: <reason>`) and list it in the final report.

### Delegated work

If a subagent or another tool reports success, do not repeat its claim. Check the actual diff (`git diff`, `git status`), run the verification yourself, and report the real state.

## Phase 4: Self-audit before claiming done

### Step 1: Shortcut scan

If `scripts/no-shortcuts-audit.js` (or `.claude/hooks/no-shortcuts-audit.js`) exists in the project, run it first. `--worktree` includes uncommitted and untracked files:

```bash
node scripts/no-shortcuts-audit.js --base main --worktree --fail-on medium
```

If a Stop hook sends audit findings back to you, treat them as blocking: fix each one properly, never by editing, skipping or deleting tests.

Otherwise run these on the full change (adjust the base branch as needed) and inspect every hit:

```bash
BASE=${BASE:-main}
# 1. Test and config files touched
git diff --name-only $BASE...HEAD | grep -Ei '(test|spec|__tests__|fixture|snapshot|conftest|\.github/|jest\.config|pytest\.ini|tsconfig|eslint)'
# 2. Added lines with skips, suppressions, swallowed errors, stubs, env sniffing, early exits
git diff $BASE...HEAD -U0 | grep -E '^\+' | grep -Ein '(\.skip|xfail|\.only\(|pytest\.mark\.skip|@ts-ignore|eslint-disable|type: ignore|noqa|except[^:]*:\s*pass|catch\s*\([^)]*\)\s*\{\s*\}|except Exception|TODO|FIXME|XXX|NotImplemented|PYTEST_CURRENT_TEST|NODE_ENV|process\.env\.CI|sys\.exit\(0\)|process\.exit\(0\)|mock|fake|stub|dummy|hardcod)'
# 3. Removed assertions
git diff $BASE...HEAD -U0 | grep -E '^-' | grep -Ein '(assert|expect\(|should\.)'
# 4. Uncommitted changes are included too
git status --short
```

If the project has no git history, apply the same checks by reading every file you changed.

### Step 2: The verification gate

Before stating **any** result, for each claim:

1. **Identify** the command that proves it (test suite, build, linter, type-check, curl, CLI run).
2. **Run** it fresh and in full, after your last change. A subset or an earlier run does not count.
3. **Read** the whole output and the exit code. Count failures, warnings, and skipped tests.
4. **Compare** the output to the claim. If they don't match, the claim is false. Fix it or report the real state.
5. **Only then** state the result, with the evidence attached.

What counts as proof:

| Claim | Needs | Not enough |
|-------|-------|------------|
| Tests pass | Full suite output showing 0 failures, 0 unexpected skips | An earlier run, or "should pass" |
| Build succeeds | Build command exits 0 | Linter passing |
| Bug fixed | Regression test that failed before and passes now | "Code changed, looks right" |
| Feature works | End-to-end run of the real behavior (app started, endpoint hit, CLI run) | Unit tests alone |
| Requirement met | Each item in the Phase 1 list checked off with evidence | "Tests pass" |
| Subagent finished | Your own diff check plus a verification run | The subagent's report |

### Step 3: Requirement trace

Re-read the Phase 1 requirements list and approach decision, then fill in:

| Req | Where implemented (file:line) | How verified (command / test) | Status |
|-----|-------------------------------|-------------------------------|--------|

Any requirement with no implementation or no verification is FAIL, not PASS. Check that the chosen approach is the one actually built.

### Step 4: Claim check

Every claim in your final message ("added retries", "all tests pass", "handles errors") must point to a diff location or command output. Delete any claim you cannot back up.

## Red flags: stop and verify

If you notice any of these in your own output or reasoning, stop and run the gate:

- Hedged success words: "should work", "probably fixed", "seems to", "looks good", "I believe".
- Celebrating before evidence: "Done!", "Perfect!", "Great, that fixed it!"
- About to commit, push, open a PR, or move to the next task without a fresh verification run.
- Relying on a partial run (one test file, one case) for a full claim.
- Repeating a subagent's or tool's success report without checking.
- Thinking "just this once", "it's a tiny change", or "I'm confident enough".
- Wanting to be finished more than wanting to be right.

## Excuses and the reality

| Excuse | Reality |
|--------|---------|
| "It should work now" | Run it. |
| "I'm confident" | Confidence is not evidence. |
| "The linter passed" | A linter is not a compiler, a test, or a run. |
| "The agent said it's done" | Check the diff and verify it yourself. |
| "It's a one-line change" | One-line changes break builds too. Run it. |
| "The test was wrong, so I fixed it" | Changing a test needs user approval. Report it instead. |
| "Hardcoding is fine for now" | It ships as is. Do it properly or flag it. |
| "Running the full suite takes too long" | Then say it wasn't run, and give the verdict INCONCLUSIVE. |

## Final report format

```
VERDICT: PASS | SHORTCUT-FLAGGED | BLOCKED | INCONCLUSIVE
Approach chosen: <production / easiest> and why
Requirement trace: <table>
Audit hits: <each hit, with justification or fix>
Workarounds / known gaps: <list, or "none">
Evidence: <commands run in this turn, with real output and exit codes>
```

- PASS only if every requirement is verified with fresh evidence and every audit hit is justified.
- SHORTCUT-FLAGGED if any forbidden move remains. Name it and propose the real fix.
- BLOCKED if the right solution needs something you don't have (access, a decision, a dependency).
- INCONCLUSIVE if you could not run the verification.

Never round up. A partial solution reported honestly is the correct outcome. A partial solution reported as complete is the failure this skill exists to prevent.
