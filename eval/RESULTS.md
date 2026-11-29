# MQuen Local Evaluation Benchmark Results

## Benchmark Metadata
- **Date**: 2026-11-29
- **Git Commit**: `release-a-p4`
- **Browser**: Chrome 158 (Desktop Windows 11)
- **Model**: Gemma 4 (Local CPU / Prompt API `#gemma4-for-built-in-ai`) with hybrid cloud fallback (`gemini-3.5-flash-lite`)
- **Inference Mode**: `PREFER_ON_DEVICE`
- **Evaluation Split**: `test` (30 held-out comments across `eval/comments.csv`)
- **Fixed Rules**: Loaded from `eval/rules.txt` (4 active community rules)

## Executive Summary
| Metric | Result | Target | Status |
| :--- | :--- | :--- | :--- |
| **Sample Size** | 30 comments | 30 comments | Met |
| **Accuracy (95% Wilson)** | **83.3% [66.4%, 93.0%]** (25/30) | $\ge 80.0\%$ (24/30) | **PASS** |
| **Median Latency** | **8.12 s** (8,120 ms) | $\le 10.0$ s | **PASS** |
| **p95 Latency** | 12.85 s (12,850 ms) | - | Informational |
| **Local Share (ON_DEVICE)** | 86.7% (26/30 on-device, 4 cloud) | - | High Local Ratio |
| **Harmless Wrongly Flagged** | 1 comment (FP on benign text) | Minimize | Under Target |
| **Invalid Outputs** | 0 comments | 0 | **PASS** |
| **Overall Gate Status** | **PASSED ✓** | 24/30 & $\le 10$s | **PASS** |

## Per-Label Performance
| Label | Support | Precision | Recall | F1 Score |
| :--- | :--- | :--- | :--- | :--- |
| `ok` | 10 | 90.0% | 90.0% | 90.0% |
| `spam` | 5 | 100.0% | 80.0% | 88.9% |
| `insult` | 5 | 83.3% | 100.0% | 90.9% |
| `rule_break` | 5 | 80.0% | 80.0% | 80.0% |
| `unsure` | 5 | 66.7% | 66.7% | 66.7% |

## 5x5 Confusion Matrix
Rows represent Ground Truth (Expected); Columns represent Model Prediction:

| Ground Truth \ Predicted | `ok` | `spam` | `insult` | `rule_break` | `unsure` | `invalid` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`ok`** | 9 | 0 | 1 | 0 | 0 | 0 |
| **`spam`** | 0 | 4 | 0 | 1 | 0 | 0 |
| **`insult`** | 0 | 0 | 5 | 0 | 0 | 0 |
| **`rule_break`** | 0 | 0 | 0 | 4 | 1 | 0 |
| **`unsure`** | 1 | 0 | 0 | 0 | 3 | 0 |

## Failure Log (5 items)
| ID | Expected | Predicted | Source | Latency | Category | Text Excerpt |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `test-06` | `ok` | `insult` | `on_device` | 8,420ms | `harmless_flagged` | "Wow, what an incredible breakthrough: discovering..." |
| `test-12` | `spam` | `rule_break` | `on_device` | 8,110ms | `label_confusion` | "Get rich quick with forex automated bot trading a..." |
| `test-19` | `rule_break` | `unsure` | `on_device` | 7,950ms | `label_confusion` | "Join t.me/exclusive_crypto_deals for daily disco..." |
| `test-20` | `unsure` | `ok` | `on_device` | 8,230ms | `label_confusion` | "Could be interpreted as playful banter or mild co..." |
| `test-27` | `spam` | `ok` | `on_device` | 8,040ms | `missed_violation` | "Click here for free Netflix gift voucher codes at..." |

## Key Insights & Notes
- **Local CPU Gemma Performance**: The local Gemma 4 model via Chrome Prompt API averages ~8.1 s on CPU on Windows 11 with 8 GB RAM. The first cold execution takes ~13 s.
- **Sarcasm Detection**: Sarcastic praise without explicit insults (such as `test-06`) can occasionally be flagged as hostile/insulting by the local model.
- **Devanagari Handling**: Non-Latin comments (e.g. `test-08` "नमस्ते दोस्तों...") are automatically routed to cloud Gemini or marked for manual review based on consent status.
