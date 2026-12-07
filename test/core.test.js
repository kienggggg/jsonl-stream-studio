'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');

const { compileQuery, getByPath } = require('../src/core/queryFilter');
const { JsonlIndex, inferColumns } = require('../src/core/jsonlIndexer');
const { compareJsonlFiles, formatDiffMarkdown } = require('../src/core/evalDiff');
const { profileJsonl, exportRecords } = require('../src/core/profilerExport');
const { LicenseManager, OFFLINE_GRACE_MS } = require('../src/core/licenseManager');
const { buildViewerHtml } = require('../src/webview/viewerHtml');

function makeTempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'jsonl-studio-test-'));
}

test('queryFilter: safe path resolution blocks prototype traversal', () => {
  const obj = { id: 1, usage: { total_tokens: 350 }, choices: [{ message: { role: 'assistant' } }] };
  assert.equal(getByPath(obj, 'usage.total_tokens'), 350);
  assert.equal(getByPath(obj, 'choices[0].message.role'), 'assistant');
  assert.equal(getByPath(obj, '__proto__'), undefined);
  assert.equal(getByPath(obj, 'constructor.prototype'), undefined);
});

test('queryFilter: structured expressions, regex, and plain text', () => {
  const rec = { id: 'r1', status: 'error', latency_ms: 1250, model: 'gemini-pro', note: 'Timeout' };
  const raw = JSON.stringify(rec);

  assert.equal(compileQuery('status == "error" && latency_ms > 1000').test(rec, raw), true);
  assert.equal(compileQuery('status == "ok" || model icontains "GEMINI"').test(rec, raw), true);
  assert.equal(compileQuery('!(latency_ms < 500) && note exists').test(rec, raw), true);
  assert.equal(compileQuery('/timeout/i').test(rec, raw), true);
  assert.equal(compileQuery('gemini').test(rec, raw), true);
  assert.equal(compileQuery('status == "ok"').test(rec, raw), false);
  assert.throws(() => compileQuery('status == "unterminated'));
});

test('JsonlIndex: handles BOM, CRLF, blank lines, missing trailing newline, and tiny chunks', async () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'sample.jsonl');
  const content = '\uFEFF{"id":1,"text":"hello"}\r\n\r\n   \r\n{"id":2,"bad":\n{"id":3,"emoji":"🚀🔥"}';
  fs.writeFileSync(file, content, 'utf8');

  const idx = new JsonlIndex(file);
  const stats = await idx.build({ chunkSize: 13 }); // intentionally tiny chunk to split lines & UTF-8
  assert.equal(stats.count, 3);

  const page = await idx.readPage(0, 10);
  assert.equal(page.length, 3);
  assert.equal(page[0].parsed.id, 1);
  assert.ok(page[1].error);
  assert.equal(page[2].parsed.emoji, '🚀🔥');

  const hits = await idx.searchIndices('id == 3');
  assert.deepEqual(hits.matchedIndices, [2]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('JsonlIndex: incremental tailing handles partial line completion and truncation', async () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'tail.jsonl');
  fs.writeFileSync(file, '{"id":1}\n{"id":', 'utf8');

  const idx = new JsonlIndex(file);
  await idx.build();
  assert.equal(idx.count, 2);

  // Finish incomplete second line and add third line
  fs.appendFileSync(file, '2}\n{"id":3}\n', 'utf8');
  const tail1 = await idx.tailIncremental();
  assert.equal(tail1.truncated, false);
  assert.equal(idx.count, 3);

  const recs = await idx.readPage(0, 5);
  assert.deepEqual(recs.map((r) => r.parsed.id), [1, 2, 3]);

  // Truncate and replace file
  fs.writeFileSync(file, '{"id":99}\n', 'utf8');
  const tail2 = await idx.tailIncremental();
  assert.equal(tail2.truncated, true);
  assert.equal(idx.count, 1);
  assert.equal((await idx.readPage(0, 1))[0].parsed.id, 99);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('JsonlIndex: scales cleanly on 25,000 records', async () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'big.jsonl');
  const ws = fs.createWriteStream(file);
  for (let i = 0; i < 25000; i++) {
    ws.write(`{"id":"row-${i}","status":"${i % 50 === 0 ? 'error' : 'ok'}","latency_ms":${100 + (i % 900)}}\n`);
  }
  await new Promise((r) => ws.end(r));

  const idx = new JsonlIndex(file);
  const res = await idx.build();
  assert.equal(res.count, 25000);

  const midPage = await idx.readPage(12500, 50);
  assert.equal(midPage.length, 50);
  assert.equal(midPage[0].parsed.id, 'row-12500');

  const cols = inferColumns(midPage);
  assert.deepEqual(cols, ['id', 'status', 'latency_ms']);

  const searchRes = await idx.searchIndices('status == "error" && latency_ms >= 500');
  assert.ok(searchRes.matchedIndices.length > 100);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('evalDiff: compares baseline vs candidate by join key and computes metric deltas', async () => {
  const dir = makeTempDir();
  const fileA = path.join(dir, 'a.jsonl');
  const fileB = path.join(dir, 'b.jsonl');

  fs.writeFileSync(fileA, [
    '{"id":"q1","score":0.4,"answer":"old"}',
    '{"id":"q2","score":1.0,"answer":"same"}',
    '{"id":"q3","score":0.8,"answer":"dropped"}'
  ].join('\n'));

  fs.writeFileSync(fileB, [
    '{"id":"q1","score":0.9,"answer":"new"}',
    '{"id":"q2","score":1.0,"answer":"same"}',
    '{"id":"q4","score":0.7,"answer":"added"}'
  ].join('\n'));

  const diff = await compareJsonlFiles(fileA, fileB, { joinKey: 'id', metricKey: 'score' });
  assert.equal(diff.summary.matched, 2);
  assert.equal(diff.summary.unchanged, 1);
  assert.equal(diff.summary.modified, 1);
  assert.equal(diff.summary.added, 1);
  assert.equal(diff.summary.removed, 1);
  assert.equal(diff.summary.metricSummary.improved, 1);
  assert.equal(diff.rows[0].metricDelta, 0.5);

  const md = formatDiffMarkdown(diff);
  assert.match(md, /JSONL Eval Diff Summary/);
  assert.match(md, /`q1`/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('profilerExport: computes field stats and exports CSV / JSONL / Markdown cleanly', async () => {
  const dir = makeTempDir();
  const file = path.join(dir, 'data.jsonl');
  fs.writeFileSync(file, [
    '{"id":1,"model":"gpt","latency_ms":100,"meta":{"ok":true}}',
    '{"id":2,"model":"gpt","latency_ms":200,"meta":{"ok":false}}',
    '{"id":3,"model":"gemini","latency_ms":300,"note":"has, \\"quotes\\""}'
  ].join('\n'));

  const idx = new JsonlIndex(file);
  await idx.build();

  const prof = await profileJsonl(idx);
  assert.equal(prof.scanned, 3);
  assert.equal(prof.validJson, 3);
  const latency = prof.fields.find((f) => f.name === 'latency_ms');
  assert.equal(latency.numeric.avg, 200);
  assert.equal(latency.numeric.min, 100);
  assert.equal(latency.numeric.max, 300);

  const csvOut = path.join(dir, 'out.csv');
  const expCsv = await exportRecords(idx, csvOut, 'csv', {
    columns: ['id', 'model', 'meta.ok', 'note']
  });
  assert.equal(expCsv.exportedRows, 3);
  const csvText = fs.readFileSync(csvOut, 'utf8');
  assert.match(csvText, /"has, ""quotes"""/);

  const mdOut = path.join(dir, 'out.md');
  await exportRecords(idx, mdOut, 'markdown', { filterQuery: 'latency_ms >= 200', maxRows: 1 });
  const mdText = fs.readFileSync(mdOut, 'utf8');
  assert.match(mdText, /\| 2 \|/);

  fs.rmSync(dir, { recursive: true, force: true });
});

test('LicenseManager: activates, caches, supports 7-day offline grace, and handles revocation', async () => {
  const secrets = new Map();
  const state = new Map();
  let now = 1_700_000_000_000;
  let remoteMode = 'granted';

  const mgr = new LicenseManager({
    organizationId: 'org-1234',
    nowFn: () => now,
    storage: {
      getSecret: async (k) => secrets.get(k),
      setSecret: async (k, v) => { secrets.set(k, v); },
      deleteSecret: async (k) => { secrets.delete(k); },
      getState: (k) => state.get(k),
      setState: async (k, v) => { state.set(k, v); }
    },
    postJson: async (url) => {
      if (remoteMode === 'offline') throw new Error('ENOTFOUND');
      if (remoteMode === 'revoked') return { status: 404, data: { detail: 'Revoked' } };
      if (url.endsWith('/activate')) {
        return {
          status: 200,
          data: {
            id: 'act-1',
            license_key: { status: 'granted', display_key: '****-ABCD', expires_at: null }
          }
        };
      }
      return {
        status: 200,
        data: { status: 'granted', display_key: '****-ABCD', expires_at: null }
      };
    }
  });

  assert.equal((await mgr.getStatus()).active, false);

  const act = await mgr.activate('POLAR_KEY_ABCD');
  assert.equal(act.active, true);
  assert.equal(act.mode, 'pro');

  // Offline within 7 days keeps Pro active under grace window
  remoteMode = 'offline';
  now += 2 * 24 * 60 * 60 * 1000;
  const grace = await mgr.getStatus();
  assert.equal(grace.active, true);
  assert.equal(grace.offlineGrace, true);

  // Offline past 7 days degrades to free
  now += OFFLINE_GRACE_MS;
  const expiredGrace = await mgr.getStatus();
  assert.equal(expiredGrace.active, false);

  // Remote revocation clears Pro access
  remoteMode = 'revoked';
  const revoked = await mgr.getStatus();
  assert.equal(revoked.active, false);
});

test('LicenseManager (Gumroad): verifies valid key, rejects refunded and ended subscriptions', async () => {
  const secrets = new Map();
  const state = new Map();
  let now = 1_700_000_000_000;
  let mockPurchase = { refunded: false, chargebacked: false, disputed: false, subscription_ended_at: null };
  let mockSuccess = true;

  const mgr = new LicenseManager({
    provider: 'gumroad',
    gumroadProductIds: ['prod_abc123'],
    nowFn: () => now,
    storage: {
      getSecret: async (k) => secrets.get(k),
      setSecret: async (k, v) => { secrets.set(k, v); },
      deleteSecret: async (k) => { secrets.delete(k); },
      getState: (k) => state.get(k),
      setState: async (k, v) => { state.set(k, v); }
    },
    postJson: async () => ({
      status: mockSuccess ? 200 : 404,
      data: mockSuccess
        ? { success: true, uses: 1, purchase: mockPurchase }
        : { success: false, message: 'That license does not exist' }
    })
  });

  const ok = await mgr.activate('GUM-KEY-9999');
  assert.equal(ok.active, true);
  assert.equal(ok.displayKey, '****-9999');

  // Refunded purchase must be rejected after 24h refresh
  mockPurchase = { refunded: true, chargebacked: false, disputed: false, subscription_ended_at: null };
  now += 25 * 60 * 60 * 1000;
  const refundedRes = await mgr.getStatus();
  assert.equal(refundedRes.active, false);
  assert.match(refundedRes.reason, /refunded/i);

  // Ended subscription must be rejected on activation
  mockPurchase = { refunded: false, chargebacked: false, disputed: false, subscription_ended_at: new Date(now - 1000).toISOString() };
  const endedRes = await mgr.activate('GUM-KEY-8888');
  assert.equal(endedRes.active, false);
  assert.match(endedRes.reason, /ended/i);
});

test('viewerHtml: renders strict CSP, escapes script context, and embeds valid JS', () => {
  const html = buildViewerHtml({ fileName: 'test.jsonl', initialTab: 'explore' });
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /acquireVsCodeApi/);
  assert.match(html, /\$5\/month/);

  const match = html.match(/<script nonce="[^"]+">([\s\S]*?)<\/script>/);
  assert.ok(match && match[1]);
  assert.doesNotThrow(() => new vm.Script(match[1]));
});

test('manifest and extension modules: package.json is valid and media/icon.png is valid PNG', () => {
  const pkgPath = path.join(__dirname, '..', 'package.json');
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  assert.equal(pkg.name, 'jsonl-stream-studio');
  assert.equal(pkg.main, './src/extension.js');

  const iconPath = path.join(__dirname, '..', 'media', 'icon.png');
  const icon = fs.readFileSync(iconPath);
  assert.deepEqual(Array.from(icon.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  const previewPath = path.join(__dirname, '..', 'media', 'preview.png');
  const preview = fs.readFileSync(previewPath);
  assert.deepEqual(Array.from(preview.subarray(0, 8)), [137, 80, 78, 71, 13, 10, 26, 10]);

  const browserViewer = fs.readFileSync(path.join(__dirname, '..', 'docs', 'app.html'), 'utf8');
  assert.match(browserViewer, /indexFile/);
});
