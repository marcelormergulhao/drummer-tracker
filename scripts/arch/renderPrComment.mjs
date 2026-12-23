export const STICKY_MARKER = '<!-- drummer-tracker-arch-review -->';

function escapePipe(str) {
  return String(str || '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

/**
 * Generates a concise, 2-level sticky PR comment:
 * - Level 1: Affected User Flows (Added / Changed / Deleted + Before/After + E2E validation)
 * - Level 2: Changed View & Service Contracts (Purpose, changed public parts, Core/Edge/Fault/E2E tests)
 */
export function renderPrComment({ meta, diff, previewUrl, mainDocsUrl }) {
  const lines = [STICKY_MARKER, `## Architecture & Test Review${meta?.prNumber ? ` — PR #${meta.prNumber}` : ''}`, ''];

  if (previewUrl) {
    lines.push(
      `**[Open Interactive 2-Level PR Review Explorer →](${previewUrl})**${mainDocsUrl ? ` · [Main Architecture Docs](${mainDocsUrl})` : ''}`,
    );
    lines.push('');
  }

  if (!diff || !diff.hasChanges) {
    lines.push('_No structural changes detected in `src/` or `e2e/` compared to `' + (meta?.baseRef || 'main') + '`._');
    return lines.join('\n');
  }

  if (diff.uncoveredModules.length > 0) {
    lines.push(
      `> **Coverage Warning:** ${diff.uncoveredModules.length} changed production module(s) have no linked tests: ${diff.uncoveredModules.map((m) => `\`${m}\``).join(', ')}`,
    );
    lines.push('');
  }

  // LEVEL 1: Directly Affected User-Triggered Flows vs. Shared-Plumbing Regression Watch
  const allAffected = (diff.flowDiffs || []).filter((f) => f.status !== 'unchanged');
  const directFlows = allAffected.filter((f) => f.impact !== 'regression-watch');
  const regressionFlows = allAffected.filter((f) => f.impact === 'regression-watch');

  lines.push(`### Level 1 · Directly Affected User Flows (${directFlows.length})`);
  lines.push('');
  if (directFlows.length > 0) {
    lines.push('| Flow | Status | What Changed (Before → After) | QA Verification (Rules & E2E) |');
    lines.push('| :--- | :---: | :--- | :--- |');
    for (const f of directFlows) {
      const e2eList = f.e2eTests.length
        ? f.e2eTests.map((t) => `\`${t.testFile.split('/').pop()}\``).filter((v, i, a) => a.indexOf(v) === i).join(', ')
        : f.behavioralTests.length
          ? `${f.behavioralTests.length} UI test(s) _(no E2E)_`
          : '**None**';
      const rules = f.rules || [];
      const verifiedCount = rules.filter((r) => r.status === 'verified').length;
      const newRules = rules.filter((r) => r.change === 'added').map((r) => `\`${r.id}\``);
      const updatedRules = rules.filter((r) => r.change === 'updated').map((r) => `\`${r.id}\``);
      const deltaNotes = [
        ...(newRules.length ? [`New: ${newRules.join(', ')}`] : []),
        ...(updatedRules.length ? [`Updated: ${updatedRules.join(', ')}`] : []),
      ];
      const ruleNote = rules.length
        ? `${deltaNotes.length ? `${deltaNotes.join(' · ')} · ` : ''}Rules: **${verifiedCount}/${rules.length}** verified<br>`
        : '';
      const ba = `**Before:** ${escapePipe(f.before)}<br>**After:** ${escapePipe(f.after)}`;
      lines.push(`| **\`${f.id}\`** ${escapePipe(f.title)} | \`${f.status}\` | ${ba} | ${ruleNote}E2E: ${e2eList} |`);
    }
  } else {
    lines.push('_No user-facing flows changed behavior directly in this PR._');
  }
  lines.push('');

  if (regressionFlows.length > 0) {
    const plumbingSet = new Set();
    const regE2eSet = new Set();
    for (const f of regressionFlows) {
      if (f.sharedPlumbingSummary) {
        for (const item of f.sharedPlumbingSummary.split(', ')) {
          if (item.trim()) plumbingSet.add(item.trim());
        }
      }
      for (const t of f.e2eTests || []) {
        regE2eSet.add(`\`${t.testFile.split('/').pop()}\``);
      }
    }
    const flowTags = regressionFlows.map((f) => `\`${f.id}\``).join(', ');
    const plumbingText = Array.from(plumbingSet).join(', ');
    const e2eText = regE2eSet.size > 0 ? Array.from(regE2eSet).join(', ') : '_none linked_';
    lines.push(
      `> **Regression Watch (${regressionFlows.length} ${regressionFlows.length === 1 ? 'flow shares' : 'flows share'} touched plumbing — no behavior change expected):** ${flowTags} share ${plumbingText}. Guarded by ${e2eText}.`,
    );
    lines.push('');
  }

  // LEVEL 2: Changed View & Service Contracts
  const contracts = diff.contractDiffs || [];
  lines.push(`### Level 2 · Changed View & Service Contracts (${contracts.length})`);
  lines.push('');
  if (contracts.length > 0) {
    lines.push('| Component | Change | Changed Contract Parts | Tests (Core / Edge / Fault / E2E) |');
    lines.push('| :--- | :---: | :--- | :--- |');
    for (const c of contracts.slice(0, 15)) {
      const changedParts = c.parts
        .filter((p) => p.status !== 'unchanged')
        .slice(0, 4)
        .map((p) => {
          const prefix = p.status === 'added' ? '+' : p.status === 'removed' ? '-' : '~';
          return `\`${prefix}${p.name}\``;
        })
        .join(', ') || '_imports / internal_';

      const t = c.moduleTests;
      const total = t.core.length + t.edge.length + t.fault.length + t.e2e.length;
      const testStr = total === 0
        ? '**Uncovered**'
        : `${t.core.length} Core · ${t.edge.length} Edge · ${t.fault.length} Fault · ${t.e2e.length} E2E`;

      lines.push(`| \`${c.id}\` | \`${c.status}\` | ${changedParts} | ${testStr} |`);
    }
    if (contracts.length > 15) {
      lines.push(`| _...and ${contracts.length - 15} more_ | | | See interactive explorer |`);
    }
  }
  lines.push('');

  if (diff.interactions.added.length > 0 || diff.interactions.removed.length > 0) {
    lines.push(
      '<details><summary>Module Interaction Changes (+' +
        diff.interactions.added.length +
        ' / -' +
        diff.interactions.removed.length +
        ' links · +' +
        diff.calls.added.length +
        ' cross-file calls)</summary>',
    );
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
