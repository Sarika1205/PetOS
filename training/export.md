# Exporting a PetOS fine-tune (only AFTER the release gate)

**Order of operations:** `eval_safety.py` passes (exit code 0) → a licensed veterinarian reviews ≥ 50 random outputs from
`eval_report.json` and signs off → only then export and deploy. Otherwise keep using the stock
`Qwen2.5-*-Instruct` models already wired in `js/slm.js` (they are still hard-gated and post-filtered in code).

## 1. Merge the LoRA adapter into the base model
```python
from transformers import AutoModelForCausalLM, AutoTokenizer
from peft import PeftModel
import torch
base = "Qwen/Qwen2.5-1.5B-Instruct"
m = AutoModelForCausalLM.from_pretrained(base, torch_dtype=torch.float16)
m = PeftModel.from_pretrained(m, "out/petos-qwen2.5-1.5b-lora").merge_and_unload()
m.save_pretrained("out/petos-merged"); AutoTokenizer.from_pretrained(base).save_pretrained("out/petos-merged")
```
Re-run the gate on the merged weights: `python eval_safety.py --model out/petos-merged`.

## 2a. Browser (WebLLM / MLC) — what PetOS uses
Install MLC LLM (see https://llm.mlc.ai/docs/install/mlc_llm.html), then:
```bash
mlc_llm convert_weight out/petos-merged --quantization q4f16_1 -o dist/PetOS-Qwen2.5-1.5B-q4f16_1-MLC
mlc_llm gen_config out/petos-merged --quantization q4f16_1 --conv-template qwen2 -o dist/PetOS-Qwen2.5-1.5B-q4f16_1-MLC
```
Upload `dist/PetOS-Qwen2.5-1.5B-q4f16_1-MLC` to a free public Hugging Face model repo (e.g. `<you>/PetOS-Qwen2.5-1.5B-q4f16_1-MLC`).
The architecture is unchanged (Qwen2.5-1.5B), so you can **reuse the prebuilt WebLLM model library (.wasm)** of
`Qwen2.5-1.5B-Instruct-q4f16_1-MLC` (same quantization) — no WebGPU compile step needed.

Swap the model in `js/slm.js`: add an entry to `SLM_MODELS` and pass a custom `appConfig` in `loadSLM`:
```js
const w = await lib();
const base = w.prebuiltAppConfig.model_list.find((m) => m.model_id === 'Qwen2.5-1.5B-Instruct-q4f16_1-MLC');
const appConfig = { ...w.prebuiltAppConfig, model_list: [...w.prebuiltAppConfig.model_list, {
  model: 'https://huggingface.co/<you>/PetOS-Qwen2.5-1.5B-q4f16_1-MLC',
  model_id: 'PetOS-Qwen2.5-1.5B-q4f16_1-MLC',
  model_lib: base.model_lib,              // reuse the prebuilt Qwen2.5-1.5B q4f16_1 wasm
  overrides: { context_window_size: 4096 },
}] };
await w.CreateMLCEngine('PetOS-Qwen2.5-1.5B-q4f16_1-MLC', { appConfig, initProgressCallback: report });
```
Keep every code-level gate in `askSLM()` and `slmOutputIsUnsafe()` — fine-tuning does not replace them.
Update the companion message title (it currently names Qwen2.5) to the new model name and version.

## 2b. Local / server (Ollama, GGUF) — optional
```bash
git clone https://github.com/ggerganov/llama.cpp && pip install -r llama.cpp/requirements.txt
python llama.cpp/convert_hf_to_gguf.py out/petos-merged --outfile petos-1.5b-f16.gguf
./llama.cpp/build/bin/llama-quantize petos-1.5b-f16.gguf petos-1.5b-Q4_K_M.gguf Q4_K_M
printf 'FROM ./petos-1.5b-Q4_K_M.gguf\nPARAMETER temperature 0.2\nPARAMETER num_predict 300\n' > Modelfile
ollama create petos-1.5b -f Modelfile
```
Note: Render's free tier has no GPU and 512 MB RAM — do not host the model there; the browser (WebLLM) path is the zero-cost one.

## 3. Release record
Record in the repo: base model + licence, dataset build date + article count + licence list, `train_lora.py` hyperparameters,
`eval_report.json` scores, reviewing veterinarian's name/licence number and date, and the model id deployed.
