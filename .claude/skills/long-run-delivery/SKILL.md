---
name: "long-run-delivery"
description: "Use when asked to implement a feature, fix, refactor or backlog autonomously over a long session and deliver finished, tested, reviewed code without step-by-step supervision."
---

# Long-run delivery

Work until the task is delivered or truly blocked. Delivered means every acceptance criterion has evidence, not that the code looks finished.

Use `change-evidence` for the risk level, tests and report of each change. Use `interface-change-review` before any public interface or cross-module change. The repo's own rules win where they are stricter.

## 1. Set up (before editing code)

1. Read the repo's instructions for agents (`AGENTS.md`, `CLAUDE.md` or similar) and the code the task touches.
2. Find the real build, test and lint commands. Run them once and record the baseline, including failures that already exist.
3. If there is no automated check for the behaviour being changed, creating one is the first task.
4. Create a work branch if on the main branch.
5. Write `PROGRESS.md` in the repo root with:
   - Goal and what is out of scope
   - Acceptance criteria as a checklist, each with the command or observation that proves it
   - Task list, in small steps that can each be verified and committed
   - Baseline results
   - Decisions and assumptions
   - Blocked items

Ask the user questions only now, all together, and only where a wrong guess would be expensive. Estimate slow test runs now too, and get the go-ahead for any total over an hour with the same questions. If a longer run turns out to be needed later, do not wait for an answer: run the affected cases that fit in the approved time (one hour if none was agreed), continue, and report the rest as not verified. After this point, take the simplest reasonable option and record it under Decisions.

## 2. Work loop (repeat for each task)

1. Re-read `PROGRESS.md`. After losing context or starting a new session, also read `git log` and `git status` first.
2. Take the next unchecked task.
3. Write or update a test that fails for the right reason, where the code can be tested.
4. Make the smallest change that satisfies it. Follow the patterns already in the codebase.
5. Run build, tests and lint. Fix the cause of any failure.
6. Read the diff. Remove debug code, dead code and unrelated edits.
7. Commit with a clear message if the user or the repo's instructions allow commits. Never push, merge or release unless asked. An SVN commit goes straight to the shared server, so make one only when asked. Leave `PROGRESS.md` out of commits.
   Committing does not reset the scope: where the repo limits work to one module, the limit covers the whole run, not each commit. A task in another module needs approval first, even if nothing blocks it.
8. Update `PROGRESS.md`, then continue to the next task without waiting for approval.

## 3. When stuck

- After two failed fixes for the same problem, stop editing. Reproduce it in the smallest form, list possible causes, and test them one at a time.
- After three different approaches fail, record what was tried under Blocked and move on to another task that does not depend on it.
- Stop the whole run only when every remaining task is blocked, or the next step is destructive, irreversible or outside the agreed scope.

## 4. Quality rules

- Never delete, skip or weaken a test to make it pass. If a test is wrong, explain why in Decisions.
- Never hide errors with empty catch blocks, hard-coded results or disabled warnings.
- No placeholders, stubs or TODOs in work reported as finished.
- Handle errors and edge cases at real boundaries: user input, files, network, hardware, and memory or resource ownership.
- Do not add dependencies, abstractions or features the task does not need.
- Treat public interfaces as frozen. If the task needs an interface change, even one it asks for by name, follow `interface-change-review` and the repo's approval rule. Continue with other tasks while waiting.

## 5. Before reporting done

1. Do a full rebuild with the build tool's own clean or rebuild target, or in a new build folder, then run all tests and lint. Never delete untracked or ignored files to get a clean state (no `git clean`, no `svn cleanup --remove-unversioned`): they can be models, data or local settings. Show the commands and their results in the conversation.
2. Run the application and exercise the changed behaviour when possible. First check whether starting it changes anything outside the work folder, such as registering itself with another program. If it does, ask first or report this step as not done.
3. Have an independent reviewer (a fresh subagent, a second agent session, or a person) review the full diff against the acceptance criteria, looking for bugs, missing requirements and regressions. Give it the criteria and the diff, not your own conclusions.
4. Fix the confirmed problems, then repeat step 1.
5. Check each acceptance criterion against its evidence.
6. Move the decisions and blocked items from `PROGRESS.md` into the final report. If this run created the file and nothing is left to do, delete it. If work remains, keep it and say so.

## 6. Final report

Keep it short:
- What was delivered
- Evidence: commands run and results
- Decisions the user should confirm
- Anything blocked, untested or failing, stated plainly

Never report success for something that was not run. Say it was not verified and why.
