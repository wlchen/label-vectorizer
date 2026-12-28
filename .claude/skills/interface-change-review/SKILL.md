---
name: "interface-change-review"
description: "Use before adding, changing or removing any public interface or touching files in more than one module: public headers, DLL exports, shared structs, APIs, file formats or config schemas."
---

# Interface change review

The default answer is: do not change the interface. This procedure produces a proposal for a person to decide on. It never edits the interface itself.

## 1. State the need

Write one sentence: which requirement cannot be met with the current interface?

These are not valid needs: making a test pass, simplifying one implementation, tidier names, consistency, possible future use. If the need is one of these, stop and solve it inside the module.

## 2. Learn the current contract

- Read the interface, its comments, its tests and its version history. Find out why it looks the way it does.
- Search the code for every caller, implementer and mock. List them with file and line.
- Note callers that cannot be seen from this repository, such as customers, plugins or other products. If unknown, say so.
- Record the current rules for ownership, lifetime, threading, error handling, units, valid ranges and call order.

## 3. Try to avoid the change

Describe at least two real options that leave the interface unchanged, such as an internal adapter, a private helper, or handling it in the caller. Say specifically why each fails. If one works, use it and stop here.

## 4. Design the smallest change

Prefer, in this order:
1. Add a new function or type and leave the existing one untouched.
2. Add a new version beside the old one and deprecate the old one.
3. Change the existing one, only when the first two cannot work.

Check the design:
- Does it serve more than one caller, or a requirement of the module itself?
- Does it hide implementation details and third-party types?
- Is it free of boolean flags and catch-all option parameters for special cases?
- Are ownership, threading and errors at least as clear as before?
- Can it be used correctly by reading only the header or signature?

For C and C++ libraries, also check binary compatibility: exported names, calling convention, struct size, layout and packing, enum values, virtual function order, exceptions crossing the boundary, and memory allocated on one side but freed on the other.

## 5. Get an opposing review

Give an independent reviewer (a fresh subagent, a second agent session, or a person) only the old interface, the proposed interface, the stated need and the caller list. Do not include your own reasoning. Ask it to argue against the change, find callers that would break, and suggest a smaller alternative. Answer each point, or revise the proposal.

## 6. Write the change request

Save it in `docs/change-requests/`, using `TEMPLATE.md` there if it exists. Add a heading for any item below that the template lacks. Include:
- The need
- Interface before and after, as code
- Affected callers and modules
- Source, binary and data compatibility
- Options rejected, and why
- The strongest objection from the review, and the answer
- Migration steps and the tests that prove callers still work
- The exact files that need approval, one per line
- Status: proposed

## 7. Stop and wait for a person

Do not edit the interface, its contract tests or the approval settings until a person approves this specific change. Never mark a request as approved yourself. Continue with other in-scope work that does not depend on the decision. If nothing is left, stop and report.

Tell the person how to approve:
1. Set the request's status to approved, with their name and the date.
2. If the repo has a guard or approval file that blocks these edits, add the listed files to it, as the repo's instructions describe. Only a person edits that file.
3. After the change is merged, remove those entries, so that the approval ends with the change. Remind them of this in the final report.

After approval, make only the approved change. If the implementation needs something different, return to step 4.
