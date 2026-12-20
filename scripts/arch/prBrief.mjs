/**
 * Deterministic parser for structured PR review briefs embedded in a PR description
 * between `<!-- arch-brief:start -->` and `<!-- arch-brief:end -->`.
 */

const START_RE = /<!--\s*arch-brief:start\s*-->/i;
const END_RE = /<!--\s*arch-brief:end\s*-->/i;

export function createEmptyBrief() {
  return {
    present: false,
    flows: {},
    contracts: {},
  };
}

function normalizePath(p) {
  return String(p || '')
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.\//, '');
}

function parseBeforeAfter(text) {
  const clean = text.trim();
  const beforeMatch = clean.match(/\*\*Before:\*\*\s*([\s\S]*?)(?=\*\*After:\*\*|$)/i);
  const afterMatch = clean.match(/\*\*After:\*\*\s*([\s\S]*?)$/i);
  if (beforeMatch || afterMatch) {
    return {
      summary: clean.replace(/\*\*Before:\*\*[\s\S]*$/i, '').trim(),
      before: beforeMatch ? beforeMatch[1].trim().replace(/\s+/g, ' ') : '',
      after: afterMatch ? afterMatch[1].trim().replace(/\s+/g, ' ') : '',
    };
  }
  return { summary: clean, before: '', after: '' };
}

export function parsePrBrief(markdown) {
  if (!markdown || typeof markdown !== 'string') {
    return createEmptyBrief();
  }

  const startMatch = START_RE.exec(markdown);
  if (!startMatch) {
    return createEmptyBrief();
  }

  const afterStart = markdown.slice(startMatch.index + startMatch[0].length);
  const endMatch = END_RE.exec(afterStart);
  const body = (endMatch ? afterStart.slice(0, endMatch.index) : afterStart).replace(/\r\n/g, '\n');

  const brief = {
    present: true,
    flows: {},
    contracts: {},
  };

  let section = '';
  let currentFlowId = '';
  let currentModule = '';

  for (const rawLine of body.split('\n')) {
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (!trimmed) continue;

    if (/^###\s+Flow Changes/i.test(trimmed)) {
      section = 'flows';
      currentFlowId = '';
      currentModule = '';
      continue;
    }
    if (/^###\s+Contract Changes/i.test(trimmed)) {
      section = 'contracts';
      currentFlowId = '';
      currentModule = '';
      continue;
    }

    if (section === 'flows') {
      // Top-level flow bullet: - **F6-backup-sync** (`added`):
      const flowHeader = line.match(/^-\s+\*\*([^*]+)\*\*(?:\s*\(`?(added|changed|deleted)`?\))?:?\s*(.*)$/i);
      if (flowHeader) {
        currentFlowId = flowHeader[1].trim();
        brief.flows[currentFlowId] = {
          status: (flowHeader[2] || '').toLowerCase(),
          expected: flowHeader[3]?.trim() || '',
          before: '',
          after: '',
          e2e: '',
        };
        continue;
      }

      if (currentFlowId && brief.flows[currentFlowId]) {
        const field = trimmed.match(/^-\s+\*\*(Expected|Before|After|E2E(?: Validation)?):\*\*\s*(.+)$/i);
        if (field) {
          const key = field[1].toLowerCase();
          const val = field[2].trim();
          if (key === 'expected') brief.flows[currentFlowId].expected = val;
          else if (key === 'before') brief.flows[currentFlowId].before = val;
          else if (key === 'after') brief.flows[currentFlowId].after = val;
          else brief.flows[currentFlowId].e2e = val;
        }
      }
    } else if (section === 'contracts') {
      // Top-level module bullet: - `src/domain/backup.ts`:
      const modHeader = line.match(/^-\s+`([^`]+)`:?\s*(.*)$/);
      if (modHeader) {
        currentModule = normalizePath(modHeader[1]);
        brief.contracts[currentModule] = {
          purpose: modHeader[2]?.trim() || '',
          parts: {},
        };
        continue;
      }

      if (currentModule && brief.contracts[currentModule]) {
        const purposeMatch = trimmed.match(/^-\s+\*\*Purpose:\*\*\s*(.+)$/i);
        if (purposeMatch) {
          brief.contracts[currentModule].purpose = purposeMatch[1].trim();
          continue;
        }
        const partMatch = trimmed.match(/^-\s+`([^`]+)`(?:\(\))?:?\s*(.+)$/);
        if (partMatch) {
          const partName = partMatch[1].trim().replace(/\(\)$/, '');
          brief.contracts[currentModule].parts[partName] = parseBeforeAfter(partMatch[2]);
        }
      }
    }
  }

  return brief;
}
