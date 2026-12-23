import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildArchitectureModel,
  classifyFile,
  classifyTestCategory,
  computeGraphDiff,
  inspectTypeScriptSource,
} from './analyze.mjs';
import { parsePrBrief } from './prBrief.mjs';
import { renderArchitectureHtml } from './renderHtml.mjs';
import { renderPrComment, STICKY_MARKER } from './renderPrComment.mjs';

const tempDirs = [];

function createTempRepo(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'arch-test-'));
  tempDirs.push(dir);
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(dir, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
  }
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    fs.rmSync(tempDirs.pop(), { recursive: true, force: true });
  }
});

describe('Architecture analyzer, 2-level zoom PR diff & test traceability', () => {
  it('extracts JSDoc purpose, React Props, service methods, branch counts, and categorized tests', () => {
    expect(classifyFile('src/App.tsx')).toBe('shell');
    expect(classifyFile('src/components/TodayView.tsx')).toBe('ui');
    expect(classifyFile('src/domain/practiceEngine.ts')).toBe('domain');
    expect(classifyFile('src/storage/db.ts')).toBe('storage');
    expect(classifyFile('e2e/today-runner.spec.ts')).toBe('test-e2e');

    expect(classifyTestCategory('renders normal grid')).toBe('core');
    expect(classifyTestCategory('clamps out-of-range BPM on boundary')).toBe('edge');
    expect(classifyTestCategory('rejects corrupt SVG files with error')).toBe('fault');
    expect(classifyTestCategory('runs offline reload', '', 'test-e2e')).toBe('e2e');

    const prod = inspectTypeScriptSource(
      'src/domain/sample.ts',
      `/** Scores drummer reps cleanly. */
      export function score(x: number, bonus?: number): number {
        if (x < 0) return 0;
        const extra = bonus ?? 1;
        return x > 10 ? x + extra : x;
      }
      `,
    );
    expect(prod.filePurpose).toBe('Scores drummer reps cleanly.');
    expect(prod.methods).toHaveLength(1);
    expect(prod.methods[0].branches).toBe(3);

    const view = inspectTypeScriptSource(
      'src/components/SampleView.tsx',
      `/** Displays sample card. */
      interface SampleViewProps {
        title: string;
        onSave: (val: number) => void;
      }
      export function SampleView({ title, onSave }: SampleViewProps) {
        return title ? onSave(1) : null;
      }
      `,
    );
    expect(view.filePurpose).toBe('Displays sample card.');
    expect(view.props.map((p) => `${p.name}:${p.isCallback}`)).toEqual(['title:false', 'onSave:true']);

    const spec = inspectTypeScriptSource(
      'src/domain/sample.test.ts',
      `
      import { score } from './sample';
      describe('score', () => {
        it('clamps negatives at boundary', () => { expect(score(-1)).toBe(0); });
        it('rejects invalid NaN input with error', () => { expect(score(NaN)).toBe(0); });
        test('adds bonus above 10', () => { expect(score(12, 5)).toBe(17); });
      });
      `,
    );
    expect(spec.tests.map((t) => `${t.category}:${t.title}`)).toEqual([
      'edge:clamps negatives at boundary',
      'fault:rejects invalid NaN input with error',
      'core:adds bonus above 10',
    ]);
    expect(spec.tests[0].calledIdentifiers).toContain('score');
  });

  it('parses structured PR briefs between arch-brief markers', () => {
    const md = `
Some intro text.
<!-- arch-brief:start -->
### Flow Changes
- **F6-backup-sync** (\`added\`):
  - **Expected:** Portable JSON sync across PC and tablet.
  - **Before:** Export and Import buttons were disabled.
  - **After:** Users export JSON and import with Smart Merge or Full Replace.
  - **E2E Validation:** \`e2e/backup-and-tablet-qa.spec.ts\`

### Contract Changes
- \`src/domain/backup.ts\`:
  - **Purpose:** Trust-boundary backup validation and merge rules.
  - \`mergeBackupSmart\`: **Before:** Did not exist. **After:** Merges records by newest updatedAt.
<!-- arch-brief:end -->
`;
    const brief = parsePrBrief(md);
    expect(brief.present).toBe(true);
    expect(brief.flows['F6-backup-sync']).toEqual({
      status: 'added',
      expected: 'Portable JSON sync across PC and tablet.',
      before: 'Export and Import buttons were disabled.',
      after: 'Users export JSON and import with Smart Merge or Full Replace.',
      e2e: '`e2e/backup-and-tablet-qa.spec.ts`',
    });
    expect(brief.contracts['src/domain/backup.ts'].purpose).toBe(
      'Trust-boundary backup validation and merge rules.',
    );
    expect(brief.contracts['src/domain/backup.ts'].parts.mergeBackupSmart).toEqual({
      summary: '',
      before: 'Did not exist.',
      after: 'Merges records by newest updatedAt.',
    });
  });

  it('computes Level 1 flow diffs (added/changed/deleted + hops + E2E) and Level 2 component contracts with per-symbol categorized tests', () => {
    const baseDir = createTempRepo({
      'src/App.tsx': `import { TodayView } from './components/TodayView'; export function App() { return TodayView({ count: 1 }); }`,
      'src/components/TodayView.tsx': `/** Daily runner view. */\nimport { calc } from '../domain/calc';\ninterface TodayViewProps { count: number; }\nexport function TodayView({ count }: TodayViewProps) { return calc(count); }`,
      'src/domain/calc.ts': `/** Tempo math service. */\nexport function calc(n: number) { return n + 1; }\nexport function untouched(n: number) { return n; }`,
      'src/domain/calc.test.ts': `import { calc } from './calc'; describe('calc', () => { it('adds one', () => { calc(1); }); });`,
    });

    const headDir = createTempRepo({
      'src/App.tsx': `import { TodayView } from './components/TodayView'; export function App() { return TodayView({ count: 1, onReset: () => {} }); }`,
      'src/components/TodayView.tsx': `/** Daily runner view. */\nimport { calc } from '../domain/calc';\nimport { format } from '../domain/format';\ninterface TodayViewProps { count: number; onReset: () => void; }\nexport function TodayView({ count }: TodayViewProps) { return format(calc(count)); }`,
      'src/domain/calc.ts': `/** Tempo math service. */\nexport function calc(n: number) { if (n < 0) return 0; return n + 1; }\nexport function untouched(n: number) { return n; }`,
      'src/domain/format.ts': `/** Formats numeric output. */\nexport function format(n: number) { return String(n); }`,
      'src/domain/calc.test.ts': `import { calc } from './calc';
describe('calc', () => {
  it('adds one', () => { calc(1); });
  // @rule F3-R1 (guard)
  it('clamps negative boundary', () => { calc(-2); });
  it('rejects invalid input error', () => { calc(NaN); });
});`,
      'e2e/today-runner.spec.ts': `// @rule F3-R1
test('runs weekday session', async () => {});`,
    });

    const baseFlows = [
      { id: 'F3-today', title: 'Today', screen: 'today', summary: 'Old today flow', modules: ['src/components/TodayView.tsx', 'src/domain/calc.ts'], mermaid: 'flowchart TD\nA-->B' },
      { id: 'F-old', title: 'Removed Flow', screen: 'today', summary: 'Deprecated', modules: ['src/domain/calc.ts'], mermaid: 'flowchart TD\nA-->B' },
    ];
    const headFlows = [
      {
        id: 'F3-today',
        title: 'Today',
        screen: 'today',
        summary: 'Runs today session',
        rules: [{ id: 'F3-R1', rule: 'Clamps negative values cleanly', guard: 'Negative numbers return 0' }],
        modules: ['src/components/TodayView.tsx', 'src/domain/calc.ts', 'src/domain/format.ts'],
        mermaid: 'flowchart TD\nA-->B',
      },
      { id: 'F6-new', title: 'New Format Flow', screen: 'today', summary: 'Formats values', modules: ['src/domain/format.ts'], mermaid: 'flowchart LR\nA-->B' },
    ];

    const prBrief = parsePrBrief(`<!-- arch-brief:start -->
### Flow Changes
- **F3-today** (\`changed\`):
  - **Expected:** Displays formatted tempo counts.
  - **Before:** Returned raw numbers.
  - **After:** Formats output and supports reset callback.
### Contract Changes
- \`src/domain/calc.ts\`:
  - \`calc\`: **Before:** Allowed negatives. **After:** Clamps negative inputs to 0.
<!-- arch-brief:end -->`);

    const baseModel = buildArchitectureModel(baseDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const headModel = buildArchitectureModel(headDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const diff = computeGraphDiff(baseModel, headModel, { baseFlows, headFlows, prBrief });

    // Level 1: Flow diffs
    expect(diff.flowDiffs.map((f) => `${f.id}:${f.status}`)).toEqual([
      'F6-new:added',
      'F3-today:changed',
      'F-old:deleted',
    ]);
    const todayFlow = diff.flowDiffs.find((f) => f.id === 'F3-today');
    expect(todayFlow.before).toBe('Returned raw numbers.');
    expect(todayFlow.after).toBe('Formats output and supports reset callback.');
    expect(todayFlow.hops.some((h) => h.target === 'src/domain/format.ts' && h.isNew)).toBe(true);
    expect(todayFlow.hops.find((h) => h.target === 'src/domain/format.ts')?.shortLabel).toBe('calls format');
    expect(todayFlow.e2eTests.map((t) => t.testFile)).toContain('e2e/today-runner.spec.ts');

    // Level 2: Component contracts
    const calcContract = diff.contractDiffs.find((c) => c.id === 'src/domain/calc.ts');
    expect(calcContract.purpose).toBe('Tempo math service.');
    const calcPart = calcContract.parts.find((p) => p.name === 'calc');
    expect(calcPart.status).toBe('altered');
    expect(calcPart.before).toBe('Allowed negatives.');
    expect(calcPart.after).toBe('Clamps negative inputs to 0.');
    expect(calcPart.tests.core.length).toBe(1);
    expect(calcPart.tests.edge.length).toBe(1);
    expect(calcPart.tests.fault.length).toBe(1);
    // Unchanged part stays marked unchanged so UI can hide it by default
    expect(calcContract.parts.find((p) => p.name === 'untouched')?.status).toBe('unchanged');

    // React View contract includes newly added callback prop onReset
    const viewContract = diff.contractDiffs.find((c) => c.id === 'src/components/TodayView.tsx');
    expect(viewContract.isView).toBe(true);
    expect(viewContract.parts.find((p) => p.name === 'onReset')?.status).toBe('added');
    expect(viewContract.parts.find((p) => p.name === 'onReset')?.kind).toBe('callback-prop');

    // Sticky PR comment & interactive HTML render both Level 1 and Level 2
    const comment = renderPrComment({
      meta: { prNumber: '42', baseRef: 'main' },
      diff,
      previewUrl: 'https://example.github.io/repo/pr/42/',
    });
    expect(comment).toContain(STICKY_MARKER);
    expect(comment).toContain('Level 1 · Directly Affected User Flows');
    expect(comment).toContain('Level 2 · Changed View & Service Contracts');
    expect(comment).toContain('F3-today');
    expect(comment).toContain('New: `F3-R1`');
    expect(comment).toContain('1 Core · 1 Edge · 1 Fault');
    expect(comment).not.toMatch(/\d+→\d+br|\(\d+br\)|had \d+ branches/i);

    const html = renderArchitectureHtml({
      meta: { prNumber: '42', baseRef: 'main', headRef: 'feat/test', headSha: 'abcdef123456' },
      c4: { contextMermaid: 'flowchart LR\nA-->B', containerMermaid: 'flowchart TD\nA-->B' },
      flows: headFlows.map((f) => ({
        ...f,
        userNeed: 'Product need summary.',
        implementationOverview: 'End-to-end implementation summary.',
      })),
      model: headModel,
      diff,
    });
    expect(todayFlow.rules).toHaveLength(1);
    expect(todayFlow.rules[0].id).toBe('F3-R1');
    expect(todayFlow.rules[0].status).toBe('verified');
    expect(todayFlow.rules[0].uiE2e.map((t) => t.testFile)).toEqual(['e2e/today-runner.spec.ts']);
    expect(todayFlow.rules[0].guardTests.map((t) => t.testFile)).toEqual(['src/domain/calc.test.ts']);

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('PR Zoom Review');
    expect(html).toContain('User Need (Product Goal)');
    expect(html).toContain('Business Rules → Verifying Tests');
    expect(html).toContain('svg-hop-pill');
    const scriptMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
    expect(scriptMatch).toBeTruthy();
    const sf = ts.createSourceFile('inline.mjs', scriptMatch[1], ts.ScriptTarget.ES2022, true, ts.ScriptKind.JS);
    expect(sf.parseDiagnostics).toEqual([]);
  });

  it('separates shared-plumbing Regression Watch flows from Directly Affected flows and omits branch-count noise', () => {
    const baseDir = createTempRepo({
      'src/App.tsx': `import { db } from './storage/db'; export function App() { return db.getSongs(); }`,
      'src/storage/db.ts': `/** Local DB. */\nexport interface Repo { getSongs(): number[]; }\nexport const db: Repo = { getSongs: () => [] };`,
      'src/components/TodayView.tsx': `/** Today view. */\nexport function TodayView() { return 1; }`,
      'src/components/SongsView.tsx': `/** Songs view. */\nexport function SongsView() { return 2; }`,
      'e2e/today.spec.ts': `test('runs today', async () => {});`,
      'e2e/songs.spec.ts': `test('runs songs', async () => {});`,
    });

    const headDir = createTempRepo({
      'src/App.tsx': `import { db } from './storage/db'; export function App() { return db.replaceSections(); }`,
      'src/storage/db.ts': `/** Local DB. */\nexport interface Repo { getSongs(): number[]; replaceSections(): number[]; }\nexport const db: Repo = { getSongs: () => [], replaceSections: () => [1] };`,
      'src/components/TodayView.tsx': `/** Today view. */\nexport function TodayView() { return 1; }`,
      'src/components/SongsView.tsx': `/** Songs view. */\nexport function SongsView() { return 3; }`,
      'e2e/today.spec.ts': `test('runs today', async () => {});`,
      'e2e/songs.spec.ts': `test('runs songs', async () => {});`,
    });

    const flows = [
      { id: 'F3-today', title: 'Today', screen: 'today', summary: 'Daily plan', modules: ['src/App.tsx', 'src/storage/db.ts', 'src/components/TodayView.tsx'], mermaid: 'flowchart TD\nA-->B' },
      { id: 'F4-songs', title: 'Songs', screen: 'songs', summary: 'Song intake', modules: ['src/App.tsx', 'src/storage/db.ts', 'src/components/SongsView.tsx'], mermaid: 'flowchart TD\nA-->B' },
    ];

    const baseModel = buildArchitectureModel(baseDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const headModel = buildArchitectureModel(headDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const diff = computeGraphDiff(baseModel, headModel, { baseFlows: flows, headFlows: flows });

    const today = diff.flowDiffs.find((f) => f.id === 'F3-today');
    const songs = diff.flowDiffs.find((f) => f.id === 'F4-songs');
    expect(songs.impact).toBe('direct');
    expect(today.impact).toBe('regression-watch');
    expect(today.sharedPlumbingSummary).toContain('replaceSections');
    expect(today.before).not.toMatch(/branch/i);
    expect(today.after).not.toMatch(/branch/i);

    const comment = renderPrComment({ meta: { prNumber: '25', baseRef: 'main' }, diff });
    expect(comment).toContain('Level 1 · Directly Affected User Flows (1)');
    expect(comment).toContain('Regression Watch (1 flow shares');
    expect(comment).toContain('`F3-today`');
    expect(comment).not.toMatch(/\d+→\d+br|\(\d+br\)|had \d+ branches/i);
  });
});
