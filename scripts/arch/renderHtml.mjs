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
    code { font-family: var(--mono); font-size: 0.86em; background: rgba(148,163,184,0.12); padding: 1px 5px; border-radius: 4px; }

    header.topbar {
      position: sticky; top: 0; z-index: 20;
      background: rgba(11,15,25,0.94);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
      padding: 12px 20px;
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
    }
    .brand h1 { margin: 0; font-size: 1.06rem; font-weight: 700; letter-spacing: -0.01em; }
    .meta-line { font-size: 0.78rem; color: var(--muted); display: flex; gap: 8px; flex-wrap: wrap; align-items: center; margin-top: 2px; }

    .pill {
      display: inline-flex; align-items: center; gap: 4px;
      padding: 2px 8px; border-radius: 999px; font-size: 0.72rem; font-weight: 600;
      border: 1px solid var(--border); background: var(--panel-2); color: var(--text);
      white-space: nowrap;
    }
    .pill.added, .pill.e2e { border-color: rgba(34,197,94,0.5); background: rgba(34,197,94,0.14); color: #86efac; }
    .pill.modified, .pill.changed, .pill.altered, .pill.fault { border-color: rgba(245,158,11,0.5); background: rgba(245,158,11,0.14); color: #fcd34d; }
    .pill.removed, .pill.deleted { border-color: rgba(239,68,68,0.5); background: rgba(239,68,68,0.14); color: #fca5a5; }
    .pill.accent, .pill.core { border-color: rgba(56,189,248,0.5); background: rgba(56,189,248,0.14); color: #7dd3fc; }
    .pill.edge { border-color: rgba(167,139,250,0.55); background: rgba(167,139,250,0.16); color: #ddd6fe; }

    nav.tabs { display: flex; gap: 6px; flex-wrap: wrap; }
    nav.tabs button {
      background: transparent; color: var(--muted); border: 1px solid transparent;
      padding: 7px 14px; border-radius: 8px; font-weight: 600; font-size: 0.85rem; cursor: pointer;
    }
    nav.tabs button:hover { color: var(--text); background: var(--panel); }
    nav.tabs button.active { color: #fff; background: var(--panel-2); border-color: var(--accent); }

    main { max-width: 1540px; margin: 0 auto; padding: 18px 20px 54px; }
    .tab-panel { display: none; }
    .tab-panel.active { display: block; }

    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(165px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .kpi { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 12px 14px; }
    .kpi .label { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    .kpi .val { font-size: 1.4rem; font-weight: 700; margin-top: 4px; }
    .kpi .sub { font-size: 0.75rem; color: var(--muted); margin-top: 2px; }

    .card { background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); padding: 16px; margin-bottom: 16px; }
    .card h2, .card h3 { margin: 0 0 10px; font-size: 1rem; }
    .muted { color: var(--muted); }
    .card p.muted { margin: 0 0 12px; font-size: 0.87rem; }
    .grid-2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); gap: 16px; }

    .toolbar {
      display: flex; flex-wrap: wrap; gap: 10px; align-items: center;
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 10px 14px; margin-bottom: 14px;
    }
    .toolbar-group { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
    .toolbar-label { font-size: 0.73rem; color: var(--muted); text-transform: uppercase; font-weight: 700; margin-right: 4px; }
    .chip {
      background: var(--panel-2); color: var(--muted); border: 1px solid var(--border);
      padding: 5px 11px; border-radius: 999px; font-size: 0.8rem; font-weight: 600; cursor: pointer;
    }
    .chip:hover { color: var(--text); border-color: #475569; }
    .chip.active { background: rgba(56,189,248,0.18); color: #e0f2fe; border-color: var(--accent); }
    .chip.diff-on { background: rgba(245,158,11,0.18); color: #fef3c7; border-color: var(--amber); }
    .search-input {
      background: var(--bg); color: var(--text); border: 1px solid var(--border);
      border-radius: 8px; padding: 6px 10px; font-size: 0.84rem; min-width: 190px;
    }

    /* Zoom bar */
    .zoom-bar {
      display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px;
      background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius);
      padding: 10px 14px; margin-bottom: 14px;
    }
    .zoom-steps { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
    .zoom-btn {
      display: inline-flex; align-items: center; gap: 8px;
      background: var(--panel-2); color: var(--muted); border: 1px solid var(--border);
      padding: 8px 14px; border-radius: 8px; font-size: 0.86rem; font-weight: 700; cursor: pointer;
    }
    .zoom-btn:hover { color: var(--text); border-color: #475569; }
    .zoom-btn.active { background: rgba(56,189,248,0.16); color: #fff; border-color: var(--accent); }

    /* Split panes */
    .review-split { display: grid; grid-template-columns: 285px minmax(0, 1fr); gap: 16px; align-items: start; }
    .contract-split { display: grid; grid-template-columns: 320px minmax(0, 1fr); gap: 16px; align-items: start; }
    .explorer-split { display: grid; grid-template-columns: minmax(0, 1fr) 390px; gap: 14px; align-items: start; }
    .flows-split { display: grid; grid-template-columns: 310px minmax(0, 1fr); gap: 16px; align-items: start; }
    @media (max-width: 1080px) {
      .review-split, .contract-split, .explorer-split, .flows-split { grid-template-columns: 1fr; }
    }

    /* Flow & component selector cards */
    .select-card {
      width: 100%; text-align: left; background: var(--panel); color: var(--text);
      border: 1px solid var(--border); border-radius: var(--radius); padding: 12px 14px;
      margin-bottom: 10px; cursor: pointer; display: block;
    }
    .select-card:hover { border-color: #475569; }
    .select-card.active { border-color: var(--accent); background: var(--panel-2); box-shadow: 0 0 0 1px rgba(56,189,248,0.3); }

    .ba-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 8px; }
    @media (max-width: 680px) { .ba-grid { grid-template-columns: 1fr; } }
    .ba-box {
      padding: 8px 10px; border-radius: 7px; font-size: 0.81rem; border: 1px solid var(--border); background: var(--bg);
    }
    .ba-box.before { border-left: 3px solid var(--amber); }
    .ba-box.after { border-left: 3px solid var(--green); }
    .ba-box .ba-lbl { font-size: 0.69rem; font-weight: 800; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); display: block; margin-bottom: 3px; }

    .purpose-box {
      padding: 10px 12px; border-radius: 8px; background: rgba(56,189,248,0.08);
      border: 1px solid rgba(56,189,248,0.28); font-size: 0.88rem; margin: 10px 0 14px;
    }

    .contract-item {
      border: 1px solid var(--border); border-radius: 9px; background: var(--panel-2);
      padding: 12px 14px; margin-bottom: 10px;
    }
    .contract-item.added { border-left: 3px solid var(--green); }
    .contract-item.altered { border-left: 3px solid var(--amber); }
    .contract-item.removed { border-left: 3px solid var(--red); }

    .test-buckets { display: grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap: 8px; margin-top: 10px; }
    .test-bucket {
      background: var(--bg); border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; font-size: 0.79rem;
    }
    .test-bucket h5 { margin: 0 0 6px; font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; display: flex; justify-content: space-between; align-items: center; }
    .test-bucket ul { margin: 0; padding-left: 16px; color: var(--text); }
    .test-bucket li { margin-bottom: 4px; }

    .canvas-wrap {
      background: #0d1322; border: 1px solid var(--border); border-radius: var(--radius);
      overflow: auto; position: relative; min-height: 460px; max-height: 76vh;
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
    .inspector-section h4 { margin: 0 0 8px; font-size: 0.78rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .list-item {
      padding: 7px 9px; border-radius: 6px; background: var(--panel-2);
      margin-bottom: 6px; font-size: 0.82rem; border: 1px solid transparent;
    }
    .list-item.clickable { cursor: pointer; }
    .list-item.clickable:hover { border-color: var(--accent); }
    .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; }

    .mermaid-box {
      background: #0d1322; border: 1px solid var(--border); border-radius: var(--radius);
      padding: 14px; overflow-x: auto; min-height: 160px;
    }
    .mermaid-box svg { max-width: 100%; height: auto; }
    pre.mermaid-fallback { margin: 0; font-family: var(--mono); font-size: 0.8rem; color: var(--muted); white-space: pre-wrap; }

    table { width: 100%; border-collapse: collapse; font-size: 0.83rem; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); vertical-align: top; }
    th { font-size: 0.72rem; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); background: var(--panel-2); }
    details summary { cursor: pointer; color: var(--accent); font-size: 0.8rem; font-weight: 600; }
    ul.compact { margin: 6px 0 0; padding-left: 18px; font-size: 0.8rem; color: var(--muted); }
    ul.compact li { margin-bottom: 3px; }
    .banner {
      padding: 11px 14px; border-radius: var(--radius); margin-bottom: 14px;
      border: 1px solid var(--border); background: var(--panel-2); font-size: 0.86rem;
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
      <h1>Drummer Tracker · Architecture &amp; PR Review Explorer</h1>
      <div class="meta-line" id="meta-line"></div>
    </div>
    <nav class="tabs" id="main-tabs" role="tablist">
      <button type="button" data-tab="pr" id="tab-btn-pr">PR Zoom Review</button>
      <button type="button" data-tab="explorer">Component Explorer (L3)</button>
      <button type="button" data-tab="flows">All User Flows</button>
      <button type="button" data-tab="overview">Overview (C4 L1-L2)</button>
    </nav>
  </header>

  <main>
    <section id="tab-pr" class="tab-panel"></section>
    <section id="tab-explorer" class="tab-panel"></section>
    <section id="tab-flows" class="tab-panel"></section>
    <section id="tab-overview" class="tab-panel"></section>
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
      if (!el) return;
      const api = await loadMermaid();
      if (!api) {
        el.innerHTML = '<pre class="mermaid-fallback">' + esc(code) + '</pre>';
        return;
      }
      try {
        const id = 'mmd-' + (++mermaidCounter);
        const { svg } = await api.render(id, code);
        el.innerHTML = svg;
      } catch {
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

    const affectedFlows = (diff?.flowDiffs || [])
      .filter(f => f.status !== 'unchanged')
      .sort((a, b) => Number(Boolean(a.indirectShellOnly)) - Number(Boolean(b.indirectShellOnly)));
    const firstFlowId = affectedFlows[0]?.id || diff?.flowDiffs?.[0]?.id || '';
    const firstContractId = diff?.contractDiffs?.[0]?.id || 'src/App.tsx';

    const state = {
      activeTab: diff && (DATA.meta?.prNumber || diff.hasChanges) ? 'pr' : 'explorer',
      prLevel: 'level1', // 'level1' | 'level2'
      selectedPrFlow: firstFlowId,
      activeHopStep: null,
      showUnchangedFlows: false,
      selectedContract: firstContractId,
      contractFlowFilter: 'all',
      showUnchangedParts: false,
      screen: 'all',
      hiddenLayers: new Set(),
      prOnly: false,
      highlightDiff: Boolean(diff && diff.hasChanges),
      search: '',
      selectedModule: firstContractId,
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
        prBtn.textContent = 'PR Zoom Review (' + affectedFlows.length + ' flows · ' + (diff.contractDiffs?.length || 0) + ' modules)';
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
      if (tabId === 'pr') renderPrTab();
      if (tabId === 'explorer') renderExplorer();
      if (tabId === 'flows') renderFlows();
      if (tabId === 'overview') renderOverview();
    }

    for (const btn of document.querySelectorAll('#main-tabs button')) {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    }

    // ---------- SHARED LAYERED SVG RENDERER (SUPPORTS BOTH EXPLORER AND LEVEL 1 FLOW HOPS) ----------
    function renderLayeredSvg({ comps, edges, removedEdges = [], selectedMod = null, flowHighlight = null, activeHopStep = null, zoom = 1, highlightDiff = true }) {
      if (comps.length === 0) {
        return '<p class="muted" style="padding:20px;">No modules match the active filters.</p>';
      }

      const byLayer = new Map();
      for (const l of DATA.layerOrder) byLayer.set(l, []);
      for (const c of comps) {
        if (!byLayer.has(c.layer)) byLayer.set(c.layer, []);
        byLayer.get(c.layer).push(c);
      }

      const isFlowMode = Boolean(flowHighlight);
      const nodeW = isFlowMode ? 222 : 192;
      const nodeH = isFlowMode ? 58 : 54;
      const gapX = isFlowMode ? 70 : 22;
      const gapY = isFlowMode ? 44 : 18;
      const laneGap = isFlowMode ? 58 : 24;
      const lanePad = isFlowMode ? 24 : 16;
      const maxCols = isFlowMode ? 3 : 4;
      const laneW = lanePad * 2 + maxCols * nodeW + (maxCols - 1) * gapX;
      const pos = new Map();
      const lanes = [];
      let curY = 18;

      for (const l of DATA.layerOrder) {
        const list = byLayer.get(l) || [];
        if (list.length === 0) continue;
        const rows = Math.ceil(list.length / maxCols);
        const laneH = 38 + rows * nodeH + (rows - 1) * gapY + lanePad;
        lanes.push({ layer: l, y: curY, h: laneH, count: list.length });
        list.forEach((c, idx) => {
          const row = Math.floor(idx / maxCols);
          const col = idx % maxCols;
          const rowCount = Math.min(maxCols, list.length - row * maxCols);
          const rowW = rowCount * nodeW + (rowCount - 1) * gapX;
          const startX = (laneW - rowW) / 2;
          const x = startX + col * (nodeW + gapX);
          const y = curY + 34 + row * (nodeH + gapY);
          pos.set(c.id, { x, y, cx: x + nodeW / 2, cy: y + nodeH / 2, w: nodeW, h: nodeH });
        });
        curY += laneH + laneGap;
      }

      const totalW = laneW + 32;
      const totalH = curY + 14;

      const hopByKey = new Map();
      if (flowHighlight) {
        for (const h of flowHighlight.hops || []) {
          hopByKey.set(h.source + '=>' + h.target, h);
        }
      }

      const activeHopObj = activeHopStep && flowHighlight
        ? (flowHighlight.hops || []).find(h => h.step === activeHopStep)
        : null;

      const connectedOut = new Set();
      const connectedIn = new Set();
      for (const e of edges) {
        if (selectedMod && e.source === selectedMod) connectedOut.add(e.target);
        if (selectedMod && e.target === selectedMod) connectedIn.add(e.source);
      }
      const hasSel = Boolean(selectedMod && pos.has(selectedMod));

      let svg = '<svg class="arch-svg" width="' + Math.round(totalW * zoom) + '" height="' + Math.round(totalH * zoom) + '" viewBox="0 0 ' + totalW + ' ' + totalH + '">';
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
          '<rect x="16" y="' + lane.y + '" width="' + laneW + '" height="' + lane.h + '" rx="10" fill="rgba(17,24,39,0.72)" stroke="' + meta.color + '" stroke-opacity="0.35" />' +
          '<text x="30" y="' + (lane.y + 21) + '" fill="' + meta.color + '" font-size="11" font-weight="700" letter-spacing="0.06em">' + esc(meta.label.toUpperCase()) + ' (' + lane.count + ')</text>' +
        '</g>';
      }

      // Compute distributed anchor offsets per node side so outgoing/incoming arrows fan out cleanly
      const outEdgesBySrc = new Map();
      const inEdgesByDst = new Map();
      for (const e of edges) {
        if (!pos.has(e.source) || !pos.has(e.target)) continue;
        if (!outEdgesBySrc.has(e.source)) outEdgesBySrc.set(e.source, []);
        outEdgesBySrc.get(e.source).push(e);
        if (!inEdgesByDst.has(e.target)) inEdgesByDst.set(e.target, []);
        inEdgesByDst.get(e.target).push(e);
      }

      function cubicPoint(p0, p1, p2, p3, t) {
        const u = 1 - t;
        return {
          x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
          y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
        };
      }

      function edgeGeometry(e, idx) {
        const a = pos.get(e.source);
        const b = pos.get(e.target);
        const sameRow = Math.abs(a.cy - b.cy) < 10;
        if (sameRow) {
          const leftToRight = a.cx < b.cx;
          const sx = leftToRight ? a.x + a.w : a.x;
          const ex = leftToRight ? b.x : b.x + b.w;
          const midX = (sx + ex) / 2;
          const arcLift = 22 + (idx % 3) * 14;
          const arcY = (leftToRight ? a.y - arcLift : a.y + a.h + arcLift);
          return {
            d: 'M ' + sx + ' ' + a.cy + ' Q ' + midX + ' ' + arcY + ' ' + ex + ' ' + b.cy,
            lx: midX,
            ly: (a.cy + arcY) / 2,
          };
        }

        const outList = outEdgesBySrc.get(e.source) || [e];
        const inList = inEdgesByDst.get(e.target) || [e];
        const outIdx = outList.indexOf(e);
        const inIdx = inList.indexOf(e);
        const spread = isFlowMode ? 26 : 14;
        const sx = a.cx + (outIdx - (outList.length - 1) / 2) * spread;
        const ex = b.cx + (inIdx - (inList.length - 1) / 2) * spread;

        const goingDown = a.cy < b.cy;
        const sy = goingDown ? a.y + a.h : a.y;
        const ey = goingDown ? b.y : b.y + b.h;
        const dy = Math.max(36, Math.abs(ey - sy) * 0.48) * (goingDown ? 1 : -1);
        const bow = isFlowMode ? ((idx % 2 === 0 ? -1 : 1) * Math.min(28, Math.floor(idx / 2) * 10)) : 0;

        const p0 = { x: sx, y: sy };
        const p1 = { x: sx + bow, y: sy + dy };
        const p2 = { x: ex + bow, y: ey - dy };
        const p3 = { x: ex, y: ey };
        // Stagger badge placement along curve so neighboring hop labels never stack
        const t = [0.34, 0.52, 0.68][idx % 3];
        const pt = cubicPoint(p0, p1, p2, p3, t);

        return {
          d: 'M ' + p0.x + ' ' + p0.y + ' C ' + p1.x + ' ' + p1.y + ', ' + p2.x + ' ' + p2.y + ', ' + p3.x + ' ' + p3.y,
          lx: pt.x,
          ly: pt.y,
        };
      }

      const hopBadges = [];
      edges.forEach((e, idx) => {
        if (!pos.has(e.source) || !pos.has(e.target)) return;
        const key = e.source + '=>' + e.target;
        const hop = hopByKey.get(key);
        const isAdded = highlightDiff && addedEdgeSet.has(key);
        const isOut = hasSel && e.source === selectedMod;
        const isIn = hasSel && e.target === selectedMod;

        let stroke = '#475569';
        let marker = 'url(#arr-dim)';
        let opacity = hasSel ? 0.14 : 0.42;
        let width = 1.25;

        if (isFlowMode) {
          if (hop) {
            const isActiveHop = !activeHopStep || activeHopStep === hop.step;
            stroke = hop.isNew ? '#22c55e' : '#38bdf8';
            marker = hop.isNew ? 'url(#arr-add)' : 'url(#arr-out)';
            opacity = isActiveHop ? 0.96 : 0.16;
            width = activeHopStep === hop.step ? 3.2 : 2.2;
            const geom = edgeGeometry(e, hop.step - 1);
            const labelCore = hop.shortLabel || ((hop.symbols || []).slice(0, 2).join(', ') + ((hop.symbols || []).length > 2 ? '…' : ''));
            const labelText = '#' + hop.step + (labelCore ? ' · ' + labelCore : '');
            hopBadges.push({
              step: hop.step,
              x: geom.lx,
              y: geom.ly,
              color: stroke,
              text: labelText.length > 30 ? labelText.slice(0, 28) + '…' : labelText,
              fullTooltip: '#' + hop.step + ' ' + hop.source.split('/').pop() + ' → ' + hop.target.split('/').pop() + ': ' + (hop.description || (hop.symbols || []).join(', ')),
              opacity: isActiveHop ? 1 : 0.25,
            });
            svg += '<path class="svg-edge" data-hop-step="' + hop.step + '" d="' + geom.d + '" fill="none" stroke="' + stroke + '" stroke-width="' + width + '" stroke-opacity="' + opacity + '" marker-end="' + marker + '"><title>' + esc(hopBadges[hopBadges.length - 1].fullTooltip) + '</title></path>';
            return;
          }
          return;
        }

        if (isAdded) { stroke = '#22c55e'; marker = 'url(#arr-add)'; opacity = 0.92; width = 2.2; }
        else if (isOut) { stroke = '#38bdf8'; marker = 'url(#arr-out)'; opacity = 0.95; width = 2.2; }
        else if (isIn) { stroke = '#a78bfa'; marker = 'url(#arr-in)'; opacity = 0.95; width = 2.2; }

        const geom = edgeGeometry(e, idx);
        svg += '<path class="svg-edge" d="' + geom.d + '" fill="none" stroke="' + stroke + '" stroke-width="' + width + '" stroke-opacity="' + opacity + '" marker-end="' + marker + '" />';
      });

      for (const e of removedEdges) {
        if (!pos.has(e.source) || !pos.has(e.target)) continue;
        const geom = edgeGeometry(e, 0);
        svg += '<path class="svg-edge" d="' + geom.d + '" fill="none" stroke="#ef4444" stroke-dasharray="5 4" stroke-width="2" stroke-opacity="0.85" marker-end="url(#arr-rem)" />';
      }

      for (const c of comps) {
        const p = pos.get(c.id);
        const meta = DATA.layerMeta[c.layer];
        const diffStatus = highlightDiff ? compStatusMap.get(c.id) : null;
        const isSel = c.id === selectedMod;
        const isNeighbor = connectedOut.has(c.id) || connectedIn.has(c.id);

        let opacity = 1;
        if (activeHopObj) {
          opacity = (c.id === activeHopObj.source || c.id === activeHopObj.target) ? 1 : 0.3;
        } else if (!isFlowMode && hasSel && !isSel && !isNeighbor && !diffStatus) {
          opacity = 0.34;
        }

        let stroke = meta.color;
        let strokeW = 1.3;
        let fill = '#151e31';
        if (diffStatus === 'added') { stroke = '#22c55e'; strokeW = 2.2; fill = '#0f2720'; }
        else if (diffStatus === 'modified') { stroke = '#f59e0b'; strokeW = 2.2; fill = '#271e0f'; }
        else if (isFlowMode) { stroke = '#38bdf8'; strokeW = 1.8; fill = '#13253e'; }
        if (isSel) { stroke = '#38bdf8'; strokeW = 2.8; fill = '#162844'; }

        const testCount = (DATA.model.testLinksByModule[c.id] || []).length;
        const badgeText = diffStatus === 'added' ? '+NEW' : diffStatus === 'modified' ? '~MOD' : '';
        const badgeColor = diffStatus === 'added' ? '#22c55e' : '#f59e0b';

        svg += '<g class="svg-node" data-mod="' + esc(c.id) + '" opacity="' + opacity + '">' +
          '<rect x="' + p.x + '" y="' + p.y + '" width="' + p.w + '" height="' + p.h + '" rx="8" fill="' + fill + '" stroke="' + stroke + '" stroke-width="' + strokeW + '" />' +
          '<text x="' + (p.x + 11) + '" y="' + (p.y + 22) + '" fill="#f8fafc" font-size="12" font-weight="700">' + esc(c.name.length > 23 ? c.name.slice(0, 21) + '…' : c.name) + '</text>' +
          '<text x="' + (p.x + 11) + '" y="' + (p.y + 41) + '" fill="#94a3b8" font-size="10.5">' + c.methods.length + ' fn · ' + c.totalBranches + ' br · ' + testCount + ' suites</text>' +
          (badgeText ? '<rect x="' + (p.x + p.w - 46) + '" y="' + (p.y + 6) + '" width="40" height="16" rx="4" fill="' + badgeColor + '" /><text x="' + (p.x + p.w - 26) + '" y="' + (p.y + 17.5) + '" text-anchor="middle" fill="#0b0f19" font-size="9.5" font-weight="800">' + badgeText + '</text>' : '') +
        '</g>';
      }

      // Draw labeled hop pills on top so text is always crisp and clickable
      for (const b of hopBadges) {
        const pillW = Math.max(38, b.text.length * 6.3 + 16);
        const pillH = 20;
        const px = b.x - pillW / 2;
        const py = b.y - pillH / 2;
        svg += '<g class="svg-hop-pill" data-hop-step="' + b.step + '" opacity="' + b.opacity + '" style="cursor:pointer;">' +
          '<title>' + esc(b.fullTooltip) + '</title>' +
          '<rect x="' + px + '" y="' + py + '" width="' + pillW + '" height="' + pillH + '" rx="10" fill="#0b0f19" stroke="' + b.color + '" stroke-width="1.6" />' +
          '<text x="' + b.x + '" y="' + (b.y + 3.8) + '" text-anchor="middle" fill="' + b.color + '" font-size="10" font-weight="700">' + esc(b.text) + '</text>' +
        '</g>';
      }

      svg += '</svg>';
      return svg;
    }

    // ---------- TAB 1: 2-LEVEL ZOOM-IN PR REVIEW ----------
    function renderPrTab() {
      const root = document.getElementById('tab-pr');
      if (!diff) {
        root.innerHTML = '<div class="card"><h2>No Base Comparison Provided</h2><p class="muted">Run <code>npm run arch:pr</code> (or open a Pull Request) to generate the 2-level zoom-in PR review (Level 1: Affected Flows &amp; Hops → Level 2: Component Contracts &amp; Categorized Tests).</p></div>';
        return;
      }

      const flowDiffs = diff.flowDiffs || [];
      const contractDiffs = diff.contractDiffs || [];
      const directFlows = flowDiffs.filter(f => f.status !== 'unchanged' && f.impact !== 'regression-watch');
      const regressionFlows = flowDiffs.filter(f => f.impact === 'regression-watch');
      const addedFlows = directFlows.filter(f => f.status === 'added').length;
      const changedFlows = directFlows.filter(f => f.status === 'changed').length;
      const deletedFlows = directFlows.filter(f => f.status === 'deleted').length;

      const coverageBanner = diff.uncoveredModules.length > 0
        ? '<div class="banner warn"><strong>Coverage Attention:</strong> ' + diff.uncoveredModules.length + ' changed production module(s) have no linked tests: ' + diff.uncoveredModules.map(m => '<code>' + esc(m) + '</code>').join(', ') + '</div>'
        : diff.hasChanges
          ? '<div class="banner ok"><strong>All changed production modules are linked to automated tests.</strong> Start at <strong>Level 1</strong> to review affected user flows &amp; E2E validation, then zoom into <strong>Level 2</strong> for each View/Service contract.</div>'
          : '<div class="banner">No structural changes detected between <code>' + esc(DATA.meta?.baseRef || 'base') + '</code> and <code>' + esc(DATA.meta?.headRef || 'head') + '</code>.</div>';

      const briefNotice = !diff.briefPresent && diff.hasChanges
        ? '<div class="banner" style="margin-top:-6px;font-size:0.81rem;"><strong>Tip:</strong> No <code>&lt;!-- arch-brief --&gt;</code> narrative block was found in the PR description, so Before/After boxes below show deterministic AST &amp; Graphify summaries. Add a brief via the <code>arch-docs</code> skill for richer plain-English context.</div>'
        : '';

      const zoomBar =
        '<div class="zoom-bar">' +
          '<div class="zoom-steps">' +
            '<button type="button" class="zoom-btn ' + (state.prLevel === 'level1' ? 'active' : '') + '" data-pr-level="level1">Level 1 · Directly Changed Flows (' + directFlows.length + ')' + (regressionFlows.length ? ' · ' + regressionFlows.length + ' Regression Watch' : '') + '</button>' +
            '<span class="muted">→</span>' +
            '<button type="button" class="zoom-btn ' + (state.prLevel === 'level2' ? 'active' : '') + '" data-pr-level="level2">Level 2 · View &amp; Service Contracts (' + contractDiffs.length + ')</button>' +
          '</div>' +
          '<div class="meta-line">' +
            '<span class="pill added">Flows +' + addedFlows + '</span>' +
            '<span class="pill modified">Flows ~' + changedFlows + '</span>' +
            (deletedFlows ? '<span class="pill deleted">Flows -' + deletedFlows + '</span>' : '') +
            '<span class="pill accent">Modules +' + diff.components.added.length + '/~' + diff.components.modified.length + '/-' + diff.components.removed.length + '</span>' +
            '<span class="pill e2e">Tests +' + diff.tests.added.length + '/~' + diff.tests.modified.length + '</span>' +
          '</div>' +
        '</div>';

      root.innerHTML = coverageBanner + briefNotice + zoomBar + '<div id="pr-level-host"></div>';

      for (const btn of root.querySelectorAll('[data-pr-level]')) {
        btn.addEventListener('click', () => {
          state.prLevel = btn.dataset.prLevel;
          renderPrTab();
        });
      }

      if (state.prLevel === 'level1') renderPrLevel1(document.getElementById('pr-level-host'));
      else renderPrLevel2(document.getElementById('pr-level-host'));
    }

    function renderPrLevel1(host) {
      const allFlows = [...(diff.flowDiffs || [])].sort(
        (a, b) => Number(Boolean(a.indirectShellOnly)) - Number(Boolean(b.indirectShellOnly)),
      );
      const visibleFlows = state.showUnchangedFlows ? allFlows : allFlows.filter(f => f.status !== 'unchanged');
      const selected = visibleFlows.find(f => f.id === state.selectedPrFlow) || visibleFlows[0] || allFlows[0] || null;
      if (selected) state.selectedPrFlow = selected.id;

      const renderFlowCard = (f) => {
        const isSel = selected && f.id === selected.id;
        const rules = f.rules || [];
        const verifiedRules = rules.filter(r => r.status === 'verified').length;
        const isReg = f.impact === 'regression-watch' || f.indirectShellOnly;
        const statusText = isReg ? 'REGRESSION WATCH' : f.status.toUpperCase();
        const statusCls = isReg ? 'core' : f.status;
        return '<button type="button" class="select-card ' + (isSel ? 'active' : '') + '" data-pick-flow="' + esc(f.id) + '" style="padding:10px 12px;margin-bottom:8px;">' +
          '<strong style="font-size:0.86rem;display:block;">' + esc(f.id) + ' · ' + esc(f.title) + '</strong>' +
          '<div class="meta-line" style="margin-top:6px;">' +
            '<span class="pill ' + esc(statusCls) + '">' + esc(statusText) + '</span>' +
            (rules.length ? '<span class="pill ' + (verifiedRules === rules.length ? 'added' : 'fault') + '">' + verifiedRules + '/' + rules.length + ' rules</span>' : '') +
          '</div>' +
        '</button>';
      };

      const directVisible = visibleFlows.filter(f => f.status !== 'unchanged' && f.impact !== 'regression-watch');
      const regVisible = visibleFlows.filter(f => f.impact === 'regression-watch');
      const unchangedVisible = visibleFlows.filter(f => f.status === 'unchanged');

      const cardsSections = [];
      if (directVisible.length > 0) {
        cardsSections.push(directVisible.map(renderFlowCard).join(''));
      }
      if (regVisible.length > 0) {
        cardsSections.push(
          '<div class="toolbar-label" style="margin:12px 0 6px;">Regression Watch · Shared Plumbing (' + regVisible.length + ')</div>' +
          regVisible.map(renderFlowCard).join(''),
        );
      }
      if (unchangedVisible.length > 0) {
        cardsSections.push(
          '<div class="toolbar-label" style="margin:12px 0 6px;">Unchanged Flows (' + unchangedVisible.length + ')</div>' +
          unchangedVisible.map(renderFlowCard).join(''),
        );
      }

      const cardsHtml = cardsSections.join('') || '<div class="card"><p class="muted">No user-triggered flows in <code>docs/architecture/flows.json</code> were affected by this PR.</p></div>';

      let rightHtml = '<div class="card"><p class="muted">Select a flow on the left to inspect its Before/After summary, runtime hops, and E2E validation.</p></div>';
      if (selected) {
        const flowModSet = new Set(selected.modules);
        // Hide all unrelated modules completely — render ONLY components and runtime hops belonging to this flow
        const flowComps = DATA.model.components.filter(c => flowModSet.has(c.id));
        const flowEdges = DATA.model.edges.filter(e => flowModSet.has(e.source) && flowModSet.has(e.target) && !e.typeOnly);
        const svgHtml = renderLayeredSvg({
          comps: flowComps,
          edges: flowEdges,
          flowHighlight: selected,
          activeHopStep: state.activeHopStep,
          zoom: 0.96,
          highlightDiff: true,
        });

        const e2eHtml = selected.e2eTests.length
          ? selected.e2eTests.map(t =>
              '<div class="list-item"><div class="row-between"><code>' + esc(t.testFile) + '</code>' +
              (t.isPrTest ? '<span class="pill added">PR TEST</span>' : '<span class="pill e2e">E2E</span>') +
              '</div><div style="margin-top:3px;">' + esc(t.title) + ' <span class="muted">(L' + t.line + ')</span></div></div>'
            ).join('')
          : '<div class="banner warn" style="margin:0;padding:8px 10px;font-size:0.8rem;">No Playwright E2E spec currently linked to this flow.</div>';

        const uiHtml = selected.behavioralTests.length
          ? '<details style="margin-top:8px;"><summary>' + selected.behavioralTests.length + ' Behavioral UI test(s) covering this flow</summary><ul class="compact">' +
              selected.behavioralTests.slice(0, 14).map(t =>
                '<li><code>' + esc(t.testFile.split('/').pop()) + '</code>: ' + esc(t.title) + (t.isPrTest ? ' <strong>(PR)</strong>' : '') + '</li>'
              ).join('') +
            '</ul></details>'
          : '';

        const hopsHtml = selected.hops.length
          ? selected.hops.map(h =>
              '<div class="list-item clickable ' + (state.activeHopStep === h.step ? 'is-active' : '') + '" data-pick-hop="' + h.step + '" style="' + (state.activeHopStep === h.step ? 'border-color:var(--accent);background:#162844;' : '') + '">' +
                '<div class="row-between"><span><strong>#' + h.step + '</strong> <code>' + esc(h.source.split('/').pop()) + '</code> → <code>' + esc(h.target.split('/').pop()) + '</code></span>' +
                (h.isNew ? '<span class="pill added">NEW HOP</span>' : '') + '</div>' +
                '<div class="meta-line" style="margin-top:3px;color:var(--text);">' + esc(h.description || h.shortLabel || '') + '</div>' +
              '</div>'
            ).join('')
          : '<p class="muted" style="font-size:0.82rem;">No runtime edges found between modules in this flow.</p>';

        const changedInFlow = (diff.contractDiffs || []).filter(c => flowModSet.has(c.id));
        const zoomChips = changedInFlow.map(c =>
          '<button type="button" class="chip diff-on" data-zoom-contract="' + esc(c.id) + '">Zoom into ' + esc(c.name) + ' (' + c.status + ') →</button>'
        ).join('');

        const isRegSelected = selected.impact === 'regression-watch' || selected.indirectShellOnly;
        const detailStatusText = isRegSelected ? 'REGRESSION WATCH · SHARED PLUMBING' : selected.status.toUpperCase();
        const detailStatusCls = isRegSelected ? 'core' : selected.status;

        const qaRulesHtml = (selected.rules || []).length
          ? '<div class="card" style="margin-top:12px;"><h3>QA Checklist · Business Rules &amp; Guards</h3>' +
              (selected.rules || []).map(r => {
                const changePill = r.change === 'added'
                  ? '<span class="pill added">NEW</span>'
                  : r.change === 'updated'
                    ? '<span class="pill changed">UPDATED</span>'
                    : '';
                const verPill = '<span class="pill ' + (r.status === 'verified' ? 'added' : r.status === 'partial' ? 'changed' : 'fault') + '">' + esc(r.status.toUpperCase()) + '</span>';
                return '<div class="list-item">' +
                  '<div class="row-between"><strong>' + esc(r.id) + '</strong><div class="meta-line">' + changePill + verPill + '</div></div>' +
                  '<div style="margin-top:4px;font-size:0.85rem;">' + esc(r.rule) + '</div>' +
                  (r.guard ? '<div class="muted" style="margin-top:3px;font-size:0.8rem;"><strong>Guard:</strong> ' + esc(r.guard) + '</div>' : '') +
                '</div>';
              }).join('') +
            '</div>'
          : '';

        rightHtml =
          '<div class="card">' +
            '<div class="row-between"><h2>' + esc(selected.id) + ' · ' + esc(selected.title) + ' <span class="pill ' + esc(detailStatusCls) + '">' + esc(detailStatusText) + '</span></h2>' +
              '<div class="toolbar-group">' +
                (state.activeHopStep ? '<button type="button" class="chip" id="btn-clear-hop">Show all hops</button>' : '') +
                '<button type="button" class="chip active" id="btn-zoom-flow-contracts">Zoom into Level 2 Contracts →</button>' +
              '</div>' +
            '</div>' +
            '<p class="muted" style="margin:4px 0 10px;"><strong>Expected:</strong> ' + esc(selected.expected) + '</p>' +
            '<div class="ba-grid" style="margin:0 0 14px;">' +
              '<div class="ba-box before"><span class="ba-lbl">Before</span>' + esc(selected.before) + '</div>' +
              '<div class="ba-box after"><span class="ba-lbl">After</span>' + esc(selected.after) + '</div>' +
            '</div>' +
            '<div class="canvas-wrap" style="max-height:58vh;">' +
              '<div class="canvas-legend"><div class="legend-items">' +
                '<span><span class="dot" style="background:#38bdf8"></span>Flow component / runtime hop</span>' +
                '<span><span class="dot" style="background:#22c55e"></span>Added in PR / new hop</span>' +
                '<span><span class="dot" style="background:#f59e0b"></span>Modified in PR</span>' +
              '</div><span>' + flowComps.length + ' components · ' + selected.hops.length + ' runtime hops (type-only imports hidden)</span></div>' +
              '<div id="l1-flow-svg" style="padding:12px;">' + svgHtml + '</div>' +
            '</div>' +
            (zoomChips ? '<div style="margin-top:12px;"><span class="toolbar-label">Changed Components in This Flow:</span><div class="toolbar-group" style="margin-top:6px;">' + zoomChips + '</div></div>' : '') +
          '</div>' +
          '<div class="grid-2">' +
            '<div class="card"><h3>End-to-End Validation</h3>' + e2eHtml + uiHtml + '</div>' +
            '<div class="card"><h3>Ordered Runtime Hops (' + selected.hops.length + ')</h3><p class="muted" style="font-size:0.78rem;margin-bottom:8px;">Each hop explains the runtime interaction in execution order. Click a hop to isolate it in the diagram.</p>' + hopsHtml + '</div>' +
          '</div>' +
          qaRulesHtml;
      }

      host.innerHTML =
        '<div class="review-split">' +
          '<div>' +
            '<div class="row-between" style="margin-bottom:8px;">' +
              '<span class="toolbar-label">Affected User-Triggered Flows (' + visibleFlows.length + ')</span>' +
              '<label style="font-size:0.78rem;color:var(--muted);cursor:pointer;"><input type="checkbox" id="chk-unchanged-flows" ' + (state.showUnchangedFlows ? 'checked' : '') + ' /> Show unchanged (' + (allFlows.length - affectedFlows.length) + ')</label>' +
            '</div>' +
            cardsHtml +
          '</div>' +
          '<div>' + rightHtml + '</div>' +
        '</div>';

      host.querySelector('#chk-unchanged-flows')?.addEventListener('change', (e) => {
        state.showUnchangedFlows = e.target.checked;
        renderPrLevel1(host);
      });
      for (const btn of host.querySelectorAll('[data-pick-flow]')) {
        btn.addEventListener('click', () => {
          state.selectedPrFlow = btn.dataset.pickFlow;
          state.activeHopStep = null;
          renderPrLevel1(host);
        });
      }
      host.querySelector('#btn-clear-hop')?.addEventListener('click', () => {
        state.activeHopStep = null;
        renderPrLevel1(host);
      });
      for (const el of host.querySelectorAll('[data-pick-hop], .svg-hop-pill')) {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const step = Number(el.dataset.pickHop || el.dataset.hopStep);
          state.activeHopStep = state.activeHopStep === step ? null : step;
          renderPrLevel1(host);
        });
      }
      host.querySelector('#btn-zoom-flow-contracts')?.addEventListener('click', () => {
        state.contractFlowFilter = selected.id;
        const firstInFlow = (diff.contractDiffs || []).find(c => selected.modules.includes(c.id));
        if (firstInFlow) state.selectedContract = firstInFlow.id;
        state.prLevel = 'level2';
        renderPrTab();
      });
      for (const btn of host.querySelectorAll('[data-zoom-contract]')) {
        btn.addEventListener('click', () => {
          state.contractFlowFilter = 'all';
          state.selectedContract = btn.dataset.zoomContract;
          state.prLevel = 'level2';
          renderPrTab();
        });
      }
      for (const node of host.querySelectorAll('#l1-flow-svg .svg-node')) {
        node.addEventListener('click', () => {
          const modId = node.dataset.mod;
          if ((diff.contractDiffs || []).some(c => c.id === modId)) {
            state.selectedContract = modId;
            state.contractFlowFilter = 'all';
            state.prLevel = 'level2';
            renderPrTab();
          } else {
            state.selectedModule = modId;
            switchTab('explorer');
          }
        });
      }
    }

    function renderTestBucketsHtml(buckets) {
      const defs = [
        { key: 'core', label: 'Core Behavior', cls: 'core' },
        { key: 'edge', label: 'Edge Cases', cls: 'edge' },
        { key: 'fault', label: 'Fault & Validation', cls: 'fault' },
        { key: 'e2e', label: 'End-to-End', cls: 'e2e' },
      ];
      const active = defs.filter(d => (buckets[d.key] || []).length > 0);
      if (active.length === 0) {
        return '<div class="meta-line" style="margin-top:8px;"><span class="pill removed">No directly matched tests for this interface</span></div>';
      }
      return '<div class="test-buckets">' + active.map(d => {
        const list = buckets[d.key];
        const items = list.slice(0, 6).map(t =>
          '<li>' + (t.isPrTest ? '<span class="pill added" style="margin-right:4px;">PR</span>' : '') +
          esc(t.title) + ' <span class="muted">(' + esc(t.testFile.split('/').pop()) + ':L' + t.line + ')</span></li>'
        ).join('');
        const extra = list.length > 6 ? '<li class="muted">...and ' + (list.length - 6) + ' more</li>' : '';
        return '<div class="test-bucket"><h5><span>' + d.label + '</span><span class="pill ' + d.cls + '">' + list.length + '</span></h5><ul>' + items + extra + '</ul></div>';
      }).join('') + '</div>';
    }

    function renderPrLevel2(host) {
      const allContracts = diff.contractDiffs || [];
      const flowOptions = (diff.flowDiffs || []).filter(f => f.status !== 'unchanged');
      let filtered = allContracts;
      if (state.contractFlowFilter !== 'all') {
        const fl = flowOptions.find(f => f.id === state.contractFlowFilter);
        if (fl) filtered = allContracts.filter(c => fl.modules.includes(c.id));
      }

      const selected = filtered.find(c => c.id === state.selectedContract) || filtered[0] || allContracts[0] || null;
      if (selected) state.selectedContract = selected.id;

      const filterChips = [
        '<button type="button" class="chip ' + (state.contractFlowFilter === 'all' ? 'active' : '') + '" data-cflow="all">All Changed (' + allContracts.length + ')</button>',
        ...flowOptions.map(f =>
          '<button type="button" class="chip ' + (state.contractFlowFilter === f.id ? 'active' : '') + '" data-cflow="' + esc(f.id) + '">' + esc(f.id) + '</button>'
        )
      ].join('');

      const listHtml = filtered.map(c => {
        const isSel = selected && c.id === selected.id;
        const meta = DATA.layerMeta[c.layer];
        const t = c.moduleTests;
        const totalT = t.core.length + t.edge.length + t.fault.length + t.e2e.length;
        return '<button type="button" class="select-card ' + (isSel ? 'active' : '') + '" data-pick-contract="' + esc(c.id) + '">' +
          '<div class="row-between"><strong>' + esc(c.name) + '</strong><span class="pill ' + esc(c.status) + '">' + esc(c.status.toUpperCase()) + '</span></div>' +
          '<div class="meta-line"><span>' + esc(meta?.label || c.layer) + '</span><span>· ' + c.changedPartCount + ' changed part(s)</span></div>' +
          '<div class="meta-line" style="margin-top:6px;">' +
            (t.core.length ? '<span class="pill core">Core ' + t.core.length + '</span>' : '') +
            (t.edge.length ? '<span class="pill edge">Edge ' + t.edge.length + '</span>' : '') +
            (t.fault.length ? '<span class="pill fault">Fault ' + t.fault.length + '</span>' : '') +
            (t.e2e.length ? '<span class="pill e2e">E2E ' + t.e2e.length + '</span>' : '') +
            (totalT === 0 ? '<span class="pill removed">Uncovered</span>' : '') +
          '</div>' +
        '</button>';
      }).join('') || '<div class="card"><p class="muted">No changed components match this filter.</p></div>';

      let detailHtml = '<div class="card"><p class="muted">Select a View or Service on the left to inspect its contract, before/after behavior, and categorized tests.</p></div>';
      if (selected) {
        const meta = DATA.layerMeta[selected.layer];
        const visibleParts = state.showUnchangedParts
          ? selected.parts
          : selected.parts.filter(p => p.status !== 'unchanged');
        const hiddenCount = selected.parts.length - selected.parts.filter(p => p.status !== 'unchanged').length;

        const partsHtml = visibleParts.map(p => {
          return '<div class="contract-item ' + esc(p.status) + '">' +
            '<div class="row-between">' +
              '<div><code>' + esc(p.signature) + '</code> <span class="pill">' + esc(p.kind) + '</span></div>' +
              '<span class="pill ' + esc(p.status) + '">' + esc(p.status.toUpperCase()) + '</span>' +
            '</div>' +
            (p.description ? '<p class="muted" style="margin:6px 0 0;font-size:0.83rem;">' + esc(p.description) + '</p>' : '') +
            (p.status !== 'unchanged'
              ? '<div class="ba-grid">' +
                  '<div class="ba-box before"><span class="ba-lbl">Before</span>' + esc(p.before) + '</div>' +
                  '<div class="ba-box after"><span class="ba-lbl">After</span>' + esc(p.after) + '</div>' +
                '</div>'
              : '') +
            renderTestBucketsHtml(p.tests) +
          '</div>';
        }).join('') || '<p class="muted">No changed public exports or props (internal helper or import-only change — toggle "Show full contract" to inspect unchanged parts).</p>';

        const outConns = selected.connections.filter(c => c.direction === 'out');
        const inConns = selected.connections.filter(c => c.direction === 'in');
        const connHtml = (list, arrow) => list.map(cn =>
          '<div class="list-item clickable" data-jump-conn="' + esc(cn.target) + '">' +
            '<div class="row-between"><code>' + arrow + ' ' + esc(cn.target) + '</code>' +
            (cn.status !== 'unchanged' ? '<span class="pill ' + esc(cn.status) + '">' + esc(cn.status.toUpperCase()) + '</span>' : '') +
            '</div>' +
            (cn.symbols?.length ? '<div class="meta-line">Symbols: ' + esc(cn.symbols.slice(0, 6).join(', ')) + (cn.symbols.length > 6 ? '…' : '') + '</div>' : '') +
          '</div>'
        ).join('') || '<p class="muted" style="font-size:0.8rem;">None</p>';

        detailHtml =
          '<div class="card">' +
            '<div class="row-between">' +
              '<div><h2 style="margin-bottom:4px;">' + esc(selected.name) + ' <span class="pill ' + esc(selected.status) + '">' + esc(selected.status.toUpperCase()) + '</span></h2>' +
              '<div class="meta-line"><code>' + esc(selected.id) + '</code><span class="pill" style="border-color:' + (meta?.color || '#475569') + '">' + esc(meta?.label || selected.layer) + '</span><span>' + (selected.isView ? 'View Contract (Props + Connections)' : 'Service Contract (Exports + Connections)') + '</span></div></div>' +
              '<button type="button" class="chip" id="btn-back-l1">← Back to Level 1 Flows</button>' +
            '</div>' +
            '<div class="purpose-box"><strong>Exists for:</strong> ' + esc(selected.purpose) + ' <span class="muted" style="font-size:0.75rem;">(source: ' + esc(selected.purposeSource) + ')</span></div>' +
            '<div class="row-between" style="margin-bottom:10px;">' +
              '<h3 style="margin:0;">Public Interface &amp; Contract Parts</h3>' +
              '<label style="font-size:0.8rem;color:var(--muted);cursor:pointer;"><input type="checkbox" id="chk-unchanged-parts" ' + (state.showUnchangedParts ? 'checked' : '') + ' /> Show full contract (+' + hiddenCount + ' unchanged)</label>' +
            '</div>' +
            partsHtml +
          '</div>' +
          '<div class="grid-2">' +
            '<div class="card"><h3>Outbound Connections (' + outConns.length + ')</h3>' + connHtml(outConns, '→') + '</div>' +
            '<div class="card"><h3>Inbound Callers (' + inConns.length + ')</h3>' + connHtml(inConns, '←') + '</div>' +
          '</div>' +
          '<div class="card"><h3>All Module Tests by Category</h3>' + renderTestBucketsHtml(selected.moduleTests) + '</div>';
      }

      host.innerHTML =
        '<div class="toolbar"><span class="toolbar-label">Filter by Flow</span><div class="toolbar-group">' + filterChips + '</div></div>' +
        '<div class="contract-split"><div>' + listHtml + '</div><div>' + detailHtml + '</div></div>';

      for (const btn of host.querySelectorAll('[data-cflow]')) {
        btn.addEventListener('click', () => {
          state.contractFlowFilter = btn.dataset.cflow;
          renderPrLevel2(host);
        });
      }
      for (const btn of host.querySelectorAll('[data-pick-contract]')) {
        btn.addEventListener('click', () => {
          state.selectedContract = btn.dataset.pickContract;
          renderPrLevel2(host);
        });
      }
      host.querySelector('#chk-unchanged-parts')?.addEventListener('change', (e) => {
        state.showUnchangedParts = e.target.checked;
        renderPrLevel2(host);
      });
      host.querySelector('#btn-back-l1')?.addEventListener('click', () => {
        state.prLevel = 'level1';
        renderPrTab();
      });
      for (const el of host.querySelectorAll('[data-jump-conn]')) {
        el.addEventListener('click', () => {
          const target = el.dataset.jumpConn;
          if (allContracts.some(c => c.id === target)) {
            state.selectedContract = target;
            state.contractFlowFilter = 'all';
            renderPrLevel2(host);
          } else {
            state.selectedModule = target;
            switchTab('explorer');
          }
        });
      }
    }

    // ---------- TAB 2: FULL INTERACTIVE COMPONENT EXPLORER ----------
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
        ? '<div class="toolbar-group"><span class="toolbar-label">PR Diff</span>' +
            '<button type="button" class="chip ' + (state.highlightDiff ? 'diff-on' : '') + '" id="btn-toggle-diff">Highlight Diff</button>' +
            '<button type="button" class="chip ' + (state.prOnly ? 'diff-on' : '') + '" id="btn-pr-only">PR Changes + Neighbors</button></div>'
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
            '<div class="canvas-legend"><div class="legend-items"><span>Click any box to inspect contract, purpose &amp; tests</span><span><span class="dot" style="background:#38bdf8"></span>Selected / Outgoing</span><span><span class="dot" style="background:#a78bfa"></span>Incoming Caller</span></div><span id="graph-counts"></span></div>' +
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
      root.querySelector('#btn-toggle-diff')?.addEventListener('click', () => { state.highlightDiff = !state.highlightDiff; renderExplorer(); });
      root.querySelector('#btn-pr-only')?.addEventListener('click', () => { state.prOnly = !state.prOnly; renderExplorer(); });
      root.querySelector('#explorer-search').addEventListener('input', (e) => { state.search = e.target.value; drawExplorerSvg(); });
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
      host.innerHTML = renderLayeredSvg({
        comps,
        edges,
        removedEdges,
        selectedMod: state.selectedModule,
        zoom: state.zoom,
        highlightDiff: state.highlightDiff,
      });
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
        box.innerHTML = '<p class="muted">Select a module in the diagram to inspect its contract, connections, and tests.</p>';
        return;
      }
      const status = compStatusMap.get(comp.id);
      const meta = DATA.layerMeta[comp.layer];
      const outgoing = DATA.model.edges.filter(e => e.source === comp.id);
      const incoming = DATA.model.edges.filter(e => e.target === comp.id);
      const testLinks = DATA.model.testLinksByModule[comp.id] || [];

      const partsHtml = (comp.contractParts || []).map(p =>
        '<div class="list-item"><div class="row-between"><code>' + esc(p.signature) + '</code><span class="pill">' + esc(p.kind) + '</span></div>' +
        (p.branches ? '<div class="meta-line">L' + p.line + ' · ' + p.branches + ' branches</div>' : '<div class="meta-line">L' + p.line + '</div>') + '</div>'
      ).join('') || '<p class="muted" style="font-size:0.8rem;">No exported contract parts.</p>';

      const testsHtml = testLinks.map(link => {
        const items = link.tests.map(t => '<li><span class="pill ' + esc(t.category || 'core') + '">' + esc(t.category || 'core') + '</span> ' + esc(t.title) + '</li>').join('');
        return '<div class="list-item"><div class="row-between"><code>' + esc(link.testFile) + '</code><span class="pill ' + (link.layer === 'test-e2e' ? 'e2e' : 'accent') + '">' + esc(link.relation) + ' · ' + link.testCount + '</span></div>' +
          '<details><summary>Show ' + link.testCount + ' test case(s)</summary><ul class="compact">' + items + '</ul></details></div>';
      }).join('') || '<div class="banner warn" style="margin:0;padding:8px 10px;font-size:0.8rem;">No linked tests detected.</div>';

      const jumpContract = (diff?.contractDiffs || []).some(c => c.id === comp.id)
        ? '<button type="button" class="chip diff-on" id="btn-inspect-l2" style="margin-top:8px;">Open in Level 2 PR Contract View →</button>'
        : '';

      box.innerHTML =
        '<div class="row-between"><h3>' + esc(comp.name) + '</h3>' + (status ? '<span class="pill ' + status + '">' + status.toUpperCase() + '</span>' : '') + '</div>' +
        '<div class="meta-line"><code>' + esc(comp.id) + '</code><span class="pill" style="border-color:' + meta.color + '">' + esc(meta.label) + '</span></div>' +
        '<div class="purpose-box" style="margin:10px 0 6px;font-size:0.82rem;"><strong>Exists for:</strong> ' + esc(comp.purpose) + '</div>' +
        jumpContract +
        '<div class="inspector-section"><h4>Public Contract (' + (comp.contractParts?.length || 0) + ')</h4>' + partsHtml + '</div>' +
        '<div class="inspector-section"><h4>Covering Tests (' + testLinks.length + ' suites)</h4>' + testsHtml + '</div>' +
        '<div class="inspector-section"><h4>Outgoing (' + outgoing.length + ')</h4>' + (outgoing.map(e => '<div class="list-item clickable" data-jump="' + esc(e.target) + '"><code>→ ' + esc(e.target) + '</code></div>').join('') || '<p class="muted" style="font-size:0.8rem;">None</p>') + '</div>' +
        '<div class="inspector-section"><h4>Incoming (' + incoming.length + ')</h4>' + (incoming.map(e => '<div class="list-item clickable" data-jump="' + esc(e.source) + '"><code>← ' + esc(e.source) + '</code></div>').join('') || '<p class="muted" style="font-size:0.8rem;">Entrypoint</p>') + '</div>';

      box.querySelector('#btn-inspect-l2')?.addEventListener('click', () => {
        state.selectedContract = comp.id;
        state.contractFlowFilter = 'all';
        state.prLevel = 'level2';
        switchTab('pr');
      });
      for (const el of box.querySelectorAll('[data-jump]')) {
        el.addEventListener('click', () => {
          state.selectedModule = el.dataset.jump;
          drawExplorerSvg();
          renderInspector();
        });
      }
    }

    // ---------- TAB 3: ALL USER FLOWS (MERMAID) ----------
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
        const fRules = f.rules || [];
        const fVerified = fRules.filter(r => {
          const entry = DATA.model.testsByRule?.[r.id];
          return entry && entry.uiE2e.length > 0 && entry.guard.length > 0;
        }).length;
        return '<button type="button" class="select-card ' + (f.id === cur.id ? 'active' : '') + '" data-flow="' + esc(f.id) + '">' +
          '<strong style="font-size:0.88rem;">' + esc(f.id) + ' · ' + esc(f.title) + '</strong>' +
          '<div class="meta-line" style="margin-top:4px;"><span class="pill">' + esc(f.screen) + '</span>' +
          (fRules.length ? '<span class="pill ' + (fVerified === fRules.length ? 'added' : 'fault') + '">' + fVerified + '/' + fRules.length + ' rules</span>' : '') +
          (affected ? '<span class="pill modified">Affected by PR</span>' : '') + '</div></button>';
      }).join('');

      const testSuitesMap = new Map();
      for (const mod of cur.modules) {
        for (const link of (DATA.model.testLinksByModule[mod] || [])) {
          const isHighLevel =
            link.layer === 'test-e2e' ||
            link.relation === 'behavioral-ui' ||
            link.testFile.includes('/components/') ||
            link.testFile === 'src/App.test.tsx';
          if (!isHighLevel) continue;
          if (!testSuitesMap.has(link.testFile)) testSuitesMap.set(link.testFile, link);
        }
      }
      const linkedTests = Array.from(testSuitesMap.values()).sort((a, b) =>
        (a.layer === 'test-e2e' ? 0 : 1) - (b.layer === 'test-e2e' ? 0 : 1) || a.testFile.localeCompare(b.testFile),
      );
      const modChips = cur.modules.map(m => {
        const st = compStatusMap.get(m);
        return '<button type="button" class="chip ' + (st ? 'diff-on' : '') + '" data-open-mod="' + esc(m) + '">' + esc(m.split('/').pop()) + (st ? ' (' + st + ')' : '') + '</button>';
      }).join('');

      function formatRuleTestList(list, emptyLabel) {
        if (!list || list.length === 0) {
          return '<span class="pill removed">' + esc(emptyLabel) + '</span>';
        }
        return list.map(t =>
          '<div style="margin-bottom:5px;">' +
            '<span class="pill ' + (t.layer === 'test-e2e' ? 'e2e' : t.level === 'Behavioral UI' ? 'core' : 'edge') + '" style="margin-right:4px;">' + esc(t.level) + '</span>' +
            esc(t.title) + ' <span class="muted">(<code>' + esc(t.testFile.split('/').pop()) + '</code>:L' + t.line + ')</span>' +
          '</div>'
        ).join('');
      }

      const curRules = cur.rules || [];
      const ruleRows = curRules.map(r => {
        const mapped = DATA.model.testsByRule?.[r.id] || { uiE2e: [], guard: [] };
        const hasUi = mapped.uiE2e.length > 0;
        const hasGuard = mapped.guard.length > 0;
        const statusPill = hasUi && hasGuard
          ? '<span class="pill added">Verified</span>'
          : hasUi
            ? '<span class="pill fault">Missing Guard</span>'
            : hasGuard
              ? '<span class="pill fault">Missing UI/E2E</span>'
              : '<span class="pill removed">Unverified Gap</span>';
        return '<tr>' +
          '<td><div><code>' + esc(r.id) + '</code> <strong>' + esc(r.rule) + '</strong></div>' +
            (r.guard ? '<div class="muted" style="margin-top:4px;font-size:0.79rem;"><strong>Guard:</strong> ' + esc(r.guard) + '</div>' : '') +
          '</td>' +
          '<td>' + formatRuleTestList(mapped.uiE2e, 'No UI/E2E test tagged') + '</td>' +
          '<td>' + formatRuleTestList(mapped.guard, 'No boundary/guard test tagged') + '</td>' +
          '<td>' + statusPill + '</td>' +
        '</tr>';
      }).join('');

      const rulesCardHtml = curRules.length
        ? '<div class="card"><h3>Business Rules → Verifying Tests (' + curRules.length + ' rules)</h3>' +
            '<p class="muted">Each product rule is linked deterministically via <code>// @rule &lt;ID&gt;</code> comments above Vitest and Playwright tests, separating user-visible UI/E2E proof from negative/boundary guards.</p>' +
            '<table><thead><tr><th style="width:32%;">Business Rule &amp; Guard</th><th style="width:28%;">UI / E2E Proof</th><th style="width:28%;">Boundary / Guard Proof</th><th style="width:12%;">Status</th></tr></thead><tbody>' +
              ruleRows +
            '</tbody></table></div>'
        : '';

      const testRows = linkedTests.map(t =>
        '<tr><td><code>' + esc(t.testFile) + '</code></td><td><span class="pill ' + (t.layer === 'test-e2e' ? 'e2e' : 'accent') + '">' + (t.layer === 'test-e2e' ? 'Playwright E2E' : 'Behavioral UI') + '</span></td>' +
        '<td>' + t.tests.map(tc => '<div style="margin-bottom:4px;">• ' + esc(tc.title) + '</div>').join('') + '</td></tr>'
      ).join('');

      const poContextHtml =
        '<div class="ba-grid" style="margin:0 0 14px;">' +
          '<div class="ba-box" style="border-left:3px solid var(--accent);"><span class="ba-lbl">User Need (Product Goal)</span>' + esc(cur.userNeed || cur.summary) + '</div>' +
          '<div class="ba-box" style="border-left:3px solid var(--purple);"><span class="ba-lbl">What This Flow Implements</span>' + esc(cur.implementationOverview || cur.summary) + '</div>' +
        '</div>';

      root.innerHTML =
        '<div class="flows-split"><div>' + navHtml + '</div><div>' +
          '<div class="card"><h2>' + esc(cur.id) + ' · ' + esc(cur.title) + '</h2>' +
            poContextHtml +
            '<div class="mermaid-box" id="flow-mermaid-target">Rendering flow...</div>' +
            '<div style="margin-top:12px"><span class="toolbar-label">Modules in Flow (click any module to inspect low-level unit tests &amp; contract):</span><div class="toolbar-group" style="margin-top:6px">' + modChips + '</div></div>' +
          '</div>' +
          rulesCardHtml +
          '<div class="card"><details><summary>All Linked UI &amp; E2E Suites for This Flow (' + linkedTests.length + ' suites)</summary>' +
            '<p class="muted" style="margin-top:8px;">Full list of end-to-end and behavioral UI scenarios validating this feature from the drummer&#39;s perspective.</p>' +
            '<table><thead><tr><th>Test Suite</th><th>Level</th><th>Scenarios Covered</th></tr></thead><tbody>' +
              (testRows || '<tr><td colspan="3" class="muted">No UI or E2E scenarios linked yet.</td></tr>') +
            '</tbody></table></details></div>' +
        '</div></div>';

      for (const b of root.querySelectorAll('[data-flow]')) {
        b.addEventListener('click', () => { state.selectedFlow = b.dataset.flow; renderFlows(); });
      }
      for (const b of root.querySelectorAll('[data-open-mod]')) {
        b.addEventListener('click', () => { state.selectedModule = b.dataset.openMod; state.screen = 'all'; switchTab('explorer'); });
      }
      await renderMermaidInto(document.getElementById('flow-mermaid-target'), cur.mermaid);
    }

    // ---------- TAB 4: OVERVIEW (C4 L1-L2) ----------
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
          '<div class="card"><h2>C4 Level 1 — System Context</h2><p class="muted">Offline-first tablet PWA; YouTube &amp; external tools are optional online integrations.</p><div class="mermaid-box" id="mmd-c4-l1">Loading...</div></div>' +
          '<div class="card"><h2>C4 Level 2 — Containers &amp; Verification</h2><p class="muted">Runtime browser containers and how Vitest &amp; Playwright attach to them.</p><div class="mermaid-box" id="mmd-c4-l2">Loading...</div></div>' +
        '</div>' +
        '<div class="card"><h2>Graphify Structural Hubs (God Nodes)</h2><p class="muted">Highest-connectivity nodes detected automatically by Graphify AST analysis.</p>' +
          '<table><thead><tr><th>Node</th><th>Source File</th><th>Connected Edges</th></tr></thead><tbody>' +
            (godRows || '<tr><td colspan="3" class="muted">No Graphify hubs available.</td></tr>') +
          '</tbody></table></div>';

      await renderMermaidInto(document.getElementById('mmd-c4-l1'), DATA.c4.contextMermaid);
      await renderMermaidInto(document.getElementById('mmd-c4-l2'), DATA.c4.containerMermaid);
    }

    renderMetaHeader();
    switchTab(state.activeTab);
  </script>
</body>
</html>`;
}
