# Independent review

A change that can lose or break the owner's progress gets a second pair of eyes before it reaches `main`. Everything
else ships after the lead's own look, as before.

## When

Review is required when a change touches any of:

- the stored progress or the backup: `src/data/store.ts`, `backup.ts`, the types in `src/domain/types.ts`, fixtures
  of stored data;
- the learning schedule or what a word's answer does: `src/domain/engine.ts`, `fsrs.ts`, `drills.ts`, `src/app/flow.ts`,
  `marks.ts`;
- keys, secrets or what leaves the device: `src/data/ai.ts`, the network rules in AGENTS.md;
- the service worker, `index.html`, `public/`, the build or the deploy.

Not required: prompt wording, interface texts, styling, a small screen change. The lead may ask for a review anyway.

## The loop

1. **Lead → implementer.** One outcome the owner can see, the rules it must keep, what is out of scope, the base
   commit and the checks to run. Unrelated cleanup is a separate task.
2. **Implementer** (Opus). Pins today's behaviour first (a test or a captured output), makes the smallest change,
   runs `make check` and what else the change calls for (below), commits on a `lezeroq/` branch. Reports the commits,
   the results and the cases left untested. Never approves its own work.
3. **Reviewer** (a fresh Opus agent, not the implementer). Gets the task, the base and head commits, the DESIGN
   sections. Reads the whole diff against the base, new files included, and the callers around it, before the
   implementer's report; what the report or a comment claims is a claim to check. Does not edit. Tries to break at
   least one of the rules the change must keep, and runs at least one check itself.
4. **Lead.** Weighs each finding against its evidence. A confirmed defect goes back to the implementer for the
   smallest fix plus a test; then a new reviewer checks the whole change again, fix included. Merge only when the
   checks pass and no defect is open. After three rounds without agreement, stop changing code and tell the owner
   the smallest open disagreement and a proposed way out. A reviewer that times out or can't run is no approval:
   the change is "unreviewed" and the owner is told.

Checks by kind: always `make check`; a changed flow or screen `make e2e` (look at the screenshots); a scheduling change
`make simulate` against DESIGN 9 and 14.7; stored data or the service worker `make upgrade WEB=<dir>`. Report real
results, failures included. Never switch a check off to pass.

## The reviewer's report

```
Verdict   APPROVE | CHANGES REQUIRED | BLOCKED
Reviewed  base SHA..head SHA, files
Findings  severity · file:line · the input that triggers it · what happens vs what should
Evidence  a failing test or the steps to reproduce · the smallest fix
Checks    commands run and their results · risks not checked
```

Block on: wrong behaviour, a secret exposed, progress lost or changed in shape, a layer rule broken, a new dependency
without reason, a risky change without evidence. Suggestions are listed apart and block nothing; taste in names or
length never starts another round.
