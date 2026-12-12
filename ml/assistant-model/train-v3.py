"""Run the packaged LoRA trials with identical initialization and sampling seeds."""
import gc
import json
from pathlib import Path
import subprocess
import sys
import time
from zipfile import ZipFile, ZIP_DEFLATED

import torch
from google.colab import files, userdata

subprocess.run([sys.executable, "-m", "pip", "install", "-q",
                "transformers==4.57.3", "peft==0.18.0", "accelerate>=1.6,<2"], check=True)
from transformers import AutoModelForCausalLM, AutoTokenizer, get_cosine_schedule_with_warmup, set_seed
from peft import LoraConfig, get_peft_model

ROOT = Path(__file__).resolve().parent
MODEL = "google/gemma-3-270m-it"
SEED = 621
EPOCHS = 3
BATCH = 16
ACCUMULATION = 2
PROMPTS = json.loads((ROOT / "prompts.json").read_text())


def rows(mode, split):
    path = ROOT / f"{mode}-{split}.jsonl"
    return [json.loads(line) for line in path.read_text().splitlines()]


def prompt(mode, row):
    return f"<bos><start_of_turn>user\n{PROMPTS[mode]}\n\n{row['input']}<end_of_turn>\n<start_of_turn>model\n"


def train(mode, tokenizer, token):
    set_seed(SEED)
    out = ROOT / "results" / mode
    out.mkdir(parents=True, exist_ok=True)
    base = AutoModelForCausalLM.from_pretrained(
        MODEL, token=token, dtype=torch.bfloat16, attn_implementation="sdpa"
    ).to("cuda")
    model = get_peft_model(base, LoraConfig(
        task_type="CAUSAL_LM", r=32, lora_alpha=64, lora_dropout=0.05,
        target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    ))
    examples = rows(mode, "train")
    prompts = tokenizer([prompt(mode, row) for row in examples], add_special_tokens=False).input_ids
    targets = tokenizer([row["output"] + "<end_of_turn>" for row in examples],
                        add_special_tokens=False).input_ids
    if max(len(x)+len(y) for x, y in zip(prompts, targets)) > 512:
        raise ValueError("Training sample exceeds context")
    optimizer = torch.optim.AdamW((p for p in model.parameters() if p.requires_grad),
                                  lr=2e-4, weight_decay=0.01, fused=True)
    steps = (len(examples) + BATCH * ACCUMULATION - 1) // (BATCH * ACCUMULATION)
    schedule = get_cosine_schedule_with_warmup(optimizer, 20, steps * EPOCHS)
    start = time.monotonic()
    model.train()
    for epoch in range(EPOCHS):
        order = torch.randperm(len(examples), generator=torch.Generator().manual_seed(SEED + epoch))
        for step, group in enumerate(order.split(BATCH * ACCUMULATION), 1):
            optimizer.zero_grad(set_to_none=True)
            for indices in group.split(BATCH):
                # Right-align answers to compute the large vocabulary logits only on
                # the completion. Left padding never contributes to the loss.
                ids = indices.tolist()
                width = max(len(targets[i]) for i in ids)
                sequences, labels = [], []
                for i in ids:
                    sequences.append({"input_ids": prompts[i] + targets[i][:-1]})
                    labels.append([-100] * (width - len(targets[i])) + targets[i])
                batch = tokenizer.pad(sequences, return_tensors="pt").to("cuda")
                with torch.autocast("cuda", dtype=torch.bfloat16):
                    logits = model(**batch, use_cache=False, logits_to_keep=width).logits
                    loss = torch.nn.functional.cross_entropy(
                        logits.flatten(0, 1), torch.tensor(labels, device="cuda").flatten())
                (loss * (len(ids) / len(group))).backward()
                del logits
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            if step == 1 or step % 40 == 0 or step == steps:
                print(mode, epoch + 1, step, "/", steps, "loss", round(loss.item(), 4),
                      "seconds", int(time.monotonic() - start), flush=True)
        model.save_pretrained(out)
    model.eval()
    evaluation = rows(mode, "eval")
    with torch.inference_mode(), (out / "predictions.jsonl").open("w") as results:
        for offset in range(0, len(evaluation), 32):
            group = evaluation[offset:offset+32]
            batch = tokenizer([prompt(mode, row) for row in group], padding=True,
                              add_special_tokens=False, return_tensors="pt").to("cuda")
            generated = model.generate(**batch, max_new_tokens=96, do_sample=False,
                                       eos_token_id=tokenizer.convert_tokens_to_ids("<end_of_turn>"))
            answers = tokenizer.batch_decode(generated[:, batch.input_ids.shape[1]:], skip_special_tokens=True)
            for row, answer in zip(group, answers):
                print(json.dumps({"id": row["id"], "prediction": answer.strip()}), file=results)
    print(mode, "completed", len(evaluation), flush=True)


def main():
    # Colab can display runpy's module globals. Keep credentials local.
    token = userdata.get("HF_TOKEN")
    tokenizer = AutoTokenizer.from_pretrained(MODEL, token=token, padding_side="left")
    modes = list(PROMPTS)
    if modes not in (["compact", "positional"], ["v31"]):
        raise ValueError("Unknown experiment")
    for mode in modes:
        train(mode, tokenizer, token)
        gc.collect()
        torch.cuda.empty_cache()
    archive = ROOT / ("results-v31.zip" if modes == ["v31"] else "results-v3.zip")
    with ZipFile(archive, "w", ZIP_DEFLATED) as bundle:
        for path in (ROOT / "results").rglob("*"):
            if path.is_file():
                bundle.write(path, path.relative_to(ROOT / "results"))
    print(archive, flush=True)
    if modes != ["v31"]:
        files.download(str(archive))


if __name__ == "__main__":
    main()
