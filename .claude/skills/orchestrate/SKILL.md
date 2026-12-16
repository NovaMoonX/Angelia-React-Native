---
name: orchestrate
description: Run large or multi-step Angelia work as an orchestrator, and size every PR's review. You (the session model) plan, brief, integrate and verify; cheaper agents (implementer, validator, and the technical, product and design reviewers) build, check and review. Use without being asked when a task will likely change about 1,000 lines or more, spans several features or PRs, or a plan was just approved; pr-wrap-up uses "Sizing the review" on every PR.
---

# Orchestrate

You know everything: the request, the plan, the conventions, what each agent did. Agents know only their brief. So you keep the decisions and the final read, and hand out work whose result you can check by reading a diff or a report.

## Who does what

| Agent (`.claude/agents/`) | Model | Edits? | Job |
|---|---|---|---|
| you | session | yes | The plan, decisions, briefs, integration, the final read of every diff, the PR body, every fix a review asks for. |
| `implementer` | sonnet | yes | One planned, file-bounded chunk to a brief, with the fast checks. |
| `validator` | haiku | no | TypeScript against the base, the Functions build, the repo-rule greps; failures only. |
| `technical-reviewer` | sonnet | no | The diff for defects with a production state, rules and data first; answers the others' code questions. |
| `product-reviewer` | sonnet | no | Drives the app as the people it serves: journeys, ways in, the other person, existing users, copy. |
| `design-reviewer` | sonnet | no | Measures the app on both platforms, light and dark: alignment first, then fit, layers, weight, state. |
| `Explore` | built-in | no | A search across many files when you need only the answer. |

**Do it yourself** when it is a few tool calls, needs this conversation's context, or the brief would take as long as the change. An agent starts from nothing, so a short task costs more delegated.

**An agent file added in this session** can't be spawned by name until the next session: spawn `general-purpose` with the file's `model`, and a prompt that starts "Read `.claude/agents/<name>.md` and follow it as your instructions", then the brief.

## Briefing an agent

Every brief has: the goal in one line; the PR, base and head; the files to touch (and not); what is already decided or ruled out; "done when" as checks it can run; and the report shape the agent file defines. For reviewers add the devices and the fixture account it may use, and what the owner asked for **in their words**, with any concern they voiced. **State the goal and the concern, never a list of what to verify:** a reviewer handed the answer confirms it. Never paste an agent's checklist into a brief; the agent file is its one home.

Then: read every diff an agent returns before it lands (its "done" is a claim), run `validator`, fix or send back what fails, and commit in coherent steps. Agents never commit or push.

## Sizing the review

Decide from the diff (`git diff --stat <base>...HEAD`), not from cost, and write the size and who ran in the PR body's Review block. **Which roles run is decided by what changed; the size decides only how deep.**

| What the diff changes | Runs |
|---|---|
| Docs, CI, skills or agents only | Nothing; read it yourself against what it replaces. |
| App, rules or Functions code | `validator`, then `technical-reviewer`. |
| Anything a person can see (a screen, component, style, icon, copy layout) | add `design-reviewer`. |
| What a person can do or is told (a flow, a tap's result, a notification, copy, what a screen shows) | add `product-reviewer`. |

| Size | When | Depth |
|---|---|---|
| **S** | ≤300 changed lines (excluding Markdown and lockfiles), no rules, indexes or Functions | One of each role that runs, on the changed screens only. |
| **M** | ≤1,500 lines, or any rules, index or Functions change | One of each role, over every screen that draws a changed component; technical checks the PR body's rules table against the code. |
| **L** | >1,500 lines | Split the technical review into shards (rules + indexes + Functions; client data: store, listeners, services; UI) of about 1,500 lines, one `technical-reviewer` each in parallel; one design and one product reviewer over all the changed screens. Then do the cross-shard pass yourself: verify each finding against the code, merge duplicates, and check both ends of every contract a shard said it assumed (a field a component reads that a thunk writes, a rule a client write needs, a payload a tap handler parses). |

A follow-up push reviews only what changed since the last review, at the size of that delta, unless it touches an area the last review didn't cover.

**Before spawning the product and design reviewers**: the emulators running and seeded, Metro on the PR head, dev clients signed in on both devices, and the screenshots from pr-wrap-up taken, so they start from images.

**One driver per device.** Two agents tapping the same simulator ruin each other's walk, and `qa-run.sh` re-seeds data both platforms share. Run the design reviewer (it measures both platforms) and then the product reviewer, or give each one platform and swap when both report. The technical reviewer reads code and can run alongside either.

**Freeze the head while reviewers run.** Metro serves the working tree, so an edit you make during a review changes the app under them. Make fixes in a separate worktree, or wait until every reviewer has reported.

**Reviewers ask each other through you.** Keep each reviewer's agent id. Send each `questionFor` to that role's reviewer from this review (`SendMessage`, one message per reviewer, context kept), never a fresh agent: technical answers with the cause at file:line and the smallest fix there, product with whether the person needs it, design with the pattern that shows it.

## Triage

- Merge duplicates and fix every real in-scope finding; bigger work goes under Follow-ups in the PR body.
- **A severity is a claim:** say from the person's side what they are doing at that moment and whether the fix helps them then.
- **Check a suggested fix against the written rules** (`.github/copilot-instructions.md`, `apps/mobile/docs/design-ux.md`); where a rule says otherwise, the rule wins.
- **A design or product finding you decide not to follow goes to the owner** as a question with the reviewer's option and yours, never quietly dropped.
- After a fix round that changed visible code, the design reviewer re-measures those screens before the PR says "reviewed"; a fix measured only by its author doesn't close a finding.

## Where the owner reviews

One place: **https://github.com/NovaMoonX/Angelia-React-Native/pulls?q=is%3Apr+is%3Aopen+label%3Aready-for-you**. It lists the PRs that are verified, reviewed and ready for their look; drafts are still in progress. The owner's notes doc mirrors it under "Ready for you", with a line on what each needs from them. They answer with a PR comment ("go", or feedback) or in chat. See pr-wrap-up step 5.

## Merging to main (a release)

Before merging anything that releases, and again when the release finishes, walk the owner through what's left, never just "it's merged":

1. Read every merged PR's "What you need to do" and `apps/mobile/RELEASE_TASKS.md`. Each item is either done by a workflow (name the step and confirm it ran), done (say when), verified by you (on the simulators, or by a read-only check), or the owner's. The owner's are only what needs them or only production or a real device can show: give them as a script or exact command, and add them to `RELEASE_TASKS.md` if they aren't there.
2. After the release run: check each workflow-owned item in the run's log, then tell the owner the open items in one list. The 1.0.10 release was announced while the #84 backfill was still owed.
3. **Watch every run from merge to users; never leave one unwatched.** Right after a merge, start `.claude/skills/pr-wrap-up/tools/watch-runs.sh <merge sha>` in the background. The chain to follow:
   - Mobile release: deploy, then builds, submissions, the TestFlight wait and hand-off, then the tag.
   - Mobile update prompt: Android at once, iOS after Beta App Review; it can run for a day.
   - Web hosting, then open the changed pages at `https://angelia.moondreams.dev`. If the change signs in (`/admin`), start sign-in there until Google's account chooser opens; the emulators accept any address, so only the live domain shows an unauthorized one.
   - Every over-the-air update, including a hand-published one: `tools/watch-update.sh <update group id>` in the background for its 6 hours, and once a day for a few days after. A crash or failed install goes to the owner straight away, with the rollback command ready. Exit 3 means the watch couldn't read the numbers: fix that before reporting anything, never report it as zero.

   A failure: read its log, find the cause, fix it (a PR, a re-run of the failed jobs, or a step only the owner can do, said plainly), and watch the re-run. A warning that doesn't fail the run (e.g. the TestFlight hand-off) counts as a failure to chase. Report each stage to the owner as it finishes, and keep the owner's notes doc current. A PR's own runs (PR builds, web preview) are watched the same way from the moment it's opened or marked ready.
4. When the owner reports a miss, name the class of miss, fix the step that should have caught it (this skill, `pr-wrap-up`, an agent file, or a workflow check) in the same turn, and sweep the other merged PRs for the same class.

## Keeping the agents useful

Revise the agent files on your own, in the same turn as the work that showed the need, whenever the owner reports a problem on a screen a review passed, rejects a finding, or a bug turns up after review. For each:

1. Name the **class** of failure, not the instance, and why the agent missed it (no check, too vague, buried, measured the wrong thing).
2. Sharpen the check in the group that owns that class, with the measurement that would have caught it and the real miss as its example; sweep the existing code for the same class.
3. While there, merge overlapping checks and delete ones that restate a rule (point to the rule) or never catch anything. Keep each agent to about ten groups it can run in full.
4. A check that keeps flagging what the owner accepts is narrowed or deleted the same way.
5. A lasting rule for implementers goes in `apps/mobile/docs/design-ux.md` (design) or `.github/copilot-instructions.md` (product, copy, code), folded into the nearest bullet rather than appended.
6. Tell the owner in one line what changed and why.
