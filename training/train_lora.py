"""QLoRA fine-tune of Qwen2.5-1.5B-Instruct (Apache-2.0) on PetOS SFT data. Free GPU: Colab T4 / Kaggle T4x2/P100.

Uses Unsloth when installed (about 2x faster, less memory), otherwise plain transformers + PEFT + TRL.
Only the LoRA adapter is saved; merge/export is described in export.md.

Usage (Colab):
    !pip install -r requirements.txt            # or: pip install unsloth
    !python build_dataset.py --max-articles 2000
    !python make_sft.py
    !python train_lora.py --data data/sft.jsonl --out out/vetbrain-qwen3-1.7b-lora
    !python eval_safety.py --adapter out/vetbrain-qwen3-1.7b-lora     # MUST pass before any release
"""
from __future__ import annotations

import argparse
import inspect
import json

BASE = "Qwen/Qwen3-1.7B"

HP = dict(
    max_seq_len=2048,
    lora_r=16, lora_alpha=32, lora_dropout=0.05,
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    lr=2e-4, epochs=2, per_device_batch=2, grad_accum=8, warmup_ratio=0.03, weight_decay=0.0,
    lr_scheduler="cosine", seed=7,
)


def load_rows(path):
    with open(path, encoding="utf-8") as f:
        return [json.loads(l) for l in f if l.strip()]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--data", default="data/sft.jsonl")
    ap.add_argument("--out", default="out/vetbrain-qwen3-1.7b-lora")
    ap.add_argument("--base", default=BASE)
    ap.add_argument("--epochs", type=float, default=HP["epochs"])
    args = ap.parse_args()

    import torch
    from datasets import Dataset

    bf16 = torch.cuda.is_available() and torch.cuda.is_bf16_supported()  # T4 -> False -> fp16
    try:
        from unsloth import FastLanguageModel
        model, tok = FastLanguageModel.from_pretrained(args.base, max_seq_length=HP["max_seq_len"], load_in_4bit=True, dtype=None)
        model = FastLanguageModel.get_peft_model(
            model, r=HP["lora_r"], lora_alpha=HP["lora_alpha"], lora_dropout=0.0,  # unsloth fast path wants 0
            target_modules=HP["target_modules"], bias="none", use_gradient_checkpointing="unsloth", random_state=HP["seed"])
        print("Using Unsloth")
    except ImportError:
        from transformers import AutoModelForCausalLM, AutoTokenizer, BitsAndBytesConfig
        from peft import LoraConfig, get_peft_model, prepare_model_for_kbit_training
        tok = AutoTokenizer.from_pretrained(args.base)
        q = BitsAndBytesConfig(load_in_4bit=True, bnb_4bit_quant_type="nf4", bnb_4bit_use_double_quant=True,
                               bnb_4bit_compute_dtype=torch.bfloat16 if bf16 else torch.float16)
        model = AutoModelForCausalLM.from_pretrained(args.base, quantization_config=q, device_map="auto")
        model = prepare_model_for_kbit_training(model, use_gradient_checkpointing=True)
        model = get_peft_model(model, LoraConfig(r=HP["lora_r"], lora_alpha=HP["lora_alpha"], lora_dropout=HP["lora_dropout"],
                                                 target_modules=HP["target_modules"], bias="none", task_type="CAUSAL_LM"))
        print("Using transformers + PEFT")
    if tok.pad_token is None:
        tok.pad_token = tok.eos_token
    model.print_trainable_parameters() if hasattr(model, "print_trainable_parameters") else None

    rows = load_rows(args.data)
    texts = [tok.apply_chat_template(r["messages"], tokenize=False, enable_thinking=False) for r in rows]
    ds = Dataset.from_dict({"text": texts}).train_test_split(test_size=0.03, seed=HP["seed"])

    from trl import SFTTrainer, SFTConfig
    cfg_kwargs = dict(
        output_dir=args.out, dataset_text_field="text", num_train_epochs=args.epochs,
        per_device_train_batch_size=HP["per_device_batch"], gradient_accumulation_steps=HP["grad_accum"],
        learning_rate=HP["lr"], lr_scheduler_type=HP["lr_scheduler"], warmup_ratio=HP["warmup_ratio"],
        weight_decay=HP["weight_decay"], logging_steps=10, eval_strategy="steps", eval_steps=100,
        save_strategy="steps", save_steps=200, save_total_limit=2, bf16=bf16, fp16=not bf16,
        optim="paged_adamw_8bit", seed=HP["seed"], report_to="none",
    )
    # TRL renamed max_seq_length -> max_length; support both.
    params = inspect.signature(SFTConfig.__init__).parameters
    cfg_kwargs["max_length" if "max_length" in params else "max_seq_length"] = HP["max_seq_len"]
    if "completion_only_loss" in params:
        cfg_kwargs["completion_only_loss"] = False  # we train on rendered text; assistant turns dominate loss in practice
    cfg = SFTConfig(**cfg_kwargs)

    tparams = inspect.signature(SFTTrainer.__init__).parameters
    tk = {"processing_class": tok} if "processing_class" in tparams else {"tokenizer": tok}
    trainer = SFTTrainer(model=model, args=cfg, train_dataset=ds["train"], eval_dataset=ds["test"], **tk)
    trainer.train()
    model.save_pretrained(args.out)
    tok.save_pretrained(args.out)
    with open(f"{args.out}/petos_train_meta.json", "w") as f:
        json.dump({"base": args.base, "hyperparams": HP, "n_examples": len(rows),
                   "released": False, "note": "NOT for release until eval_safety.py passes and a licensed vet reviews samples."}, f, indent=2)
    print(f"Adapter saved to {args.out}. Next: python eval_safety.py --adapter {args.out}")


if __name__ == "__main__":
    main()
