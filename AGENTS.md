# Drummer Tracker

Offline-first, dark-mode drum practice & song-decomposition PWA designed for a 10-inch Android tablet (Redmi Pad 2, `1280×800` landscape) and desktop.

## Stack & Verification

- **Stack:** Node.js, TypeScript, Vite, React, `vite-plugin-pwa`, IndexedDB, Vitest + Testing Library, Playwright (`1280×800` touch emulation).
- **Verification gates (once scaffolded):** `npx tsc --noEmit`, `npx vitest run`, `npm run build`, and `npx playwright test`.
- **LAN serving:** `npm run serve:lan` (`vite preview --host`) for local tablet install.

## Agent skills

### Issue tracker

Issues and specs are tracked in GitHub Issues on `marcelormergulhao/drummer-tracker` via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

Uses the five default triage labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` at repo root and `docs/adr/`). See `docs/agents/domain.md`.

### Architecture diagrams, Business Rules & PR test traceability

Whenever you change production code, tests, user flows, or business rules, regenerate the architecture explorer (`npm run arch:pr`; skill: `.agents/skills/arch-docs/SKILL.md`), keep `docs/architecture/flows.json` (`userNeed`, `implementationOverview`, numbered `rules`) and `// @rule <ID>` test tags in sync, and include an `<!-- arch-brief -->` Before/After summary in the PR body.
