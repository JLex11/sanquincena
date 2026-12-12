#!/usr/bin/env bash
set -euo pipefail
experiment=$(cd "$(dirname "$0")" && pwd)
root=$(git -C "$experiment" rev-parse --show-toplevel)
engine="$root/Modules/LocalAssistantModel/cpp"
src=${1:?llama.cpp sources}
lib=${2:?directory containing libllama.so}
out=${3:?scratch directory}
mkdir -p "$out"
for model in base fast title combo; do
  case "$model" in
    base) cp "$engine/LlamaEngine.cpp" "$out/$model.cpp" ;;
    fast) patch=fast-forward ;;
    title) patch=lookup ;;
    combo) patch=combined ;;
  esac
  if [[ "$model" != base ]]; then
    patch --batch --fuzz=0 -o "$out/$model.cpp" "$engine/LlamaEngine.cpp" < "$experiment/$patch.patch"
  fi
  "${CXX:-g++}" -O3 -std=c++20 -I"$engine" -I"$src/include" -I"$src/ggml/include" \
    "$out/$model.cpp" "$experiment/run.cpp" -L"$lib" -Wl,-rpath,"$(realpath "$lib")" \
    -lllama -lggml -lggml-base -o "$out/$model"
done
