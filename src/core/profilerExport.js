'use strict';

const fs = require('fs');
const { getByPath } = require('./queryFilter');

/**
 * Streams a JsonlIndex (optionally filtered) to produce schema and metric statistics.
 * @param {import('./jsonlIndexer').JsonlIndex} index
 * @param {{ filterQuery?: string, maxRecords?: number, topValuesLimit?: number }} [options]
 */
async function profileJsonl(index, options = {}) {
  const topLimit = options.topValuesLimit || 8;
  const fields = new Map();
  let scanned = 0;
  let validJson = 0;
  let invalidJson = 0;

  await index.forEachRecord((rec) => {
    scanned++;
    if (rec.error !== null || rec.parsed === null || typeof rec.parsed !== 'object' || Array.isArray(rec.parsed)) {
      if (rec.error !== null) invalidJson++;
      else validJson++;
      return;
    }
    validJson++;
    for (const key of Object.keys(rec.parsed)) {
      let entry = fields.get(key);
      if (!entry) {
        entry = {
          name: key,
          present: 0,
          nullCount: 0,
          types: new Set(),
          numericCount: 0,
          numericSum: 0,
          min: Infinity,
          max: -Infinity,
          numericSamples: [],
          valueCounts: new Map()
        };
        fields.set(key, entry);
      }
      entry.present++;
      const val = rec.parsed[key];
      if (val === null || val === undefined) {
        entry.nullCount++;
        entry.types.add('null');
        continue;
      }
      const kind = Array.isArray(val) ? 'array' : typeof val;
      entry.types.add(kind);

      if (kind === 'number' && Number.isFinite(val)) {
        entry.numericCount++;
        entry.numericSum += val;
        if (val < entry.min) entry.min = val;
        if (val > entry.max) entry.max = val;
        if (entry.numericSamples.length < 10000) {
          entry.numericSamples.push(val);
        }
      } else if ((kind === 'string' || kind === 'boolean') && entry.valueCounts.size < 200) {
        const label = String(val).slice(0, 80);
        entry.valueCounts.set(label, (entry.valueCounts.get(label) || 0) + 1);
      }
    }
  }, { filterQuery: options.filterQuery, maxRecords: options.maxRecords });

  const fieldStats = [];
  for (const entry of fields.values()) {
    let p50 = null;
    let p95 = null;
    if (entry.numericSamples.length > 0) {
      const sorted = entry.numericSamples.slice().sort((a, b) => a - b);
      p50 = sorted[Math.floor(sorted.length * 0.5)];
      p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))];
    }

    const topValues = Array.from(entry.valueCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, topLimit)
      .map(([value, count]) => ({ value, count }));

    fieldStats.push({
      name: entry.name,
      present: entry.present,
      presencePct: scanned > 0 ? Number(((entry.present / scanned) * 100).toFixed(1)) : 0,
      nullCount: entry.nullCount,
      types: Array.from(entry.types),
      numeric: entry.numericCount > 0 ? {
        count: entry.numericCount,
        min: entry.min,
        max: entry.max,
        avg: Number((entry.numericSum / entry.numericCount).toFixed(4)),
        p50,
        p95
      } : null,
      topValues
    });
  }

  fieldStats.sort((a, b) => b.present - a.present);
  return { scanned, validJson, invalidJson, fields: fieldStats };
}

/**
 * Formats a value safely for RFC-4180 CSV output.
 * @param {unknown} val
 * @returns {string}
 */
function csvCell(val) {
  if (val === undefined || val === null) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Formats a value safely for Markdown table output.
 * @param {unknown} val
 * @returns {string}
 */
function mdCell(val) {
  if (val === undefined || val === null) return '';
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val);
  return str.replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').slice(0, 120);
}

/**
 * Streams filtered records to CSV, JSONL, or Markdown without holding the entire export in RAM.
 * @param {import('./jsonlIndexer').JsonlIndex} index
 * @param {string} outPath
 * @param {'csv'|'jsonl'|'markdown'} format
 * @param {{ filterQuery?: string, columns?: string[], maxRows?: number }} [options]
 * @returns {Promise<{ exportedRows: number, outPath: string, format: string }>}
 */
async function exportRecords(index, outPath, format, options = {}) {
  const cols = options.columns && options.columns.length > 0 ? options.columns : null;
  const maxRows = options.maxRows || Infinity;
  const stream = fs.createWriteStream(outPath, { encoding: 'utf8' });

  let resolvedCols = cols;
  let headerWritten = false;
  let exportedRows = 0;

  try {
    await index.forEachRecord((rec) => {
      if (format === 'jsonl') {
        if (cols && rec.parsed && typeof rec.parsed === 'object' && !Array.isArray(rec.parsed)) {
          const projected = {};
          for (const col of cols) {
            const v = getByPath(rec.parsed, col);
            if (v !== undefined) projected[col] = v;
          }
          stream.write(`${JSON.stringify(projected)}\n`);
        } else {
          stream.write(`${rec.raw}\n`);
        }
        exportedRows++;
        return exportedRows < maxRows;
      }

      const obj = rec.parsed && typeof rec.parsed === 'object' && !Array.isArray(rec.parsed)
        ? rec.parsed
        : { _raw: rec.raw };

      if (!resolvedCols) {
        resolvedCols = Object.keys(obj);
        if (resolvedCols.length === 0) resolvedCols = ['_raw'];
      }

      if (!headerWritten) {
        if (format === 'csv') {
          stream.write(`${resolvedCols.map(csvCell).join(',')}\n`);
        } else if (format === 'markdown') {
          stream.write(`| ${resolvedCols.map(mdCell).join(' | ')} |\n`);
          stream.write(`| ${resolvedCols.map(() => '---').join(' | ')} |\n`);
        }
        headerWritten = true;
      }

      const values = resolvedCols.map((col) => getByPath(obj, col));
      if (format === 'csv') {
        stream.write(`${values.map(csvCell).join(',')}\n`);
      } else {
        stream.write(`| ${values.map(mdCell).join(' | ')} |\n`);
      }

      exportedRows++;
      return exportedRows < maxRows;
    }, { filterQuery: options.filterQuery, maxRecords: maxRows });
  } finally {
    await new Promise((resolve, reject) => {
      stream.on('error', reject);
      stream.end(resolve);
    });
  }

  return { exportedRows, outPath, format };
}

module.exports = {
  profileJsonl,
  exportRecords,
  csvCell
};
