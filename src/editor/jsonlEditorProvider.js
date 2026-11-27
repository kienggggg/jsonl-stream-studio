'use strict';

const path = require('path');
const vscode = require('vscode');
const { JsonlIndex, inferColumns } = require('../core/jsonlIndexer');
const { compareJsonlFiles, formatDiffMarkdown } = require('../core/evalDiff');
const { profileJsonl, exportRecords } = require('../core/profilerExport');
const { buildViewerHtml } = require('../webview/viewerHtml');
const polarConfig = require('../config/polarConfig');

const DEMO_DIFF = {
  summary: {
    totalA: 4,
    totalB: 4,
    joinKey: 'id',
    metricKey: 'score',
    matched: 4,
    unchanged: 1,
    modified: 3,
    added: 0,
    removed: 0,
    metricSummary: { count: 4, avgA: 0.65, avgB: 0.85, avgDelta: 0.2, improved: 2, regressed: 0, tied: 2 }
  },
  rows: [
    {
      key: 'eval-001',
      status: 'modified',
      metricDelta: 0.4,
      diffs: [
        { path: 'score', kind: 'changed', before: 0.5, after: 0.9, numericDelta: 0.4 },
        { path: 'output', kind: 'changed', before: 'Missed edge case', after: 'Handled edge case accurately', numericDelta: null }
      ],
      before: { id: 'eval-001', score: 0.5, output: 'Missed edge case' },
      after: { id: 'eval-001', score: 0.9, output: 'Handled edge case accurately' }
    },
    {
      key: 'eval-002',
      status: 'modified',
      metricDelta: 0.4,
      diffs: [
        { path: 'score', kind: 'changed', before: 0.6, after: 1.0, numericDelta: 0.4 },
        { path: 'latency_ms', kind: 'changed', before: 1420, after: 880, numericDelta: -540 }
      ],
      before: { id: 'eval-002', score: 0.6, latency_ms: 1420 },
      after: { id: 'eval-002', score: 1.0, latency_ms: 880 }
    }
  ]
};

class JsonlDocument {
  constructor(uri) {
    this.uri = uri;
    this.index = new JsonlIndex(uri.fsPath);
  }
  dispose() {}
}

/**
 * Custom readonly editor & standalone diff panel controller for JSONL Stream Studio.
 */
class JsonlEditorProvider {
  /**
   * @param {vscode.ExtensionContext} context
   * @param {import('../core/licenseManager').LicenseManager} licenseManager
   */
  constructor(context, licenseManager) {
    this.context = context;
    this.licenseManager = licenseManager;
  }

  async openCustomDocument(uri) {
    const doc = new JsonlDocument(uri);
    await doc.index.build();
    return doc;
  }

  async resolveCustomEditor(document, webviewPanel) {
    await this._bindWebview(webviewPanel, document.uri, document.index, 'explore');
  }

  async openComparePanel(initialUri) {
    const panel = vscode.window.createWebviewPanel(
      'jsonlStreamStudio.diff',
      'JSONL Eval Diff Studio',
      vscode.ViewColumn.One,
      { enableScripts: true, retainContextWhenHidden: true }
    );
    let index = null;
    if (initialUri && initialUri.fsPath) {
      index = new JsonlIndex(initialUri.fsPath);
      await index.build();
    }
    await this._bindWebview(panel, initialUri || null, index, 'diff');
  }

  async _bindWebview(panel, fileUri, index, initialTab) {
    panel.webview.options = { enableScripts: true };
    const fileName = fileUri ? path.basename(fileUri.fsPath) : 'Eval Diff Studio';
    panel.webview.html = buildViewerHtml({ fileName, initialTab });

    const cfg = vscode.workspace.getConfiguration('jsonlStreamStudio');
    const defaultPageSize = cfg.get('pageSize', 100);
    const tailIntervalMs = cfg.get('tailIntervalMs', 1000);

    let activeFilterIndices = null;
    let currentColumns = [];
    let currentPageSize = defaultPageSize;
    let tailTimer = null;
    let searchAbort = null;

    const sendPage = async (page, pageSize) => {
      if (!index) return;
      currentPageSize = pageSize || currentPageSize;
      const start = page * currentPageSize;
      const records = activeFilterIndices
        ? await index.readByIndices(activeFilterIndices.slice(start, start + currentPageSize))
        : await index.readPage(start, currentPageSize);
      if (currentColumns.length === 0 || page === 0) {
        const inferred = inferColumns(records);
        if (inferred.length > 0) currentColumns = inferred;
      }
      panel.webview.postMessage({ type: 'pageData', records, columns: currentColumns });
    };

    const stopTail = () => {
      if (tailTimer) {
        clearInterval(tailTimer);
        tailTimer = null;
      }
    };

    panel.onDidDispose(() => {
      stopTail();
      if (searchAbort) searchAbort.abort();
    });

    panel.webview.onDidReceiveMessage(async (msg) => {
      try {
        if (msg.type === 'ready') {
          const license = await this.licenseManager.getStatus();
          panel.webview.postMessage({
            type: 'initData',
            filePath: fileUri ? fileUri.fsPath : '',
            fileName,
            totalCount: index ? index.count : 0,
            fileSize: index ? index.fileSize : 0,
            indexDurationMs: index ? index.indexDurationMs : 0,
            pageSize: currentPageSize,
            license,
            initialTab
          });
          if (index) await sendPage(0, currentPageSize);
        } else if (msg.type === 'loadPage') {
          await sendPage(msg.page || 0, msg.pageSize);
        } else if (msg.type === 'search') {
          if (!index) return;
          if (searchAbort) searchAbort.abort();
          searchAbort = new AbortController();
          const res = await index.searchIndices(msg.query || '', {
            maxMatches: 10000,
            signal: searchAbort.signal
          });
          activeFilterIndices = res.mode === 'all' ? null : res.matchedIndices;
          const firstSlice = activeFilterIndices
            ? await index.readByIndices(activeFilterIndices.slice(0, currentPageSize))
            : await index.readPage(0, currentPageSize);
          currentColumns = inferColumns(firstSlice);
          panel.webview.postMessage({
            type: 'searchResult',
            matchedIndices: activeFilterIndices,
            records: firstSlice,
            columns: currentColumns
          });
        } else if (msg.type === 'toggleTail') {
          stopTail();
          if (msg.enabled && index) {
            tailTimer = setInterval(async () => {
              try {
                const delta = await index.tailIncremental();
                if (delta.appendedCount > 0 || delta.truncated) {
                  const lastPageStart = Math.max(0, index.count - currentPageSize);
                  const records = activeFilterIndices ? null : await index.readPage(lastPageStart, currentPageSize);
                  panel.webview.postMessage({
                    type: 'tailUpdate',
                    totalCount: index.count,
                    fileSize: index.fileSize,
                    records,
                    columns: records ? inferColumns(records) : currentColumns
                  });
                }
              } catch (err) {
                stopTail();
              }
            }, tailIntervalMs);
          }
        } else if (msg.type === 'profile') {
          if (!index) return;
          const lic = await this.licenseManager.getStatus();
          const capped = !lic.active;
          const profile = await profileJsonl(index, {
            filterQuery: msg.filterQuery || '',
            maxRecords: capped ? 200 : undefined
          });
          panel.webview.postMessage({ type: 'profileResult', profile, capped });
        } else if (msg.type === 'pickDiffFile') {
          const picked = await vscode.window.showOpenDialog({
            canSelectMany: false,
            filters: { 'JSONL / NDJSON': ['jsonl', 'ndjson', 'log'] }
          });
          if (picked && picked[0]) {
            panel.webview.postMessage({ type: 'pickedDiffFile', slot: msg.slot, filePath: picked[0].fsPath });
          }
        } else if (msg.type === 'demoDiff') {
          panel.webview.postMessage({
            type: 'diffResult',
            diff: DEMO_DIFF,
            markdown: formatDiffMarkdown(DEMO_DIFF),
            isDemo: true
          });
        } else if (msg.type === 'runDiff') {
          const lic = await this.licenseManager.getStatus();
          if (!lic.active) {
            panel.webview.postMessage({ type: 'error', message: 'Eval Diff on local files requires Pro license (try Demo Diff or activate a key).' });
            return;
          }
          if (!msg.pathA || !msg.pathB) {
            panel.webview.postMessage({ type: 'error', message: 'Please select both Baseline A and Candidate B files.' });
            return;
          }
          const diff = await compareJsonlFiles(msg.pathA, msg.pathB, {
            joinKey: msg.joinKey,
            metricKey: msg.metricKey
          });
          panel.webview.postMessage({
            type: 'diffResult',
            diff,
            markdown: formatDiffMarkdown(diff),
            isDemo: false
          });
        } else if (msg.type === 'export') {
          if (!index) return;
          const lic = await this.licenseManager.getStatus();
          const capped = !lic.active;
          const ext = msg.format === 'markdown' ? 'md' : msg.format;
          const saveUri = await vscode.window.showSaveDialog({
            defaultUri: fileUri ? vscode.Uri.file(`${fileUri.fsPath}.export.${ext}`) : undefined,
            filters: { [ext.toUpperCase()]: [ext] }
          });
          if (!saveUri) return;
          const res = await exportRecords(index, saveUri.fsPath, msg.format, {
            filterQuery: msg.filterQuery || '',
            columns: msg.columns || [],
            maxRows: capped ? 50 : undefined
          });
          panel.webview.postMessage({ type: 'exportDone', ...res, capped });
        } else if (msg.type === 'openRawText' && fileUri) {
          await vscode.commands.executeCommand('vscode.openWith', fileUri, 'default');
        } else if (msg.type === 'copyText' && typeof msg.text === 'string') {
          await vscode.env.clipboard.writeText(msg.text);
          vscode.window.setStatusBarMessage('Copied to clipboard', 2000);
        } else if (msg.type === 'openCheckout') {
          const url = msg.plan === 'lifetime' ? polarConfig.CHECKOUT_LIFETIME_URL : polarConfig.CHECKOUT_MONTHLY_URL;
          await vscode.env.openExternal(vscode.Uri.parse(url));
        } else if (msg.type === 'activateLicense') {
          const license = await this.licenseManager.activate(msg.key || '');
          panel.webview.postMessage({ type: 'licenseResult', license });
        } else if (msg.type === 'clearLicense') {
          await this.licenseManager.clear();
          const license = await this.licenseManager.getStatus();
          panel.webview.postMessage({ type: 'licenseResult', license });
        }
      } catch (err) {
        panel.webview.postMessage({
          type: 'error',
          message: err instanceof Error ? err.message : String(err)
        });
      }
    });
  }
}

module.exports = { JsonlEditorProvider };
