export const STICKY_MARKER = '<!-- drummer-tracker-arch-review -->';

/**
 * Generates a concise, scannable sticky PR comment linking to the interactive PR preview HTML.
 */
export function renderPrComment({ meta, diff, flows = [], previewUrl, mainDocsUrl }) {
  const lines = [STICKY_MARKER, `## Architecture & Test Review${meta?.prNumber ? ` — PR #${meta.prNumber}` : ''}`, ''];

  if (previewUrl) {
    lines.push(`**[Open Interactive PR Diff & Test Explorer →](${previewUrl})**${mainDocsUrl ? ` · [Main Architecture Docs](${mainDocsUrl})` : ''}`);
    lines.push('');
  }

  if (!diff || !diff.hasChanges) {
    lines.push('_No structural changes detected in `src/` or `e2e/` compared to `' + (meta?.baseRef || 'main') + '`._');
    return lines.join('\n');
  }

  lines.push('| Dimension | Added | Modified / Altered | Removed |');
  lines.push('| :--- | :---: | :---: | :---: |');
  lines.push(`| **Components (Modules)** | +${diff.components.added.length} | ~${diff.components.modified.length} | -${diff.components.removed.length} |`);
  lines.push(`| **Methods / Functions** | +${diff.methods.added.length} | ~${diff.methods.altered.length} | -${diff.methods.removed.length} |`);
  lines.push(`| **Module Interactions** | +${diff.interactions.added.length} | — | -${diff.interactions.removed.length} |`);
  lines.push(`| **Cross-File Calls (Graphify)** | +${diff.calls.added.length} | — | -${diff.calls.removed.length} |`);
  lines.push(`| **Automated Test Cases** | +${diff.tests.added.length} | ~${diff.tests.modified.length} | -${diff.tests.removed.length} |`);
  lines.push('');

  if (diff.uncoveredModules.length > 0) {
    lines.push(`> **Coverage Warning:** ${diff.uncoveredModules.length} changed production module(s) have no linked tests: ${diff.uncoveredModules.map((m) => `\`${m}\``).join(', ')}`);
    lines.push('');
  }

  const changedModSet = new Set([
    ...diff.components.added.map((c) => c.id),
    ...diff.components.modified.map((c) => c.id),
  ]);
  const affectedFlows = flows.filter((f) => f.modules.some((m) => changedModSet.has(m)));
  if (affectedFlows.length > 0) {
    lines.push(`**Affected User Flows:** ${affectedFlows.map((f) => `\`${f.id}\` (${f.title})`).join(', ')}`);
    lines.push('');
  }

  if (diff.traceability.length > 0) {
    lines.push('### Changed Modules → Test Coverage');
    lines.push('');
    lines.push('| Module | Change | Methods (Branches) | Linked Tests |');
    lines.push('| :--- | :--- | :--- | :--- |');
    for (const row of diff.traceability.slice(0, 15)) {
      const methSummary = [
        ...row.addedMethods.map((m) => `+${m.name}(${m.branches}br)`),
        ...row.alteredMethods.map((m) => `~${m.name}(${m.branchesBefore}→${m.branchesAfter}br)`),
      ]
        .slice(0, 4)
        .join(', ') || '_imports/types_';

      const testSummary = row.hasNewPrTests
        ? `**${row.prTests.length} PR test(s)** (+${row.existingTests.length} existing)`
        : row.covered
          ? `${row.existingTests.length} existing test(s)`
          : '**None (Uncovered)**';

      lines.push(`| \`${row.module}\` | ${row.status} | ${methSummary} | ${testSummary} |`);
    }
    if (diff.traceability.length > 15) {
      lines.push(`| _...and ${diff.traceability.length - 15} more_ | | | See interactive explorer |`);
    }
    lines.push('');
  }

  if (diff.interactions.added.length > 0 || diff.interactions.removed.length > 0) {
    lines.push('<details><summary>New &amp; Removed Module Interactions (' + (diff.interactions.added.length + diff.interactions.removed.length) + ')</summary>');
    lines.push('');
    for (const e of diff.interactions.added.slice(0, 20)) {
      lines.push(`- \`+\` \`${e.source}\` → \`${e.target}\`${e.symbols.length ? ` (${e.symbols.slice(0, 4).join(', ')})` : ''}`);
    }
    for (const e of diff.interactions.removed.slice(0, 20)) {
      lines.push(`- \`-\` \`${e.source}\` → \`${e.target}\``);
    }
    lines.push('');
    lines.push('</details>');
  }

  return lines.join('\n');
}
