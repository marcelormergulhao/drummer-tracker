import { LAYER_META, LAYER_ORDER } from './analyze.mjs';

function safeJsonForScript(data) {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

export function renderArchitectureHtml(payload) {
  const title = payload.meta?.prNumber
    ? `Drummer Tracker — PR #${payload.meta.prNumber} Architecture & Test Review`
    : 'Drummer Tracker — Architecture & Test Explorer';

  const embedded = safeJsonForScript({
    ...payload,
    layerOrder: LAYER_ORDER,
    layerMeta: LAYER_META,
  });

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title.replace(/</g, '&lt;')}</title>
  <style>
    :root {
      --bg: #0b0f19;
      --panel: #111827;
      --panel-2: #172033;
      --border: #243047;
      --text: #e5e7eb;
      --muted: #94a3b8;
      --accent: #38bdf8;
      --green: #22c55e;
      --amber: #f59e0b;
      --red: #ef4444;
      --purple: #a78bfa;
      --radius: 10px;
      --font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--font);
      line-height: 1.45;
    }
    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }
    code { font-family: var(--mono); font-size: 0.88em; background: rgba(148,163,184,0.12); padding: 1px 5px; border-radius: 4px; }

    header.topbar {
      position: sticky; top: 0; z-index: 20;
      background: rgba(11,15,25,0.92);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .brand { display: flex; align-items: center; gap: 10px; }
    .brand h1 { margin: 0; font-size: 1.08rem; font-weight: 700; letter-spacing: -0.01em; }
    .meta-line { font-size: 0.78rem; color: var(--muted); display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
    .pill {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 2px 9px; border-radius: 999px; font-size: 0.75rem; font-weight: 600;
      border: 1px solid var(--border); background: var(--panel-2); color: var(--text);
    }
    .pill.added { border-color: rgba(34,197,94,0.5); background: rgba(34,197,94,0.14); color: #86efac; }
    .pill.modified { border-color: rgba(245,158,11,0.5); background: rgba(245,158,11,0.14); color: #fcd34d; }
    .pill.removed { border-color: rgba(239,68,68,0.5); background: rgba(239,68,68,0.14); color: #fca5a5; }
    .pill.accent { border-color: rgba(56,189,248,0.5); background: rgba(56,189,248,0.14); color: #7dd3fc; }
    .pill.e2e { border-color: rgba(192,132,252,0.5); background: rgba(192,132,252,0.14); color: #e9d5ff; }

    nav.tabs {
      display: flex; gap: 6px; flex-wrap: wrap;
    }
    nav.tabs button {
      background: transparent; color: var(--muted); border: 1px solid transparent;
      padding: 7px 14px; border-radius: 8px; font-weight: 600; font-size: 0.86rem; cursor: pointer;
    }
    nav.tabs button:hover { color: var(--text); background: var(--panel); }
    nav.tabs button.active {
      color: #fff; background: var(--panel-2); border-color: var(--accent);
    }

    main { max-width: 1520px; margin: 0 auto; padding: 18px 20px 48px; }
    .tab-panel { display: none; }
    .tab-panel.active { display: block; }

    .kpi-grid {
      display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr));
      gap: 12px; margin-bottom: 18px;
    }
    .kpi {
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 12px 14px;
    }
    .kpi .label { font-size: 0.74rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 1.45rem; font-weight: 700; margin-top: 4px; }
    .kpi .sub { font-size: 0.76rem; color: var(--muted); margin-top: 2px; }

    .card {
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 16px; margin-bottom: 16px;
    }
    .card h2, .card h3 { margin: 0 0 10px; font-size: 1rem; }
    .card p.muted { margin: 0 0 12px; color: var(--muted); font-size: 0.88rem; }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; }

    /* Explorer layout */
    .toolbar {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 10px 14px; margin-bottom: 14px;
    }
    .toolbar-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .toolbar-label { font-size: 0.75rem; color: var(--muted); text-transform: uppercase; font-weight: 700; margin-right: 4px; }
    .chip {
      background: var(--panel-2); color: var(--muted); border: 1px solid var(--border);
      padding: 5px 10px; border-radius: 999px; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    }
    .chip:hover { color: var(--text); border-color: #475569; }
    .chip.active { background: rgba(56,189,248,0.18); color: #e0f2fe; border-color: var(--accent); }
    .chip.diff-on { background: rgba(245,158,11,0.18); color: #fef3c7; border-color: var(--amber); }
    .search-input {
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 6px 10px; font-size: 0.84rem; min-width: 190px;
    }

    .explorer-split {
      display: grid; grid-template-columns: minmax(0, 1fr) 390px; gap: 14px; align-items: start;
    }
    @media (max-width: 1080px) {
      .explorer-split { grid-template-columns: 1fr; }
    }
    .canvas-wrap {
      background: #0d1322; border: 1px solid var(--border); border-radius: var(--radius);
      overflow: auto; position: relative; min-height: 540px; max-height: 76vh;
    }
    .canvas-legend {
      display: flex; flex-wrap: wrap; gap: 10px; padding: 8px 12px;
      border-bottom: 1px solid var(--border); background: var(--panel);
      font-size: 0.76rem; color: var(--muted); align-items: center; justify-content: space-between;
    }
    .legend-items { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; }
    .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; margin-right: 4px; }

    .inspector {
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 14px; max-height: 76vh; overflow-y: auto; position: sticky; top: 72px;
    }
    .inspector h3 { margin: 0 0 4px; font-size: 1rem; word-break: break-word; }
    .inspector-section { margin-top: 14px; padding-top: 12px; border-top: 1px solid var(--border); }
    .inspector-section h4 { margin: 0 0 8px; font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .list-item {
      padding: 6px 8px; border-radius: 6px; background: var(--panel-2);
      margin-bottom: 6px; font-size: 0.82rem; border: 1px solid transparent;
    }
    .list-item.clickable { cursor: pointer; }
    .list-item.clickable:hover { border-color: var(--accent); }
    .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }

    /* Flows layout */
    .flows-split { display: grid; grid-template-columns: 310px minmax(0, 1fr); gap: 16px; align-items: start; }
    @media (max-width: 960px) { .flows-split { grid-template-columns: 1fr; } }
    .flow-nav-item {
      width: 100%; text-align: left; background: var(--panel); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 11px 12px;
      margin-bottom: 8px; cursor: pointer;
    }
    .flow-nav-item:hover { border-color: #475569; }
    .flow-nav-item.active { border-color: var(--accent); background: var(--panel-2); }
    .flow-nav-item .ftitle { font-weight: 700; font-size: 0.88rem; display: block; }
    .flow-nav-item .fmeta { font-size: 0.76rem; color: var(--muted); margin-top: 4px; display: flex; gap: 6px; flex-wrap: wrap; }

    .mermaid-box {
      background: #0d1322; border: 1px solid var(--border); border-radius: var(--radius);
      padding: 16px; overflow-x: auto; min-height: 180px;
    }
    .mermaid-box svg { max-width: 100%; height: auto; }
    pre.mermaid-fallback { margin: 0; font-family: var(--mono); font-size: 0.8rem; color: var(--muted); white-space: pre-wrap; }

    /* Tables */
    table { width: 100%; border-collapse: collapse; font-size: 0.84rem; }
    th, td { text-align: left; padding: 9px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 0.74rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: var(--panel-2); }
    details summary { cursor: pointer; color: var(--accent); font-size: 0.8rem; font-weight: 600; }
    ul.compact { margin: 6px 0 0; padding-left: 18px; font-size: 0.8rem; color: var(--muted); }
    ul.compact li { margin-bottom: 3px; }
    .banner {
      padding: 12px 14px; border-radius: var(--radius); margin-bottom: 14px;
      border: 1px solid var(--border); background: var(--panel-2); font-size: 0.88rem;
    }
    .banner.warn { border-color: rgba(245,158,11,0.55); background: rgba(245,158,11,0.1); }
    .banner.ok { border-color: rgba(34,197,94,0.45); background: rgba(34,197,94,0.09); }
    svg.arch-svg text { user-select: none; }
    .svg-node { cursor: pointer; transition: opacity 0.15s ease; }
    .svg-edge { transition: opacity 0.15s ease, stroke-width 0.15s ease; }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <div>
        <h1>Drummer Tracker · Architecture &amp; Test Explorer</h1>
        <div class="meta-line" id="meta-line"></div>
      </div>
    </div>
    <nav class="tabs" id="main-tabs" role="tablist">
      <button type="button" data-tab="overview">Overview (C4 L1-L2)</button>
      <button type="button" data-tab="explorer">Component Explorer (L3)</button>
      <button type="button" data-tab="flows">User Flows</button>
      <button type="button" data-tab="pr" id="tab-btn-pr">PR Diff &amp; Tests</button>
    </nav>
  </header>

  <main>
    <section id="tab-overview" class="tab-panel"></section>
    <section id="tab-explorer" class="tab-panel"></section>
    <section id="tab-flows" class="tab-panel"></section>
    <section id="tab-pr" class="tab-panel"></section>
  </main>

  <script id="arch-data" type="application/json">${embedded}</script>
  <script type="module">
    const DATA = JSON.parse(document.getElementById('arch-data').textContent);

    function esc(str) {
      return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    }

    let mermaidApi = null;
    async function loadMermaid() {
      if (mermaidApi) return mermaidApi;
      try {
        const mod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
        mod.default.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' });
        mermaidApi = mod.default;
      } catch {
        mermaidApi = null;
      }
      return mermaidApi;
    }

    let mermaidCounter = 0;
    async function renderMermaidInto(el, code) {
      const api = await loadMermaid();
      if (!api) {
        el.innerHTML = '<pre class="mermaid-fallback">' + esc(code) + '</pre>';
        return;
      }
      try {
        const id = 'mmd-' + (++mermaidCounter);
        const { svg } = await api.render(id, code);
        el.innerHTML = svg;
      } catch (err) {
        el.innerHTML = '<pre class="mermaid-fallback">' + esc(code) + '</pre>';
      }
    }

    const diff = DATA.diff;
    const compStatusMap = new Map();
    if (diff) {
      for (const c of diff.components.added) compStatusMap.set(c.id, 'added');
      for (const c of diff.components.modified) compStatusMap.set(c.id, 'modified');
      for (const c of diff.components.removed) compStatusMap.set(c.id, 'removed');
    }

    const addedEdgeSet = new Set((diff?.interactions.added || []).map(e => e.source + '=>' + e.target));
    const removedEdgeList = diff?.interactions.removed || [];

    const state = {
      activeTab: DATA.meta?.prNumber ? 'pr' : 'explorer',
      screen: 'all',
      hiddenLayers: new Set(),
      prOnly: false,
      highlightDiff: Boolean(diff && diff.hasChanges),
      search: '',
      selectedModule: DATA.diff?.components?.added?.[0]?.id
        || DATA.diff?.components?.modified?.[0]?.id
        || 'src/App.tsx',
      selectedFlow: DATA.flows?.[0]?.id || '',
      zoom: 1,
    };

    function renderMetaHeader() {
      const m = DATA.meta || {};
      const parts = [];
      if (m.prNumber) parts.push('<span class="pill accent">PR #' + esc(m.prNumber) + '</span>');
      if (m.headRef) parts.push('<span>Branch: <code>' + esc(m.headRef) + '</code></span>');
      if (m.baseRef) parts.push('<span>vs <code>' + esc(m.baseRef) + '</code></span>');
      if (m.headSha) parts.push('<span>Commit: <code>' + esc(m.headSha.slice(0, 7)) + '</code></span>');
      if (m.generatedAt) parts.push('<span>Updated: ' + esc(m.generatedAt.slice(0, 16).replace('T', ' ')) + ' UTC</span>');
      document.getElementById('meta-line').innerHTML = parts.join('');

      const prBtn = document.getElementById('tab-btn-pr');
      if (diff && diff.hasChanges) {
        const count = diff.components.added.length + diff.components.modified.length + diff.components.removed.length;
        prBtn.textContent = 'PR Diff & Tests (' + count + ')';
      }
    }

    function switchTab(tabId) {
      state.activeTab = tabId;
      for (const btn of document.querySelectorAll('#main-tabs button')) {
        btn.classList.toggle('active', btn.dataset.tab === tabId);
      }
      for (const panel of document.querySelectorAll('.tab-panel')) {
        panel.classList.toggle('active', panel.id === 'tab-' + tabId);
      }
      if (tabId === 'overview') renderOverview();
      if (tabId === 'explorer') renderExplorer();
      if (tabId === 'flows') renderFlows();
      if (tabId === 'pr') renderPrTab();
    }

    for (const btn of document.querySelectorAll('#main-tabs button')) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    // ---------- TAB 1: OVERVIEW ----------
    let overviewRendered = false;
    async function renderOverview() {
      if (overviewRendered) return;
      overviewRendered = true;
      const root = document.getElementById('tab-overview');
      const m = DATA.model;
      const totalMethods = m.components.reduce((s, c) => s + c.methods.length, 0);
      const totalBranches = m.components.reduce((s, c) => s + c.totalBranches, 0);
      const unitTests = m.testSuites.filter(s => s.layer === 'test-unit').reduce((sum, s) => sum + s.tests.length, 0);
      const e2eTests = m.testSuites.filter(s => s.layer === 'test-e2e').reduce((sum, s) => sum + s.tests.length, 0);

      const godRows = (m.graphifyMeta?.godNodes || []).slice(0, 8).map(g =>
        '<tr><td><code>' + esc(g.label) + '</code></td><td><code>' + esc(g.sourceFile) + '</code></td><td>' + esc(g.edges) + '</td></tr>'
      ).join('');

      root.innerHTML =
        '<div class="kpi-grid">' +
          '<div class="kpi"><div class="label">Production Modules</div><div class="val">' + m.components.length + '</div><div class="sub">Across ' + DATA.layerOrder.length + ' C4 layers</div></div>' +
          '<div class="kpi"><div class="label">Functions &amp; Branches</div><div class="val">' + totalMethods + '</div><div class="sub">' + totalBranches + ' decision branches tracked</div></div>' +
          '<div class="kpi"><div class="label">Module Interactions</div><div class="val">' + m.edges.length + '</div><div class="sub">' + m.calls.filter(c => c.crossFile).length + ' cross-file Graphify calls</div></div>' +
          '<div class="kpi"><div class="label">Automated Tests</div><div class="val">' + (unitTests + e2eTests) + '</div><div class="sub">' + unitTests + ' Vitest · ' + e2eTests + ' Playwright E2E</div></div>' +
          '<div class="kpi"><div class="label">Graphify AST Graph</div><div class="val">' + (m.graphifyMeta?.nodeCount || 0) + '</div><div class="sub">' + (m.graphifyMeta?.edgeCount || 0) + ' AST edges · ' + (m.graphifyMeta?.communities?.length || 0) + ' communities</div></div>' +
        '</div>' +
        '<div class="grid-2">' +
          '<div class="card"><h2>C4 Level 1 — System Context</h2><p class="muted">Offline-first tablet PWA; YouTube &amp; external tools are optional online integrations.</p><div class="mermaid-box" id="mmd-c4-l1">Loading diagram...</div></div>' +
          '<div class="card"><h2>C4 Level 2 — Containers &amp; Verification</h2><p class="muted">Runtime browser containers and how Vitest &amp; Playwright attach to them.</p><div class="mermaid-box" id="mmd-c4-l2">Loading diagram...</div></div>' +
        '</div>' +
        '<div class="card"><h2>Graphify Structural Hubs (God Nodes)</h2><p class="muted">Highest-connectivity nodes detected automatically by Graphify AST analysis — changes here carry the widest blast radius in PRs.</p>' +
          '<table><thead><tr><th>Node</th><th>Source File</th><th>Connected Edges</th></tr></thead><tbody>' +
            (godRows || '<tr><td colspan="3" class="muted">No Graphify hubs available.</td></tr>') +
          '</tbody></table></div>';

      await renderMermaidInto(document.getElementById('mmd-c4-l1'), DATA.c4.contextMermaid);
      await renderMermaidInto(document.getElementById('mmd-c4-l2'), DATA.c4.containerMermaid);
    }

    // ---------- TAB 2: INTERACTIVE COMPONENT EXPLORER ----------
    function getFilteredGraph() {
      const m = DATA.model;
      let allowed = new Set(m.components.map(c => c.id));

      if (state.screen !== 'all') {
        const scr = m.screens.find(s => s.id === state.screen);
        allowed = new Set(scr ? scr.modules : []);
      }

      if (state.prOnly && diff) {
        const changed = new Set([
          ...diff.components.added.map(c => c.id),
          ...diff.components.modified.map(c => c.id),
        ]);
        const withNeighbors = new Set(changed);
        for (const e of m.edges) {
          if (changed.has(e.source)) withNeighbors.add(e.target);
          if (changed.has(e.target)) withNeighbors.add(e.source);
        }
        allowed = new Set([...allowed].filter(id => withNeighbors.has(id)));
      }

      const q = state.search.trim().toLowerCase();
      const comps = m.components.filter(c => {
        if (!allowed.has(c.id)) return false;
        if (state.hiddenLayers.has(c.layer)) return false;
        if (!q) return true;
        return c.id.toLowerCase().includes(q)
          || c.name.toLowerCase().includes(q)
          || c.methods.some(fn => fn.name.toLowerCase().includes(q));
      });

      const compIds = new Set(comps.map(c => c.id));
      const edges = m.edges.filter(e => compIds.has(e.source) && compIds.has(e.target));
      const removedEdges = state.highlightDiff
        ? removedEdgeList.filter(e => compIds.has(e.source) && compIds.has(e.target))
        : [];

      return { comps, edges, removedEdges };
    }

    function renderExplorer() {
      const root = document.getElementById('tab-explorer');
      const m = DATA.model;

      const screenChips = [
        '<button type="button" class="chip ' + (state.screen === 'all' ? 'active' : '') + '" data-screen="all">All Screens</button>',
        ...m.screens.map(s =>
          '<button type="button" class="chip ' + (state.screen === s.id ? 'active' : '') + '" data-screen="' + esc(s.id) + '">' + esc(s.label) + ' (' + s.modules.length + ')</button>'
        )
      ].join('');

      const layerChips = DATA.layerOrder.map(l => {
        const meta = DATA.layerMeta[l];
        const on = !state.hiddenLayers.has(l);
        return '<button type="button" class="chip ' + (on ? 'active' : '') + '" data-layer="' + esc(l) + '">' +
          '<span class="dot" style="background:' + meta.color + '"></span>' + esc(meta.label) + '</button>';
      }).join('');

      const diffControls = diff && diff.hasChanges
        ? '<div class="toolbar-group">' +
            '<span class="toolbar-label">PR Diff</span>' +
            '<button type="button" class="chip ' + (state.highlightDiff ? 'diff-on' : '') + '" id="btn-toggle-diff">Highlight Diff</button>' +
            '<button type="button" class="chip ' + (state.prOnly ? 'diff-on' : '') + '" id="btn-pr-only">PR Changes + Neighbors</button>' +
          '</div>'
        : '';

      root.innerHTML =
        '<div class="toolbar">' +
          '<div class="toolbar-group"><span class="toolbar-label">Screen Focus</span>' + screenChips + '</div>' +
          '<div class="toolbar-group"><span class="toolbar-label">Layers</span>' + layerChips + '</div>' +
          diffControls +
          '<div class="toolbar-group" style="margin-left:auto">' +
            '<input class="search-input" id="explorer-search" type="search" placeholder="Filter module or method..." value="' + esc(state.search) + '" />' +
            '<button type="button" class="chip" id="btn-zoom-out">-</button>' +
            '<button type="button" class="chip" id="btn-zoom-reset">' + Math.round(state.zoom * 100) + '%</button>' +
            '<button type="button" class="chip" id="btn-zoom-in">+</button>' +
          '</div>' +
        '</div>' +
        '<div class="explorer-split">' +
          '<div class="canvas-wrap">' +
            '<div class="canvas-legend">' +
              '<div class="legend-items">' +
                '<span>Click any box to inspect methods, interactions &amp; tests</span>' +
                '<span><span class="dot" style="background:#38bdf8"></span>Selected / Outgoing</span>' +
                '<span><span class="dot" style="background:#a78bfa"></span>Incoming Caller</span>' +
                (state.highlightDiff ? '<span><span class="dot" style="background:#22c55e"></span>Added</span><span><span class="dot" style="background:#f59e0b"></span>Modified</span><span><span class="dot" style="background:#ef4444"></span>Removed edge</span>' : '') +
              '</div>' +
              '<span id="graph-counts"></span>' +
            '</div>' +
            '<div id="svg-host" style="padding:12px;"></div>' +
          '</div>' +
          '<aside class="inspector" id="module-inspector"></aside>' +
        '</div>';

      for (const b of root.querySelectorAll('[data-screen]')) {
        b.addEventListener('click', () => { state.screen = b.dataset.screen; renderExplorer(); });
      }
      for (const b of root.querySelectorAll('[data-layer]')) {
        b.addEventListener('click', () => {
          const l = b.dataset.layer;
          if (state.hiddenLayers.has(l)) state.hiddenLayers.delete(l);
          else state.hiddenLayers.add(l);
          renderExplorer();
        });
      }
      const diffBtn = root.querySelector('#btn-toggle-diff');
      if (diffBtn) diffBtn.addEventListener('click', () => { state.highlightDiff = !state.highlightDiff; renderExplorer(); });
      const prOnlyBtn = root.querySelector('#btn-pr-only');
      if (prOnlyBtn) prOnlyBtn.addEventListener('click', () => { state.prOnly = !state.prOnly; renderExplorer(); });

      const searchEl = root.querySelector('#explorer-search');
      searchEl.addEventListener('input', (e) => {
        state.search = e.target.value;
        drawExplorerSvg();
      });
      root.querySelector('#btn-zoom-in').addEventListener('click', () => { state.zoom = Math.min(1.6, +(state.zoom + 0.15).toFixed(2)); renderExplorer(); });
      root.querySelector('#btn-zoom-out').addEventListener('click', () => { state.zoom = Math.max(0.55, +(state.zoom - 0.15).toFixed(2)); renderExplorer(); });
      root.querySelector('#btn-zoom-reset').addEventListener('click', () => { state.zoom = 1; renderExplorer(); });

      drawExplorerSvg();
      renderInspector();
    }

    function drawExplorerSvg() {
      const host = document.getElementById('svg-host');
      const countEl = document.getElementById('graph-counts');
      if (!host) return;
      const { comps, edges, removedEdges } = getFilteredGraph();
      countEl.textContent = comps.length + ' modules · ' + edges.length + ' links';

      if (comps.length === 0) {
        host.innerHTML = '<p class="muted" style="padding:20px;">No modules match the active filters.</p>';
        return;
      }

      const byLayer = new Map();
      for (const l of DATA.layerOrder) byLayer.set(l, []);
      for (const c of comps) {
        if (!byLayer.has(c.layer)) byLayer.set(c.layer, []);
        byLayer.get(c.layer).push(c);
      }

      const nodeW = 192;
      const nodeH = 54;
      const gapX = 18;
      const gapY = 16;
      const lanePad = 16;
      const maxCols = 5;
      const laneW = lanePad * 2 + maxCols * nodeW + (maxCols - 1) * gapX;
      const pos = new Map();
      const lanes = [];
      let curY = 16;

      for (const l of DATA.layerOrder) {
        const list = byLayer.get(l) || [];
        if (list.length === 0) continue;
        const rows = Math.ceil(list.length / maxCols);
        const laneH = 34 + rows * nodeH + (rows - 1) * gapY + lanePad;
        lanes.push({ layer: l, y: curY, h: laneH, count: list.length });
        list.forEach((c, idx) => {
          const row = Math.floor(idx / maxCols);
          const col = idx % maxCols;
          const rowCount = Math.min(maxCols, list.length - row * maxCols);
          const rowW = rowCount * nodeW + (rowCount - 1) * gapX;
          const startX = (laneW - rowW) / 2;
          const x = startX + col * (nodeW + gapX);
          const y = curY + 32 + row * (nodeH + gapY);
          pos.set(c.id, { x, y, cx: x + nodeW / 2, cy: y + nodeH / 2, w: nodeW, h: nodeH });
        });
        curY += laneH + 22;
      }

      const totalW = laneW + 24;
      const totalH = curY + 12;

      const selected = state.selectedModule;
      const connectedOut = new Set();
      const connectedIn = new Set();
      for (const e of edges) {
        if (e.source === selected) connectedOut.add(e.target);
        if (e.target === selected) connectedIn.add(e.source);
      }
      const hasSel = pos.has(selected);

      let svg = '<svg class="arch-svg" width="' + Math.round(totalW * state.zoom) + '" height="' + Math.round(totalH * state.zoom) + '" viewBox="0 0 ' + totalW + ' ' + totalH + '">';
      svg += '<defs>' +
        '<marker id="arr-dim" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#475569"/></marker>' +
        '<marker id="arr-out" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#38bdf8"/></marker>' +
        '<marker id="arr-in" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#a78bfa"/></marker>' +
        '<marker id="arr-add" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#22c55e"/></marker>' +
        '<marker id="arr-rem" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444"/></marker>' +
      '</defs>';

      for (const lane of lanes) {
        const meta = DATA.layerMeta[lane.layer];
        svg += '<g>' +
          '<rect x="12" y="' + lane.y + '" width="' + laneW + '" height="' + lane.h + '" rx="10" fill="rgba(17,24,39,0.72)" stroke="' + meta.color + '" stroke-opacity="0.35" />' +
          '<text x="26" y="' + (lane.y + 20) + '" fill="' + meta.color + '" font-size="11" font-weight="700" letter-spacing="0.06em">' + esc(meta.label.toUpperCase()) + ' (' + lane.count + ')</text>' +
        '</g>';
      }

      function edgePath(a, b) {
        const sameRow = Math.abs(a.cy - b.cy) < 10;
        if (sameRow) {
          const sx = a.cx < b.cx ? a.x + a.w : a.x;
          const ex = a.cx < b.cx ? b.x : b.x + b.w;
          const midX = (sx + ex) / 2;
          const arcY = a.y - 14;
          return 'M ' + sx + ' ' + a.cy + ' Q ' + midX + ' ' + arcY + ' ' + ex + ' ' + b.cy;
        }
        const goingDown = a.cy < b.cy;
        const sy = goingDown ? a.y + a.h : a.y;
        const ey = goingDown ? b.y : b.y + b.h;
        const dy = (ey - sy) * 0.45;
        return 'M ' + a.cx + ' ' + sy + ' C ' + a.cx + ' ' + (sy + dy) + ', ' + b.cx + ' ' + (ey - dy) + ', ' + b.cx + ' ' + ey;
      }

      for (const e of edges) {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        if (!a || !b) continue;
        const key = e.source + '=>' + e.target;
        const isAdded = state.highlightDiff && addedEdgeSet.has(key);
        const isOut = hasSel && e.source === selected;
        const isIn = hasSel && e.target === selected;

        let stroke = '#475569';
        let marker = 'url(#arr-dim)';
        let opacity = hasSel ? 0.14 : 0.42;
        let width = 1.25;

        if (isAdded) { stroke = '#22c55e'; marker = 'url(#arr-add)'; opacity = 0.92; width = 2.2; }
        else if (isOut) { stroke = '#38bdf8'; marker = 'url(#arr-out)'; opacity = 0.95; width = 2.2; }
        else if (isIn) { stroke = '#a78bfa'; marker = 'url(#arr-in)'; opacity = 0.95; width = 2.2; }

        svg += '<path class="svg-edge" d="' + edgePath(a, b) + '" fill="none" stroke="' + stroke + '" stroke-width="' + width + '" stroke-opacity="' + opacity + '" marker-end="' + marker + '" />';
      }

      for (const e of removedEdges) {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        if (!a || !b) continue;
        svg += '<path class="svg-edge" d="' + edgePath(a, b) + '" fill="none" stroke="#ef4444" stroke-dasharray="5 4" stroke-width="2" stroke-opacity="0.85" marker-end="url(#arr-rem)" />';
      }

      for (const c of comps) {
        const p = pos.get(c.id);
        const meta = DATA.layerMeta[c.layer];
        const diffStatus = state.highlightDiff ? compStatusMap.get(c.id) : null;
        const isSel = c.id === selected;
        const isNeighbor = connectedOut.has(c.id) || connectedIn.has(c.id);
        const opacity = hasSel && !isSel && !isNeighbor && !diffStatus ? 0.34 : 1;

        let stroke = meta.color;
        let strokeW = 1.2;
        let fill = '#151e31';
        if (diffStatus === 'added') { stroke = '#22c55e'; strokeW = 2.2; fill = '#0f2720'; }
        else if (diffStatus === 'modified') { stroke = '#f59e0b'; strokeW = 2.2; fill = '#271e0f'; }
        if (isSel) { stroke = '#38bdf8'; strokeW = 2.8; fill = '#162844'; }

        const testCount = (DATA.model.testLinksByModule[c.id] || []).length;
        const badgeText = diffStatus === 'added' ? '+NEW' : diffStatus === 'modified' ? '~MOD' : '';
        const badgeColor = diffStatus === 'added' ? '#22c55e' : '#f59e0b';

        svg += '<g class="svg-node" data-mod="' + esc(c.id) + '" opacity="' + opacity + '">' +
          '<rect x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + p.h + '" rx="8" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + strokeW + '" />' +
          '<text x="' + (p.x + 10) + '" y="' + (p.y + 21) + '" fill="#f8fafc" font-size="12" font-weight="700">' + esc(c.name.length > 22 ? c.name.slice(0, 20) + '…' : c.name) + '</text>' +
          '<text x="' + (p.x + 10) + '" y="' + (p.y + 39) + '" fill="#94a3b8" font-size="10.5">' + c.methods.length + ' fn · ' + c.totalBranches + ' br · ' + testCount + ' test suites</text>' +
          (badgeText ? '<rect x="' + (p.x + p.w - 46) + '" y="' + (p.y + 6) + '" width="40" height="16" rx="4" fill="' + badgeColor + '" /><text x="' + (p.x + p.w - 26) + '" y="' + (p.y + 17.5) + '" text-anchor="middle" fill="#0b0f19" font-size="9.5" font-weight="800">' + badgeText + '</text>' : '') +
        '</g>';
      }

      svg += '</svg>';
      host.innerHTML = svg;

      for (const el of host.querySelectorAll('.svg-node')) {
        el.addEventListener('click', () => {
          state.selectedModule = el.dataset.mod;
          drawExplorerSvg();
          renderInspector();
        });
      }
    }

    function renderInspector() {
      const box = document.getElementById('module-inspector');
      if (!box) return;
      const comp = DATA.model.components.find(c => c.id === state.selectedModule);
      if (!comp) {
        box.innerHTML = '<p class="muted">Select a module in the diagram to inspect its methods, interactions, and linked tests.</p>';
        return;
      }

      const status = compStatusMap.get(comp.id);
      const statusPill = status ? '<span class="pill ' + status + '">' + status.toUpperCase() + '</span>' : '';
      const meta = DATA.layerMeta[comp.layer];

      const alteredMap = new Map((diff?.methods.altered || []).filter(m => m.file === comp.id).map(m => [m.name, m]));
      const addedMethodSet = new Set((diff?.methods.added || []).filter(m => m.file === comp.id).map(m => m.name));
      const removedMethods = (diff?.methods.removed || []).filter(m => m.file === comp.id);

      const outgoing = DATA.model.edges.filter(e => e.source === comp.id);
      const incoming = DATA.model.edges.filter(e => e.target === comp.id);
      const crossCalls = DATA.model.calls.filter(c => c.crossFile && (c.sourceFile === comp.id || c.targetFile === comp.id));
      const testLinks = DATA.model.testLinksByModule[comp.id] || [];

      const methodHtml = comp.methods.map(m => {
        let badge = '';
        if (addedMethodSet.has(m.name)) badge = '<span class="pill added">ADDED</span>';
        else if (alteredMap.has(m.name)) {
          const alt = alteredMap.get(m.name);
          badge = '<span class="pill modified">ALTERED (' + alt.branchesBefore + '→' + alt.branchesAfter + ' br)</span>';
        }
        return '<div class="list-item"><div class="row-between"><code>' + esc(m.name) + '()</code>' + badge + '</div>' +
          '<div class="meta-line"><span>L' + m.line + '</span><span>' + m.branches + ' branches</span>' + (m.exported ? '<span>exported</span>' : '') + '</div></div>';
      }).join('') + removedMethods.map(m =>
        '<div class="list-item"><div class="row-between"><code>' + esc(m.name) + '()</code><span class="pill removed">REMOVED</span></div></div>'
      ).join('');

      const outHtml = outgoing.map(e => {
        const isNew = addedEdgeSet.has(e.source + '=>' + e.target);
        return '<div class="list-item clickable" data-jump="' + esc(e.target) + '"><div class="row-between"><code>→ ' + esc(e.target) + '</code>' + (isNew ? '<span class="pill added">NEW</span>' : '') + '</div>' +
          (e.symbols.length ? '<div class="meta-line">' + esc(e.symbols.slice(0, 5).join(', ')) + (e.symbols.length > 5 ? '…' : '') + '</div>' : '') + '</div>';
      }).join('') || '<p class="muted" style="font-size:0.8rem">No outgoing local imports.</p>';

      const inHtml = incoming.map(e =>
        '<div class="list-item clickable" data-jump="' + esc(e.source) + '"><code>← ' + esc(e.source) + '</code></div>'
      ).join('') || '<p class="muted" style="font-size:0.8rem">Entrypoint / no incoming local imports.</p>';

      const callsHtml = crossCalls.slice(0, 14).map(c =>
        '<div class="list-item"><code>' + esc(c.sourceSymbol) + '</code> → <code>' + esc(c.targetSymbol) + '</code><div class="meta-line">' + esc(c.sourceFile.split('/').pop()) + ' → ' + esc(c.targetFile.split('/').pop()) + '</div></div>'
      ).join('');

      const testsHtml = testLinks.map(link => {
        const pillCls = link.layer === 'test-e2e' ? 'e2e' : 'accent';
        const items = link.tests.map(t => '<li>' + esc(t.title) + ' <span style="opacity:0.7">(L' + t.line + ')</span></li>').join('');
        return '<div class="list-item"><div class="row-between"><code>' + esc(link.testFile) + '</code><span class="pill ' + pillCls + '">' + esc(link.relation) + ' · ' + link.testCount + '</span></div>' +
          '<details><summary>Show ' + link.testCount + ' test case(s)</summary><ul class="compact">' + items + '</ul></details></div>';
      }).join('') || '<div class="banner warn" style="margin:0;padding:8px 10px;font-size:0.8rem;">No linked tests detected for this module.</div>';

      box.innerHTML =
        '<div class="row-between"><h3>' + esc(comp.name) + '</h3>' + statusPill + '</div>' +
        '<div class="meta-line"><code>' + esc(comp.id) + '</code><span class="pill" style="border-color:' + meta.color + '">' + esc(meta.label) + '</span><span>' + comp.totalBranches + ' total branches</span></div>' +
        '<div class="inspector-section"><h4>Covering Tests (' + testLinks.length + ' suites)</h4>' + testsHtml + '</div>' +
        '<div class="inspector-section"><h4>Methods &amp; Branches (' + comp.methods.length + ')</h4>' + (methodHtml || '<p class="muted" style="font-size:0.8rem">Types/constants only.</p>') + '</div>' +
        '<div class="inspector-section"><h4>Outgoing Dependencies (' + outgoing.length + ')</h4>' + outHtml + '</div>' +
        '<div class="inspector-section"><h4>Incoming Callers (' + incoming.length + ')</h4>' + inHtml + '</div>' +
        (callsHtml ? '<div class="inspector-section"><h4>Graphify Cross-File Calls (' + crossCalls.length + ')</h4>' + callsHtml + '</div>' : '');

      for (const el of box.querySelectorAll('[data-jump]')) {
        el.addEventListener('click', () => {
          state.selectedModule = el.dataset.jump;
          drawExplorerSvg();
          renderInspector();
        });
      }
    }

    // ---------- TAB 3: USER FLOWS ----------
    async function renderFlows() {
      const root = document.getElementById('tab-flows');
      const changedModules = new Set([
        ...(diff?.components.added || []).map(c => c.id),
        ...(diff?.components.modified || []).map(c => c.id),
      ]);

      const flows = DATA.flows || [];
      const cur = flows.find(f => f.id === state.selectedFlow) || flows[0];
      if (!cur) {
        root.innerHTML = '<div class="card"><p class="muted">No flows defined in docs/architecture/flows.json.</p></div>';
        return;
      }
      state.selectedFlow = cur.id;

      const navHtml = flows.map(f => {
        const affected = f.modules.some(m => changedModules.has(m));
        return '<button type="button" class="flow-nav-item ' + (f.id === cur.id ? 'active' : '') + '" data-flow="' + esc(f.id) + '">' +
          '<span class="ftitle">' + esc(f.id) + ' · ' + esc(f.title) + '</span>' +
          '<span class="fmeta"><span class="pill">' + esc(f.screen) + '</span>' +
          (affected ? '<span class="pill modified">Affected by PR</span>' : '') + '</span></button>';
      }).join('');

      const testSuitesMap = new Map();
      for (const mod of cur.modules) {
        for (const link of (DATA.model.testLinksByModule[mod] || [])) {
          if (!testSuitesMap.has(link.testFile)) testSuitesMap.set(link.testFile, link);
        }
      }
      const linkedTests = Array.from(testSuitesMap.values());

      const modChips = cur.modules.map(m => {
        const st = compStatusMap.get(m);
        return '<button type="button" class="chip ' + (st ? 'diff-on' : '') + '" data-open-mod="' + esc(m) + '">' + esc(m.split('/').pop()) + (st ? ' (' + st + ')' : '') + '</button>';
      }).join('');

      const testRows = linkedTests.map(t =>
        '<tr><td><code>' + esc(t.testFile) + '</code></td><td><span class="pill ' + (t.layer === 'test-e2e' ? 'e2e' : 'accent') + '">' + esc(t.relation) + '</span></td>' +
        '<td>' + t.tests.map(tc => '<div>• ' + esc(tc.title) + '</div>').join('') + '</td></tr>'
      ).join('');

      root.innerHTML =
        '<div class="flows-split">' +
          '<div>' + navHtml + '</div>' +
          '<div>' +
            '<div class="card"><h2>' + esc(cur.title) + '</h2><p class="muted">' + esc(cur.summary) + '</p>' +
              '<div class="mermaid-box" id="flow-mermaid-target">Rendering flow...</div>' +
              '<div style="margin-top:12px"><span class="toolbar-label">Modules in Flow (click to open in Explorer):</span><div class="toolbar-group" style="margin-top:6px">' + modChips + '</div></div>' +
            '</div>' +
            '<div class="card"><h3>Derived Test Scenarios Covering This Flow (' + linkedTests.length + ' suites)</h3>' +
              '<table><thead><tr><th>Test File</th><th>Layer</th><th>Test Cases</th></tr></thead><tbody>' +
                (testRows || '<tr><td colspan="3" class="muted">No linked tests found.</td></tr>') +
              '</tbody></table></div>' +
          '</div>' +
        '</div>';

      for (const b of root.querySelectorAll('[data-flow]')) {
        b.addEventListener('click', () => { state.selectedFlow = b.dataset.flow; renderFlows(); });
      }
      for (const b of root.querySelectorAll('[data-open-mod]')) {
        b.addEventListener('click', () => {
          state.selectedModule = b.dataset.openMod;
          state.screen = 'all';
          switchTab('explorer');
        });
      }

      await renderMermaidInto(document.getElementById('flow-mermaid-target'), cur.mermaid);
    }

    // ---------- TAB 4: PR DIFF & TEST TRACEABILITY ----------
    function renderPrTab() {
      const root = document.getElementById('tab-pr');
      if (!diff) {
        root.innerHTML = '<div class="card"><h2>No Base Comparison Provided</h2><p class="muted">Run <code>npm run arch:generate -- --base main</code> (or open a Pull Request) to compute component/method diffs, new interactions, and test traceability.</p></div>';
        return;
      }

      const banner = diff.uncoveredModules.length > 0
        ? '<div class="banner warn"><strong>Coverage Attention:</strong> ' + diff.uncoveredModules.length + ' changed production module(s) have no linked tests: ' + diff.uncoveredModules.map(m => '<code>' + esc(m) + '</code>').join(', ') + '</div>'
        : diff.hasChanges
          ? '<div class="banner ok"><strong>All changed production modules are linked to automated tests.</strong> Review new/altered methods and branch deltas below.</div>'
          : '<div class="banner">No structural code changes detected between <code>' + esc(DATA.meta?.baseRef || 'base') + '</code> and <code>' + esc(DATA.meta?.headRef || 'head') + '</code>.</div>';

      const traceRows = diff.traceability.map(item => {
        const methList = [
          ...item.addedMethods.map(m => '<div><span class="pill added">+</span> <code>' + esc(m.name) + '()</code> (' + m.branches + ' br)</div>'),
          ...item.alteredMethods.map(m => '<div><span class="pill modified">~</span> <code>' + esc(m.name) + '()</code> (' + m.branchesBefore + '→' + m.branchesAfter + ' br)</div>'),
        ].join('') || '<span class="muted">Imports / types / exports changed</span>';

        const prTestsHtml = item.prTests.length
          ? item.prTests.map(t => '<div><span class="pill added">PR</span> <code>' + esc(t.testFile.split('/').pop()) + '</code>: ' + esc(t.title) + '</div>').join('')
          : '<span class="muted">None added/edited in PR</span>';

        const existHtml = item.existingTests.length
          ? '<details><summary>' + item.existingTests.length + ' existing test case(s)</summary><ul class="compact">' +
              item.existingTests.slice(0, 12).map(t => '<li><code>' + esc(t.testFile.split('/').pop()) + '</code>: ' + esc(t.title) + '</li>').join('') +
            '</ul></details>'
          : '<span class="muted">None</span>';

        const covPill = item.hasNewPrTests
          ? '<span class="pill added">PR Tested</span>'
          : item.covered
            ? '<span class="pill modified">Existing Only</span>'
            : '<span class="pill removed">Uncovered</span>';

        return '<tr>' +
          '<td><a href="#" data-jump-mod="' + esc(item.module) + '"><code>' + esc(item.module) + '</code></a><div><span class="pill ' + item.status + '">' + item.status.toUpperCase() + '</span></div></td>' +
          '<td>' + methList + '</td>' +
          '<td>' + prTestsHtml + '</td>' +
          '<td>' + existHtml + '</td>' +
          '<td>' + covPill + '</td>' +
        '</tr>';
      }).join('');

      const interAdded = diff.interactions.added.map(e =>
        '<div class="list-item"><span class="pill added">+ LINK</span> <code>' + esc(e.source) + '</code> → <code>' + esc(e.target) + '</code>' +
        (e.symbols.length ? '<div class="meta-line">Symbols: ' + esc(e.symbols.join(', ')) + '</div>' : '') + '</div>'
      ).join('');
      const interRemoved = diff.interactions.removed.map(e =>
        '<div class="list-item"><span class="pill removed">- LINK</span> <code>' + esc(e.source) + '</code> → <code>' + esc(e.target) + '</code></div>'
      ).join('');
      const callAdded = diff.calls.added.slice(0, 20).map(c =>
        '<div class="list-item"><span class="pill added">+ CALL</span> <code>' + esc(c.sourceSymbol) + '</code> → <code>' + esc(c.targetSymbol) + '</code> <span class="muted">(' + esc(c.sourceFile.split('/').pop()) + ' → ' + esc(c.targetFile.split('/').pop()) + ')</span></div>'
      ).join('');

      root.innerHTML =
        banner +
        '<div class="kpi-grid">' +
          '<div class="kpi"><div class="label">Components</div><div class="val">+' + diff.components.added.length + ' / ~' + diff.components.modified.length + ' / -' + diff.components.removed.length + '</div><div class="sub">Added / Modified / Removed</div></div>' +
          '<div class="kpi"><div class="label">Methods</div><div class="val">+' + diff.methods.added.length + ' / ~' + diff.methods.altered.length + ' / -' + diff.methods.removed.length + '</div><div class="sub">New / Altered / Removed</div></div>' +
          '<div class="kpi"><div class="label">Interactions</div><div class="val">+' + diff.interactions.added.length + ' / -' + diff.interactions.removed.length + '</div><div class="sub">+' + diff.calls.added.length + ' / -' + diff.calls.removed.length + ' cross-file calls</div></div>' +
          '<div class="kpi"><div class="label">Test Cases in PR</div><div class="val">+' + diff.tests.added.length + ' / ~' + diff.tests.modified.length + '</div><div class="sub">-' + diff.tests.removed.length + ' removed</div></div>' +
        '</div>' +
        '<div class="card"><div class="row-between"><h2>Changed Modules → Test Traceability Matrix</h2><button type="button" class="chip diff-on" id="btn-view-diff-graph">Open PR Diff in Interactive Graph →</button></div>' +
          '<table><thead><tr><th>Changed Module</th><th>Added / Altered Methods (Branches)</th><th>Tests Added / Updated in PR</th><th>Existing Tests</th><th>Status</th></tr></thead><tbody>' +
            (traceRows || '<tr><td colspan="5" class="muted">No production component changes in this diff.</td></tr>') +
          '</tbody></table></div>' +
        '<div class="grid-2">' +
          '<div class="card"><h3>New &amp; Removed Module Interactions</h3>' + (interAdded + interRemoved || '<p class="muted">No module-level import edges added or removed.</p>') + '</div>' +
          '<div class="card"><h3>New Cross-File Method Calls (Graphify AST)</h3>' + (callAdded || '<p class="muted">No new cross-file call edges detected.</p>') + '</div>' +
        '</div>';

      const openBtn = root.querySelector('#btn-view-diff-graph');
      if (openBtn) {
        openBtn.addEventListener('click', () => {
          state.screen = 'all';
          state.prOnly = true;
          state.highlightDiff = true;
          switchTab('explorer');
        });
      }
      for (const a of root.querySelectorAll('[data-jump-mod]')) {
        a.addEventListener('click', (e) => {
          e.preventDefault();
          state.selectedModule = a.dataset.jumpMod;
          state.screen = 'all';
          state.prOnly = false;
          switchTab('explorer');
        });
      }
    }

    renderMetaHeader();
    switchTab(state.activeTab);
  </script>
</body>
</html>`;
}
