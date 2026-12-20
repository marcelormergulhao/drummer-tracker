---
name: arch-docs
description: Regenerate Graphify architecture diagrams, 2-level zoom-in HTML explorer, and PR test-traceability diff. Use before creating or updating a PR, when adding a screen or user flow, or when evaluating test coverage of branch changes.
---

# Architecture Docs, Business Rules & 2-Level PR Review

Regenerates the Graphify AST graph (`graphify-out/`), the 2-level zoom-in HTML explorer (`graphify-out/arch-site/index.html`), the Business Rules → Verifying Tests matrix (`// @rule`), and the PR diff report (`graphify-out/pr-review.md`). Run this after any code, flow, business-rule, or test change before creating or updating a PR.

## Steps

1. **Keep component purpose co-located in code**
   When adding or materially editing a production module under `src/`, put a 1-line top-of-file JSDoc comment (`/** ... */`) describing what that component exists for. The Level 2 contract viewer reads it automatically.

2. **Update `docs/architecture/flows.json` and `@rule` test tags when a user flow changes**
   When the PR adds, modifies, or deletes a screen or user-triggered flow:
   - Update [flows.json](../../../docs/architecture/flows.json) with `id`, `title`, `summary`, concise product-owner `userNeed` and `implementationOverview`, numbered `rules: [{ id, rule, guard }]`, `modules`, and `mermaid`.
   - Tag the verifying Vitest and Playwright `it()`/`test()` blocks with a leading comment: `// @rule F1-R1` for UI/E2E proof and `// @rule F1-R1 (guard)` (or on unit/boundary tests) for negative/boundary guards.
   **Done when:** Every business rule in `flows.json` has both UI/E2E proof and boundary/guard proof linked via `// @rule`.

3. **Generate the graph diff and audit `graphify-out/pr-review.md`**
   Run:
   ```bash
   npm run arch:pr
   ```
   *(Pass `-- --base <branch>` for stacked PRs targeting a branch other than `main`, `npm run arch:generate` for a baseline without a diff, or `-- --pr-body <file>` to preview a local PR brief.)*
   Preview locally anytime via `python -m http.server 4174 --directory graphify-out/arch-site` (open `http://localhost:4174`).
   Read `graphify-out/pr-review.md` and check:
   - **Level 1 (Flows):** Every affected user flow has E2E or behavioral UI validation.
   - **Level 2 (Contracts):** Every added or altered public export / View prop has Core, Edge Case, and Fault/Validation tests where applicable, and zero changed production modules are Uncovered.
   **Done when:** `graphify-out/.arch-last-head` matches `HEAD` and every changed production module has intentional test coverage.

4. **Include a structured `arch-brief` block in the PR description**
   Include this compact block in the PR body (zero git conflicts across stacked PRs; `.github/workflows/pr-arch-review.yml` parses it into the Level 1 & Level 2 interactive explorer automatically on `opened`, `edited`, and `synchronize`):

   ```markdown
   <!-- arch-brief:start -->
   ### Flow Changes
   - **<FLOW-ID>** (`added` | `changed` | `deleted`):
     - **Expected:** <1-sentence outcome the user expects>
     - **Before:** <what the app did before this PR>
     - **After:** <what the app does after this PR>
     - **E2E Validation:** `<e2e/spec-file.spec.ts>`

   ### Contract Changes
   - `<src/path/to/file.ts>`:
     - **Purpose:** <1-sentence reason this component exists>
     - `<exportedSymbolOrProp>`: **Before:** <old behavior> **After:** <new behavior>
   <!-- arch-brief:end -->
   ```

   **Done when:** Every affected flow and changed public contract in the PR has a crisp Before/After entry in the PR body.
