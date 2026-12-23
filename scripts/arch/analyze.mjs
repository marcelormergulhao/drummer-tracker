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

const FAULT_RE =
  /\b(reject|rejects|rejected|invalid|malformed|corrupt|error|errors|fail|fails|failed|throw|throws|unavailable|blocked|fallback|alert|missing|exceed|limit|unsafe|svg|warn|warning|deny|denied|broken|isolates? exceptions?)\b/i;

const EDGE_RE =
  /\b(clamp|clamps|bound|boundary|boundaries|empty|zero|tie|concurrent|race|late-resolving|midnight|dst|leap|wrap|orphan|duplicate|stale|reset|preserve|preserves|demote|demotes|offline|reload|overnight|muted|idle|without|pad-only|out-of-range|more than once)\b/i;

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

export function isViewLayer(layer) {
  return layer === 'shell' || layer === 'ui';
}

export function classifyTestCategory(title, suite = '', layer = 'test-unit') {
  if (layer === 'test-e2e') return 'e2e';
  const combined = `${suite} ${title}`;
  if (FAULT_RE.test(combined)) return 'fault';
  if (EDGE_RE.test(combined)) return 'edge';
  return 'core';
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

function cleanJsDocText(raw) {
  return raw
    .replace(/^\/\*\*?/, '')
    .replace(/\*\/$/, '')
    .split('\n')
    .map((l) => l.replace(/^\s*\*\s?/, '').trim())
    .filter((l) => l && !l.startsWith('@'))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractLeadingFileJsDoc(content) {
  const match = content.match(/^\s*\/\*\*([\s\S]*?)\*\//);
  if (!match) return '';
  return cleanJsDocText(match[0]);
}

function extractNodeJsDoc(node, sf, fullText) {
  const ranges = ts.getLeadingCommentRanges(fullText, node.pos) || [];
  for (let i = ranges.length - 1; i >= 0; i--) {
    const raw = fullText.slice(ranges[i].pos, ranges[i].end);
    if (raw.startsWith('/**')) {
      return cleanJsDocText(raw);
    }
  }
  return '';
}

function formatSignature(name, node, sf) {
  if (ts.isFunctionDeclaration(node) || ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isMethodDeclaration(node) || ts.isMethodSignature(node)) {
    const params = (node.parameters || [])
      .map((p) => {
        const pName = p.name.getText(sf);
        const opt = p.questionToken ? '?' : '';
        const pType = p.type ? `: ${p.type.getText(sf).replace(/\s+/g, ' ')}` : '';
        return `${pName}${opt}${pType}`;
      })
      .join(', ');
    const ret = node.type ? `: ${node.type.getText(sf).replace(/\s+/g, ' ')}` : '';
    const sig = `${name}(${params})${ret}`;
    return sig.length > 120 ? `${sig.slice(0, 117)}...` : sig;
  }
  return `${name}()`;
}

function collectIdentifiersInNode(rootNode) {
  const ids = new Set();
  function walk(n) {
    if (ts.isIdentifier(n)) {
      ids.add(n.text);
    }
    ts.forEachChild(n, walk);
  }
  walk(rootNode);
  return Array.from(ids);
}

/**
 * Extracts `// @rule F1-R1` or `// @rule F1-R1 (guard)` tags from comment lines immediately above an it()/test() call.
 */
export function extractRuleTagsFromComments(sf, node) {
  const startLine = sf.getLineAndCharacterOfPosition(node.getStart(sf)).line;
  const lines = sf.text.split(/\r?\n/);
  const commentLines = [];

  for (let i = startLine - 1; i >= 0; i--) {
    const t = lines[i].trim();
    if (!t) break;
    if (t.startsWith('//') || t.startsWith('/*') || t.startsWith('*')) {
      commentLines.unshift(t);
    } else {
      break;
    }
  }

  const tags = [];
  const seenTagKeys = new Set();
  for (const comment of commentLines) {
    const lineRe = /@rule\s+([^\r\n*]+)/gi;
    let m;
    while ((m = lineRe.exec(comment)) !== null) {
      const chunk = m[1].trim();
      const itemRe = /([A-Za-z0-9_-]+)(?:\s*\((guard|boundary|fault|both|ui|e2e)\))?/gi;
      let im;
      while ((im = itemRe.exec(chunk)) !== null) {
        const ruleId = im[1];
        const rawRole = (im[2] || '').toLowerCase();
        const role =
          rawRole === 'guard' || rawRole === 'boundary' || rawRole === 'fault'
            ? 'guard'
            : rawRole === 'both'
              ? 'both'
              : 'default';
        const key = `${ruleId}:${role}`;
        if (!seenTagKeys.has(key)) {
          seenTagKeys.add(key);
          tags.push({ ruleId, role });
        }
      }
    }
  }
  return tags;
}

/**
 * Deterministically inspects a single TypeScript / TSX file using the TypeScript compiler API.
 * Extracts top-of-file JSDoc purpose, functions/components (with signature, branch count & body hash),
 * React Props interfaces, exported service interface methods, imports, and categorized test cases.
 */
export function inspectTypeScriptSource(relPath, content) {
  const normPath = normalizeRelPath(relPath);
  const layer = classifyFile(normPath);
  const scriptKind = normPath.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const sf = ts.createSourceFile(normPath, content, ts.ScriptTarget.ES2022, true, scriptKind);

  const filePurpose = extractLeadingFileJsDoc(content);
  const methods = [];
  const props = [];
  const serviceMethods = [];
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
      signature: formatSignature(name, node, sf),
      doc: extractNodeJsDoc(node, sf, content),
      line: getLine(sf, node.getStart(sf)),
      branches: countBranches(node),
      hash: hashText(text),
    });
  }

  function visit(node, depth = 0) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const specifier = node.moduleSpecifier.text;
      const clauseTypeOnly = Boolean(node.importClause?.isTypeOnly);
      const symbols = [];
      const runtimeSymbols = [];
      if (node.importClause?.name) {
        const name = node.importClause.name.text;
        symbols.push(name);
        if (!clauseTypeOnly) runtimeSymbols.push(name);
      }
      if (node.importClause?.namedBindings && ts.isNamedImports(node.importClause.namedBindings)) {
        for (const el of node.importClause.namedBindings.elements) {
          const sym = (el.propertyName ?? el.name).text;
          symbols.push(sym);
          if (!clauseTypeOnly && !el.isTypeOnly) runtimeSymbols.push(sym);
        }
      }
      imports.push({
        specifier,
        symbols,
        runtimeSymbols,
        typeOnly: clauseTypeOnly || (symbols.length > 0 && runtimeSymbols.length === 0),
      });
    }

    // Extract React Props interfaces (e.g., SettingsModalProps, TodayViewProps) and exported service interfaces
    if (depth <= 1 && ts.isInterfaceDeclaration(node) && node.name) {
      const ifaceName = node.name.text;
      if (isViewLayer(layer) && ifaceName.endsWith('Props')) {
        for (const member of node.members) {
          if (ts.isPropertySignature(member) && member.name) {
            const pName = member.name.getText(sf).replace(/['"]/g, '');
            const typeText = member.type ? member.type.getText(sf).replace(/\s+/g, ' ') : 'unknown';
            props.push({
              name: pName,
              interfaceName: ifaceName,
              type: typeText.length > 90 ? `${typeText.slice(0, 87)}...` : typeText,
              optional: Boolean(member.questionToken),
              isCallback: /^on[A-Z]/.test(pName) || typeText.includes('=>'),
              line: getLine(sf, member.getStart(sf)),
              hash: hashText(member.getText(sf)),
            });
          }
        }
      } else if (!isViewLayer(layer) && hasExportModifier(node)) {
        for (const member of node.members) {
          if (ts.isMethodSignature(member) && member.name) {
            const mName = member.name.getText(sf);
            serviceMethods.push({
              name: mName,
              interfaceName: ifaceName,
              signature: formatSignature(mName, member, sf),
              line: getLine(sf, member.getStart(sf)),
              hash: hashText(member.getText(sf)),
            });
          }
        }
      }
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
          const suite = describeStack.join(' > ') || path.basename(normPath);
          const bodyArg = node.arguments[1];
          tests.push({
            id: `${normPath}::${describeStack.join(' > ')}::${title}`,
            suite,
            title,
            category: classifyTestCategory(title, suite, layer),
            ruleTags: extractRuleTagsFromComments(sf, node),
            line: getLine(sf, node.getStart(sf)),
            file: normPath,
            layer,
            calledIdentifiers: collectIdentifiersInNode(bodyArg),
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
    layer,
    filePurpose,
    methods,
    props,
    serviceMethods,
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

function deriveFallbackPurpose(relPath, info) {
  const layerLabel = LAYER_META[info.layer]?.label || 'Module';
  const exportedFns = info.methods.filter((m) => m.exported).map((m) => m.name);
  if (isViewLayer(info.layer)) {
    const callbacks = info.props.filter((p) => p.isCallback).length;
    const inputs = info.props.length - callbacks;
    const compName = exportedFns[0] || path.posix.basename(relPath).replace(/\.tsx?$/, '');
    if (info.props.length > 0) {
      return `${layerLabel} component (${compName}) taking ${inputs} input prop(s) and ${callbacks} callback(s).`;
    }
    return `${layerLabel} component (${compName}).`;
  }
  if (info.serviceMethods.length > 0) {
    const iface = info.serviceMethods[0].interfaceName;
    return `${layerLabel} providing ${iface} (${info.serviceMethods.length} public operations).`;
  }
  if (exportedFns.length > 0) {
    const list = exportedFns.slice(0, 4).join(', ') + (exportedFns.length > 4 ? `, +${exportedFns.length - 4} more` : '');
    return `${layerLabel} exporting ${list}.`;
  }
  return `${layerLabel} definitions and shared types.`;
}

function buildPublicContractParts(info) {
  const parts = [];
  if (isViewLayer(info.layer)) {
    for (const m of info.methods.filter((fn) => fn.exported)) {
      parts.push({
        key: m.name,
        name: m.name,
        kind: 'component',
        signature: m.signature,
        doc: m.doc,
        line: m.line,
        branches: m.branches,
        hash: m.hash,
      });
    }
    for (const p of info.props) {
      parts.push({
        key: `prop:${p.name}`,
        name: p.name,
        kind: p.isCallback ? 'callback-prop' : 'input-prop',
        signature: `${p.name}${p.optional ? '?' : ''}: ${p.type}`,
        doc: '',
        line: p.line,
        branches: 0,
        hash: p.hash,
      });
    }
  } else {
    const seen = new Set();
    for (const m of info.methods.filter((fn) => fn.exported)) {
      seen.add(m.name);
      parts.push({
        key: m.name,
        name: m.name,
        kind: 'export',
        signature: m.signature,
        doc: m.doc,
        line: m.line,
        branches: m.branches,
        hash: m.hash,
      });
    }
    for (const sm of info.serviceMethods) {
      if (seen.has(sm.name)) continue;
      seen.add(sm.name);
      parts.push({
        key: sm.name,
        name: sm.name,
        kind: 'service-method',
        signature: `${sm.interfaceName}.${sm.signature}`,
        doc: '',
        line: sm.line,
        branches: 0,
        hash: sm.hash,
      });
    }
  }
  return parts;
}

/**
 * Builds a unified architecture model combining Graphify AST nodes/edges/communities
 * with deterministic TypeScript method/branch/contract/test metadata.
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
        resolvedImports.push({
          target,
          symbols: imp.symbols,
          runtimeSymbols: imp.runtimeSymbols || imp.symbols,
          typeOnly: Boolean(imp.typeOnly),
        });
        if (!isTestLayer(info.layer) && !isTestLayer(classifyFile(target))) {
          const key = `${rel}=>${target}`;
          const rtSyms = imp.runtimeSymbols || imp.symbols;
          if (!fileImportEdges.has(key)) {
            fileImportEdges.set(key, {
              source: rel,
              target,
              relation: 'imports',
              symbols: [...imp.symbols],
              runtimeSymbols: [...rtSyms],
              typeOnly: Boolean(imp.typeOnly),
            });
          } else {
            const existing = fileImportEdges.get(key);
            existing.symbols = Array.from(new Set([...existing.symbols, ...imp.symbols]));
            existing.runtimeSymbols = Array.from(new Set([...existing.runtimeSymbols, ...rtSyms]));
            existing.typeOnly = existing.typeOnly && Boolean(imp.typeOnly);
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
        purpose: info.filePurpose || deriveFallbackPurpose(rel, info),
        purposeSource: info.filePurpose ? 'jsdoc' : 'derived',
        communityId: comm.id,
        communityLabel: comm.label,
        methods: info.methods,
        contractParts: buildPublicContractParts(info),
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
    if (fileSet.has('src/storage/db.ts')) visited.add('src/storage/db.ts');
    return {
      id: s.id,
      label: s.label,
      entry: s.entry,
      modules: Array.from(visited).sort(),
    };
  });

  const { byModule: testLinksByModule, bySymbol: testsBySymbol } = linkTestsToModules(
    components,
    testSuites,
    adjacency,
    screens,
  );
  const testsByRule = buildTestsByRule(testSuites);

  return {
    components: components.sort((a, b) => a.id.localeCompare(b.id)),
    edges: Array.from(fileImportEdges.values()).sort((a, b) =>
      `${a.source}=>${a.target}`.localeCompare(`${b.source}=>${b.target}`),
    ),
    calls: Array.from(symbolCallEdges.values()).sort((a, b) => a.key.localeCompare(b.key)),
    screens,
    testSuites: testSuites.sort((a, b) => a.file.localeCompare(b.file)),
    testLinksByModule,
    testsBySymbol,
    testsByRule,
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
  'e2e/section-details.spec.ts': ['src/components/SongStudio.tsx', 'src/components/SectionScreenshots.tsx', 'src/components/YouTubePlayer.tsx', 'src/components/DrumNotationEditor.tsx'],
  'e2e/full-song-chart.spec.ts': ['src/components/SongDrumChart.tsx', 'src/components/SongStudio.tsx', 'src/components/DrumStaffSvg.tsx', 'src/domain/drumNotation.ts'],
  'e2e/drum-notation.spec.ts': ['src/components/DrumNotationEditor.tsx', 'src/components/DrumStaffSvg.tsx', 'src/components/SectionScreenshots.tsx', 'src/components/FeedersView.tsx', 'src/domain/drumNotation.ts', 'src/audio/drumSynth.ts', 'src/storage/imageCompression.ts'],
  'e2e/tempo-ladder.spec.ts': ['src/components/TempoLadderCard.tsx', 'src/components/SongMetadataTile.tsx', 'src/components/Sm2RatingButtons.tsx', 'src/domain/practiceEngine.ts'],
  'e2e/metronome.spec.ts': ['src/components/MetronomeView.tsx', 'src/components/NavMetronomeBar.tsx', 'src/hooks/useSharedMetronome.ts', 'src/audio/metronomeEngine.ts', 'src/audio/playbackCoordinator.ts', 'src/domain/metronome.ts'],
  'e2e/today-runner.spec.ts': ['src/components/TodayView.tsx', 'src/components/RepertoireShelfCard.tsx', 'src/domain/todaySession.ts', 'src/hooks/useBlockTimer.ts'],
  'e2e/backup-and-tablet-qa.spec.ts': ['src/components/SettingsModal.tsx', 'src/domain/backup.ts', 'src/storage/db.ts', 'src/storage/seedData.ts', 'src/App.tsx'],
};

function linkTestsToModules(components, testSuites, adjacency, screens) {
  const byModule = {};
  const bySymbol = {};
  for (const c of components) {
    byModule[c.id] = [];
  }

  const componentById = new Map(components.map((c) => [c.id, c]));

  function addSymbolTest(modId, symbolName, tc, suiteFile, layer, relation) {
    const key = `${modId}::${symbolName}`;
    if (!bySymbol[key]) bySymbol[key] = [];
    if (bySymbol[key].some((x) => x.id === tc.id)) return;
    bySymbol[key].push({
      id: tc.id,
      testFile: suiteFile,
      layer,
      relation,
      category: tc.category,
      suite: tc.suite,
      title: tc.title,
      line: tc.line,
    });
  }

  function addLink(modId, suite, relation, symbols = []) {
    if (!byModule[modId]) return;
    const existing = byModule[modId].find((entry) => entry.testFile === suite.file);
    if (existing) {
      if (relation === 'direct') existing.relation = 'direct';
      existing.symbols = Array.from(new Set([...existing.symbols, ...symbols]));
    } else {
      byModule[modId].push({
        testFile: suite.file,
        layer: suite.layer,
        relation,
        symbols: Array.from(new Set(symbols)),
        testCount: suite.tests.length,
        tests: suite.tests.map((t) => ({
          id: t.id,
          suite: t.suite,
          title: t.title,
          category: t.category,
          line: t.line,
        })),
      });
    }

    const comp = componentById.get(modId);
    if (!comp) return;

    // Map per-symbol test cases accurately using identifier usage inside each test case
    const partNames = new Set(comp.contractParts.map((p) => p.name));
    const importedSet = new Set(symbols);
    for (const tc of suite.tests) {
      const idSet = new Set(tc.calledIdentifiers || []);
      for (const name of partNames) {
        if (idSet.has(name) && (relation === 'direct' || importedSet.has(name))) {
          addSymbolTest(modId, name, tc, suite.file, suite.layer, relation);
        }
      }
    }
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

      const baseName = path.posix.basename(suite.file).replace(/\.test\.tsx?$/, '').toLowerCase();
      for (const target of directTargets) {
        if (target === 'src/App.tsx') {
          for (const screen of screens) {
            const entryBase = path.posix.basename(screen.entry).replace(/\.tsx?$/, '').toLowerCase();
            if (
              baseName === 'app' ||
              entryBase.includes(baseName) ||
              baseName.includes(screen.id) ||
              (baseName.includes('settings') && screen.id === 'settings') ||
              (baseName === 'tempoladder' && screen.id === 'songs') ||
              (baseName === 'drumnotation' && (screen.id === 'songs' || screen.id === 'feeders'))
            ) {
              for (const mod of screen.modules) {
                addLink(mod, suite, 'behavioral-ui');
              }
            }
          }
        } else {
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
  return { byModule, bySymbol };
}

function isUiOrE2eTestFile(file, layer) {
  return layer === 'test-e2e' || file.includes('/components/') || file === 'src/App.test.tsx';
}

function buildTestsByRule(testSuites) {
  const byRule = {};

  function pushUnique(list, item) {
    if (!list.some((x) => x.id === item.id)) list.push(item);
  }

  for (const suite of testSuites) {
    const isHighLevel = isUiOrE2eTestFile(suite.file, suite.layer);
    for (const tc of suite.tests) {
      for (const tag of tc.ruleTags || []) {
        if (!byRule[tag.ruleId]) {
          byRule[tag.ruleId] = { uiE2e: [], guard: [] };
        }
        const entry = {
          id: tc.id,
          testFile: suite.file,
          layer: suite.layer,
          level: suite.layer === 'test-e2e' ? 'Playwright E2E' : isHighLevel ? 'Behavioral UI' : 'Unit / Boundary',
          category: tc.category,
          title: tc.title,
          line: tc.line,
        };
        if (tag.role === 'both') {
          if (isHighLevel) pushUnique(byRule[tag.ruleId].uiE2e, entry);
          pushUnique(byRule[tag.ruleId].guard, entry);
        } else if (tag.role === 'guard' || !isHighLevel) {
          pushUnique(byRule[tag.ruleId].guard, entry);
        } else {
          pushUnique(byRule[tag.ruleId].uiE2e, entry);
        }
      }
    }
  }
  return byRule;
}

/**
 * Computes Level 1 (Affected User Flows + Hops + E2E) and Level 2 (Component Contracts + Categorized Tests)
 * along with the structural PR diff between baseModel and headModel.
 */
export function computeGraphDiff(baseModel, headModel, options = {}) {
  if (!baseModel) return null;

  const baseFlows = options.baseFlows || [];
  const headFlows = options.headFlows || [];
  const prBrief = options.prBrief || { present: false, flows: {}, contracts: {} };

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

    // Check contract parts (props / service methods) and imports
    const basePartKey = (bc.contractParts || []).map((p) => `${p.key}:${p.hash}`).sort().join('|');
    const headPartKey = (hc.contractParts || []).map((p) => `${p.key}:${p.hash}`).sort().join('|');
    if (basePartKey !== headPartKey) fileChanged = true;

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

  // Cross-file symbol calls diff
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
      testsDiff.added.push({ file: ht.file, suite: ht.suite, title: ht.title, category: ht.category, line: ht.line });
      newOrModifiedTestIds.add(id);
    } else if (bt.hash !== ht.hash) {
      testsDiff.modified.push({ file: ht.file, suite: ht.suite, title: ht.title, category: ht.category, line: ht.line });
      newOrModifiedTestIds.add(id);
    }
  }
  for (const [id, bt] of baseTestMap.entries()) {
    if (!headTestMap.has(id)) {
      testsDiff.removed.push({ file: bt.file, suite: bt.suite, title: bt.title, category: bt.category });
    }
  }

  // Traceability table (backward-compatible)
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
          category: tc.category,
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

  // LEVEL 1: Affected User-Triggered Flows (Added / Changed / Deleted + Hops + E2E)
  const flowDiffs = computeFlowDiffs({
    baseModel,
    baseFlows,
    headFlows,
    components,
    methods,
    interactions,
    headModel,
    newOrModifiedTestIds,
    prBrief,
  });

  // LEVEL 2: Per View / Service Component Contracts (Changed vs Unchanged + Categorized Tests)
  const contractDiffs = computeContractDiffs({
    baseModel,
    headModel,
    components,
    interactions,
    newOrModifiedTestIds,
    prBrief,
  });

  return {
    components,
    methods,
    interactions,
    calls,
    tests: testsDiff,
    traceability,
    uncoveredModules,
    flowDiffs,
    contractDiffs,
    briefPresent: Boolean(prBrief?.present),
    hasChanges:
      components.added.length > 0 ||
      components.modified.length > 0 ||
      components.removed.length > 0 ||
      interactions.added.length > 0 ||
      interactions.removed.length > 0 ||
      testsDiff.added.length > 0 ||
      testsDiff.modified.length > 0 ||
      flowDiffs.some((f) => f.status !== 'unchanged'),
  };
}

function layerRank(layer) {
  const idx = LAYER_ORDER.indexOf(layer);
  return idx === -1 ? 99 : idx;
}

function describeRuntimeHop(source, target, runtimeSymbols, dstLayer) {
  const syms = (runtimeSymbols || []).filter(Boolean);
  const first = syms[0] || path.posix.basename(target).replace(/\.tsx?$/, '');
  const listShort = syms.slice(0, 2).join(', ') + (syms.length > 2 ? '…' : '');
  const listFull = syms.slice(0, 5).join(', ') + (syms.length > 5 ? ` (+${syms.length - 5})` : '');
  const baseName = path.posix.basename(target).replace(/\.tsx?$/, '');

  if (target.endsWith('/playbackCoordinator.ts')) {
    return {
      verb: 'coordinates audio',
      shortLabel: 'audio hand-off',
      description: `Claims/releases exclusive audio lock via ${listFull || 'playbackCoordinator'}`,
    };
  }
  if (dstLayer === 'ui') {
    return {
      verb: 'renders',
      shortLabel: `renders ${first}`,
      description: `Renders child UI component ${listFull || baseName}`,
    };
  }
  if (dstLayer === 'hooks') {
    return {
      verb: 'uses hook',
      shortLabel: `uses ${first}`,
      description: `Subscribes to browser hook ${listFull || baseName}`,
    };
  }
  if (dstLayer === 'storage') {
    if (target.endsWith('/imageCompression.ts')) {
      return {
        verb: 'validates media',
        shortLabel: `validates ${first}`,
        description: `Validates & compresses chart image via ${listFull || baseName}`,
      };
    }
    return {
      verb: 'persists via',
      shortLabel: `persists in IndexedDB`,
      description: `Reads/writes local IndexedDB via ${listFull || baseName}`,
    };
  }
  if (dstLayer === 'audio') {
    return {
      verb: 'drives audio',
      shortLabel: `drives ${baseName}`,
      description: `Controls Web Audio playback via ${listFull || baseName}`,
    };
  }
  if (dstLayer === 'domain') {
    return {
      verb: 'computes',
      shortLabel: `calls ${listShort || baseName}`,
      description: `Executes pure domain logic: ${listFull || baseName}`,
    };
  }
  return {
    verb: 'calls',
    shortLabel: `calls ${listShort || baseName}`,
    description: `Calls ${listFull || baseName}`,
  };
}

function computeFlowDiffs({ baseModel, baseFlows, headFlows, components, methods, interactions, headModel, newOrModifiedTestIds, prBrief }) {
  const baseById = new Map(baseFlows.map((f) => [f.id, f]));
  const headById = new Map(headFlows.map((f) => [f.id, f]));

  const addedMods = new Set(components.added.map((c) => c.id));
  const modifiedMods = new Set(components.modified.map((c) => c.id));
  const removedMods = new Set(components.removed.map((c) => c.id));
  const addedEdgeKeys = new Set(interactions.added.map((e) => `${e.source}=>${e.target}`));

  const compById = new Map(headModel.components.map((c) => [c.id, c]));
  const baseCompById = new Map((baseModel?.components || []).map((c) => [c.id, c]));
  const flowCountByMod = new Map();
  for (const f of headFlows) {
    for (const m of f.modules || []) {
      flowCountByMod.set(m, (flowCountByMod.get(m) || 0) + 1);
    }
  }
  const sharedHubSet = new Set(['src/App.tsx', 'src/storage/db.ts', 'src/audio/playbackCoordinator.ts']);
  for (const [mod, count] of flowCountByMod.entries()) {
    if (count >= 3) sharedHubSet.add(mod);
  }

  function summarizeModuleChanges(modId) {
    const hc = compById.get(modId);
    const bc = baseCompById.get(modId);
    const baseParts = new Map((bc?.contractParts || []).map((p) => [p.key, p]));
    const headParts = new Map((hc?.contractParts || []).map((p) => [p.key, p]));
    const addedNames = [];
    const removedNames = [];
    const alteredNames = [];
    for (const [k, hp] of headParts.entries()) {
      const bp = baseParts.get(k);
      if (!bp) addedNames.push(hp.name);
      else if (bp.hash !== hp.hash || bp.branches !== hp.branches || bp.signature !== hp.signature) {
        alteredNames.push(hp.name);
      }
    }
    for (const [k, bp] of baseParts.entries()) {
      if (!headParts.has(k)) removedNames.push(bp.name);
    }
    const baseName = path.posix.basename(modId);
    const bits = [];
    if (addedNames.length > 0) bits.push(`+${addedNames.slice(0, 3).join(', +')}`);
    if (removedNames.length > 0) bits.push(`-${removedNames.slice(0, 3).join(', -')}`);
    if (alteredNames.length > 0 && addedNames.length === 0 && removedNames.length === 0) {
      bits.push(`updated ${alteredNames.slice(0, 2).join(', ')}`);
    }
    return bits.length > 0 ? `${baseName} (${bits.join('; ')})` : baseName;
  }

  const results = [];

  for (const hf of headFlows) {
    const bf = baseById.get(hf.id);
    const touchedModules = hf.modules.filter((m) => addedMods.has(m) || modifiedMods.has(m) || removedMods.has(m));
    const addedInFlow = hf.modules.filter((m) => addedMods.has(m));
    const modifiedInFlow = hf.modules.filter((m) => modifiedMods.has(m));
    const removedInFlow = hf.modules.filter((m) => removedMods.has(m));
    const specChanged = bf
      ? bf.mermaid !== hf.mermaid ||
        bf.summary !== hf.summary ||
        JSON.stringify(bf.modules) !== JSON.stringify(hf.modules) ||
        JSON.stringify(bf.rules || []) !== JSON.stringify(hf.rules || [])
      : false;

    let status = 'unchanged';
    if (!bf) status = 'added';
    else if (touchedModules.length > 0 || specChanged) status = 'changed';

    // Compute RUNTIME internal hops only (filtering out compile-time `import type` edges)
    const flowModSet = new Set(hf.modules);
    const hops = headModel.edges
      .filter((e) => flowModSet.has(e.source) && flowModSet.has(e.target) && !e.typeOnly)
      .map((e) => {
        const dstLayer = compById.get(e.target)?.layer || classifyFile(e.target);
        const rtSyms = e.runtimeSymbols?.length ? e.runtimeSymbols : e.symbols;
        const meta = describeRuntimeHop(e.source, e.target, rtSyms, dstLayer);
        return {
          source: e.source,
          target: e.target,
          symbols: rtSyms,
          verb: meta.verb,
          shortLabel: meta.shortLabel,
          description: meta.description,
          isNew: addedEdgeKeys.has(`${e.source}=>${e.target}`),
          srcRank: layerRank(compById.get(e.source)?.layer),
          dstRank: layerRank(dstLayer),
        };
      })
      .sort((a, b) => a.srcRank - b.srcRank || a.dstRank - b.dstRank || a.source.localeCompare(b.source))
      .map((h, idx) => ({
        step: idx + 1,
        source: h.source,
        target: h.target,
        symbols: h.symbols,
        verb: h.verb,
        shortLabel: h.shortLabel,
        description: h.description,
        isNew: h.isNew,
      }));

    // Collect E2E and Behavioral UI tests validating this flow end-to-end
    const e2eMap = new Map();
    const uiMap = new Map();
    for (const mod of hf.modules) {
      for (const link of headModel.testLinksByModule[mod] || []) {
        for (const tc of link.tests) {
          const item = {
            id: tc.id,
            testFile: link.testFile,
            title: tc.title,
            line: tc.line,
            isPrTest: newOrModifiedTestIds.has(tc.id),
          };
          if (link.layer === 'test-e2e') e2eMap.set(tc.id, item);
          else if (link.relation === 'behavioral-ui' || link.testFile.includes('/components/') || link.testFile === 'src/App.test.tsx') {
            uiMap.set(tc.id, item);
          }
        }
      }
    }

    // Build QA-friendly, plain-English Before & After summaries (zero branch-count noise)
    const note = prBrief?.flows?.[hf.id];
    const alteredInFlow = (methods?.altered || []).filter((m) => flowModSet.has(m.file));
    const addedMethodsInFlow = (methods?.added || []).filter((m) => flowModSet.has(m.file));
    const removedMethodsInFlow = (methods?.removed || []).filter((m) => flowModSet.has(m.file));
    const newHopsInFlow = hops.filter((h) => h.isNew);
    const externalAddedFromTouched = interactions.added.filter(
      (e) => touchedModules.includes(e.source) && !flowModSet.has(e.target),
    );
    const indirectSharedOnly =
      status === 'changed' &&
      Boolean(bf) &&
      !note &&
      addedInFlow.length === 0 &&
      removedInFlow.length === 0 &&
      modifiedInFlow.length > 0 &&
      modifiedInFlow.every((m) => sharedHubSet.has(m)) &&
      newHopsInFlow.length === 0 &&
      !specChanged;

    const impact =
      status === 'unchanged'
        ? 'unchanged'
        : indirectSharedOnly
          ? 'regression-watch'
          : 'direct';

    const sharedPlumbingSummary = indirectSharedOnly
      ? modifiedInFlow.map((m) => summarizeModuleChanges(m)).join(', ')
      : '';

    let autoBefore;
    let autoAfter;
    if (!bf) {
      autoBefore = 'This user flow did not exist before this PR.';
      autoAfter = `Adds ${hf.modules.map((m) => path.posix.basename(m)).join(', ')} with ${hops.length} runtime hop(s).`;
    } else if (indirectSharedOnly) {
      autoBefore = `No behavior change expected in this flow (only shared plumbing was touched: ${modifiedInFlow.map((m) => path.posix.basename(m)).join(', ')}).`;
      autoAfter = `Shared plumbing updated (${sharedPlumbingSummary}) for another flow — run existing E2E regression tests to confirm no side effects.`;
    } else {
      const beforeParts = [];
      if (addedInFlow.length > 0) {
        beforeParts.push(`${addedInFlow.map((m) => path.posix.basename(m)).join(', ')} did not exist`);
      }
      if (removedInFlow.length > 0) {
        beforeParts.push(`Previously used ${removedInFlow.map((m) => path.posix.basename(m)).join(', ')}`);
      }
      if (beforeParts.length === 0 && alteredInFlow.length > 0) {
        const modNames = Array.from(new Set(alteredInFlow.map((m) => path.posix.basename(m.file)))).slice(0, 3);
        beforeParts.push(`Previous behavior implemented in ${modNames.join(', ')}`);
      }
      autoBefore = beforeParts.length > 0 ? `${beforeParts.join('. ')}.` : bf.summary;

      const afterParts = [];
      if (addedInFlow.length > 0) {
        afterParts.push(`Added ${addedInFlow.map((m) => path.posix.basename(m)).join(', ')}`);
      }
      if (addedMethodsInFlow.length > 0) {
        afterParts.push(
          `Added ${addedMethodsInFlow
            .slice(0, 3)
            .map((m) => `${path.posix.basename(m.file)}::${m.name}()`)
            .join(', ')}`,
        );
      }
      if (removedMethodsInFlow.length > 0) {
        afterParts.push(
          `Removed ${removedMethodsInFlow
            .slice(0, 3)
            .map((m) => `${path.posix.basename(m.file)}::${m.name}()`)
            .join(', ')}`,
        );
      }
      if (alteredInFlow.length > 0) {
        afterParts.push(
          `Updated ${alteredInFlow
            .slice(0, 3)
            .map((m) => `${path.posix.basename(m.file)}::${m.name}()`)
            .join(', ')}`,
        );
      }
      if (newHopsInFlow.length > 0) {
        afterParts.push(
          `Wired ${newHopsInFlow
            .slice(0, 3)
            .map((h) => `${path.posix.basename(h.source)} ${h.shortLabel}`)
            .join('; ')}`,
        );
      }
      if (externalAddedFromTouched.length > 0 && newHopsInFlow.length === 0) {
        afterParts.push(
          `Connected ${externalAddedFromTouched
            .slice(0, 3)
            .map((e) => `${path.posix.basename(e.source)} → ${path.posix.basename(e.target)}`)
            .join(', ')}`,
        );
      }
      autoAfter = afterParts.length > 0 ? `${afterParts.join('. ')}.` : hf.summary;
    }

    const baseRulesById = new Map((bf?.rules || []).map((r) => [r.id, r]));
    const flowRules = (hf.rules || []).map((r) => {
      const prevRule = baseRulesById.get(r.id);
      const ruleChange = !bf || !prevRule
        ? 'added'
        : prevRule.rule !== r.rule || (prevRule.guard || '') !== (r.guard || '')
          ? 'updated'
          : 'unchanged';
      const linked = headModel.testsByRule?.[r.id] || { uiE2e: [], guard: [] };
      const uiE2e = linked.uiE2e.map((t) => ({ ...t, isPrTest: newOrModifiedTestIds.has(t.id) }));
      const guard = linked.guard.map((t) => ({ ...t, isPrTest: newOrModifiedTestIds.has(t.id) }));
      const ruleStatus =
        uiE2e.length > 0 && guard.length > 0
          ? 'verified'
          : uiE2e.length > 0 || guard.length > 0
            ? 'partial'
            : 'unverified';
      return {
        id: r.id,
        rule: r.rule,
        guard: r.guard || '',
        change: ruleChange,
        uiE2e,
        guardTests: guard,
        status: ruleStatus,
      };
    });

    results.push({
      id: hf.id,
      title: hf.title,
      screen: hf.screen,
      status,
      impact,
      indirectShellOnly: indirectSharedOnly,
      sharedPlumbingSummary,
      expected: note?.expected || hf.userNeed || hf.summary,
      before: note?.before || autoBefore,
      after: note?.after || autoAfter,
      hasBriefNote: Boolean(note && (note.before || note.after)),
      modules: hf.modules,
      touchedModules,
      hops,
      rules: flowRules,
      e2eTests: Array.from(e2eMap.values()),
      behavioralTests: Array.from(uiMap.values()),
      mermaid: hf.mermaid,
    });
  }

  for (const bf of baseFlows) {
    if (headById.has(bf.id)) continue;
    const note = prBrief?.flows?.[bf.id];
    results.push({
      id: bf.id,
      title: bf.title,
      screen: bf.screen,
      status: 'deleted',
      impact: 'direct',
      indirectShellOnly: false,
      sharedPlumbingSummary: '',
      expected: note?.expected || bf.summary,
      before: note?.before || bf.summary,
      after: note?.after || 'Flow removed in this PR.',
      hasBriefNote: Boolean(note && (note.before || note.after)),
      modules: bf.modules,
      touchedModules: bf.modules,
      hops: [],
      e2eTests: [],
      behavioralTests: [],
      mermaid: bf.mermaid,
    });
  }

  const impactOrder = { direct: 0, 'regression-watch': 1, unchanged: 2 };
  const statusOrder = { added: 0, changed: 1, deleted: 2, unchanged: 3 };
  return results.sort(
    (a, b) =>
      (impactOrder[a.impact] ?? 9) - (impactOrder[b.impact] ?? 9) ||
      (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) ||
      a.id.localeCompare(b.id),
  );
}

function groupTestsByCategory(testItems, newOrModifiedTestIds) {
  const buckets = { core: [], edge: [], fault: [], e2e: [] };
  const seen = new Set();
  for (const t of testItems) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    const cat = buckets[t.category] ? t.category : 'core';
    buckets[cat].push({
      id: t.id,
      testFile: t.testFile,
      title: t.title,
      line: t.line,
      relation: t.relation,
      isPrTest: newOrModifiedTestIds.has(t.id),
    });
  }
  return buckets;
}

function computeContractDiffs({ baseModel, headModel, components, interactions, newOrModifiedTestIds, prBrief }) {
  const baseCompMap = new Map(baseModel.components.map((c) => [c.id, c]));
  const headCompMap = new Map(headModel.components.map((c) => [c.id, c]));

  const addedEdgeKeys = new Set(interactions.added.map((e) => `${e.source}=>${e.target}`));
  const removedEdgesBySource = new Map();
  for (const e of interactions.removed) {
    if (!removedEdgesBySource.has(e.source)) removedEdgesBySource.set(e.source, []);
    removedEdgesBySource.get(e.source).push(e);
  }

  const targets = [
    ...components.added.map((c) => ({ id: c.id, status: 'added' })),
    ...components.modified.map((c) => ({ id: c.id, status: 'modified' })),
    ...components.removed.map((c) => ({ id: c.id, status: 'removed' })),
  ];

  return targets.map(({ id, status }) => {
    const hc = headCompMap.get(id);
    const bc = baseCompMap.get(id);
    const activeComp = hc || bc;
    const isView = isViewLayer(activeComp.layer);
    const briefEntry = prBrief?.contracts?.[id];

    // Gather module-level fallback tests (for views or methods without direct unit calls)
    const moduleAllTests = [];
    for (const link of headModel.testLinksByModule[id] || []) {
      for (const tc of link.tests) {
        moduleAllTests.push({
          id: tc.id,
          testFile: link.testFile,
          layer: link.layer,
          relation: link.relation,
          category: tc.category,
          title: tc.title,
          line: tc.line,
        });
      }
    }

    const baseParts = new Map((bc?.contractParts || []).map((p) => [p.key, p]));
    const headParts = new Map((hc?.contractParts || []).map((p) => [p.key, p]));
    const parts = [];

    for (const [key, hp] of headParts.entries()) {
      const bp = baseParts.get(key);
      let partStatus = 'unchanged';
      if (!bp) partStatus = 'added';
      else if (bp.hash !== hp.hash || bp.branches !== hp.branches || bp.signature !== hp.signature) {
        partStatus = 'altered';
      }

      const partNote = briefEntry?.parts?.[hp.name];
      const symbolTests = headModel.testsBySymbol?.[`${id}::${hp.name}`] || [];
      // For exported functions/service methods, prefer direct per-symbol tests; include module E2E tests as well
      const e2eOnly = moduleAllTests.filter((t) => t.category === 'e2e');
      const resolvedTests = symbolTests.length > 0
        ? [...symbolTests, ...e2eOnly]
        : isView
          ? moduleAllTests
          : [];

      const autoBefore = !bp
        ? 'Not present before this PR.'
        : bp.signature !== hp.signature
          ? bp.signature
          : `Previous implementation of ${bp.name}.`;
      const autoAfter =
        !bp || bp.signature !== hp.signature
          ? hp.signature
          : `Updated implementation of ${hp.name}.`;

      parts.push({
        key,
        name: hp.name,
        kind: hp.kind,
        signature: hp.signature,
        status: partStatus,
        line: hp.line,
        branchesBefore: bp?.branches ?? 0,
        branchesAfter: hp.branches,
        description: partNote?.summary || hp.doc || '',
        before: partNote?.before || autoBefore,
        after: partNote?.after || autoAfter,
        hasBriefNote: Boolean(partNote && (partNote.before || partNote.after)),
        tests: groupTestsByCategory(resolvedTests, newOrModifiedTestIds),
      });
    }

    for (const [key, bp] of baseParts.entries()) {
      if (headParts.has(key)) continue;
      const partNote = briefEntry?.parts?.[bp.name];
      parts.push({
        key,
        name: bp.name,
        kind: bp.kind,
        signature: bp.signature,
        status: 'removed',
        line: bp.line,
        branchesBefore: bp.branches,
        branchesAfter: 0,
        description: partNote?.summary || bp.doc || '',
        before: partNote?.before || bp.signature,
        after: partNote?.after || 'Removed in this PR.',
        hasBriefNote: Boolean(partNote && (partNote.before || partNote.after)),
        tests: { core: [], edge: [], fault: [], e2e: [] },
      });
    }

    const partOrder = { added: 0, altered: 1, removed: 2, unchanged: 3 };
    parts.sort((a, b) => (partOrder[a.status] ?? 9) - (partOrder[b.status] ?? 9) || a.line - b.line);

    // Outbound connections (added / removed / unchanged)
    const connections = [];
    for (const e of headModel.edges.filter((edge) => edge.source === id)) {
      connections.push({
        direction: 'out',
        target: e.target,
        symbols: e.symbols,
        status: addedEdgeKeys.has(`${e.source}=>${e.target}`) ? 'added' : 'unchanged',
      });
    }
    for (const e of removedEdgesBySource.get(id) || []) {
      connections.push({
        direction: 'out',
        target: e.target,
        symbols: e.symbols,
        status: 'removed',
      });
    }
    for (const e of headModel.edges.filter((edge) => edge.target === id)) {
      connections.push({
        direction: 'in',
        target: e.source,
        symbols: e.symbols,
        status: addedEdgeKeys.has(`${e.source}=>${e.target}`) ? 'added' : 'unchanged',
      });
    }

    const moduleTests = groupTestsByCategory(moduleAllTests, newOrModifiedTestIds);
    const changedPartCount = parts.filter((p) => p.status !== 'unchanged').length;

    return {
      id,
      name: activeComp.name,
      layer: activeComp.layer,
      isView,
      status,
      purpose: briefEntry?.purpose || activeComp.purpose,
      purposeSource: briefEntry?.purpose ? 'pr-brief' : activeComp.purposeSource,
      changedPartCount,
      totalPartCount: parts.length,
      parts,
      connections,
      moduleTests,
    };
  });
}
