#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildArchitectureModel, computeGraphDiff } from './analyze.mjs';
import { createEmptyBrief, parsePrBrief } from './prBrief.mjs';
import { renderArchitectureHtml } from './renderHtml.mjs';
import { renderPrComment } from './renderPrComment.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '..', '..');

function parseArgs(argv) {
  const opts = {
    base: '',
    outDir: path.join(REPO_ROOT, 'graphify-out', 'arch-site'),
    commentOut: path.join(REPO_ROOT, 'graphify-out', 'pr-review.md'),
    prNumber: '',
    prBodyFile: '',
    previewUrl: '',
    mainDocsUrl: '',
    writeGraphifyOut: true,
    noStamp: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--base') opts.base = argv[++i] || '';
    else if (a === '--out-dir') opts.outDir = path.resolve(argv[++i]);
    else if (a === '--comment-out') opts.commentOut = path.resolve(argv[++i]);
    else if (a === '--pr') opts.prNumber = argv[++i] || '';
    else if (a === '--pr-body') opts.prBodyFile = path.resolve(argv[++i]);
    else if (a === '--preview-url') opts.previewUrl = argv[++i] || '';
    else if (a === '--main-docs-url') opts.mainDocsUrl = argv[++i] || '';
    else if (a === '--no-graphify-out') opts.writeGraphifyOut = false;
    else if (a === '--no-stamp') opts.noStamp = true;
  }
  return opts;
}

function runGit(args, cwd = REPO_ROOT) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function findGraphifyPython() {
  const saved = path.join(REPO_ROOT, 'graphify-out', '.graphify_python');
  if (fs.existsSync(saved)) {
    const p = fs.readFileSync(saved, 'utf8').trim();
    if (p && fs.existsSync(p)) return p;
  }
  for (const cand of ['python', 'python3']) {
    try {
      execFileSync(cand, ['-c', 'import graphify'], { stdio: 'ignore' });
      return cand;
    } catch {
      // try next candidate
    }
  }
  throw new Error(
    'Python with `graphify` installed was not found. Install it via `pip install graphifyy` (or `uv tool install graphifyy`).',
  );
}

function extractGraphifyForDir(pyBin, targetDir, outJsonPath, writeGraphifyDir = '') {
  const scriptPath = path.join(__dirname, 'extract_graphify.py');
  const args = [scriptPath, '--root', targetDir, '--out', outJsonPath];
  if (writeGraphifyDir) {
    args.push('--write-graphify-out', writeGraphifyDir);
  }
  execFileSync(pyBin, args, { stdio: 'inherit' });
  return JSON.parse(fs.readFileSync(outJsonPath, 'utf8'));
}

function resolveBaseRef(requestedBase) {
  if (!requestedBase) return '';
  if (runGit(['rev-parse', '--verify', requestedBase])) return requestedBase;
  if (runGit(['rev-parse', '--verify', `origin/${requestedBase}`])) return `origin/${requestedBase}`;
  return '';
}

function loadFlowsDoc(rootDir) {
  const flowsPath = path.join(rootDir, 'docs', 'architecture', 'flows.json');
  if (!fs.existsSync(flowsPath)) {
    return { c4: { contextMermaid: '', containerMermaid: '' }, flows: [] };
  }
  return JSON.parse(fs.readFileSync(flowsPath, 'utf8'));
}

function loadPrBrief(prBodyFile) {
  const candidate = prBodyFile || path.join(REPO_ROOT, 'graphify-out', 'pr-brief.md');
  if (!fs.existsSync(candidate)) return createEmptyBrief();
  return parsePrBrief(fs.readFileSync(candidate, 'utf8'));
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const pyBin = findGraphifyPython();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'drummer-arch-'));
  let baseWorktree = '';

  try {
    const headGraphJson = path.join(tmpDir, 'head-graph.json');
    const graphifyOutDir = opts.writeGraphifyOut ? path.join(REPO_ROOT, 'graphify-out') : '';
    const headGraphify = extractGraphifyForDir(pyBin, REPO_ROOT, headGraphJson, graphifyOutDir);
    const headModel = buildArchitectureModel(REPO_ROOT, headGraphify);
    const headFlowsDoc = loadFlowsDoc(REPO_ROOT);

    let baseModel = null;
    let baseFlows = [];
    const resolvedBase = resolveBaseRef(opts.base);
    if (resolvedBase) {
      baseWorktree = path.join(tmpDir, 'base-wt');
      execFileSync('git', ['worktree', 'add', '--detach', baseWorktree, resolvedBase], {
        cwd: REPO_ROOT,
        stdio: 'ignore',
      });
      const baseGraphJson = path.join(tmpDir, 'base-graph.json');
      const baseGraphify = extractGraphifyForDir(pyBin, baseWorktree, baseGraphJson);
      baseModel = buildArchitectureModel(baseWorktree, baseGraphify);
      baseFlows = loadFlowsDoc(baseWorktree).flows || [];
    }

    const prBrief = loadPrBrief(opts.prBodyFile);
    const diff = computeGraphDiff(baseModel, headModel, {
      baseFlows,
      headFlows: headFlowsDoc.flows || [],
      prBrief,
    });

    const meta = {
      generatedAt: new Date().toISOString(),
      headRef: runGit(['rev-parse', '--abbrev-ref', 'HEAD']) || 'HEAD',
      headSha: runGit(['rev-parse', 'HEAD']) || '',
      baseRef: resolvedBase || opts.base || '',
      prNumber: opts.prNumber || '',
    };

    const payload = {
      meta,
      c4: headFlowsDoc.c4,
      flows: headFlowsDoc.flows,
      model: headModel,
      diff,
    };

    fs.mkdirSync(opts.outDir, { recursive: true });
    fs.writeFileSync(path.join(opts.outDir, 'index.html'), renderArchitectureHtml(payload), 'utf8');
    fs.writeFileSync(path.join(opts.outDir, 'data.json'), JSON.stringify(payload, null, 2), 'utf8');
    fs.writeFileSync(path.join(opts.outDir, '.nojekyll'), '', 'utf8');

    const commentMd = renderPrComment({
      meta,
      diff,
      flows: headFlowsDoc.flows,
      previewUrl: opts.previewUrl,
      mainDocsUrl: opts.mainDocsUrl,
    });
    fs.mkdirSync(path.dirname(opts.commentOut), { recursive: true });
    fs.writeFileSync(opts.commentOut, commentMd, 'utf8');

    if (!opts.noStamp && meta.headSha) {
      const stampDir = path.join(REPO_ROOT, 'graphify-out');
      fs.mkdirSync(stampDir, { recursive: true });
      fs.writeFileSync(
        path.join(stampDir, '.arch-last-head'),
        JSON.stringify({ headSha: meta.headSha, baseRef: meta.baseRef, generatedAt: meta.generatedAt }),
        'utf8',
      );
    }

    console.log(`Architecture site generated: ${path.join(opts.outDir, 'index.html')}`);
    console.log(`Graphify AST: ${headModel.graphifyMeta.nodeCount} nodes, ${headModel.graphifyMeta.edgeCount} edges`);
    console.log(`Production modules: ${headModel.components.length} | Test suites: ${headModel.testSuites.length}`);
    if (diff) {
      const affected = (diff.flowDiffs || []).filter((f) => f.status !== 'unchanged');
      console.log(
        `PR Diff vs ${meta.baseRef}: flows (${affected.length} affected), ` +
          `components (+${diff.components.added.length}/~${diff.components.modified.length}/-${diff.components.removed.length}), ` +
          `methods (+${diff.methods.added.length}/~${diff.methods.altered.length}/-${diff.methods.removed.length}), ` +
          `interactions (+${diff.interactions.added.length}/-${diff.interactions.removed.length}), ` +
          `tests (+${diff.tests.added.length}/~${diff.tests.modified.length})`,
      );
      if (diff.uncoveredModules.length > 0) {
        console.warn(`WARNING: Uncovered changed modules: ${diff.uncoveredModules.join(', ')}`);
      }
    }
  } finally {
    if (baseWorktree) {
      try {
        execFileSync('git', ['worktree', 'remove', '--force', baseWorktree], {
          cwd: REPO_ROOT,
          stdio: 'ignore',
        });
      } catch {
        // best-effort cleanup
      }
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
