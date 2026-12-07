# JSONL Stream & Eval Diff — Large NDJSON Viewer

Open multi-GB `.jsonl`, `.ndjson`, OpenAI/Anthropic/Gemini batch outputs, and LLM evaluation logs inside VS Code **without freezing or hitting the "File is too large" editor limit**.

![JSONL Stream Studio Preview](https://raw.githubusercontent.com/kienggggg/jsonl-stream-studio/main/media/preview.png)

> **Try it right now without installing:** [Free Offline Browser Viewer](https://kienggggg.github.io/jsonl-stream-studio/app.html) (100% local in your browser, zero uploads) · [Project Homepage](https://kienggggg.github.io/jsonl-stream-studio/)

---

## Why JSONL Stream Studio?

Standard text editors load an entire document into memory. Opening a 500MB–2GB `.jsonl` log or LLM evaluation dataset crashes or locks up VS Code.

**JSONL Stream Studio** scans raw newline byte offsets lazily in 256KB binary chunks and reads only the rows on screen — opening gigabyte-scale files in milliseconds using minimal RAM and **100% local processing**.

---

## Free vs Pro

| Capability | Free | Pro |
| --- | --- | --- |
| Multi-GB `.jsonl` / `.ndjson` Streaming Table & JSON Inspector | Unlimited | Unlimited |
| Safe Structured Queries (`status == "error" && latency_ms > 500`), `/regex/i`, text | Unlimited | Unlimited |
| Live Tail (`tail -f`) for actively growing log/batch files | Unlimited | Unlimited |
| Malformed JSON Line Resilience (never crashes on bad lines) | Unlimited | Unlimited |
| **Side-by-Side LLM Eval & Batch Diff** (join by `id`, score/latency deltas, Markdown report) | Interactive Demo | **Unlimited Local Files** |
| **Schema & Metric Profiler** (presence %, null count, `min/avg/p50/p95/max`, top values) | First 200 rows | **Full Multi-GB File** |
| **Streaming Export** (`.csv`, filtered `.jsonl`, Markdown table with nested columns) | First 50 rows | **Unlimited Rows** |

- **Pro Monthly:** ~\$5/month (`₫125,000`) — [Get Pro Monthly](https://buy.polar.sh/polar_cl_gyFwilgnZknmmobX2fYGpYq6bJAvCqfvrgpks42X4tJ)
- **Pro Lifetime (Launch Deal):** ~\$10 one-time (`₫250,000`) — [Get Lifetime License](https://buy.polar.sh/polar_cl_z46upQwCGa687zVOkO2aKCDzq91PcCtNEfyrP4SYRcG)

---

## Structured Query Examples

```text
status == "error" && latency_ms > 500
usage.total_tokens >= 1000 || model icontains "gemini"
choices[0].message.role == "assistant" && error exists
/timeout|rate_limit/i
```

## Quick Start

1. Right-click any `.jsonl` or `.ndjson` file in Explorer → **JSONL Stream: Open Large JSONL/NDJSON File**, or click the table icon in the top-right editor bar.
2. Run **JSONL Stream: Compare Two JSONL / Eval Files (Diff)** from the Command Palette (`Ctrl+Shift+P`).
3. To unlock Pro, click **Unlock Pro** inside the viewer or run **JSONL Stream: Activate Pro License Key**.

## Privacy

See [PRIVACY.md](./PRIVACY.md). All file parsing, querying, diffing, and exporting run **100% locally** on your machine. Network access occurs solely when activating or validating a Polar.sh Pro license key.
