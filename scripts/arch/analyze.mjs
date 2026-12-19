import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const LAYER_ORDER = ['shell', 'ui', 'hooks', 'domain', 'audio', 'storage'];

export const LAYER_META = {
  shell: { label: 'App Shell', color: '#818cf8' },
  ui: { label: 'UI Views & Components', color: '#38bdf8' },
  hooks: { label: 'Browser Hooks', color: '#a78bfa' },
  domain: { label: 'Pure Domain', color: '#34d399' },
  audio: { label: 'Web Audio Engine', color: '#f59e0b' },
  storage: { label: 'Storage & Media', color: '#fb7185' },
  'test-unit': { label: 'Vitest Suite', color: '#94a3b8' },
  'test-e2e': { label: 'Playwright E2E', color: '#c084fc' },
  other: { label: 'Other', color: '#64748b' },
};

const SCREEN_DEFS = [
  { id: 'today', label: 'Today', entry: 'src/components/TodayView.tsx' },
  { id: 'songs', label: 'Songs & Studio', entry: 'src/components/SongsView.tsx' },
  { id: 'feeders', label: 'Feeders', entry: 'src/components/FeedersView.tsx' },
  { id: 'metronome', label: 'Metronome', entry: 'src/components/MetronomeView.tsx' },
  { id: 'settings', label: 'Settings', entry: 'src/components/SettingsModal.tsx' },
];

export function normalizeRelPath(filePath) {
  return String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
}

export function classifyFile(relPath) {
  const p = normalizeRelPath(relPath);
  if (p.startsWith('e2e/') && p.endsWith('.spec.ts')) return 'test-e2e';
  if (p.includes('.test.') || p.startsWith('src/test/')) return 'test-unit';
  if (p === 'src/App.tsx' || p === 'src/main.tsx') return 'shell';
  if (p.startsWith('src/components/')) return 'ui';
  if (p.startsWith('src/hooks/')) return 'hooks';
  if (p.startsWith('src/domain/')) return 'domain';
  if (p.startsWith('src/audio/')) return 'audio';
  if (p.startsWith('src/storage/')) return 'storage';
  return 'other';
}

export function isTestLayer(layer) {
  return layer === 'test-unit' || layer === 'test-e2e';
}

function hashText(text) {
  return crypto
    .createHash('sha1')
    .update(text.replace(/\s+/g, ' ').trim())
    .digest('hex')
    .slice(0, 12);
}

function countBranches(node) {
  let branches = 0;
  function visit(n) {
    switch (n.kind) {
      case ts.SyntaxKind.IfStatement:
      case ts.SyntaxKind.ConditionalExpression:
      case ts.SyntaxKind.CaseClause:
      case ts.SyntaxKind.CatchClause:
      case ts.SyntaxKind.ForStatement:
      case ts.SyntaxKind.ForInStatement:
      case ts.SyntaxKind.ForOfStatement:
      case ts.SyntaxKind.WhileStatement:
      case ts.SyntaxKind.DoStatement:
        branches += 1;
        break;
      case ts.SyntaxKind.BinaryExpression: {
        const op = n.operatorToken.kind;
        if (
          op === ts.SyntaxKind.AmpersandAmpersandToken ||
          op === ts.SyntaxKind.BarBarToken ||
          op === ts.SyntaxKind.QuestionQuestionToken
        ) {
          branches += 1;
        }
        break;
      }
      default:
        break;
    }
    ts.forEachChild(n, visit);
  }
  visit(node);
  return branches;
}

function hasExportModifier(node) {
  return Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
}

function getLine(sourceFile, pos) {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function unwrapStringLiteral(expr) {
  if (!expr) return null;
  if (ts.isStringLiteral(expr) || ts.isNoSubstitutionTemplateLiteral(expr)) {
    return expr.text;
  }
  return null;
}

/**
 * Deterministically inspects a single TypeScript / TSX file using the TypeScript compiler API.
 * Extracts functions/components (with branch count & body hash), imports, and test cases.
 */
export function inspectTypeScriptSource(relPath, content) {
  const normPath = normalizeRelPath(relPath);
  const scriptKind = normPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(normPath, content, ts.ScriptTarget.ES2022, true, scriptKind);

  const methods = [];
  const imports = [];
  const tests = [];
  const describeStack = [];
  const stringMentions = new Set();

  function addMethod(name, node, kind, exported) {
    if (!name) return;
    const text = node.getText(sf);
    methods.push({
      id: `${normPath}::${name}`,
      name,
      kind,
      exported,
      line: getLine(sf, node.getStart(sf)),
      branches: countBranches(node),
      hash: hashText(text),
    });
  }

  function visit(node, depth = 0) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const symbols = [];
      if (node.importClause?.name) {
        symbols.push(node.importClause.name.text);
      }
      if (node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
        for (const el of node.importClause.namedBindings.elements) {
          symbols.push((el.propertyName ?? el.name).text);
        }
      }
      imports.push({ specifier, symbols });
    }

    if (depth <= 2 && ts.isFunctionDeclaration(node) && node.name) {
      addMethod(node.name.text, node, 'function', hasExportModifier(node));
    } else if (depth <= 1 && ts.isVariableStatement(node)) {
      const exported = hasExportModifier(node);
      for (const decl of node.declarationList.declarations) {
        if (
          ts.isIdentifier(decl.name) &&
          decl.initializer &&
          (ts.isArrowFunction(decl.initializer) || ts.isFunctionExpression(decl.initializer))
        ) {
          addMethod(decl.name.text, decl.initializer, 'function', exported);
        }
      }
    } else if (depth <= 1 && ts.isClassDeclaration(node) && node.name) {
      addMethod(node.name.text, node, 'class', hasExportModifier(node));
      for (const member of node.members) {
        if (ts.isMethodDeclaration(member) && member.name && ts.isIdentifier(member.name)) {
          addMethod(`${node.name.text}.${member.name.text}`, member, 'method', hasExportModifier(node));
        }
      }
    }

    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      if (node.text.length >= 3 && node.text.length <= 120) {
        stringMentions.add(node.text);
      }
    }

    if (ts.isCallExpression(node)) {
      const callee = ts.isIdentifier(node.expression)
        ? node.expression.text
        : ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression)
          ? node.expression.expression.text
          : null;

      if (callee === 'describe' && node.arguments.length >= 2) {
        const title = unwrapStringLiteral(node.arguments[0]);
        if (title) {
          describeStack.push(title);
          ts.forEachChild(node.arguments[1], (child) => visit(child, depth + 1));
          describeStack.pop();
          return;
        }
      }

      if ((callee === 'it' || callee === 'test') && node.arguments.length >= 2) {
        const title = unwrapStringLiteral(node.arguments[0]);
        if (title) {
          tests.push({
            id: `${normPath}::${describeStack.join(' > ')}::${title}`,
            suite: describeStack.join(' > ') || path.basename(normPath),
            title,
            line: getLine(sf, node.getStart(sf)),
            file: normPath,
            hash: hashText(node.getText(sf)),
          });
        }
      }
    }

    ts.forEachChild(node, (child) => visit(child, depth + 1));
  }

  visit(sf, 0);

  return {
    path: normPath,
    layer: classifyFile(normPath),
    methods,
    imports,
    tests,
    stringMentions: Array.from(stringMentions),
  };
}

function resolveRelativeImport(fromFile, specifier, knownFilesSet) {
  if (!specifier.startsWith('.')) return null;
  const baseDir = path.posix.dirname(normalizeRelPath(fromFile));
  const raw = path.posix.normalize(path.posix.join(baseDir, specifier));
  const candidates = [
    raw,
    `${raw}.ts`,
    `${raw}.tsx`,
    `${raw}/index.ts`,
    `${raw}/index.tsx`,
  ];
  for (const cand of candidates) {
    if (knownFilesSet.has(cand)) return cand;
  }
  return null;
}

function collectFilesFromDisk(rootDir) {
  const results = [];
  for (const dir of ['src', 'e2e']) {
    const abs = path.join(rootDir, dir);
    if (!fs.existsSync(abs)) continue;
    function walk(cur) {
      for (const entry of fs.readdirSync(cur, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx'))) {
          results.push(normalizeRelPath(path.relative(rootDir, full)));
        }
      }
    }
    walk(abs);
  }
  return results;
}

/**
 * Builds a unified architecture model combining Graphify AST nodes/edges/communities
 * with deterministic TypeScript method/branch/test metadata.
 */
export function buildArchitectureModel(rootDir, graphifyData) {
  const diskFiles = collectFilesFromDisk(rootDir);
  const fileSet = new Set(diskFiles);
  const inspected = new Map();

  for (const rel of diskFiles) {
    const abs = path.join(rootDir, rel);
    const content = fs.readFileSync(abs, 'utf8');
    inspected.set(rel, inspectTypeScriptSource(rel, content));
  }

  const graphNodeById = new Map();
  const communityByFile = new Map();
  for (const node of graphifyData?.nodes || []) {
    graphNodeById.set(node.id, node);
    const sf = normalizeRelPath(node.sourceFile);
    if (sf && !communityByFile.has(sf) && node.community >= 0) {
      communityByFile.set(sf, { id: node.community, label: node.communityLabel });
    }
  }

  const components = [];
  const testSuites = [];
  const fileImportEdges = new Map();
  const symbolCallEdges = new Map();

  for (const [rel, info] of inspected.entries()) {
    const resolvedImports = [];
    for (const imp of info.imports) {
      const target = resolveRelativeImport(rel, imp.specifier, fileSet);
      if (target && target !== rel) {
        resolvedImports.push({ target, symbols: imp.symbols });
        if (!isTestLayer(info.layer) && !isTestLayer(classifyFile(target))) {
          const key = `${rel}=>${target}`;
          if (!fileImportEdges.has(key)) {
            fileImportEdges.set(key, { source: rel, target, relation: 'imports', symbols: [...imp.symbols] });
          } else {
            const existing = fileImportEdges.get(key);
            existing.symbols = Array.from(new Set([...existing.symbols, ...imp.symbols]));
          }
        }
      }
    }

    const comm = communityByFile.get(rel) ?? { id: -1, label: LAYER_META[info.layer]?.label ?? 'Other' };
    const totalBranches = info.methods.reduce((sum, m) => sum + m.branches, 0);

    if (isTestLayer(info.layer)) {
      testSuites.push({
        file: rel,
        layer: info.layer,
        name: path.posix.basename(rel),
        imports: resolvedImports,
        tests: info.tests,
        stringMentions: info.stringMentions,
      });
    } else if (info.layer !== 'other') {
      components.push({
        id: rel,
        name: path.posix.basename(rel),
        layer: info.layer,
        communityId: comm.id,
        communityLabel: comm.label,
        methods: info.methods,
        totalBranches,
        imports: resolvedImports.filter((i) => !isTestLayer(classifyFile(i.target))),
      });
    }
  }

  // Incorporate Graphify symbol-level call edges between production files.
  for (const edge of graphifyData?.edges || []) {
    if (edge.relation !== 'calls') continue;
    const srcNode = graphNodeById.get(edge.source);
    const dstNode = graphNodeById.get(edge.target);
    if (!srcNode || !dstNode) continue;
    const srcFile = normalizeRelPath(srcNode.sourceFile);
    const dstFile = normalizeRelPath(dstNode.sourceFile);
    if (!srcFile || !dstFile) continue;
    const srcLayer = classifyFile(srcFile);
    const dstLayer = classifyFile(dstFile);
    if (isTestLayer(srcLayer) || isTestLayer(dstLayer)) continue;
    if (srcLayer === 'other' || dstLayer === 'other') continue;

    const cleanSrc = String(srcNode.label || srcNode.id).replace(/\(\)$/, '');
    const cleanDst = String(dstNode.label || dstNode.id).replace(/\(\)$/, '');
    const key = `${srcFile}::${cleanSrc}=>${dstFile}::${cleanDst}`;
    if (!symbolCallEdges.has(key)) {
      symbolCallEdges.set(key, {
        key,
        sourceFile: srcFile,
        sourceSymbol: cleanSrc,
        targetFile: dstFile,
        targetSymbol: cleanDst,
        crossFile: srcFile !== dstFile,
      });
    }
  }

  // Compute screen slices via transitive reachability from each top-level screen.
  const adjacency = new Map();
  for (const edge of fileImportEdges.values()) {
    if (!adjacency.has(edge.source)) adjacency.set(edge.source, new Set());
    adjacency.get(edge.source).add(edge.target);
  }

  const screens = SCREEN_DEFS.filter((s) => fileSet.has(s.entry)).map((s) => {
    const visited = new Set(['src/App.tsx', s.entry]);
    const queue = [s.entry];
    while (queue.length > 0) {
      const cur = queue.shift();
      for (const next of adjacency.get(cur) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    // Include storage/db.ts when App.tsx mediates mutations for views.
    if (fileSet.has('src/storage/db.ts')) visited.add('src/storage/db.ts');
    return {
      id: s.id,
      label: s.label,
      entry: s.entry,
      modules: Array.from(visited).sort(),
    };
  });

  // Link tests to production modules via direct imports + 1-hop propagation + E2E cues.
  const testLinksByModule = linkTestsToModules(components, testSuites, adjacency, screens);

  return {
    components: components.sort((a, b) => a.id.localeCompare(b.id)),
    edges: Array.from(fileImportEdges.values()).sort((a, b) =>
      `${a.source}=>${a.target}`.localeCompare(`${b.source}=>${b.target}`),
    ),
    calls: Array.from(symbolCallEdges.values()).sort((a, b) => a.key.localeCompare(b.key)),
    screens,
    testSuites: testSuites.sort((a, b) => a.file.localeCompare(b.file)),
    testLinksByModule,
    graphifyMeta: {
      nodeCount: graphifyData?.nodes?.length ?? 0,
      edgeCount: graphifyData?.edges?.length ?? 0,
      godNodes: graphifyData?.godNodes ?? [],
      communities: graphifyData?.communities ?? [],
    },
  };
}

const E2E_FILE_HINTS = {
  'e2e/app-shell.spec.ts': ['src/App.tsx', 'src/components/SettingsModal.tsx', 'src/hooks/useWakeLock.ts', 'src/storage/db.ts'],
  'e2e/song-studio.spec.ts': ['src/components/SongsView.tsx', 'src/components/SongStudio.tsx', 'src/components/YouTubePlayer.tsx', 'src/domain/songStudio.ts'],
  'e2e/drum-notation.spec.ts': ['src/components/DrumNotationEditor.tsx', 'src/components/DrumStaffSvg.tsx', 'src/components/SectionScreenshots.tsx', 'src/components/FeedersView.tsx', 'src/domain/drumNotation.ts', 'src/audio/drumSynth.ts', 'src/storage/imageCompression.ts'],
  'e2e/tempo-ladder.spec.ts': ['src/components/TempoLadderCard.tsx', 'src/components/MasteryGatesPanel.tsx', 'src/components/Sm2RatingButtons.tsx', 'src/domain/practiceEngine.ts'],
  'e2e/metronome.spec.ts': ['src/components/MetronomeView.tsx', 'src/components/CompactMetronomeBar.tsx', 'src/audio/metronomeEngine.ts', 'src/audio/playbackCoordinator.ts', 'src/domain/metronome.ts'],
  'e2e/today-runner.spec.ts': ['src/components/TodayView.tsx', 'src/components/RepertoireShelfCard.tsx', 'src/domain/todaySession.ts', 'src/hooks/useBlockTimer.ts'],
  'e2e/backup-and-tablet-qa.spec.ts': ['src/components/SettingsModal.tsx', 'src/domain/backup.ts', 'src/storage/db.ts', 'src/storage/seedData.ts', 'src/App.tsx'],
};

function linkTestsToModules(components, testSuites, adjacency, screens) {
  const byModule = {};
  for (const c of components) {
    byModule[c.id] = [];
  }

  const componentById = new Map(components.map((c) => [c.id, c]));

  function addLink(modId, suite, relation, symbols = []) {
    if (!byModule[modId]) return;
    const existing = byModule[modId].find((entry) => entry.testFile === suite.file);
    if (existing) {
      if (relation === 'direct') existing.relation = 'direct';
      existing.symbols = Array.from(new Set([...existing.symbols, ...symbols]));
      return;
    }
    byModule[modId].push({
      testFile: suite.file,
      layer: suite.layer,
      relation,
      symbols: Array.from(new Set(symbols)),
      testCount: suite.tests.length,
      tests: suite.tests.map((t) => ({ id: t.id, suite: t.suite, title: t.title, line: t.line })),
    });
  }

  for (const suite of testSuites) {
    if (suite.layer === 'test-unit') {
      const directTargets = [];
      for (const imp of suite.imports) {
        if (componentById.has(imp.target)) {
          addLink(imp.target, suite, 'direct', imp.symbols);
          directTargets.push(imp.target);
        }
      }
      // Behavioral UI tests that render App.tsx transitively cover modules in the screens they touch.
      const baseName = path.posix.basename(suite.file).replace(/\.test\.tsx?$/, '').toLowerCase();
      for (const target of directTargets) {
        if (target === 'src/App.tsx') {
          for (const screen of screens) {
            const entryBase = path.posix.basename(screen.entry).replace(/\.tsx?$/, '').toLowerCase();
            if (
              baseName === 'app' ||
              entryBase.includes(baseName) ||
              baseName.includes(screen.id) ||
              (baseName === 'tempoladder' && screen.id === 'songs') ||
              (baseName === 'drumnotation' && (screen.id === 'songs' || screen.id === 'feeders'))
            ) {
              for (const mod of screen.modules) {
                addLink(mod, suite, 'behavioral-ui');
              }
            }
          }
        } else {
          // 1-hop coverage for direct helpers imported by the component under test
          for (const dep of adjacency.get(target) || []) {
            addLink(dep, suite, 'transitive');
          }
        }
      }
    } else if (suite.layer === 'test-e2e') {
      const hinted = E2E_FILE_HINTS[suite.file] || [];
      for (const mod of hinted) {
        addLink(mod, suite, 'e2e');
      }
      // Fallback matching by file stem for any newly added E2E spec
      const stem = path.posix.basename(suite.file).replace(/\.spec\.ts$/, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
      for (const c of components) {
        const cStem = c.name.replace(/\.tsx?$/, '').replace(/[^a-z0-9]/gi, '').toLowerCase();
        if (stem.length >= 4 && (cStem.includes(stem) || stem.includes(cStem))) {
          addLink(c.id, suite, 'e2e');
        }
      }
    }
  }

  for (const modId of Object.keys(byModule)) {
    const rank = { direct: 0, 'behavioral-ui': 1, e2e: 2, transitive: 3 };
    byModule[modId].sort(
      (a, b) => (rank[a.relation] ?? 9) - (rank[b.relation] ?? 9) || a.testFile.localeCompare(b.testFile),
    );
  }
  return byModule;
}

/**
 * Computes structural PR diff between baseModel (e.g. main) and headModel (PR branch).
 */
export function computeGraphDiff(baseModel, headModel) {
  if (!baseModel) return null;

  const baseCompMap = new Map(baseModel.components.map((c) => [c.id, c]));
  const headCompMap = new Map(headModel.components.map((c) => [c.id, c]));

  const components = { added: [], modified: [], removed: [] };
  const methods = { added: [], altered: [], removed: [] };

  for (const hc of headModel.components) {
    const bc = baseCompMap.get(hc.id);
    if (!bc) {
      components.added.push({ id: hc.id, name: hc.name, layer: hc.layer, totalBranches: hc.totalBranches });
      for (const m of hc.methods) {
        methods.added.push({ file: hc.id, name: m.name, line: m.line, branches: m.branches });
      }
      continue;
    }

    const baseMethodMap = new Map(bc.methods.map((m) => [m.name, m]));
    const headMethodMap = new Map(hc.methods.map((m) => [m.name, m]));
    let fileChanged = false;

    for (const hm of hc.methods) {
      const bm = baseMethodMap.get(hm.name);
      if (!bm) {
        fileChanged = true;
        methods.added.push({ file: hc.id, name: hm.name, line: hm.line, branches: hm.branches });
      } else if (bm.hash !== hm.hash || bm.branches !== hm.branches) {
        fileChanged = true;
        methods.altered.push({
          file: hc.id,
          name: hm.name,
          line: hm.line,
          branchesBefore: bm.branches,
          branchesAfter: hm.branches,
        });
      }
    }

    for (const bm of bc.methods) {
      if (!headMethodMap.has(bm.name)) {
        fileChanged = true;
        methods.removed.push({ file: hc.id, name: bm.name, branchesBefore: bm.branches });
      }
    }

    // Also mark modified if imports changed even without method body changes (e.g. types/constants)
    const baseImpKey = bc.imports.map((i) => `${i.target}:${i.symbols.join(',')}`).sort().join('|');
    const headImpKey = hc.imports.map((i) => `${i.target}:${i.symbols.join(',')}`).sort().join('|');
    if (baseImpKey !== headImpKey) fileChanged = true;

    if (fileChanged) {
      components.modified.push({
        id: hc.id,
        name: hc.name,
        layer: hc.layer,
        branchesBefore: bc.totalBranches,
        branchesAfter: hc.totalBranches,
      });
    }
  }

  for (const bc of baseModel.components) {
    if (!headCompMap.has(bc.id)) {
      components.removed.push({ id: bc.id, name: bc.name, layer: bc.layer });
      for (const m of bc.methods) {
        methods.removed.push({ file: bc.id, name: m.name, branchesBefore: m.branches });
      }
    }
  }

  // File-level interactions diff
  const baseEdgeMap = new Map(baseModel.edges.map((e) => [`${e.source}=>${e.target}`, e]));
  const headEdgeMap = new Map(headModel.edges.map((e) => [`${e.source}=>${e.target}`, e]));
  const interactions = { added: [], removed: [] };

  for (const [key, e] of headEdgeMap.entries()) {
    if (!baseEdgeMap.has(key)) {
      interactions.added.push({ source: e.source, target: e.target, relation: e.relation, symbols: e.symbols });
    }
  }
  for (const [key, e] of baseEdgeMap.entries()) {
    if (!headEdgeMap.has(key)) {
      interactions.removed.push({ source: e.source, target: e.target, relation: e.relation, symbols: e.symbols });
    }
  }

  // Symbol call interactions diff (cross-file calls are highest signal for PR review)
  const baseCallMap = new Map(baseModel.calls.filter((c) => c.crossFile).map((c) => [c.key, c]));
  const headCallMap = new Map(headModel.calls.filter((c) => c.crossFile).map((c) => [c.key, c]));
  const calls = { added: [], removed: [] };
  for (const [key, c] of headCallMap.entries()) {
    if (!baseCallMap.has(key)) calls.added.push(c);
  }
  for (const [key, c] of baseCallMap.entries()) {
    if (!headCallMap.has(key)) calls.removed.push(c);
  }

  // Test cases diff
  const baseTestMap = new Map();
  for (const s of baseModel.testSuites) {
    for (const t of s.tests) baseTestMap.set(t.id, t);
  }
  const headTestMap = new Map();
  for (const s of headModel.testSuites) {
    for (const t of s.tests) headTestMap.set(t.id, t);
  }

  const testsDiff = { added: [], modified: [], removed: [] };
  const newOrModifiedTestIds = new Set();

  for (const [id, ht] of headTestMap.entries()) {
    const bt = baseTestMap.get(id);
    if (!bt) {
      testsDiff.added.push({ file: ht.file, suite: ht.suite, title: ht.title, line: ht.line });
      newOrModifiedTestIds.add(id);
    } else if (bt.hash !== ht.hash) {
      testsDiff.modified.push({ file: ht.file, suite: ht.suite, title: ht.title, line: ht.line });
      newOrModifiedTestIds.add(id);
    }
  }
  for (const [id, bt] of baseTestMap.entries()) {
    if (!headTestMap.has(id)) {
      testsDiff.removed.push({ file: bt.file, suite: bt.suite, title: bt.title });
    }
  }

  // Traceability: map every added/modified production component to its covering tests
  const changedIds = [
    ...components.added.map((c) => ({ id: c.id, status: 'added', layer: c.layer })),
    ...components.modified.map((c) => ({ id: c.id, status: 'modified', layer: c.layer })),
  ];

  const traceability = changedIds.map((entry) => {
    const links = headModel.testLinksByModule[entry.id] || [];
    const addedMethods = methods.added.filter((m) => m.file === entry.id);
    const alteredMethods = methods.altered.filter((m) => m.file === entry.id);
    const prTests = [];
    const existingTests = [];

    for (const link of links) {
      for (const tc of link.tests) {
        const item = {
          testFile: link.testFile,
          layer: link.layer,
          relation: link.relation,
          title: tc.title,
          line: tc.line,
        };
        if (newOrModifiedTestIds.has(tc.id)) prTests.push(item);
        else existingTests.push(item);
      }
    }

    return {
      module: entry.id,
      layer: entry.layer,
      status: entry.status,
      addedMethods,
      alteredMethods,
      prTests,
      existingTests,
      covered: prTests.length > 0 || existingTests.length > 0,
      hasNewPrTests: prTests.length > 0,
    };
  });

  const uncoveredModules = traceability.filter((t) => !t.covered).map((t) => t.module);

  return {
    components,
    methods,
    interactions,
    calls,
    tests: testsDiff,
    traceability,
    uncoveredModules,
    hasChanges:
      components.added.length > 0 ||
      components.modified.length > 0 ||
      components.removed.length > 0 ||
      interactions.added.length > 0 ||
      interactions.removed.length > 0 ||
      testsDiff.added.length > 0 ||
      testsDiff.modified.length > 0,
  };
}
