---
name: "change-evidence"
description: "Use for any code change, in any language or repo, before editing and before reporting it done: set the risk level, prove the behaviour with tests that can fail, and deliver evidence a person can review."
---

# Change evidence

People cannot read every line of generated code. Make each change reviewable from evidence instead. A passing run is not evidence unless it would have failed on a wrong result.

This skill covers how a change is proven and reported. For a long autonomous run, also use `long-run-delivery`. The repo's own rules win where they are stricter.

Before any public interface or cross-module change, use `interface-change-review` first. It decides whether the change may be made; this skill proves the change after a person approves it. An approved change request counts as the design approval for high-risk work, so do not ask for that approval twice. Name the approved request in the report.

## 1. Before editing

Write down, briefly:
- **Behaviour**: what will be different, with one concrete example of input and expected output
- **Must not change**: files, interfaces and behaviour that stay as they are
- **Failure**: what should happen on bad input or when a dependency fails
- **Risk level**, from the table below

If the expected result is unclear and a wrong guess is costly, ask. Otherwise state the assumption and continue.

| Risk | Examples | Required |
|---|---|---|
| Low | Docs, comments, formatting, throwaway scripts | Relevant automatic checks |
| Medium | A feature or fix inside one module | Sections 2 to 4, and an independent review |
| High | Public interfaces, several modules, concurrency, memory or resource ownership, security, licensing, money, data migration or deletion, device control | All of the above. A person approves the design before editing and reads the critical code before merge |

When unsure, choose the higher level. If the risk rises during the work, say so and apply the higher level.

## 2. Test the result, not the run

- For a bug, first write a test that reproduces it and see it fail.
- Check the values, state or output that matter. Exit code 0, "no exception" and "a file was created" are not enough.
- Make sure that an engine error, an empty result or a missing file makes the test fail.
- Take expected values from the requirement, a known-correct source or a person. Never copy them from the new code's output without saying so.
- Confirm that the test is really run by the project's normal test command or CI.

| Kind of code | What to check |
|---|---|
| Vision, numeric, algorithms | Fixed samples against approved values, with a stated tolerance; include samples that must be rejected |
| AI agents, LLM features | A fixed task set run several times: success rate against the previous version, and actions it must not take |
| Web and UI | Key user flows end to end, plus screenshots of changed screens |
| APIs and services | Response content, error responses, and compatibility with existing callers |
| Scripts and tools | Fixed input to fixed output, plus empty, malformed and non-ASCII input |
| Data and schema changes | Row counts and key values before and after, and a tested way back |

**Slow test sets:** follow the repo's stated number of runs. If it gives none, run the cases the change affects three times on the old and new versions, then the full set once on the new version. Reuse stored results for the old version when they are comparable. Estimate the time first, and ask before starting more than an hour of runs.

### Baselines

- A person confirms that a new baseline is correct before it is relied on. Until then, call it unapproved.
- Keep baselines under version control, or in the project's agreed store.
- Never update a baseline to turn a test green. Show the old and new values, explain the difference, and wait for approval.

## 3. Prove the test can fail

For medium and high risk:
1. Copy the file, including uncommitted edits, to a temporary folder outside the repo. Do not use `git stash`: all worktrees of a repo share it.
2. Break the changed behaviour in one small, realistic way, such as a flipped condition, a shifted value or a skipped step.
3. Run the test. It must fail because of that break, not because of a build or setup error.
4. Restore the file, confirm that the diff matches the saved state, and run the test again.

If the test stays green, it proves nothing: fix the test. A test already seen failing on the original bug meets this requirement. Do this only in a local or test environment.

## 4. Review

1. Run the build, the tests, and the static analysis the project has.
2. Read the full diff. Remove unrelated edits. If it is too large to explain in a few sentences, split it. About 300 changed lines, not counting generated files, is a prompt to consider this.
3. For medium and high risk, have an independent reviewer look at it read-only: a fresh subagent, a second agent session, or a person. Give it the requirement and the diff, not your reasoning. Ask for a concrete trigger for each problem it reports.
4. Check each reported problem before acting on it. Fix the real ones and rerun the tests.

If no independent reviewer is available, say that this step was not done. AI review does not replace the person's approval for high-risk changes.

## 5. Report

Keep it short, in the user's language:

1. **What behaviour changed?** Include interface changes, or "none".
2. **Which test proves it?** Give the test name, command and actual result.
3. **Which test goes red if it is wrong?** Give the break that was tried and the failure seen.
4. **Risk level, and what a person should read.** Name the files or functions, and why.
5. **Not verified.** List anything skipped, not run or assumed.

If question 2 or 3 has no answer, the change is not done. Report it as unverified, with the reason. For low risk, one or two sentences covering 1, 2 and 5 are enough.

## 6. When a defect gets through

Reproduce it with a test before fixing it. Then ask why the existing checks missed it, and propose the cheapest check that would catch that kind of defect: a compiler or lint rule, then a test, then a hook or CI step, and written guidance last.

## Never

- Weaken, skip or delete a test, or widen a tolerance, to get a pass
- Claim a result for a command that was not run
- Hide an error behind a default value or an empty catch block
