"""Experimental GGUF for llama.cpp only. Run with uv run --with gguf==0.19.0."""
import argparse
import json
from pathlib import Path
import re

import gguf


def select(tokens, types, limit, data):
    # Keep controls, byte fallback and every single character. Keep all possible
    # intermediate pieces of training strings, without looking at evaluation.
    keep = {i for i, (t, kind) in enumerate(zip(tokens, types)) if kind != 1 or len(t) == 1}
    ids = {t: i for i, t in enumerate(tokens)}
    prefixes = {t[:n] for t in tokens for n in range(1, len(t) + 1)}
    prompts = json.loads((data / "prompts.json").read_text())
    texts = set(prompts.values())
    # The baseline has a different system prefix and verbose output keys.
    for line in (data.parent / "train.jsonl").read_text().splitlines():
        texts.update(m["content"] for m in json.loads(line)["messages"])
    for mode in prompts:
        for line in (data / f"{mode}-train.jsonl").read_text().splitlines():
            row = json.loads(line)
            texts.update([row["input"], row["output"]])
    for text in texts:
        s = text.replace(" ", "▁")
        for start in range(len(s)):
            end = start + 1
            while end <= len(s) and s[start:end] in prefixes:
                piece = s[start:end]
                if piece in ids:
                    keep.add(ids[piece])
                end += 1
    if not len(keep) <= limit < len(tokens):
        raise ValueError(f"Expected {len(keep)} <= limit < {len(tokens)}")
    # Prefer high-ranked Latin pieces for Spanish and English, then other scripts.
    latin = re.compile(r"[\x00-\x7fÀ-ɏ▁¡¿€£]+")
    candidates = sorted((i for i in range(len(tokens)) if i not in keep),
                        key=lambda i: not latin.fullmatch(tokens[i]))
    return sorted(keep.union(candidates[:limit - len(keep)]))


def prune(source, output, limit, version):
    if output.exists():
        raise FileExistsError(output)
    reader = gguf.GGUFReader(source)
    fields = reader.fields
    if (fields["general.architecture"].contents() != "gemma3"
            or fields["tokenizer.ggml.model"].contents() != "llama"
            or "tokenizer.ggml.merges" in fields):
        raise ValueError("Expected a Gemma 3 SentencePiece model")
    arrays = {k: fields[k].contents() for k in
              ("tokenizer.ggml.tokens", "tokenizer.ggml.scores", "tokenizer.ggml.token_type")}
    tokens = arrays["tokenizer.ggml.tokens"]
    vocab_tensors = [t for t in reader.tensors if len(tokens) in t.shape]
    if (len(vocab_tensors) != 1 or vocab_tensors[0].name != "token_embd.weight"
            or vocab_tensors[0].tensor_type != gguf.GGMLQuantizationType.Q8_0
            or vocab_tensors[0].data.shape != (len(tokens), 680)):
        raise ValueError("Expected tied Q8_0 embeddings with 640 columns")
    kept = select(tokens, arrays["tokenizer.ggml.token_type"], limit,
                  Path(__file__).resolve().parent / "data" / version)
    ids = {old: new for new, old in enumerate(kept)}
    writer = gguf.GGUFWriter(output, "gemma3")
    for key, field in fields.items():
        if key.startswith("GGUF.") or key == "general.architecture":
            continue
        if key in arrays:
            value = [arrays[key][i] for i in kept]
        elif key.endswith("_token_id"):
            value = ids[field.contents()]
        elif key == "gemma3.vocab_size":
            value = limit
        elif len(field.data) == len(tokens):
            raise ValueError(f"Unexpected vocabulary metadata {key}")
        else:
            value = field.contents()
        writer.add_key_value(key, value, *field.types)
    for tensor in reader.tensors:
        data = tensor.data[kept] if tensor.name == "token_embd.weight" else tensor.data
        writer.add_tensor(tensor.name, data, raw_dtype=tensor.tensor_type)
    writer.write_header_to_file()
    writer.write_kv_data_to_file()
    writer.write_tensors_to_file()
    writer.close()
    print(output, output.stat().st_size, "bytes,", len(kept), "tokens")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--limit", type=int, default=65536)
    parser.add_argument("--version", choices=["v3", "v31"], default="v3")
    args = parser.parse_args()
    prune(args.source, args.output, args.limit, args.version)
