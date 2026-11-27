'use strict';

const fs = require('fs');
const { compileQuery } = require('./queryFilter');

const DEFAULT_CHUNK_BYTES = 256 * 1024;
const INITIAL_CAPACITY = 4096;

/**
 * Checks whether a byte slice is purely ASCII whitespace (plus optional leading UTF-8 BOM).
 * @param {Buffer} buf
 * @param {number} start
 * @param {number} end
 * @returns {boolean}
 */
function isBlankSlice(buf, start, end) {
  let i = start;
  if (end - i >= 3 && buf[i] === 0xef && buf[i + 1] === 0xbb && buf[i + 2] === 0xbf) {
    i += 3;
  }
  while (i < end) {
    const b = buf[i];
    if (b !== 0x20 && b !== 0x09 && b !== 0x0d && b !== 0x0a) {
      return false;
    }
    i++;
  }
  return true;
}

/**
 * Dynamically growing numeric vector backed by Float64Array so 1M lines use ~16MB RAM.
 */
class ByteVector {
  constructor(initialCapacity = INITIAL_CAPACITY) {
    this.data = new Float64Array(initialCapacity);
    this.length = 0;
  }

  push(val) {
    if (this.length >= this.data.length) {
      const next = new Float64Array(this.data.length * 2);
      next.set(this.data);
      this.data = next;
    }
    this.data[this.length++] = val;
  }

  get(index) {
    return this.data[index];
  }

  pop() {
    if (this.length > 0) {
      this.length--;
    }
  }
}

/**
 * Streaming byte-offset index over a JSONL/NDJSON file.
 * Supports multi-GB files with O(1) random page access and incremental tailing.
 */
class JsonlIndex {
  /**
   * @param {string} filePath
   */
  constructor(filePath) {
    this.filePath = filePath;
    this.offsets = new ByteVector();
    this.lengths = new ByteVector();
    this.fileSize = 0;
    this.scanCursor = 0;
    this.lastLineTerminated = true;
    this.indexDurationMs = 0;
  }

  get count() {
    return this.offsets.length;
  }

  /**
   * Builds the byte index from scratch.
   * @param {{ chunkSize?: number, onProgress?: (bytesRead: number, totalBytes: number) => void }} [options]
   * @returns {Promise<{ count: number, fileSize: number, indexDurationMs: number }>}
   */
  async build(options = {}) {
    this.offsets = new ByteVector();
    this.lengths = new ByteVector();
    this.scanCursor = 0;
    this.lastLineTerminated = true;

    const t0 = Date.now();
    const stat = await fs.promises.stat(this.filePath);
    this.fileSize = stat.size;
    if (stat.size === 0) {
      this.indexDurationMs = Date.now() - t0;
      return { count: 0, fileSize: 0, indexDurationMs: this.indexDurationMs };
    }

    await this._scanRange(0, stat.size, options);
    this.indexDurationMs = Date.now() - t0;
    return {
      count: this.count,
      fileSize: this.fileSize,
      indexDurationMs: this.indexDurationMs
    };
  }

  /**
   * Incrementally indexes bytes appended since the last scan (`tail -f`).
   * Re-scans the last record if it lacked a trailing newline.
   * @returns {Promise<{ appendedCount: number, truncated: boolean, fileSize: number }>}
   */
  async tailIncremental() {
    const stat = await fs.promises.stat(this.filePath);
    if (stat.size < this.fileSize) {
      // File was truncated/replaced: full rebuild
      await this.build();
      return { appendedCount: this.count, truncated: true, fileSize: this.fileSize };
    }
    if (stat.size === this.fileSize) {
      return { appendedCount: 0, truncated: false, fileSize: this.fileSize };
    }

    const prevCount = this.count;
    let resumeFrom = this.scanCursor;
    if (!this.lastLineTerminated && this.count > 0) {
      resumeFrom = this.offsets.get(this.count - 1);
      this.offsets.pop();
      this.lengths.pop();
    }

    this.fileSize = stat.size;
    await this._scanRange(resumeFrom, stat.size, {});
    return {
      appendedCount: Math.max(0, this.count - prevCount),
      truncated: false,
      fileSize: this.fileSize
    };
  }

  /**
   * Scans file byte range [startOffset, endOffset) for newline boundaries.
   * @private
   */
  async _scanRange(startOffset, endOffset, options) {
    const chunkSize = options.chunkSize || DEFAULT_CHUNK_BYTES;
    const handle = await fs.promises.open(this.filePath, 'r');
    const buf = Buffer.allocUnsafe(chunkSize);
    let filePos = startOffset;
    let lineStart = startOffset;
    let lineHasNonSpace = false;
    let atLineHead = true;
    let bomState = startOffset === 0 ? 0 : 3;

    try {
      while (filePos < endOffset) {
        const toRead = Math.min(chunkSize, endOffset - filePos);
        const { bytesRead } = await handle.read(buf, 0, toRead, filePos);
        if (bytesRead === 0) break;

        let idx = 0;
        while (idx < bytesRead) {
          const nlIdx = buf.indexOf(0x0a, idx);
          if (nlIdx === -1 || nlIdx >= bytesRead) {
            if (!lineHasNonSpace && !isBlankSlice(buf, idx, bytesRead)) {
              lineHasNonSpace = true;
            }
            break;
          }

          const lineEndByte = filePos + nlIdx;
          if (!lineHasNonSpace && !isBlankSlice(buf, idx, nlIdx)) {
            lineHasNonSpace = true;
          }
          if (lineHasNonSpace) {
            const len = lineEndByte - lineStart;
            if (len > 0) {
              this.offsets.push(lineStart);
              this.lengths.push(len);
            }
          }

          lineStart = lineEndByte + 1;
          lineHasNonSpace = false;
          atLineHead = true;
          bomState = 3;
          idx = nlIdx + 1;
        }

        if (atLineHead && bomState < 3) {
          bomState = 3;
          atLineHead = false;
        }

        filePos += bytesRead;
        if (options.onProgress) {
          options.onProgress(filePos, endOffset);
        }
      }

      if (lineStart < endOffset && lineHasNonSpace) {
        this.offsets.push(lineStart);
        this.lengths.push(endOffset - lineStart);
        this.lastLineTerminated = false;
      } else {
        this.lastLineTerminated = true;
      }
      this.scanCursor = endOffset;
    } finally {
      await handle.close();
    }
  }

  /**
   * Reads a single decoded record by 0-based line record index.
   * @param {fs.promises.FileHandle} handle
   * @param {number} index
   * @returns {Promise<{ index: number, raw: string, parsed: unknown, error: string|null }>}
   */
  async _readOneWithHandle(handle, index) {
    const offset = this.offsets.get(index);
    const byteLen = this.lengths.get(index);
    const buf = Buffer.allocUnsafe(byteLen);
    const { bytesRead } = await handle.read(buf, 0, byteLen, offset);
    let slice = buf.subarray(0, bytesRead);

    // Trim trailing CR
    if (slice.length > 0 && slice[slice.length - 1] === 0x0d) {
      slice = slice.subarray(0, slice.length - 1);
    }
    // Strip UTF-8 BOM on first record
    if (index === 0 && slice.length >= 3 && slice[0] === 0xef && slice[1] === 0xbb && slice[2] === 0xbf) {
      slice = slice.subarray(3);
    }

    const raw = slice.toString('utf8');
    try {
      const parsed = JSON.parse(raw);
      return { index, raw, parsed, error: null };
    } catch (err) {
      return { index, raw, parsed: null, error: err instanceof Error ? err.message : 'Invalid JSON' };
    }
  }

  /**
   * Reads a contiguous page of records in O(pageSize) seeks.
   * @param {number} startIndex
   * @param {number} limit
   * @returns {Promise<{ index: number, raw: string, parsed: unknown, error: string|null }[]>}
   */
  async readPage(startIndex, limit) {
    if (this.count === 0 || startIndex >= this.count) {
      return [];
    }
    const safeStart = Math.max(0, startIndex);
    const end = Math.min(this.count, safeStart + Math.max(1, limit));
    const results = [];
    const handle = await fs.promises.open(this.filePath, 'r');
    try {
      for (let i = safeStart; i < end; i++) {
        results.push(await this._readOneWithHandle(handle, i));
      }
    } finally {
      await handle.close();
    }
    return results;
  }

  /**
   * Reads records at specific arbitrary record indices (e.g., search hit indices).
   * @param {number[]} indices
   * @returns {Promise<{ index: number, raw: string, parsed: unknown, error: string|null }[]>}
   */
  async readByIndices(indices) {
    if (!indices || indices.length === 0) return [];
    const results = [];
    const handle = await fs.promises.open(this.filePath, 'r');
    try {
      for (const idx of indices) {
        if (idx >= 0 && idx < this.count) {
          results.push(await this._readOneWithHandle(handle, idx));
        }
      }
    } finally {
      await handle.close();
    }
    return results;
  }

  /**
   * Streams indexed records to find matching record indices without keeping non-matches in RAM.
   * @param {string} query
   * @param {{ maxMatches?: number, startFrom?: number, signal?: AbortSignal }} [options]
   * @returns {Promise<{ matchedIndices: number[], totalScanned: number, truncated: boolean, mode: string }>}
   */
  async searchIndices(query, options = {}) {
    const compiled = compileQuery(query);
    if (compiled.mode === 'all') {
      const cap = options.maxMatches || this.count;
      const out = [];
      for (let i = 0; i < Math.min(cap, this.count); i++) out.push(i);
      return { matchedIndices: out, totalScanned: this.count, truncated: this.count > cap, mode: 'all' };
    }

    const maxMatches = options.maxMatches || 5000;
    const startFrom = Math.max(0, options.startFrom || 0);
    const matchedIndices = [];
    let truncated = false;
    let totalScanned = 0;

    const handle = await fs.promises.open(this.filePath, 'r');
    try {
      for (let i = startFrom; i < this.count; i++) {
        if (options.signal && options.signal.aborted) {
          break;
        }
        const rec = await this._readOneWithHandle(handle, i);
        totalScanned++;
        const ok = compiled.mode === 'structured'
          ? (rec.parsed !== null && compiled.test(rec.parsed, rec.raw))
          : compiled.test(rec.parsed, rec.raw);
        if (ok) {
          matchedIndices.push(i);
          if (matchedIndices.length >= maxMatches) {
            truncated = i + 1 < this.count;
            break;
          }
        }
      }
    } finally {
      await handle.close();
    }

    return { matchedIndices, totalScanned, truncated, mode: compiled.mode };
  }

  /**
   * Iterates sequentially over records without loading the file into RAM.
   * @param {(rec: { index: number, raw: string, parsed: unknown, error: string|null }) => (boolean|void|Promise<boolean|void>)} visitor
   * @param {{ filterQuery?: string, maxRecords?: number }} [options]
   */
  async forEachRecord(visitor, options = {}) {
    const compiled = options.filterQuery ? compileQuery(options.filterQuery) : null;
    const maxRecords = options.maxRecords || Infinity;
    let visited = 0;

    const handle = await fs.promises.open(this.filePath, 'r');
    try {
      for (let i = 0; i < this.count; i++) {
        const rec = await this._readOneWithHandle(handle, i);
        if (compiled && compiled.mode !== 'all') {
          const match = compiled.mode === 'structured'
            ? (rec.parsed !== null && compiled.test(rec.parsed, rec.raw))
            : compiled.test(rec.parsed, rec.raw);
          if (!match) continue;
        }
        visited++;
        const keepGoing = await visitor(rec);
        if (keepGoing === false || visited >= maxRecords) {
          break;
        }
      }
    } finally {
      await handle.close();
    }
  }
}

/**
 * Collects top-level columns (and shallow nested paths if objects) from a sample of records.
 * @param {{ parsed: unknown }[]} records
 * @param {number} [maxCols]
 * @returns {string[]}
 */
function inferColumns(records, maxCols = 40) {
  const counts = new Map();
  for (const rec of records) {
    if (rec && rec.parsed && typeof rec.parsed === 'object' && !Array.isArray(rec.parsed)) {
      for (const key of Object.keys(rec.parsed)) {
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    }
  }
  return Array.from(counts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, maxCols)
    .map(([key]) => key);
}

module.exports = {
  JsonlIndex,
  inferColumns
};
