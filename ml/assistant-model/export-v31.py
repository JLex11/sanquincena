"""Merge and convert the v3.1 adapter using the app's llama.cpp revision."""
import gc
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
from zipfile import ZipFile

from huggingface_hub import hf_hub_download
from peft import PeftModel
import torch
from transformers import AutoModelForCausalLM

ROOT = Path(__file__).resolve().parent
BASE = "google/gemma-3-270m-it"
COMMIT = "cbd1574123ad169b0cb8aaa6f0d477728418db36"


def main():
    repo = ROOT / "llama.cpp"
    if not (repo / "convert_hf_to_gguf.py").exists():
        subprocess.run(["git", "init", "-q", str(repo)], check=True)
        subprocess.run(["git", "fetch", "-q", "--depth", "1",
                        "https://github.com/ggml-org/llama.cpp.git", COMMIT], cwd=repo, check=True)
        subprocess.run(["git", "checkout", "-q", COMMIT], cwd=repo, check=True)
    if subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=repo, text=True).strip() != COMMIT:
        raise ValueError("Wrong llama.cpp revision")
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", "sentencepiece",
                    "safetensors", "gguf==0.19.0"], check=True)
    folder = ROOT / "merged"
    base = AutoModelForCausalLM.from_pretrained(BASE, local_files_only=True, dtype=torch.float32)
    merged = PeftModel.from_pretrained(base, ROOT / "results/v31").merge_and_unload(safe_merge=True)
    merged.save_pretrained(folder)
    del merged, base
    gc.collect()
    for name in ("tokenizer.model", "tokenizer.json", "tokenizer_config.json",
                 "special_tokens_map.json", "added_tokens.json", "chat_template.jinja"):
        shutil.copyfile(hf_hub_download(BASE, name, local_files_only=True), folder / name)
    dest = ROOT / "sanquincena-gemma3-270m-v31-q8_0.gguf"
    conversion = subprocess.run([sys.executable, str(repo / "convert_hf_to_gguf.py"),
                                 str(folder), "--outfile", str(dest), "--outtype", "q8_0"],
                                capture_output=True, text=True)
    if conversion.returncode:
        raise RuntimeError(conversion.stderr[-1800:])
    bundle = ROOT / "sanquincena-results-v31.zip"
    with ZipFile(bundle, "w") as z:
        z.write(dest, dest.name)
        z.write(ROOT / "results-v31.zip", "results-v31.zip")
    for path in (dest, bundle):
        with path.open("rb") as f:
            print(path.name, path.stat().st_size, hashlib.file_digest(f, "sha256").hexdigest(), flush=True)
    print(bundle, flush=True)


if __name__ == "__main__":
    main()
