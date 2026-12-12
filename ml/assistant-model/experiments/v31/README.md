# Ensayos aislados del motor v3.1

Estos parches se aplican por separado a copias de `LlamaEngine.cpp`. La app mantiene su motor original. Se comparan la base, Fast-Forward, Prompt Lookup con normalización de iniciales OCR y la combinación. Las mediciones históricas están en [ENTRENAMIENTO-V3.md](../../ENTRENAMIENTO-V3.md).

## Reproducción en Linux

Desde la raíz del proyecto, usar Bun, GNU patch, un compilador C++20, CMake y llama.cpp en la revisión indicada en `Modules/LocalAssistantModel/android/nitro-ui.cmake` (`cbd1574123ad169b0cb8aaa6f0d477728418db36` en estos ensayos). Definir `LLAMA_SRC` con la ruta absoluta de esas fuentes y `GGUF` con la ruta absoluta al [Q8 publicado](https://github.com/JLex11/sanquincena/releases/download/local-model-v3.1/sanquincena-gemma3-270m-v31-q8_0.gguf).

```bash
set -euo pipefail
exp=ml/assistant-model/experiments/v31
out=$(mktemp -d)
echo "$out"
echo "80f43ff3af2b43418429c2be82b8b7fd32597dbf51c2897369c75333ae5e9f44  $GGUF" | sha256sum -c -
ln -s "$GGUF" "$out/v31.gguf"
cmake -S "$LLAMA_SRC" -B "$out/build" -DCMAKE_BUILD_TYPE=Release -DBUILD_SHARED_LIBS=ON
cmake --build "$out/build" --target llama -j4
bash "$exp/build.sh" "$LLAMA_SRC" "$out/build/bin" "$out"
if [[ ! -f ml/assistant-model/data/v31/v31-eval.jsonl ]]; then
  bun ml/assistant-model/prepare-v3.ts --v31
fi
bun "$exp/prepare.mjs" "$out"
(
  cd "$out"
  n=0
  for order in 'base fast combo title' 'fast title base combo' 'title combo fast base' 'combo base title fast'; do
    n=$((n+1))
    for k in $order; do
      "./$k" cases >"${k}cases$n.tsv" 2>"${k}cases$n.log"
    done
  done
  for k in base combo; do
    for part in 0 1; do
      "./$k" "pcinput$part" >"pc$k$part.tsv" 2>"pc$k$part.log"
    done
  done
)
bun "$exp/summary.mjs" "$out" > "$out/report.json"
```

Cada ejecución precalienta el prefijo. Los tiempos se expresan en ms y el RSS máximo en KiB. El informe compara texto, estado, errores y campos financieros frente a la base. Para resumir solo las cuatro rondas de 60 casos, añadir `4` al comando de resumen antes de la redirección. Para las 905 entradas completas, añadir `pc`. El hardware influye en tiempos y predicciones.
