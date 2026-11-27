'use strict';

const crypto = require('crypto');

/**
 * Generates the Webview HTML with strict CSP and VS Code theme variables.
 * All dynamic data comes over postMessage and is escaped before DOM insertion.
 * @param {{ fileName: string, initialTab?: string }} params
 * @returns {string}
 */
function buildViewerHtml(params = {}) {
  const nonce = crypto.randomBytes(16).toString('hex');
  const initialTab = params.initialTab || 'explore';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}';" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>JSONL Stream Studio</title>
  <style nonce="${nonce}">
    :root {
      --bg: var(--vscode-editor-background);
      --fg: var(--vscode-editor-foreground);
      --muted: var(--vscode-descriptionForeground);
      --border: var(--vscode-panel-border, rgba(128,128,128,0.28));
      --surface: var(--vscode-sideBar-background, rgba(128,128,128,0.08));
      --input-bg: var(--vscode-input-background);
      --input-fg: var(--vscode-input-foreground);
      --input-border: var(--vscode-input-border, rgba(128,128,128,0.35));
      --btn-bg: var(--vscode-button-background);
      --btn-fg: var(--vscode-button-foreground);
      --btn-sec-bg: var(--vscode-button-secondaryBackground);
      --btn-sec-fg: var(--vscode-button-secondaryForeground);
      --accent: var(--vscode-focusBorder, #007acc);
      --err: var(--vscode-errorForeground, #f14c4c);
      --ok: #3fb950;
      --warn: #d29922;
      --row-hover: var(--vscode-list-hoverBackground, rgba(128,128,128,0.12));
      --row-sel: var(--vscode-list-activeSelectionBackground, rgba(0,122,204,0.25));
      --mono: var(--vscode-editor-font-family, Consolas, monospace);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0; padding: 0;
      background: var(--bg); color: var(--fg);
      font-family: var(--vscode-font-family, system-ui, sans-serif);
      font-size: 13px;
      display: flex; flex-direction: column; height: 100vh; overflow: hidden;
    }
    button {
      background: var(--btn-bg); color: var(--btn-fg);
      border: 1px solid transparent; border-radius: 3px;
      padding: 4px 10px; font-size: 12px; cursor: pointer;
    }
    button.secondary { background: var(--btn-sec-bg); color: var(--btn-sec-fg); }
    button.ghost { background: transparent; color: var(--fg); border-color: var(--border); }
    button:disabled { opacity: 0.45; cursor: not-allowed; }
    input, select {
      background: var(--input-bg); color: var(--input-fg);
      border: 1px solid var(--input-border); border-radius: 3px;
      padding: 4px 8px; font-size: 12px;
    }
    .topbar {
      display: flex; align-items: center; justify-content: space-between; gap: 10px;
      padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--surface);
      flex-wrap: wrap;
    }
    .title-group { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .file-name { font-weight: 600; font-size: 13px; }
    .pill {
      font-size: 11px; padding: 2px 7px; border-radius: 10px;
      border: 1px solid var(--border); color: var(--muted);
    }
    .pill.pro { border-color: var(--ok); color: var(--ok); font-weight: 600; }
    .pill.free { border-color: var(--accent); color: var(--accent); cursor: pointer; }
    .pill.tail-on { border-color: var(--ok); color: var(--ok); }
    .tabs {
      display: flex; gap: 2px; padding: 0 12px; border-bottom: 1px solid var(--border);
      background: var(--surface);
    }
    .tab {
      background: transparent; color: var(--muted); border: none; border-bottom: 2px solid transparent;
      border-radius: 0; padding: 7px 12px; font-size: 12px; font-weight: 500;
    }
    .tab.active { color: var(--fg); border-bottom-color: var(--accent); }
    .pro-tag { font-size: 10px; padding: 1px 4px; border-radius: 3px; background: rgba(0,122,204,0.2); margin-left: 4px; }
    .toolbar {
      display: flex; align-items: center; gap: 8px; padding: 8px 12px;
      border-bottom: 1px solid var(--border); flex-wrap: wrap;
    }
    .search-box { flex: 1; min-width: 240px; font-family: var(--mono); }
    .main-split { flex: 1; display: flex; min-height: 0; overflow: hidden; }
    .table-pane { flex: 1; overflow: auto; min-width: 0; }
    .inspector-pane {
      width: 38%; min-width: 280px; max-width: 600px;
      border-left: 1px solid var(--border); display: flex; flex-direction: column;
      background: var(--surface);
    }
    .inspector-head {
      display: flex; justify-content: space-between; align-items: center;
      padding: 6px 10px; border-bottom: 1px solid var(--border); font-weight: 600;
    }
    .inspector-body {
      flex: 1; overflow: auto; padding: 10px;
      font-family: var(--mono); font-size: 12px; white-space: pre-wrap; word-break: break-word;
    }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td {
      text-align: left; padding: 5px 8px; border-bottom: 1px solid var(--border);
      max-width: 280px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      font-family: var(--mono);
    }
    th { position: sticky; top: 0; background: var(--surface); font-weight: 600; z-index: 1; }
    tr:hover td { background: var(--row-hover); cursor: pointer; }
    tr.selected td { background: var(--row-sel); }
    tr.err-row td { color: var(--err); }
    .pager {
      display: flex; align-items: center; justify-content: space-between;
      padding: 6px 12px; border-top: 1px solid var(--border); background: var(--surface);
      font-size: 12px; color: var(--muted);
    }
    .panel { flex: 1; overflow: auto; padding: 16px; display: none; }
    .panel.active { display: block; }
    .explore-wrap { flex: 1; display: none; flex-direction: column; min-height: 0; }
    .explore-wrap.active { display: flex; }
    .card-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin: 12px 0; }
    .card { border: 1px solid var(--border); border-radius: 5px; padding: 10px; background: var(--surface); }
    .card .lbl { font-size: 11px; color: var(--muted); }
    .card .val { font-size: 18px; font-weight: 700; margin-top: 4px; }
    .banner {
      border: 1px solid var(--accent); background: rgba(0,122,204,0.09);
      border-radius: 5px; padding: 10px 12px; margin-bottom: 12px;
      display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;
    }
    .modal-backdrop {
      position: fixed; inset: 0; background: rgba(0,0,0,0.55);
      display: none; align-items: center; justify-content: center; z-index: 50;
    }
    .modal-backdrop.open { display: flex; }
    .modal {
      background: var(--bg); border: 1px solid var(--border); border-radius: 6px;
      width: 460px; max-width: 92vw; padding: 16px;
    }
    .diff-added { color: var(--ok); }
    .diff-removed { color: var(--err); }
    .diff-modified { color: var(--warn); }
    .hint { font-size: 11px; color: var(--muted); }
  </style>
</head>
<body>
  <div class="topbar">
    <div class="title-group">
      <span class="file-name" id="fileName">Loading...</span>
      <span class="pill" id="statsPill">-</span>
      <span class="pill" id="tailPill" style="display:none">Live Tail: ON</span>
    </div>
    <div class="title-group">
      <button class="ghost" id="btnTail">Live Tail</button>
      <button class="ghost" id="btnRaw" style="display:none">Open Raw Text</button>
      <span class="pill free" id="licenseBadge">Free Tier · Unlock Pro</span>
    </div>
  </div>

  <div class="tabs">
    <button class="tab active" data-tab="explore">Stream Explore</button>
    <button class="tab" data-tab="profiler">Schema & Metric Profiler <span class="pro-tag">PRO</span></button>
    <button class="tab" data-tab="diff">Eval Diff <span class="pro-tag">PRO</span></button>
    <button class="tab" data-tab="export">Export CSV / MD <span class="pro-tag">PRO</span></button>
  </div>

  <!-- EXPLORE VIEW -->
  <div class="explore-wrap active" id="tab-explore">
    <div class="toolbar">
      <input id="queryInput" class="search-box" type="text" placeholder='Filter: plain text, /regex/i, or structured e.g. status == "error" && latency_ms > 500' />
      <button id="btnSearch">Filter</button>
      <button class="secondary" id="btnClearSearch">Clear</button>
      <select id="pageSizeSelect">
        <option value="50">50 / page</option>
        <option value="100" selected>100 / page</option>
        <option value="250">250 / page</option>
      </select>
    </div>
    <div class="main-split">
      <div class="table-pane">
        <table id="dataTable">
          <thead id="tableHead"></thead>
          <tbody id="tableBody"></tbody>
        </table>
      </div>
      <div class="inspector-pane">
        <div class="inspector-head">
          <span id="inspectorTitle">Record Inspector</span>
          <button class="ghost" id="btnCopyRow">Copy JSON</button>
        </div>
        <div class="inspector-body" id="inspectorBody">Select any row to inspect full formatted JSON.</div>
      </div>
    </div>
    <div class="pager">
      <span id="pagerInfo">Ready</span>
      <div class="title-group">
        <button class="secondary" id="btnPrev">Prev</button>
        <span id="pageLabel">1 / 1</span>
        <button class="secondary" id="btnNext">Next</button>
      </div>
    </div>
  </div>

  <!-- PROFILER VIEW -->
  <div class="panel" id="tab-profiler">
    <div class="banner" id="profilerBanner">
      <span><strong>Schema & Metric Profiler:</strong> Free tier samples first 200 records. Pro profiles unlimited GB-scale records with p50/p95 latencies & distributions.</span>
      <button class="open-license-btn">Unlock Pro (\$5/mo or \$15 Lifetime)</button>
    </div>
    <div class="title-group">
      <button id="btnRunProfile">Run Profiler (Respects Active Filter)</button>
      <span class="hint" id="profileStatus"></span>
    </div>
    <div class="card-grid" id="profileCards"></div>
    <table id="profileTable">
      <thead>
        <tr><th>Field</th><th>Presence</th><th>Types</th><th>Nulls</th><th>Min / Avg / P95 / Max</th><th>Top Values</th></tr>
      </thead>
      <tbody id="profileBody"></tbody>
    </table>
  </div>

  <!-- EVAL DIFF VIEW -->
  <div class="panel" id="tab-diff">
    <div class="banner" id="diffBanner">
      <span><strong>Side-by-Side JSONL / LLM Eval Diff (Pro):</strong> Compare Baseline A vs Candidate B by record ID, track metric deltas, and export Markdown reports.</span>
      <div class="title-group">
        <button class="secondary" id="btnDemoDiff">Try Interactive Demo Diff</button>
        <button class="open-license-btn">Activate Pro</button>
      </div>
    </div>
    <div class="toolbar" style="padding-left:0; border:none;">
      <input id="diffPathA" type="text" style="flex:1; min-width:200px;" placeholder="Baseline File A path" />
      <button class="secondary" id="btnPickA">Browse A</button>
      <input id="diffPathB" type="text" style="flex:1; min-width:200px;" placeholder="Candidate File B path" />
      <button class="secondary" id="btnPickB">Browse B</button>
    </div>
    <div class="toolbar" style="padding-left:0; border:none;">
      <input id="diffJoinKey" type="text" value="id" placeholder="Join key (e.g. id, custom_id, or blank for line #)" />
      <input id="diffMetricKey" type="text" value="score" placeholder="Numeric metric key (e.g. score, latency_ms)" />
      <button id="btnRunDiff">Run Eval Diff</button>
      <button class="secondary" id="btnCopyDiffMd" style="display:none">Copy Markdown Summary</button>
      <span class="hint" id="diffStatus"></span>
    </div>
    <div class="card-grid" id="diffCards"></div>
    <table>
      <thead>
        <tr><th>Key</th><th>Status</th><th>Changed Fields</th><th>Metric Delta</th></tr>
      </thead>
      <tbody id="diffBody"></tbody>
    </table>
    <pre id="diffDetail" class="inspector-body" style="border:1px solid var(--border); margin-top:10px; max-height:240px;"></pre>
  </div>

  <!-- EXPORT VIEW -->
  <div class="panel" id="tab-export">
    <div class="banner" id="exportBanner">
      <span><strong>Streaming Exporter:</strong> Free exports up to 50 rows. Pro unlocks unlimited GB-scale CSV, JSONL, and Markdown export.</span>
      <button class="open-license-btn">Unlock Pro</button>
    </div>
    <div class="card" style="max-width:560px;">
      <div style="margin-bottom:10px;">
        <label>Format:</label>
        <select id="exportFormat">
          <option value="csv">CSV (Excel / Analytics ready)</option>
          <option value="jsonl">Filtered JSONL</option>
          <option value="markdown">Markdown Table</option>
        </select>
      </div>
      <div style="margin-bottom:10px;">
        <label>Columns (comma-separated, leave blank for auto):</label><br/>
        <input id="exportColumns" type="text" style="width:100%; margin-top:4px;" placeholder="e.g. id, model, status, usage.total_tokens" />
      </div>
      <button id="btnExport">Export Filtered Rows...</button>
      <p class="hint" id="exportStatus"></p>
    </div>
  </div>

  <!-- LICENSE MODAL -->
  <div class="modal-backdrop" id="licenseModal">
    <div class="modal">
      <div class="inspector-head" style="padding:0 0 10px 0; margin-bottom:10px;">
        <span>JSONL Stream Studio Pro</span>
        <button class="ghost" id="btnCloseModal">Close</button>
      </div>
      <p id="licenseModalStatus" class="hint"></p>
      <p style="line-height:1.45;">Unlock unlimited Schema & Metric Profiling, Side-by-Side LLM Eval Diffing, and unlimited Streaming CSV/JSONL/Markdown Exports.</p>
      <div class="title-group" style="margin-bottom:12px;">
        <button id="btnBuyMonthly">Get Pro (\$5/month)</button>
        <button class="secondary" id="btnBuyLifetime">Get Lifetime (\$15 once)</button>
      </div>
      <div class="title-group">
        <input id="licenseKeyInput" type="text" style="flex:1;" placeholder="Paste Polar.sh license key..." />
        <button id="btnActivateKey">Activate</button>
      </div>
      <div style="margin-top:10px; display:flex; justify-content:space-between;">
        <span class="hint" id="licenseFeedback"></span>
        <button class="ghost" id="btnClearKey" style="display:none">Deactivate</button>
      </div>
    </div>
  </div>

  <script nonce="${nonce}">
    const vscode = acquireVsCodeApi();
    const state = {
      activeTab: '${initialTab}',
      pro: false,
      filePath: '',
      totalCount: 0,
      filteredIndices: null,
      page: 0,
      pageSize: 100,
      records: [],
      columns: [],
      selectedRecord: null,
      tailOn: false,
      lastDiffMarkdown: ''
    };

    function esc(s) {
      return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function fmtBytes(bytes) {
      if (!bytes) return '0 B';
      const units = ['B', 'KB', 'MB', 'GB'];
      let i = 0, val = bytes;
      while (val >= 1024 && i < units.length - 1) { val /= 1024; i++; }
      return val.toFixed(i === 0 ? 0 : 1) + ' ' + units[i];
    }

    function fmtCell(val) {
      if (val === undefined) return '';
      if (val === null) return 'null';
      if (typeof val === 'object') return JSON.stringify(val);
      return String(val);
    }

    function switchTab(name) {
      state.activeTab = name;
      document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
      document.getElementById('tab-explore').classList.toggle('active', name === 'explore');
      ['profiler', 'diff', 'export'].forEach(t => {
        document.getElementById('tab-' + t).classList.toggle('active', name === t);
      });
    }

    document.querySelectorAll('.tab').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    function renderTable() {
      const thead = document.getElementById('tableHead');
      const tbody = document.getElementById('tableBody');
      const cols = state.columns.length > 0 ? state.columns : ['_value'];

      thead.innerHTML = '<tr><th>#</th>' + cols.map(c => '<th>' + esc(c) + '</th>').join('') + '</tr>';
      if (state.records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="' + (cols.length + 1) + '">No records match.</td></tr>';
        return;
      }

      tbody.innerHTML = state.records.map((rec, idx) => {
        const cls = rec.error ? 'err-row' : '';
        const cells = cols.map(c => {
          if (rec.error) return c === cols[0] ? '[JSON Error: ' + rec.error + ']' : '';
          if (c === '_value') return fmtCell(rec.parsed);
          const v = rec.parsed && typeof rec.parsed === 'object' ? rec.parsed[c] : undefined;
          return fmtCell(v);
        });
        return '<tr data-ridx="' + idx + '" class="' + cls + '"><td>' + (rec.index + 1) + '</td>' +
          cells.map(v => '<td title="' + esc(v) + '">' + esc(v) + '</td>').join('') + '</tr>';
      }).join('');

      tbody.querySelectorAll('tr').forEach(tr => {
        tr.addEventListener('click', () => {
          tbody.querySelectorAll('tr').forEach(r => r.classList.remove('selected'));
          tr.classList.add('selected');
          const r = state.records[Number(tr.dataset.ridx)];
          state.selectedRecord = r;
          document.getElementById('inspectorTitle').textContent = 'Line #' + (r.index + 1);
          document.getElementById('inspectorBody').textContent = r.error
            ? 'PARSE ERROR: ' + r.error + '\\n\\n' + r.raw
            : JSON.stringify(r.parsed, null, 2);
        });
      });
    }

    function updatePager() {
      const activeTotal = state.filteredIndices ? state.filteredIndices.length : state.totalCount;
      const totalPages = Math.max(1, Math.ceil(activeTotal / state.pageSize));
      document.getElementById('pageLabel').textContent = (state.page + 1) + ' / ' + totalPages;
      document.getElementById('btnPrev').disabled = state.page <= 0;
      document.getElementById('btnNext').disabled = state.page + 1 >= totalPages;
      document.getElementById('pagerInfo').textContent = state.filteredIndices
        ? activeTotal.toLocaleString() + ' matched rows (of ' + state.totalCount.toLocaleString() + ')'
        : activeTotal.toLocaleString() + ' total records';
    }

    function updateLicenseUI(lic) {
      state.pro = Boolean(lic && lic.active);
      const badge = document.getElementById('licenseBadge');
      badge.className = 'pill ' + (state.pro ? 'pro' : 'free');
      badge.textContent = state.pro ? ('PRO · ' + (lic.displayKey || 'Active')) : 'Free Tier · Unlock Pro';
      document.getElementById('profilerBanner').style.display = state.pro ? 'none' : 'flex';
      document.getElementById('diffBanner').style.display = state.pro ? 'none' : 'flex';
      document.getElementById('exportBanner').style.display = state.pro ? 'none' : 'flex';
      document.getElementById('licenseModalStatus').textContent = lic ? ('Status: ' + lic.reason) : '';
      document.getElementById('btnClearKey').style.display = state.pro ? 'inline-block' : 'none';
    }

    document.getElementById('btnSearch').addEventListener('click', () => {
      state.page = 0;
      vscode.postMessage({ type: 'search', query: document.getElementById('queryInput').value });
    });
    document.getElementById('queryInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') document.getElementById('btnSearch').click();
    });
    document.getElementById('btnClearSearch').addEventListener('click', () => {
      document.getElementById('queryInput').value = '';
      state.filteredIndices = null;
      state.page = 0;
      vscode.postMessage({ type: 'search', query: '' });
    });
    document.getElementById('pageSizeSelect').addEventListener('change', (e) => {
      state.pageSize = Number(e.target.value);
      state.page = 0;
      vscode.postMessage({ type: 'loadPage', page: 0, pageSize: state.pageSize });
    });
    document.getElementById('btnPrev').addEventListener('click', () => {
      if (state.page > 0) {
        state.page--;
        vscode.postMessage({ type: 'loadPage', page: state.page, pageSize: state.pageSize });
      }
    });
    document.getElementById('btnNext').addEventListener('click', () => {
      state.page++;
      vscode.postMessage({ type: 'loadPage', page: state.page, pageSize: state.pageSize });
    });
    document.getElementById('btnCopyRow').addEventListener('click', () => {
      if (!state.selectedRecord) return;
      const text = state.selectedRecord.error
        ? state.selectedRecord.raw
        : JSON.stringify(state.selectedRecord.parsed, null, 2);
      vscode.postMessage({ type: 'copyText', text });
    });
    document.getElementById('btnTail').addEventListener('click', () => {
      state.tailOn = !state.tailOn;
      document.getElementById('tailPill').style.display = state.tailOn ? 'inline-block' : 'none';
      document.getElementById('tailPill').classList.toggle('tail-on', state.tailOn);
      vscode.postMessage({ type: 'toggleTail', enabled: state.tailOn });
    });
    document.getElementById('btnRaw').addEventListener('click', () => vscode.postMessage({ type: 'openRawText' }));

    document.getElementById('btnRunProfile').addEventListener('click', () => {
      document.getElementById('profileStatus').textContent = 'Profiling...';
      vscode.postMessage({ type: 'profile', filterQuery: document.getElementById('queryInput').value });
    });
    document.getElementById('btnPickA').addEventListener('click', () => vscode.postMessage({ type: 'pickDiffFile', slot: 'A' }));
    document.getElementById('btnPickB').addEventListener('click', () => vscode.postMessage({ type: 'pickDiffFile', slot: 'B' }));
    document.getElementById('btnRunDiff').addEventListener('click', () => {
      document.getElementById('diffStatus').textContent = 'Comparing...';
      vscode.postMessage({
        type: 'runDiff',
        pathA: document.getElementById('diffPathA').value,
        pathB: document.getElementById('diffPathB').value,
        joinKey: document.getElementById('diffJoinKey').value,
        metricKey: document.getElementById('diffMetricKey').value
      });
    });
    document.getElementById('btnDemoDiff').addEventListener('click', () => vscode.postMessage({ type: 'demoDiff' }));
    document.getElementById('btnCopyDiffMd').addEventListener('click', () => {
      if (state.lastDiffMarkdown) vscode.postMessage({ type: 'copyText', text: state.lastDiffMarkdown });
    });
    document.getElementById('btnExport').addEventListener('click', () => {
      const cols = document.getElementById('exportColumns').value.split(',').map(s => s.trim()).filter(Boolean);
      vscode.postMessage({
        type: 'export',
        format: document.getElementById('exportFormat').value,
        columns: cols,
        filterQuery: document.getElementById('queryInput').value
      });
    });

    function openLicenseModal() { document.getElementById('licenseModal').classList.add('open'); }
    document.getElementById('licenseBadge').addEventListener('click', openLicenseModal);
    document.querySelectorAll('.open-license-btn').forEach(b => b.addEventListener('click', openLicenseModal));
    document.getElementById('btnCloseModal').addEventListener('click', () => document.getElementById('licenseModal').classList.remove('open'));
    document.getElementById('btnBuyMonthly').addEventListener('click', () => vscode.postMessage({ type: 'openCheckout', plan: 'monthly' }));
    document.getElementById('btnBuyLifetime').addEventListener('click', () => vscode.postMessage({ type: 'openCheckout', plan: 'lifetime' }));
    document.getElementById('btnActivateKey').addEventListener('click', () => {
      document.getElementById('licenseFeedback').textContent = 'Verifying...';
      vscode.postMessage({ type: 'activateLicense', key: document.getElementById('licenseKeyInput').value });
    });
    document.getElementById('btnClearKey').addEventListener('click', () => vscode.postMessage({ type: 'clearLicense' }));

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type === 'initData') {
        state.filePath = msg.filePath || '';
        state.totalCount = msg.totalCount || 0;
        state.pageSize = msg.pageSize || 100;
        document.getElementById('pageSizeSelect').value = String(state.pageSize);
        document.getElementById('fileName').textContent = msg.fileName || 'JSONL Diff Studio';
        document.getElementById('statsPill').textContent = msg.filePath
          ? (state.totalCount.toLocaleString() + ' lines · ' + fmtBytes(msg.fileSize) + ' · indexed in ' + msg.indexDurationMs + 'ms')
          : 'Compare Mode';
        if (msg.filePath) {
          document.getElementById('diffPathA').value = msg.filePath;
          document.getElementById('btnRaw').style.display = msg.fileSize < 15 * 1024 * 1024 ? 'inline-block' : 'none';
        }
        updateLicenseUI(msg.license);
        if (msg.initialTab) switchTab(msg.initialTab);
      } else if (msg.type === 'pageData') {
        state.records = msg.records || [];
        state.columns = msg.columns || [];
        renderTable();
        updatePager();
      } else if (msg.type === 'searchResult') {
        state.filteredIndices = msg.matchedIndices || [];
        state.page = 0;
        state.records = msg.records || [];
        state.columns = msg.columns || [];
        renderTable();
        updatePager();
      } else if (msg.type === 'tailUpdate') {
        state.totalCount = msg.totalCount;
        document.getElementById('statsPill').textContent = state.totalCount.toLocaleString() + ' lines · ' + fmtBytes(msg.fileSize);
        if (msg.records) {
          state.records = msg.records;
          state.columns = msg.columns || state.columns;
          renderTable();
        }
        updatePager();
      } else if (msg.type === 'profileResult') {
        const p = msg.profile;
        document.getElementById('profileStatus').textContent = msg.capped ? 'Free sample capped at 200 rows' : 'Complete';
        document.getElementById('profileCards').innerHTML =
          '<div class="card"><div class="lbl">Scanned Rows</div><div class="val">' + p.scanned.toLocaleString() + '</div></div>' +
          '<div class="card"><div class="lbl">Valid JSON</div><div class="val">' + p.validJson.toLocaleString() + '</div></div>' +
          '<div class="card"><div class="lbl">Malformed Lines</div><div class="val">' + p.invalidJson.toLocaleString() + '</div></div>' +
          '<div class="card"><div class="lbl">Distinct Fields</div><div class="val">' + p.fields.length + '</div></div>';
        document.getElementById('profileBody').innerHTML = p.fields.map(f => {
          const num = f.numeric ? (f.numeric.min + ' / ' + f.numeric.avg + ' / ' + f.numeric.p95 + ' / ' + f.numeric.max) : '-';
          const top = f.topValues.slice(0, 3).map(t => esc(t.value) + ' (' + t.count + ')').join(', ') || '-';
          return '<tr><td>' + esc(f.name) + '</td><td>' + f.presencePct + '%</td><td>' + esc(f.types.join(', ')) +
            '</td><td>' + f.nullCount + '</td><td>' + esc(num) + '</td><td>' + top + '</td></tr>';
        }).join('');
      } else if (msg.type === 'pickedDiffFile') {
        document.getElementById(msg.slot === 'A' ? 'diffPathA' : 'diffPathB').value = msg.filePath;
      } else if (msg.type === 'diffResult') {
        const d = msg.diff;
        const s = d.summary;
        state.lastDiffMarkdown = msg.markdown || '';
        document.getElementById('btnCopyDiffMd').style.display = state.lastDiffMarkdown ? 'inline-block' : 'none';
        document.getElementById('diffStatus').textContent = msg.isDemo ? 'Demo Preview' : 'Done';
        const ms = s.metricSummary || {};
        document.getElementById('diffCards').innerHTML =
          '<div class="card"><div class="lbl">Matched</div><div class="val">' + s.matched + '</div></div>' +
          '<div class="card"><div class="lbl">Modified</div><div class="val diff-modified">' + s.modified + '</div></div>' +
          '<div class="card"><div class="lbl">Added / Removed</div><div class="val"><span class="diff-added">+' + s.added + '</span> / <span class="diff-removed">-' + s.removed + '</span></div></div>' +
          (ms.count > 0 ? '<div class="card"><div class="lbl">Metric (' + esc(s.metricKey) + ')</div><div class="val">' + ms.avgA + ' → ' + ms.avgB + '</div></div>' : '');
        const tbody = document.getElementById('diffBody');
        tbody.innerHTML = d.rows.map((r, i) => {
          const fields = r.diffs.slice(0, 4).map(x => x.path).join(', ') || '-';
          const delta = r.metricDelta !== null && r.metricDelta !== undefined ? (r.metricDelta >= 0 ? '+' + r.metricDelta : String(r.metricDelta)) : '-';
          return '<tr data-didx="' + i + '"><td>' + esc(r.key) + '</td><td class="diff-' + r.status + '">' + esc(r.status) + '</td><td>' + esc(fields) + '</td><td>' + esc(delta) + '</td></tr>';
        }).join('');
        tbody.querySelectorAll('tr').forEach(tr => {
          tr.addEventListener('click', () => {
            const row = d.rows[Number(tr.dataset.didx)];
            document.getElementById('diffDetail').textContent = JSON.stringify({ key: row.key, status: row.status, diffs: row.diffs, before: row.before, after: row.after }, null, 2);
          });
        });
      } else if (msg.type === 'exportDone') {
        document.getElementById('exportStatus').textContent = 'Exported ' + msg.exportedRows + ' rows to ' + msg.outPath + (msg.capped ? ' (Free tier capped at 50 rows)' : '');
      } else if (msg.type === 'licenseResult') {
        updateLicenseUI(msg.license);
        document.getElementById('licenseFeedback').textContent = msg.license.reason;
      } else if (msg.type === 'error') {
        document.getElementById('pagerInfo').textContent = 'Error: ' + msg.message;
        document.getElementById('diffStatus').textContent = 'Error: ' + msg.message;
        document.getElementById('profileStatus').textContent = 'Error: ' + msg.message;
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
}

module.exports = { buildViewerHtml };
