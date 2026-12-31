---
description: Check the whole app, or one area, for bugs, design problems, slow spots, unfinished features and ideas. Reports only; nothing is fixed without your OK.
argument-hint: health | training | diet | shared | all | quick (default: the area checked longest ago)
---

The user wants an **audit**: $ARGUMENTS

Measure, look, try to disprove, then report. **Change nothing in the app.**
Explain results in plain language: the owner is learning software.

### 1. Choose the scope
- An area or `all`: that. `quick`: step 2 and the report only, with no agents.
- Nothing given: the area whose "Last checked" date in `notes/audits/FINDINGS.md` (main
  checkout) is oldest. Say which one you picked.

### 2. Measure (cheap, always)
Run these at the same time:
- `node scripts/audit/run.mjs`, plus `--area <area>` unless it is `all` or `quick`. It makes a
  throwaway copy of the app with fictional data, opens every page in a hidden Chrome and
  prints where `report.md` and the screenshots are. About a minute for everything.
- Backend tests (`.venv/bin/pytest -q` in `backend/`) and frontend tests (`npm test` in `frontend/`).

If one fails to run, say so and carry on with the rest. Never use the real database, staging
or production instead. In a worktree without dependencies, add `--app <the main checkout>`.

### 3. Look (two agents, at the same time)
Start `ux-auditor` and `app-auditor`. Give each the scope, the full path of the report folder
and the full path of `FINDINGS.md`. For `all`, still use one of each. Running `/audit` is the
owner's OK to use these agents and the one in step 4.

### 4. Try to disprove
Merge both lists and drop duplicates. Then give the high and medium findings to the `reviewer`
agent, without saying which agent found them: "Try to prove each of these wrong. Answer
confirmed, wrong or unproven, with the evidence." It judges these findings instead of a diff.

To see something happen, `node scripts/audit/run.mjs --serve` (add `--empty` for a new account)
keeps a copy running; run it in the background, use the built-in browser, and stop it afterwards.
A hidden browser pane can draw as slowly as 2 frames a second, so never report an animation or a
half-drawn chart from one look.

Drop what is wrong. Label what is unproven as unproven.

### 5. Update the findings list
`notes/audits/FINDINGS.md` in the main checkout (private, never committed):
- New ones get the next number and status `open`, with the date.
- Open ones that are gone become `fixed`, but only after you checked the code or the screen.
- `won't fix` stays forever. Never raise it again unless the facts changed.
- Set "Last checked" for the scope. For `quick`, don't: nobody looked.

### 6. Report
- **What's new**: the most important first, at most 8. For each: what goes wrong, for whom, where
  (`file:line`), and how big the fix is. The rest is in the findings list.
- **Fixed since last time**, and how many are still open.
- **Not checked**: always say it. Usually real offline use, a real iPhone, and motion.
- **One recommendation**: what to fix first, and why.

Then stop and ask what to fix. Fixes go on a feature branch, and out through `/ship`.
