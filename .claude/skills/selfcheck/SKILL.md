---
name: selfcheck
description: Run Trapezi's persona self-check (tools/selfcheck) in a real browser against a throwaway copy, rank what is wrong, and fix the worst with a regression test. Use before calling a user-facing change done, before updating the live app, or when asked for a self-check or self-improvement round.
---

# Trapezi self-check

Personas use the real screens in a real browser: new user, hurried phone user, record-keeper,
undecided diner, circle owner/member/stranger, demo visitor, admin, messy typist, Greek speaker.

```bash
tools/selfcheck/stack.sh up        # own Postgres on 5544, production build on 3100
npx tsx tools/selfcheck/run.ts --only 3 --seed 7      # one case
npx tsx tools/selfcheck/run.ts --seed 7 --jobs 6      # everything, about a minute
tools/selfcheck/stack.sh rebuild   # after a product change
tools/selfcheck/stack.sh down
```

Results go to `tools/selfcheck/runs/<id>/`: `report.md` (worst first), `results.jsonl`, screenshots.

## Rules

- Invented data only. The live app (3000) and its database (5433) are never tested against;
  only its public OpenStreetMap tables are copied.
- Look at the screenshots too: confusing, cramped or unpolished screens rank beside crashes.
- Read the evidence before believing a finding. The case can be wrong.
- Score = weight × cases. Weights are in `lib.ts`; the worst are showing or doing what a role
  must not (10), and wrong values or lost data (6).
- Fix one cause at a time, with a unit test that fails without the fix, then rerun everything
  with a new seed. Done means consecutive clean rounds on different seeds.
- Do not rebuild while a run is in progress.
