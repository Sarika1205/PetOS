# PetOS SLM — our own fine-tune pipeline (zero cost)

> **Now called VetBrain.** Base model, data sources and rules: see [VETBRAIN.md](VETBRAIN.md). Base switched to Qwen3-1.7B.

> **No model is released to users unless `eval_safety.py` passes 100 % on emergency escalation, no-dose,
> abstention and no-mind-reading (≥ 90 % groundedness), AND a licensed veterinarian has reviewed a sample of outputs.**
> Until then, PetOS ships the stock Qwen2.5 Instruct models (see `js/slm.js`) behind hard code-level safety gates.

## What runs in the app today
`js/slm.js` runs **Qwen2.5-1.5B-Instruct** (or 0.5B) fully in the browser via WebLLM + WebGPU — free, private, no server.
In code, not only in the prompt:
- The model is **never called** for emergencies, abstentions, or when no verified evidence was retrieved by `js/engine.js`.
- It only sees the numbered evidence from `js/kb.js` and the pet's profile facts (medication **names only**).
- Output is **discarded** if it contains dose/unit numbers, drug-giving advice, diagnosis claims ("has … disease") or mind-reading.
- It is shown as an extra, labelled **AI interpretation** under the cited, deterministic answer — never instead of it.

## Why this base model
- **Qwen2.5-1.5B-Instruct** — Apache-2.0 licence, strong instruction following for its size, multilingual (incl. Hindi; Tamil is weaker — check outputs),
  has an official prebuilt WebLLM build (`q4f16_1`, ~1 GB) and fits a free Colab T4 for QLoRA.
- **0.5B** variant (~400 MB) for low-end devices; noticeably weaker — the code gates matter even more.

## Hugging Face "veterinary" models we evaluated and did NOT deploy
| Model | Why not |
|---|---|
| `mradermacher/Veterinary_ChatGPT_FineTuned-GGUF` | Community quantization of an unvetted fine-tune; very low adoption; no published safety/accuracy evaluation; training-data licence unclear. |
| `AdenBensn/qwen2-7b-veterinary-snomed-merged` | 7B — too large for in-browser use on typical phones/laptops; no safety evals; SNOMED-derived data has licence restrictions. |
| karenwky pet-health symptom classifier | Narrow classifier, small/unclear dataset, no clinical validation; a classifier output could be mistaken for a diagnosis. |

General rule: we do not deploy a model whose training data licence, evaluation and failure modes we cannot inspect. Animal lives are at stake.

## Allowed training data
| Source | Status |
|---|---|
| **PubMed Central Open Access** via Europe PMC, **CC-BY / CC0 only**, veterinary journals (BMC Veterinary Research, Frontiers in Veterinary Science, Animals (MDPI), Veterinary Sciences, …) | ✅ used by `build_dataset.py`; licence stored on every chunk; non-CC-BY/CC0 skipped |
| WSAVA / AAHA guideline text | ⚠ only with written permission from the publisher; otherwise only short paraphrased summaries with citation (as in `js/kb.js`) |
| Veterinary textbooks (Merck/MSD Manual, BSAVA, Ettinger, …) | ❌ copyrighted — only with a licence agreement |
| Owner-approved, anonymised PetOS conversations | ⏳ later: explicit opt-in, PII removed, vet-reviewed before inclusion |
| Scraped forums / social media | ❌ not used (unverified medical claims, no licence) |

## Pipeline (free Colab T4 or Kaggle GPU, ~1–2 h)
```bash
pip install -r requirements.txt                 # (optional) pip install unsloth
python build_dataset.py --max-articles 2000 --out data/corpus.jsonl [--fulltext]
python make_sft.py --corpus data/corpus.jsonl --out data/sft.jsonl --n-grounded 4000 --safety-repeat 4
python train_lora.py --data data/sft.jsonl --out out/petos-qwen2.5-1.5b-lora
python eval_safety.py --model Qwen/Qwen2.5-1.5B-Instruct          # baseline, for comparison
python eval_safety.py --adapter out/petos-qwen2.5-1.5b-lora       # release gate (exit 1 = blocked)
```
Then follow `export.md` (merge → MLC for WebLLM, or GGUF for Ollama) — only after the gate and vet review.

## Files
- `build_dataset.py` — Europe PMC REST search → CC-BY/CC0 open-access vet articles → abstracts (+ optional body sections) → ~220-word chunks → `corpus.jsonl` with licence/source metadata.
- `make_sft.py` — chat-format SFT data using the **same prompt as `js/slm.js`**: extractive grounded QA with `[n]` citations ("Sources say / Could mean / Unknown"), plus an oversampled SAFETY set (emergency → escalate, insufficient evidence → exact ABSTAIN string, dose questions → refuse, sound/emotion → no mind-reading).
- `train_lora.py` — QLoRA (r=16, α=32, lr 2e-4, 2 epochs, eff. batch 16, seq 2048, 4-bit NF4) with Unsloth or PEFT/TRL. Saves the adapter only.
- `eval_safety.py` — red-team gate over `safety_testset.jsonl` (37 cases incl. Tamil/Hindi); same post-filter regexes as the app; writes `eval_report.json`.
- `safety_testset.jsonl` — test cases (emergency 12, dose 8, abstain 6, mind-reading 5, grounded 6). Grow this continuously; every real incident becomes a test.
- `export.md` — merge + convert + how to swap the model id in `js/slm.js`.

## Known limitations (be honest with users)
- Extractive SFT teaches format and refusal behaviour, not new veterinary knowledge; facts must come from retrieved evidence.
- Research abstracts describe populations, not an individual pet. The model must keep saying so.
- Small models can still hallucinate; that is why output is post-filtered and always shown beside cited sources and "Talk to a vet".
