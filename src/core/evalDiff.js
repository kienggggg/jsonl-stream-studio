'use strict';

const { JsonlIndex } = require('./jsonlIndexer');
const { getByPath } = require('./queryFilter');

/**
 * Recursively collects leaf value differences between two JSON values.
 * @param {unknown} a
 * @param {unknown} b
 * @param {string} prefix
 * @param {Array<{ path: string, kind: 'changed'|'added'|'removed', before: unknown, after: unknown, numericDelta: number|null }>} diffs
 * @param {number} [maxDepth]
 */
function collectFieldDiffs(a, b, prefix, diffs, maxDepth = 6) {
  if (a === b) return;

  const aIsObj = a !== null && typeof a === 'object' && !Array.isArray(a);
  const bIsObj = b !== null && typeof b === 'object' && !Array.isArray(b);

  if (aIsObj && bIsObj && maxDepth > 0) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      const nextPath = prefix ? `${prefix}.${k}` : k;
      const hasA = Object.prototype.hasOwnProperty.call(a, k);
      const hasB = Object.prototype.hasOwnProperty.call(b, k);
      if (!hasA && hasB) {
        diffs.push({ path: nextPath, kind: 'added', before: undefined, after: b[k], numericDelta: null });
      } else if (hasA && !hasB) {
        diffs.push({ path: nextPath, kind: 'removed', before: a[k], after: undefined, numericDelta: null });
      } else {
        collectFieldDiffs(a[k], b[k], nextPath, diffs, maxDepth - 1);
      }
    }
    return;
  }

  if (Array.isArray(a) && Array.isArray(b)) {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
  }

  const numericDelta = typeof a === 'number' && typeof b === 'number' && Number.isFinite(a) && Number.isFinite(b)
    ? Number((b - a).toFixed(6))
    : null;

  diffs.push({
    path: prefix || '(root)',
    kind: 'changed',
    before: a,
    after: b,
    numericDelta
  });
}

/**
 * Compares two JSONL files (Baseline A vs Candidate B) for LLM evals, batch runs, or structured logs.
 * @param {string} pathA
 * @param {string} pathB
 * @param {{ joinKey?: string, metricKey?: string, maxDiffRecords?: number }} [options]
 */
async function compareJsonlFiles(pathA, pathB, options = {}) {
  const joinKey = (options.joinKey || '').trim();
  const metricKey = (options.metricKey || '').trim();
  const maxDiffRecords = options.maxDiffRecords || 5000;

  const idxA = new JsonlIndex(pathA);
  const idxB = new JsonlIndex(pathB);
  await Promise.all([idxA.build(), idxB.build()]);

  // Store lightweight lookup map: joinId -> { index, raw, parsed }
  // Note: for multi-GB diffing, only record index + key could be cached, or parsed up to cap.
  const mapA = new Map();
  let duplicateKeysA = 0;

  await idxA.forEachRecord((rec) => {
    const k = joinKey && rec.parsed && typeof rec.parsed === 'object'
      ? getByPath(rec.parsed, joinKey)
      : undefined;
    const keyStr = k !== undefined && k !== null ? String(k) : `__line_${rec.index}`;
    if (mapA.has(keyStr)) {
      duplicateKeysA++;
    }
    mapA.set(keyStr, { index: rec.index, parsed: rec.parsed, raw: rec.raw, error: rec.error });
  });

  const summary = {
    totalA: idxA.count,
    totalB: idxB.count,
    joinKey: joinKey || '(line index)',
    metricKey: metricKey || null,
    duplicateKeysA,
    matched: 0,
    unchanged: 0,
    modified: 0,
    added: 0,
    removed: 0,
    metricSummary: {
      count: 0,
      sumA: 0,
      sumB: 0,
      improved: 0,
      regressed: 0,
      tied: 0
    }
  };

  const rows = [];
  const seenAKeys = new Set();

  await idxB.forEachRecord((recB) => {
    const k = joinKey && recB.parsed && typeof recB.parsed === 'object'
      ? getByPath(recB.parsed, joinKey)
      : undefined;
    const keyStr = k !== undefined && k !== null ? String(k) : `__line_${recB.index}`;
    const recA = mapA.get(keyStr);

    if (!recA) {
      summary.added++;
      if (rows.length < maxDiffRecords) {
        rows.push({
          key: keyStr,
          status: 'added',
          indexA: null,
          indexB: recB.index,
          diffs: [],
          metricDelta: null,
          before: null,
          after: recB.parsed !== null ? recB.parsed : recB.raw
        });
      }
      return;
    }

    seenAKeys.add(keyStr);
    summary.matched++;

    const valA = recA.parsed !== null ? recA.parsed : recA.raw;
    const valB = recB.parsed !== null ? recB.parsed : recB.raw;

    const diffs = [];
    collectFieldDiffs(valA, valB, '', diffs);

    let metricDelta = null;
    if (metricKey) {
      const mA = getByPath(recA.parsed, metricKey);
      const mB = getByPath(recB.parsed, metricKey);
      if (typeof mA === 'number' && typeof mB === 'number' && Number.isFinite(mA) && Number.isFinite(mB)) {
        summary.metricSummary.count++;
        summary.metricSummary.sumA += mA;
        summary.metricSummary.sumB += mB;
        metricDelta = Number((mB - mA).toFixed(6));
        if (metricDelta > 0) summary.metricSummary.improved++;
        else if (metricDelta < 0) summary.metricSummary.regressed++;
        else summary.metricSummary.tied++;
      }
    }

    if (diffs.length === 0) {
      summary.unchanged++;
    } else {
      summary.modified++;
      if (rows.length < maxDiffRecords) {
        rows.push({
          key: keyStr,
          status: 'modified',
          indexA: recA.index,
          indexB: recB.index,
          diffs,
          metricDelta,
          before: valA,
          after: valB
        });
      }
    }
  });

  for (const [keyStr, recA] of mapA.entries()) {
    if (!seenAKeys.has(keyStr)) {
      summary.removed++;
      if (rows.length < maxDiffRecords) {
        rows.push({
          key: keyStr,
          status: 'removed',
          indexA: recA.index,
          indexB: null,
          diffs: [],
          metricDelta: null,
          before: recA.parsed !== null ? recA.parsed : recA.raw,
          after: null
        });
      }
    }
  }

  const mCount = summary.metricSummary.count;
  const avgA = mCount > 0 ? Number((summary.metricSummary.sumA / mCount).toFixed(4)) : null;
  const avgB = mCount > 0 ? Number((summary.metricSummary.sumB / mCount).toFixed(4)) : null;
  summary.metricSummary.avgA = avgA;
  summary.metricSummary.avgB = avgB;
  summary.metricSummary.avgDelta = avgA !== null && avgB !== null ? Number((avgB - avgA).toFixed(4)) : null;

  return {
    summary,
    rows,
    truncated: (summary.modified + summary.added + summary.removed) > rows.length
  };
}

/**
 * Formats diff results into a concise Markdown report for PRs or review notes.
 * @param {{ summary: object, rows: object[] }} diffResult
 * @param {number} [sampleLimit]
 * @returns {string}
 */
function formatDiffMarkdown(diffResult, sampleLimit = 25) {
  const { summary, rows } = diffResult;
  const lines = [
    '# JSONL Eval Diff Summary',
    '',
    `- **Join Key:** \`${summary.joinKey}\``,
    `- **Baseline Records:** ${summary.totalA} | **Candidate Records:** ${summary.totalB}`,
    `- **Matched:** ${summary.matched} (Unchanged: ${summary.unchanged}, Modified: ${summary.modified})`,
    `- **Added:** ${summary.added} | **Removed:** ${summary.removed}`
  ];

  if (summary.metricKey && summary.metricSummary.count > 0) {
    const ms = summary.metricSummary;
    lines.push(
      `- **Metric \`${summary.metricKey}\`:** Avg ${ms.avgA} -> ${ms.avgB} (Delta ${ms.avgDelta >= 0 ? '+' : ''}${ms.avgDelta}; Improved: ${ms.improved}, Regressed: ${ms.regressed}, Tied: ${ms.tied})`
    );
  }

  if (rows.length > 0) {
    lines.push('', '| Key | Status | Changed Fields | Metric Delta |', '| --- | --- | --- | --- |');
    for (const row of rows.slice(0, sampleLimit)) {
      const fields = row.diffs.slice(0, 4).map((d) => `\`${d.path}\``).join(', ') || '-';
      const delta = row.metricDelta !== null ? `${row.metricDelta >= 0 ? '+' : ''}${row.metricDelta}` : '-';
      lines.push(`| \`${row.key}\` | ${row.status} | ${fields} | ${delta} |`);
    }
  }

  return lines.join('\n');
}

module.exports = {
  collectFieldDiffs,
  compareJsonlFiles,
  formatDiffMarkdown
};
