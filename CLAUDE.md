# Angelia

Monorepo: `apps/mobile` (Expo / React Native app, Firebase backend in `apps/mobile/functions`) and `apps/web` (Vite site).

## Conventions

The product, copy, code-style and docs rules live in `.github/copilot-instructions.md` (Cursor reads the same rules from `.cursor/rules/`). Follow them: terminology ("Circle", "Host"), Firestore field conventions, Cloud Functions type sync, `BETA_UPDATE_NOTES.txt`, `TESTING.md`, dated docs under `/docs/YYYY/MM/DD/`, and never working on `main`.

## Local development and testing

- Run against the **Firebase emulators with seeded fixtures**, never the production project: `apps/mobile/SEEDING.md` (`npm run emulators`, `npm run seed:reset`, `npm run start:emulators`; sign in as `alex@angelia.test` / `angelia-fixture`).
- `npm run ts:check` in `apps/mobile` — compare against the base branch; the baseline has existing errors.
- Device flows and push payloads: `apps/mobile/.maestro/`.

## Every PR

Ends with `.claude/skills/pr-wrap-up/SKILL.md`: verify on the iOS simulator and Android emulator, before/after screenshots in the PR body, a regression check with security rules first, the review the diff calls for (the technical, design and product reviewers in `.claude/agents/`, sized by `.claude/skills/orchestrate/SKILL.md`), and the standard PR body.

Before building anything visible, read `apps/mobile/docs/design-ux.md`, **Alignment** first: the design reviewer measures every rule in it.

## Releases

`apps/mobile/docs/release-process.md`. Store builds run on GitHub's own machines (`eas build --local`), with Expo's cloud only as a backup guarded by the account's monthly build budget (`apps/mobile/scripts/expoBuildBudget.ts`; "Where the store builds run"). A PR gets iOS and Android builds (to TestFlight and Play internal testing) only when the owner adds the `eas-build` label; opening it, marking it ready or pushing builds nothing, and agents never add that label, they ask her. Merging to `main` builds, submits, and (for a new version) publishes the version gate in Firestore and tags the release; a code-only change ships over the air with the `ota` label. Never start an Expo cloud build by hand or in a new workflow step without that budget check.
