import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  buildArchitectureModel,
  classifyFile,
  computeGraphDiff,
  inspectTypeScriptSource,
} from './analyze.mjs';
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

describe('Architecture analyzer, PR diff & test traceability', () => {
  it('classifies C4 layers and counts decision branches + test cases accurately', () => {
    expect(classifyFile('src/App.tsx')).toBe('shell');
    expect(classifyFile('src/components/TodayView.tsx')).toBe('ui');
    expect(classifyFile('src/domain/practiceEngine.ts')).toBe('domain');
    expect(classifyFile('src/audio/metronomeEngine.ts')).toBe('audio');
    expect(classifyFile('src/storage/db.ts')).toBe('storage');
    expect(classifyFile('src/domain/practiceEngine.test.ts')).toBe('test-unit');
    expect(classifyFile('e2e/today-runner.spec.ts')).toBe('test-e2e');

    const prod = inspectTypeScriptSource(
      'src/domain/sample.ts',
      `
      export function score(x: number, bonus?: number): number {
        if (x < 0) return 0;
        const extra = bonus ?? 1;
        return x > 10 ? x + extra : x;
      }
      `,
    );
    expect(prod.methods).toHaveLength(1);
    expect(prod.methods[0].name).toBe('score');
    expect(prod.methods[0].branches).toBe(3); // if + ?? + ?:

    const spec = inspectTypeScriptSource(
      'src/domain/sample.test.ts',
      `
      import { score } from './sample';
      describe('score', () => {
        it('clamps negatives', () => { expect(score(-1)).toBe(0); });
        test('adds bonus above 10', () => { expect(score(12, 5)).toBe(17); });
      });
      `,
    );
    expect(spec.tests.map((t) => `${t.suite} > ${t.title}`)).toEqual([
      'score > clamps negatives',
      'score > adds bonus above 10',
    ]);
  });

  it('detects added components, altered method branches, new interactions, and test traceability', () => {
    const baseDir = createTempRepo({
      'src/App.tsx': `import { TodayView } from './components/TodayView'; export function App() { return TodayView(); }`,
      'src/components/TodayView.tsx': `import { calc } from '../domain/calc'; export function TodayView() { return calc(1); }`,
      'src/domain/calc.ts': `export function calc(n: number) { return n + 1; }`,
      'src/domain/calc.test.ts': `import { calc } from './calc'; describe('calc', () => { it('adds one', () => { calc(1); }); });`,
    });

    const headDir = createTempRepo({
      'src/App.tsx': `import { TodayView } from './components/TodayView'; export function App() { return TodayView(); }`,
      'src/components/TodayView.tsx': `import { calc } from '../domain/calc'; import { format } from '../domain/format'; export function TodayView() { return format(calc(1)); }`,
      'src/domain/calc.ts': `export function calc(n: number) { if (n < 0) return 0; return n + 1; }`,
      'src/domain/format.ts': `export function format(n: number) { return String(n); }`,
      'src/domain/calc.test.ts': `import { calc } from './calc'; describe('calc', () => { it('adds one', () => { calc(1); }); it('clamps negative', () => { calc(-2); }); });`,
    });

    const baseModel = buildArchitectureModel(baseDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const headModel = buildArchitectureModel(headDir, { nodes: [], edges: [], godNodes: [], communities: [] });
    const diff = computeGraphDiff(baseModel, headModel);

    expect(diff.components.added.map((c) => c.id)).toEqual(['src/domain/format.ts']);
    expect(diff.components.modified.map((c) => c.id)).toContain('src/domain/calc.ts');
    expect(diff.methods.altered).toEqual([
      expect.objectContaining({ file: 'src/components/TodayView.tsx', name: 'TodayView', branchesBefore: 0, branchesAfter: 0 }),
      expect.objectContaining({ file: 'src/domain/calc.ts', name: 'calc', branchesBefore: 0, branchesAfter: 1 }),
    ]);
    expect(diff.interactions.added).toContainEqual(
      expect.objectContaining({ source: 'src/components/TodayView.tsx', target: 'src/domain/format.ts' }),
    );
    expect(diff.tests.added).toHaveLength(1);
    expect(diff.tests.added[0].title).toBe('clamps negative');

    // calc.ts has a new PR test; format.ts has zero covering tests and is flagged as uncovered
    const calcTrace = diff.traceability.find((t) => t.module === 'src/domain/calc.ts');
    expect(calcTrace.hasNewPrTests).toBe(true);
    expect(diff.uncoveredModules).toContain('src/domain/format.ts');

    // Sticky PR comment & interactive HTML render cleanly without leaking raw script tags
    const comment = renderPrComment({
      meta: { prNumber: '42', baseRef: 'main' },
      diff,
      flows: [{ id: 'F3', title: 'Today', modules: ['src/components/TodayView.tsx'] }],
      previewUrl: 'https://example.github.io/repo/pr/42/',
    });
    expect(comment).toContain(STICKY_MARKER);
    expect(comment).toContain('PR #42');
    expect(comment).toContain('src/domain/format.ts');
    expect(comment).toContain('**1 PR test(s)**');

    const html = renderArchitectureHtml({
      meta: { prNumber: '42', baseRef: 'main', headRef: 'feat/test', headSha: 'abcdef123456' },
      c4: { contextMermaid: 'flowchart LR\nA-->B', containerMermaid: 'flowchart TD\nA-->B' },
      flows: [],
      model: headModel,
      diff,
    });
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('id="arch-data"');
    expect(html).toContain('PR #42');
  });
});
