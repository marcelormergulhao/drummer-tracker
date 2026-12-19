#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function readStdin() {
  try {
    return fs.readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

function git(args, cwd) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  } catch {
    return '';
  }
}

function allow() {
  process.stdout.write(JSON.stringify({ decision: 'allow' }));
}

function deny(reason) {
  process.stdout.write(JSON.stringify({ decision: 'deny', reason }));
}

function main() {
  const raw = readStdin();
  if (!raw.trim()) return allow();

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return allow();
  }

  const cmd = String(payload?.toolCall?.args?.CommandLine || '');
  const match = cmd.match(/\bgh\s+pr\s+(create|edit)\b/i);
  if (!match) {
    return allow();
  }

  const repoRoot = payload?.cwd || path.resolve(__dirname, '..', '..');
  const currentBranch = git(['rev-parse', '--abbrev-ref', 'HEAD'], repoRoot);
  const headFlag = cmd.match(/--head\s+["']?([^\s"']+)["']?/i)?.[1] || '';
  const baseFlag = cmd.match(/--base\s+["']?([^\s"']+)["']?/i)?.[1] || 'main';

  // Allow PR operations explicitly targeting a different branch (e.g. stacked base updates or worktree branches).
  if (headFlag && currentBranch && headFlag !== currentBranch) {
    return allow();
  }
  if (match[1].toLowerCase() === 'edit' && /\bgh\s+pr\s+edit\s+\d+\b/i.test(cmd) && /--base\b/i.test(cmd)) {
    return allow();
  }

  const headSha = git(['rev-parse', 'HEAD'], repoRoot);
  if (!headSha) return allow();

  // Only enforce when architecture-tracked paths differ from base or have uncommitted edits.
  const dirty = git(['status', '--porcelain', '--', 'src', 'e2e', 'docs/architecture'], repoRoot);
  const diffFromBase = git(
    ['diff', '--name-only', `${baseFlag}...HEAD`, '--', 'src', 'e2e', 'docs/architecture'],
    repoRoot,
  );
  if (!dirty && !diffFromBase) {
    return allow();
  }

  const stampPath = path.join(repoRoot, 'graphify-out', '.arch-last-head');
  if (!dirty && fs.existsSync(stampPath)) {
    try {
      const stamp = JSON.parse(fs.readFileSync(stampPath, 'utf8'));
      if (stamp?.headSha === headSha) {
        return allow();
      }
    } catch {
      // treat corrupt stamp as stale
    }
  }

  return deny(
    'Architecture diagrams & PR test-traceability diff are stale for this commit. ' +
      'Run `npm run arch:pr` (follow .agents/skills/arch-docs/SKILL.md), inspect `graphify-out/pr-review.md` for uncovered modules or flow updates, commit any updates, and retry `gh pr`.',
  );
}

main();
