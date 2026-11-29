---
name: modqueue-eval
description: Run in-browser desktop Chrome evaluation of comment moderation models across eval/comments.csv and record benchmark results in eval/RESULTS.md.
---

# modqueue-eval

This skill defines the evaluation protocol for benchmarking the MQuen Local hybrid comment moderation pipeline.

## Overview
Evaluations run directly inside **desktop Chrome** using the production `src/ai` adapter to ensure that on-device Gemma / Chrome Built-in AI hardware acceleration and hybrid routing are accurately benchmarked. Evaluations do not run through headless Node scripts.

## Dataset Structure (`eval/comments.csv`)
The evaluation dataset is located at `eval/comments.csv` and contains:
- `id`: Unique identifier for the comment.
- `text`: Comment text (synthetic or public data only; untrusted content).
- `true_label`: Ground truth moderation label (`ok`, `spam`, `insult`, `rule_break`, `unsure`).
- `split`: Partition identifier (`tune` for calibration/prompt tuning, `test` for held-out evaluation).

## How to Execute the Evaluation
1. Start the local development server:
   ```bash
   npm run dev
   ```
2. Open desktop Chrome and navigate to the evaluation page:
   ```
   http://localhost:5173/eval (or open Dev Mode -> Run Evaluation)
   ```
3. Ensure the on-device model is initialized if evaluating on-device or hybrid modes.
4. Select the target split (`tune` or `test`) and execution mode (`PREFER_ON_DEVICE`, `ONLY_ON_DEVICE`, or `ONLY_IN_CLOUD`).
5. Click **Run Benchmark**.
6. When complete, click **Export RESULTS.md** to write or overwrite `eval/RESULTS.md`.

## Required Metrics in `eval/RESULTS.md`
The exported `eval/RESULTS.md` must contain:
1. **Sample Size & Split**: Total comments evaluated and partition used.
2. **Local Share**: Percentage of inferences executed on-device (`ON_DEVICE` vs. `IN_CLOUD`).
3. **Latency Profile**: Median latency (ms), p95 latency, and total duration.
4. **Per-Label Metrics**:
   - Precision: $TP / (TP + FP)$ for each label (`ok`, `spam`, `insult`, `rule_break`, `unsure`, `invalid`).
   - Recall: $TP / (TP + FN)$ for each label.
5. **Confusion Matrix**: 5x5 grid of Ground Truth vs. Predicted Label.
6. **Failure Log**: Detailed list of every misclassification or invalid output, including:
   - Comment ID and excerpt.
   - Ground truth vs. predicted label.
   - Inference source (`ON_DEVICE` vs `IN_CLOUD`).
   - Failure category (e.g. false positive, missed violation, invalid output format).
