# JSONL Stream & Eval Diff — Large NDJSON Viewer

Open multi-GB `.jsonl`, `.ndjson`, OpenAI/Anthropic batch files, and LLM evaluation logs inside VS Code **without crashing or freezing your editor**.

## Why JSONL Stream Studio?

Standard text editors load an entire file into memory. A 500MB–2GB `.jsonl` log or LLM evaluation dataset freezes VS Code or triggers the *"File is too large"* block.

**JSONL Stream Studio** scans raw newline byte offsets lazily in 256KB binary chunks and reads only the rows currently on screen — opening gigabyte-scale files in milliseconds using minimal RAM and **100% local processing**.

---

## Features

### Free Forever
- **Multi-GB Streaming Table & JSON Inspector:** O(1) paginated navigation over arbitrarily large `.jsonl` / `.ndjson` files.
- **Safe Structured Queries:** Filter by plain text, `/regex/i`, or structured expressions without leaving VS Code:
  - `status == "error" && latency_ms > 500`
  - `usage.total_tokens >= 1000 || model icontains "gemini"`
  - `error exists`
- **Live Tail (`tail -f`):** Watch actively growing log or batch output files update incrementally.
- **Malformed Line Resilience:** Highlights broken JSON lines without crashing the file viewer.
- **100% Private:** Zero telemetry, zero cloud uploads.

### Pro Features (\$5/month or \$15 one-time Lifetime)
- **Side-by-Side LLM Eval & Batch Diff:** Compare Baseline vs. Candidate `.jsonl` files matched by `id`, `custom_id`, or line index. Automatically computes field diffs, numeric score/latency deltas, win/loss counts, and copies clean **Markdown Diff Reports** for PRs.
- **Full-File Schema & Metric Profiler:** Inspect field presence %, null rates, top categorical values, and `min / avg / p50 / p95 / max` latency/token/score distributions across the entire file. (Free tier previews first 200 rows.)
- **Unlimited Streaming Export:** Export filtered subsets and chosen nested columns cleanly to **CSV**, **JSONL**, or **Markdown** tables. (Free tier exports up to 50 rows.)

---

## Quick Start

1. Right-click any `.jsonl` or `.ndjson` file in Explorer and choose **JSONL Stream: Open Large JSONL/NDJSON File**, or click the table icon (`Stream View`) in the top-right editor bar.
2. To compare two evaluation runs, run **JSONL Stream: Compare Two JSONL / Eval Files (Diff)** from the Command Palette (`Ctrl+Shift+P`).
3. To unlock Pro, run **JSONL Stream: Activate Pro License Key** or click **Unlock Pro** inside the viewer.

## Privacy

See [PRIVACY.md](./PRIVACY.md). Everything runs locally on your machine; network access is used solely when you enter a Polar.sh license key.
