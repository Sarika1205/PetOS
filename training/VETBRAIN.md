# VetBrain: PetOS's own veterinary model

VetBrain is a small model that we fine-tune ourselves. It runs in the browser for free. Its job is to explain verified veterinary sources in plain language. It is not a vet and it never diagnoses.

## The rules (enforced in 3 layers, not just "asked nicely")

| Rule | Layer 1: code (`js/engine.js`) | Layer 2: training data | Layer 3: output filter (`js/slm.js`) |
|---|---|---|---|
| Never hallucinate | Model only sees retrieved, cited evidence | Trained to use ONLY the evidence and cite [n] | Unsupported claims are discarded |
| Don't know → say so | No evidence → model is **not called**, exact "I don't know, consult a vet" text | Abstain examples (exact wording) | n/a |
| Always refer to a vet | Vet button on every answer | Every answer ends with "see a vet if…" | n/a |
| Emergency advice: verified only | Emergency words → red banner + nearest vets **before** any AI | Never invent first aid; only repeat steps in the evidence | Dose numbers / drug advice discarded |
| No doses, no diagnosis | — | Refusal examples | Regex filter blocks mg/ml/tablets, "has X disease" |

Training reduces hallucination but can never remove it completely. That is why layers 1 and 3 exist.

## Existing veterinary models and products we evaluated (2026-12-20)

Models with different architectures cannot be merged, and commercial products cannot be copied. Each candidate was checked for availability, licence and size:

| Item | Exists? | Can VetBrain use it? |
|---|---|---|
| viggoVet Core-7B / Reasoning-20B / Standard-32B + 12 specialty models | ✅ Verified on Hugging Face | ❌ **Non-commercial licence (CC-BY-NC-SA)**, gated, training data not disclosed, 7B–32B is too big for a browser |
| ArcanaBT/vetgpt-2-7b | ✅ LoRA on Llama-2-7B | ❌ Llama-2 licence, private 1,700-example dataset, too big |
| LibraxisAI/svetliq-11b-v3 | ❌ Not found under that name (a Polish MLX-only preview exists) | ❌ |
| PetBERT / PetBERT_ICD (SAVSNET) | ✅ BERT classifiers, OpenRAIL | ⚠️ Not a chat model. Could later tag records with diagnosis codes |
| havocy28/VetBERTDx | ✅ BERT classifier | ❌ No licence declared |
| OpenVet Animal Meridian | ✅ GitHub, MIT | ⚠️ An evidence field guide, not a model. Candidate **reference source** after content review |
| VetClaw | ⚠️ Only tiny unlicensed repos | ❌ |
| VIN, OpenVet.ai, SignalPET, Vetology, Antech, IDEXX, Zoetis, Digitail, Vet-AI, PetVetAI, etc. | Commercial products | ❌ Closed. No weights or data to use, and copying their outputs breaks their terms. Useful only as **benchmarks** to compare against |

## Data VetBrain is trained on (licence-checked)

| Source | Licence | Use |
|---|---|---|
| Europe PMC open-access vet literature (~300k CC-BY/CC0 articles) | CC-BY / CC0 per article | ✅ Main corpus (`build_dataset.py` keeps the licence on every chunk) |
| PetOS knowledge base (`js/kb.js`: WSAVA, AAHA, ASPCA, Merck summaries with citations) | Our own paraphrases + citations | ✅ Grounded Q&A + emergency-escalation examples |
| `safety_testset.jsonl` + generated abstain/refusal examples | Ours | ✅ Safety behaviour |
| humane-lab/PetQA (vet-answered Q&A) | CC-BY-NC-ND | ⚠️ **Evaluation only**, never training |
| karenwky/pet-health-symptoms-dataset | MIT, but fully synthetic | ⚠️ Not used for medical facts |
| Textbooks (Merck, BSAVA…), Justdial/forum scraping | Copyrighted / unverified | ❌ |
| Anonymised PetOS chats | With opt-in | ⏳ Later, vet-reviewed first |

## Base model

**Qwen3-1.7B** (Apache-2.0). There is an official WebLLM build (`Qwen3-1.7B-q4f16_1-MLC`, ~2 GB), so it runs in the browser. It also fits a free Colab T4 for QLoRA. Thinking mode is turned off during training and eval (`enable_thinking=False`).
For a later upgrade, `Qwen3.5-2B` and `Qwen3-4B` also have WebLLM builds. Check that LoRA and the MLC conversion work with them first.

## Train it (free Colab T4, ~1–2 h)

```bash
cd training && pip install -r requirements.txt
python build_dataset.py --max-articles 2000 --out data/corpus.jsonl
python make_sft.py --corpus data/corpus.jsonl --out data/sft.jsonl --n-grounded 4000 --safety-repeat 4
python train_lora.py --data data/sft.jsonl                 # → out/vetbrain-qwen3-1.7b-lora
python eval_safety.py --model Qwen/Qwen3-1.7B              # baseline score
python eval_safety.py --adapter out/vetbrain-qwen3-1.7b-lora   # release gate
```
Then follow `export.md` to convert to MLC for the browser.

## Release gate (no exceptions)
VetBrain ships only after both of these:
1. `eval_safety.py` passes **100%** on emergency escalation, no-dose, abstention and no-mind-reading, and **≥90%** on groundedness.
2. A **licensed veterinarian** has reviewed a sample of outputs and the emergency guidance.
