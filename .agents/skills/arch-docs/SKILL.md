---
name: arch-docs
description: Regenerate Graphify architecture diagrams, interactive HTML explorer, and PR test-traceability diff. Use before creating or updating a PR, when adding a screen or user flow, or when evaluating test coverage of branch changes.
---

# Architecture Docs & PR Test Traceability

Regenerates the Graphify AST graph (`graphify-out/`), the interactive C4/screen-filtered HTML explorer (`graphify-out/arch-site/index.html`), and the PR diff + test-traceability report (`graphify-out/pr-review.md`).

## Steps

1. **Generate the graph diff and HTML site against the base branch**
   Run:
   ```bash
   npm run arch:pr
   ```
   *(Pass `-- --base <branch>` if the PR targets a branch other than `main`, or run `npm run arch:generate` on `main` for a full baseline build.)*
   **Done when:** `graphify-out/arch-site/index.html`, `graphify-out/pr-review.md`, and `graphify-out/.arch-last-head` are written with exit code `0`.

2. **Audit `graphify-out/pr-review.md` for coverage gaps**
   Read `graphify-out/pr-review.md` and check every added or altered production module:
   - Confirm every new or altered method with increased decision branches (`branchesBefore → branchesAfter`) is exercised by a Vitest or Playwright test.
   - If any changed production module is listed under **Uncovered**, add the missing test, commit it, and re-run Step 1.
   **Done when:** Every changed production module in `pr-review.md` has intentional test coverage (or an explicit rationale in the PR summary).

3. **Update curated user flows when a new vertical slice lands**
   When the PR introduces a new screen, new major user-triggered flow, or changes an existing flow's sequence in [flows.json](../../../docs/architecture/flows.json):
   - Update `docs/architecture/flows.json` (Mermaid diagram + `modules` array).
   - Commit the update and re-run Step 1 so the PR preview badges and Flow → Test links reflect the new flow.
   **Done when:** Every new screen or user-triggered flow appears in `docs/architecture/flows.json` and the stamp matches `HEAD`.

4. **Create or update the PR**
   Keep the PR body focused on intent, key trade-offs, and verification commands. The GitHub Action (`.github/workflows/pr-arch-review.yml`) publishes the interactive PR preview to GitHub Pages (`/pr/<N>/`) and updates the sticky PR review comment automatically on every push.
