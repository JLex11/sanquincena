# Modelo local v3.1 y experimentos de salida compacta

Android ofrece [v3.1 Q8 podado](https://github.com/JLex11/sanquincena/releases/tag/local-model-v3.1) de forma predeterminada. La actualización requiere una compilación con el nuevo instalador nativo. En Perfil → Asistente local, pulsar «Actualizar» si está instalada la versión anterior. La URL oficial migra automáticamente y se conservan las fuentes personalizadas. Los experimentos anteriores describen el proceso de selección.

Comparar el contrato v2 con un formato de salida más corto para reducir los tokens de generación en teléfonos. Ejemplo ilustrativo para «gasté 45 mil en almuerzo»:

```json
{"i":1,"a":45000,"c":2,"t":"Almuerzo"}
```

En este ejemplo, 1 representa crear un gasto y 2 representa Comida. Los códigos son provisionales. Antes de entrenar:

1. Definir un diccionario versionado por tarea para CHAT, INBOX y RECEIPT. Conservar dirección, moneda, fechas, estado de pago, rechazos y campos opcionales. Evitar códigos derivados del orden de un array.
2. Compartir el codificador del dataset y el decodificador de la app. Comprobar ida y vuelta contra el contrato actual, incluidos los valores ausentes. Rechazar códigos desconocidos y validar el objeto expandido antes de sugerirlo. Asociar versión y SHA del modelo para mantener la lectura de v2.
3. Contar tokens con el tokenizador de Gemma. Comparar con v2 en las mismas entradas reservadas, incluidos errores reales anonimizados, montos en letras, horizontes y OCR ruidoso. Separar entrenamiento y evaluación.
4. Medir p50 y p95 de generación y tiempo total, en frío y caliente, en A20 y POCO. Comparar precisión de monto, dirección, categoría, fecha, rechazos y esquema por tarea. Adoptar el formato solo si reduce la latencia sin degradar los campos financieros ni las reglas de confirmación.

## Evidencia de v2 en teléfonos físicos · 11 de diciembre de 2026

En el POCO X8 Pro, generar los 47 tokens del gasto de almuerzo tomó **732,197 de 836,344 ms (87,5 %)** con el prefijo en caché. El procesamiento de la entrada tomó 104,147 ms. Ese porcentaje corresponde a una consulta. En las seis consultas en caliente, la generación representó el 80,6 % del tiempo acumulado en el POCO y el 66,1 % en el A20.

| Equipo | Hilos de CPU | Microbatch | Mediana caliente (6 casos) | Entrada del almuerzo | Generación del almuerzo |
| --- | ---: | ---: | ---: | ---: | ---: |
| POCO X8 Pro | 4 | 256 | 950 ms | 104 ms | 732 ms |
| Samsung A20 | 2 | 64 | 3.121 ms | 561 ms | 1.954 ms |

Se ejecutó directamente el motor C++ con llama.cpp `cbd157412`, ARMv8-A genérico, contexto de 512 tokens, generación greedy y límite de 96 tokens. El microbatch de 64 fue una variante experimental. Se midió una ronda por configuración con dos casos de cada tarea. Los tiempos excluyen carga del modelo, cola, interfaz y reconocimiento OCR. Los dos equipos recuperaron el total de $55.460 del restaurante pero cambiaron «El Fogón Paisa» por «El Fogón Palestina». Incluir exactitud de comercio en la evaluación.

Modelo de referencia: `sanquincena-gemma3-270m-v2-q8_0.gguf`, SHA-256 `a041484d33352c5c751e4ea597d6ba2e0192a1ceec6e15fb2f15e1000cb4ba11`.

### Caso de control para repetir después del entrenamiento

Usar el prefijo de sistema de la versión correspondiente y repetir esta entrada tras el calentamiento:

```text
[CHAT] today=2026-12-11 pockets=Principal,Nequi
gaste 45000 en almuerzo
```

Salida v2 observada y resultado esperado después de expandir la salida compacta:

```json
{"intent":"create_movement","kind":"expense","title":"Almuerzo","amount":45000,"category":"Comida","date":"2026-12-11","paid":true}
```

El ejemplo compacto inicial omite la fecha y el estado de pago. Exigir que el decodificador los recupere sin ambigüedad o incluirlos en la salida. Añadir casos de contraste con «ayer» y «pendiente de pago».

Para aislar el efecto del formato, entrenar dos variantes con los mismos ejemplos, semilla y parámetros, cambiando solo la representación de salida y las instrucciones correspondientes. Alternar ambas en cada teléfono con los mismos hilos, microbatch, cuantización y límites. Registrar tokens, tiempos de entrada y generación, errores de esquema y vencimientos por separado. Contar también las respuestas incompletas. El 87,5 % mide la fracción de tiempo dedicada a generar y no predice el ahorro de v3.

## Experimento reproducible del 11 de diciembre

1. Desde la raíz ejecutar `bun run ml/assistant-model/prepare-v3.ts`. Comprueba la ida y vuelta de ambos formatos en 7.470 ejemplos de entrenamiento y 845 de evaluación. Agrupa por cuerpo normalizado para evitar que un cambio de fecha, bolsillo o emisor filtre una frase a entrenamiento.
2. En una sesión nueva de GPU de Colab, subir `ml/assistant-model/data/v3/sanquincena-v3.zip` a Archivos y ejecutar solo la celda «Experimento v3» del cuaderno de entrenamiento. Necesita acceso al modelo base mediante el secreto HF_TOKEN. Los dos ensayos usan Gemma 3 270M IT, LoRA de rango 32, semilla 621, lote efectivo de 32 y tres épocas.
3. Extraer `results-v3.zip` en `ml/assistant-model/models/v3/`. Ejecutar `bun run ml/assistant-model/evaluate-v3.ts ml/assistant-model/models/v3`. El informe compara el objeto expandido completo y cuenta errores de esquema, respuestas ausentes y campos inventados. Cada campo usa como denominador los casos en que aparece en la referencia o en la predicción validada.
4. La siguiente celda exporta Q8 con llama.cpp `cbd157412`. Extraer los GGUF en el mismo directorio y ejecutar `bun run ml/assistant-model/bench-v3.ts ml/assistant-model/models/v3`. La muestra incluye 14 regresiones y 20 ejemplos adicionales por tarea. Con `--all` se evalúan los 845. Requiere el binario local `.llama-bin/llama-server`.

El contrato de `src/domain/localModel/v3.ts` conserva la fecha y el indicador de pago cuando se conocen. Por ejemplo, `[1,45000,2,"Almuerzo","2026-12-11",true]` indica un gasto pagado. Un hueco interior usa `null`, como en `[11,null,60]` para proyectar 60 días. El código inicial se interpreta en el contexto de cada tarea.

### Tokens por respuesta esperada

Medición de JSON sin espacios con `/tokenize` de llama.cpp, tokenizador de Gemma sin tokens especiales. Las tres columnas representan las mismas 845 etiquetas de referencia. Las cifras excluyen el prompt y los tiempos de inferencia.

| Medición | Claves largas | Compacto | Posicional |
| --- | ---: | ---: | ---: |
| Media CHAT | 32,71 | 27,41 | 19,13 |
| Media INBOX | 37,41 | 33,71 | 24,06 |
| Media RECEIPT | 48,70 | 43,79 | 30,57 |
| Media total | 37,06 | 32,24 | 22,63 |
| p50 / p95 | 47 / 54 | 41 / 48 | 29 / 34 |

### Poda experimental de v2 Q8

Con los JSONL de entrenamiento v2 y v3 generados, ejecutar desde `ml/assistant-model` en una ruta de salida nueva.

```bash
uv run --with gguf==0.19.0 prune-q8.py models/sanquincena-gemma3-270m-v2-q8_0.gguf models/experimental-v2-q8-64k-prefix.gguf
bun run bench-gguf.ts --model models/experimental-v2-q8-64k-prefix.gguf
```

Se conservaron controles, bytes, caracteres individuales y piezas de los textos de entrenamiento y prefijos. El resto prioriza piezas latinas por orden del vocabulario. La matriz ligada se recorta por filas sin recuantizar. Una primera prueba omitiendo el corpus v2 dejó solo 10/15 esquemas válidos fuera de distribución. Con ambos corpus, los tres prefijos conservan su segmentación. Comparando los textos de los tokens se mantuvieron 843/845 entradas v3 y 845/845 salidas compactas de referencia. Cambiaron la segmentación de «MORA» en el OCR y la de «Moto» y el enlace anonimizado de Uber.

Una ronda secuencial en PC con `bench-gguf.ts`, cuatro hilos y caché de prefijo, dio los siguientes resultados. Los 15 casos adicionales miden validez del esquema. La prueba de 60 mide esquema, intención o estado, monto y categoría, con 20 ejemplos por tarea. La exactitud de comercio y el soporte en inglés requieren pruebas independientes.

| Modelo v2 | Bytes | p50 | p95 | Esquema en 60 | Esquema en 15 adicionales |
| --- | ---: | ---: | ---: | ---: | ---: |
| Q8 original | 291.545.312 | 1.094 ms | 1.368 ms | 60/60 | 15/15 |
| Q8 con 65.536 tokens | 152.803.136 | 763 ms | 1.129 ms | 60/60 | 15/15 |

SHA-256 del prototipo podado `1c0347ece0e70a7c4079c50d7ed6ca76bf6e6fcdbcd5f91fefe1fc424783fdff`. Estas cifras de PC no establecen el ahorro en los teléfonos.

### Comparación de adaptadores en Colab

NVIDIA L4, tres épocas, decodificación greedy y límite de 96 tokens. Cada fila cuenta una entrada con su contexto, así que varias fechas de una misma frase pesan varias veces. La exactitud exige igualdad de todos los campos expandidos.

| Adaptador | Entrenamiento | Esquema válido | Exactas | CHAT | INBOX | RECEIPT | Regresiones |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Compacto | 433 s | 811/845 | 780/845 | 433/466 | 179/211 | 168/168 | 14/14 |
| Posicional | 422 s | 835/845 | 772/845 | 425/466 | 179/211 | 168/168 | 14/14 |

Ambos acertaron las dos consultas «finde», la oferta de Uber, «dos millones y medio», el horizonte de dos meses y el comercio «El Fogón Paisa». El compacto generó 19 veces `non_transaction` en lugar de `not_transaction` para un mensaje de soporte. Ambos fallaron las 13 variantes de una oferta de crédito preaprobado. El posicional la convirtió cuatro veces en un reembolso de $2.000.000. El Buzón descarta esa oferta antes de la inferencia. El compacto produjo dos fechas con día 00 y el posicional una. El validador las rechaza.

Para la siguiente iteración conviene diversificar los mensajes negativos por emisor y redacción, contrastar oferta con desembolso, y añadir cambios de mes, año y pago recurrente. Reservar nuevas familias de frases para evaluación independiente. Mantener la validación del monto y la confirmación del usuario.

### Q8 local en PC

Una ronda por archivo, CPU de cuatro hilos, contexto 512, prefijo en caché y calentamiento. Cada variante utilizó las mismas 74 entradas y produjo 74 respuestas válidas según el esquema. Las medidas incluyen la llamada HTTP local. Los modelos podados se guardan en `models/v3/pruned/` con los mismos nombres que en `models/v3/`.

| Variante | MiB | Tokens medios | p50 | p95 | Exactas | Regresiones |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Compacto | 278,0 | 35,23 | 706 ms | 1.076 ms | 70/74 | 13/14 |
| Posicional | 278,0 | 25,09 | 548 ms | 733 ms | 73/74 | 14/14 |
| Compacto 65.536 | 145,7 | 35,19 | 505 ms | 842 ms | 71/74 | 14/14 |
| Posicional 65.536 | 145,7 | 25,09 | 364 ms | 643 ms | 73/74 | 14/14 |

El compacto completo agregó «Restaurante» al comercio. En ambos posicionales la única diferencia fue `chat-534`, con «fui por tanqueada de la moto y me salieron 55 lucas» etiquetado como pendiente. La plantilla «fui por» se combinó con `paid:false` en 62 filas de entrenamiento y 12 de evaluación. Corregir la selección de plantilla y las frecuencias sin expresión en una nueva versión del conjunto, conservando las referencias originales para reproducir esta corrida.

En una prueba adicional de las 13 ofertas de crédito preaprobado, ambos posicionales Q8 devolvieron tres transacciones falsas y diez respuestas inválidas. Los compactos rechazaron las 13, aunque confundieron 11 con OTP. Estas entradas están fuera de la muestra de 74. Mantener v2 en producción y evaluar por separado el posicional podado en CHAT y RECEIPT. No activar el posicional en INBOX hasta resolver los falsos movimientos.

| SHA-256 | Archivo |
| --- | --- |
| `92f727c33a6c064bc6d3d119140f32f336d1de30ebaca9b90264a1410a108102` | Compacto |
| `92903018a41ae7b39260e7a74796911e84a7360569a288898bf1ed5ef184702d` | Posicional |
| `c230d26f243d7c2948aefdcf22054928f20134ca7d5af61c3322e551744624a6` | Compacto 65.536 |
| `686f7064fe069052ca4f5008eed81c28f01997b261b2359681b8309e5598b91a` | Posicional 65.536 |

## v3.1 posicional

La versión `v31` mantiene los campos y posiciones de las transacciones. En Buzón y OCR el rechazo es `[0,código]`. CHAT conserva `[0]` para intención desconocida. Seleccionar el decodificador de la versión instalada explícitamente. Los formatos v3 anteriores siguen usando motivos textuales.

| Tarea | Códigos de rechazo |
| --- | --- |
| INBOX | 1 otp, 2 marketing, 3 login, 4 reminder, 5 balance_only, 6 statement, 7 not_transaction, 8 invalid_amount |
| RECEIPT | 9 not_receipt, 10 no_amount, 11 empty |

Se agregaron 852 filas de entrenamiento y 60 de evaluación mediante `examples-v31.ts`. La comparación conserva las 845 referencias anteriores en el mismo orden. Pedro Luis Gomez y los demás nombres reservados del nuevo conjunto solo se usan en evaluación. La validez de un código se comprueba por tarea. Un motivo válido aún puede representar una clasificación equivocada.

Desde la raíz del repositorio, preparar el archivo con `bun run ml/assistant-model/prepare-v3.ts --v31`. En una sesión GPU nueva, subir `ml/assistant-model/data/v31/sanquincena-v31.zip` desde el panel Archivos del cuaderno de Colab y ejecutar solo la celda v3.1. Descargar `sanquincena-results-v31.zip`, verificar el SHA-256 impreso por Colab y extraer su contenido y el ZIP interno en `ml/assistant-model/models/v31`.

Para comparar desde `ml/assistant-model` con los datos locales de entrenamiento v2 disponibles, usar un directorio de salida nuevo.

```bash
bun run evaluate-v3.ts models/v31 --v31
mkdir -p models/v31/pruned
uv run --with gguf==0.19.0 prune-q8.py models/v31/sanquincena-gemma3-270m-v31-q8_0.gguf models/v31/pruned/sanquincena-gemma3-270m-v31-q8_0.gguf --version v31
bun run bench-v3.ts models/v3/pruned --baseline-v31 --all
bun run bench-v3.ts models/v31/pruned --v31 --all
```

Las dos últimas órdenes usan las 905 entradas de v3.1 con el prefijo y contrato correspondientes a cada GGUF. La opción `--focus` en lugar de `--all` limita la prueba a las regresiones, a las 60 filas nuevas y a los mensajes de crédito preaprobado y soporte que fallaron en v3.

### Resultados del 11 de diciembre de 2026

Se entrenó v3.1 durante tres épocas con 8.322 ejemplos en una L4. Las métricas comparan las predicciones decodificadas con la referencia completa antes de aplicar las reglas de la app. Las 60 filas nuevas vienen del mismo generador que el refuerzo de entrenamiento. En las 845 referencias originales los aciertos pasaron de 774 a 797.

| Métrica | v3 Q8 podado | v3.1 antes de cuantizar | v3.1 Q8 podado |
| --- | ---: | ---: | ---: |
| Respuestas válidas | 876/905 | 901/905 | 901/905 |
| Coincidencias exactas | 794/905 | 864/905 | 857/905 |
| CHAT | 427/466 | 426/466 | 425/466 |
| INBOX | 197/261 | 260/261 | 257/261 |
| RECEIPT | 170/178 | 178/178 | 175/178 |
| Nombres exactos | 298/308 | 308/308 | 307/308 |
| Rechazos con motivo correcto | 42/96 | 96/96 | 95/96 |
| Movimientos falsos entre los rechazos | 7/96 | 0/96 | 1/96 |
| PC CPU 4 hilos, p50 / p95 (ms) | 412 / 698 | — | 423 / 714 |

Ambos GGUF de la tabla conservan 65.536 tokens. En PC el v3.1 completo obtuvo 105/106 en la prueba focalizada. Rechazó la promoción de Uber que el podado interpretó como gasto de 90.000. Ambos inventaron un comercio para «El Fogón Paisa». La poda por sí sola no explica el error de OCR. Revisar también `inbox-123`, donde el podado interpretó USD 70,05 como 70.050.

| v3.1 Q8 podado, CPU nativa | Frío p50 con carga | Caliente p50 / p95 | RSS | Exactas en caliente |
| --- | ---: | ---: | ---: | ---: |
| Samsung A20 | 2.495 ms | 1.145 / 3.099 ms | 336 MiB | 30/33 |
| POCO X8 Pro | 563 ms | 289 / 457 ms | 351 MiB | 30/33 |

Por teléfono se hicieron tres arranques con una petición en frío y las mismas once entradas en caliente por arranque. Las 66 respuestas en caliente fueron válidas y ninguna de las 72 inferencias agotó el tiempo. Ambos teléfonos recuperaron «PEDRO LUIS GOMEZ» y rechazaron Uber y la oferta de crédito en cada ronda. Los seis fallos en caliente fueron el mismo comercio OCR. Los archivos de prueba y resultados locales están en `models/v31/phones/`.

La app selecciona el contrato por versión instalada, conserva los filtros de publicidad y moneda y verifica los nombres contra el texto fuente. La prueba de reproducción con las reglas de OCR recupera el encabezado impreso «RESTAURANTE EL FOGON PAISA». Es una corrección de la app y se excluye de la puntuación del modelo.

| Artefacto local | SHA-256 |
| --- | --- |
| ZIP de resultados de Colab | `32cdbe8a9d0c28a1c2e40e663a4330d9cb7b781ea16c4260b36f61ac4752a9ec` |
| v3.1 Q8 completo | `c155cc56f6da3e5c2293a6b6ac006fa9f854af890330d0a7369432363e763b2e` |
| v3.1 Q8 podado, 152.802.560 bytes | `80f43ff3af2b43418429c2be82b8b7fd32597dbf51c2897369c75333ae5e9f44` |

### Precarga e hilos en Samsung A20 · 11 de diciembre de 2026

Se compararon los mismos once mensajes de `models/v31/phones/cases` con el GGUF publicado. Cada configuración ejecutó tres procesos con una petición fría y once calientes por proceso. Se alternó el orden de las configuraciones. El archivo local `models/v31/phones/a20-threads.tsv` contiene las 216 mediciones. Los argumentos del ejecutable de prueba son modelo, generación y entrada, en ese orden. La tabla usa milisegundos y el percentil 95 por rango más próximo.

| Entrada / generación | Frío p50 con carga | Caliente p50 | Caliente p95 | CHAT p50 | INBOX p50 | OCR p50 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 / 2 | 2941 | 1293 | 3644 | 748 | 1367 | 2628 |
| 3 / 2 | 2796 | 1268 | 3427 | 708 | 1302 | 2509 |
| 4 / 2 | 2302 | 1067 | 2688 | 553 | 1138 | 2204 |
| 4 / 3 | 2322 | 1084 | 2654 | 556 | 1160 | 2260 |
| 4 / 4 | 2388 | 1072 | 2521 | 539 | 1115 | 2146 |
| 6 / 2 | 2255 | 1039 | 2294 | 491 | 1002 | 1943 |

Todas las salidas coincidieron con las del primer proceso 2/2 para el mismo caso, incluido el error del comercio OCR. RSS máximo del proceso de prueba de 336 MiB. La muestra solo cubre once entradas distintas, dos de OCR. Los resultados corresponden al A20.

En el proceso de la app, con dos consultas sintéticas, el mismo prefijo en caché y cuatro repeticiones por configuración, pasar de 2/2 a 6/2 redujo las medianas de 970 a 698 ms y de 1033 a 761 ms. La instrumentación temporal comparó los hashes de las respuestas. En el flujo manual con teclado, tras 2960 ms de precarga al abrir la pantalla, la proyección tardó 1585 ms desde el envío hasta completar la inferencia nativa y el desglose semanal 1754 ms. La precarga puede coincidir con la escritura. Si el usuario envía antes de que termine, la espera restante cuenta en el presupuesto en frío.

Android usa 6/2 para v3.1 en equipos con menos de 4096 MiB y al menos ocho CPU disponibles cuando los recursos lo permiten. En equipos de poca memoria la precarga se solicita al abrir el asistente después de dibujar la pantalla. Requiere 704 MiB disponibles antes de cargar y al menos 512 MiB al terminar, además de los controles de memoria, ahorro de batería y temperatura. Android libera el motor al ocultar la app o ante presión de memoria.

### Cuantización mixta y KleidiAI · 11 de diciembre de 2026

Se reconstruyó el modelo FP32 con el adaptador v3.1 y los pesos BF16 de [Gemma 3 270M IT alojados por Unsloth](https://huggingface.co/unsloth/gemma-3-270m-it), SHA-256 `700b710a9a99c295ed546647aa81cacf9f81f4c573ea2be613a0e2517a44afab`. Se reutilizaron exactamente las 65.536 filas del vocabulario publicado. Al cuantizar de nuevo en Q8 con `gguf==0.19.0`, los 236 tensores coincidieron byte por byte con la referencia. Las variantes salen de FP32 con `llama-quantize` de la revisión `cbd157412` y las opciones `--token-embedding-type q8_0 --output-tensor-type q8_0`. La matriz de embeddings compartida con la salida se verificó contra el Q8 en los cuatro archivos.

La dimensión 640 de varias matrices impide agruparlas en bloques de 256. El cuantizador cambió de formato en 90 tensores de cada variante K. Q6_K conserva 91 tensores Q8 contando los embeddings. Q5_K_M contiene 81 tensores Q5_1 y Q4_K_M contiene 81 Q5_0. Q4_0 usa 126 tensores Q4_0. Todos conservan 109 tensores FP32.

**Pruebas de CPU en teléfonos.** Cada fila por equipo comprende tres procesos, con una petición en frío y once en caliente por proceso. Se usó el ejecutable de prueba del motor, fuera de la interfaz. Las latencias son medianas en milisegundos y la memoria es RSS máxima del proceso en MiB. Las pruebas cubren once entradas diferentes. Los valores de la app completa pueden ser mayores.

| Modelo | Archivo MiB | A20 frío / caliente | A20 RSS | POCO frío / caliente | POCO RSS |
| --- | ---: | ---: | ---: | ---: | ---: |
| Q8_0 | 145,72 | 2867 / 988 | 336 | 581 / 314 | 351 |
| Q6_K | 137,55 | 2776 / 1326 | 292 | 681 / 355 | 335 |
| Q5_K_M | 115,67 | 3217 / 1817 | 206 | 771 / 473 | 246 |
| Q4_K_M | 109,07 | 3312 / 1588 | 200 | 695 / 403 | 236 |
| Q4_0 | 97,91 | 1898 / 1035 | 241 | 489 / 260 | 255 |
| Q8_0 + KleidiAI | 145,72 | — | — | 1166 / 259 | 347 |
| Q4_0 + KleidiAI | 97,91 | — | — | 742 / 267 | 253 |

El A20 usó seis hilos de entrada y dos de generación con ARM genérico. El POCO usó cinco de entrada y cuatro de generación con I8MM. En la compilación aislada de KleidiAI v1.32.0 se activaron `GGML_CPU_KLEIDIAI` y `GGML_BACKEND_DL` con `armv8-a+dotprod+i8mm`. El registro confirmó kernels I8MM y búferes CPU_KLEIDIAI de 144,10 MiB en Q8 y 96,30 MiB en Q4_0. Algunos tensores como los embeddings siguieron usando CPU. El control con orden invertido en Q8 dio 300 ms con GGML y 256 ms con KleidiAI en caliente. El error de fecha se repitió.

El Q8 original ya fallaba al copiar «El Fogón Paisa», pero conservaba el 10 de diciembre. Q8 con KleidiAI lo cambió al 11 en el POCO. Q6_K y Q5_K_M también alteraron la fecha. Q4_K_M la cambió al 9 y en el POCO interpretó la promoción de Uber como gasto con una fecha inválida. Q4_0 cambió el año del parqueadero a 2024 en ambos equipos. Conservar el Q8 publicado y GGML en la app.

**Evaluación en PC.** Se procesaron 905 referencias por variante con llama-server 305f2a1, temperatura 0, límite de 96 tokens, 32 peticiones concurrentes y entre tres y ocho hilos por proceso. Los totales se calculan después de validar la salida posicional y antes de aplicar reglas léxicas. La referencia Q8 por lotes cambió una sola respuesta respecto a la corrida secuencial anterior, `chat-2451`, de proyección a desglose. Al repetir nueve casos individualmente por modelo, Q8 volvió a responder proyección y hubo diferencias también en Q6_K, Q5_K_M y Q4_K_M. Los resultados de PC son orientativos para los teléfonos.

| Variante | Exactas / 905 | Válidas / 905 | Rechazos correctos / 96 | Nombres / 308 | Casos con pérdidas financieras frente a Q8 | Nuevos montos numéricos erróneos |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Q8_0 | 856 | 901 | 95 | 307 | — | — |
| Q6_K | 862 | 900 | 96 | 307 | 1 | 0 |
| Q5_K_M | 854 | 899 | 96 | 307 | 7 | 1 |
| Q4_K_M | 827 | 890 | 94 | 302 | 13 | 4 |
| Q4_0 | 652 | 846 | 68 | 253 | 87 | 13 |

Las pérdidas cuentan una vez cada caso que pierde algún campo financiero antes correcto, incluida una respuesta que ahora se descarta, o introduce una transacción falsa en un rechazo. La última columna solo cuenta un nuevo monto numérico incorrecto dentro de una salida válida. Por ejemplo, Q6_K generó la fecha inválida 2026-09-00 en `chat-751`, lo que descarta la respuesta completa. Q5_K_M convirtió 7.000 en 7.000.000 en `receipt-730`. Q4_K_M convirtió 1.050.000 en 1.500.000 en `chat-1502`. Se mantienen los filtros de publicidad y moneda para Q8.

Los GGUF, predicciones y mediciones por teléfono están en `ml/assistant-model/models/v31/mixed/` (local, fuera de git). Para obtener las diferencias por identificador desde la raíz del proyecto, ejecutar `bun ml/assistant-model/compare-v31.ts ml/assistant-model/models/v31/mixed q6_k q5_k_m q4_k_m q4_0`. El archivo local `report.json` conserva la salida de esta corrida.

### Gramática posicional y reducción de entrada · POCO X8 Pro

El motor v3.1 comprueba primero el token más probable con la gramática de cada tarea. Si falla, permite buscar entre los primeros 32 candidatos para delimitadores y etiquetas de consulta. Rechaza el cambio de dígitos. TypeScript sigue validando el resultado. Con el vocabulario publicado, `check-v31-grammar.cpp` aceptó las 8322 referencias de entrenamiento y 905 de evaluación. Sobre las 905 predicciones anteriores de Q8 rechazó tres días 00 y `[9,"weekend"]`. Esta comprobación reutilizó salidas guardadas.

Se midió Q8 con GGML fuera de la interfaz, cinco hilos para entrada y cuatro para generación, prefijo caliente, tres rondas por versión de 45 solicitudes. Se excluyó una ronda adicional que se solapó con otra ejecución. Las medianas incluyen la inferencia nativa. Las filas son subconjuntos de los 45 casos seleccionados.

| Grupo | Casos por ronda | Original ms | Gramática y recorte ms |
| --- | ---: | ---: | ---: |
| Buzón con cierre de soporte reconocido | 22 | 368 | 354 |
| Comprobantes cortos sin recorte | 14 | 376 | 371 |
| Facturas sintéticas de 10, 24 y 48 artículos | 3 | 798 | 429 |

En las facturas sintéticas se repitió ARROZ a $10.000. Se mantienen primer y último producto si la suma de la lista coincide con el subtotal y el total COP es inequívoco. El tiempo de entrada mediano pasó de 415 a 114 ms. En la factura de 48 artículos la fecha pasó del 10 al 11 de diciembre, correcto según la entrada. Persistió el error de copia «Supermecado Central». Hacen falta más diseños de factura para generalizar la mejora.

Se descartó quitar los agradecimientos tras alterar 10 de 13 respuestas cortas. Con el filtro definitivo solo cambian 22 entradas de Buzón en las 905 referencias. En el POCO se conservaron sus 22 respuestas. En el conjunto de 45 se conservaron 41 salidas completas, mejoró la fecha mencionada y se interrumpieron tres fechas inválidas que ya descartaba TypeScript.

### Prompt Lookup Decoding · POCO X8 Pro

Los [prototipos y las instrucciones de reproducción](experiments/v31/README.md) cubren Prompt Lookup, Fast-Forward y su combinación. Se compilan sobre copias del motor de la app. Los directorios locales de mediciones que se citan abajo contienen los resultados históricos y quedan fuera de Git.

Se probó el motor aislado con v3.1 Q8, GBNF, entrada compactada, prefijo caliente y 5/4 hilos. Cada configuración procesó tres veces las mismas 48 entradas de evaluación, con 23 de Buzón, 23 de OCR y dos controles de chat. El orden fue base, literal, literal, base, base, literal y tres rondas de la variante con iniciales. Las medianas de duración nativa se expresan en ms. La fila conjunta agrupa 138 observaciones por configuración y excluye los controles.

| Medida | Base | Literal | Iniciales en OCR |
| --- | ---: | ---: | ---: |
| Buzón p50 | 361,2 | 346,7 | 357,8 |
| OCR p50 | 403,6 | 401,2 | 396,4 |
| Conjunto p50 | 382,3 | 366,8 | 362,0 |
| Conjunto p90 | 458 | 474 | 455 |

El prototipo propone una vez entre dos y seis tokens al reconocer un prefijo único del nombre. Calcula en lote los logits de cada posición, verifica cada token con la selección habitual y la gramática, y retira de la caché el sufijo discrepante. La segunda variante convierte a minúsculas las mayúsculas ASCII interiores de cada palabra de la primera línea OCR solo en la copia usada para buscar candidatos.

Por ronda se aceptaron 70 de 88 tokens en 21 solicitudes con propuestas literales y 112 de 144 en 36 solicitudes con la segunda variante. Las propuestas en OCR pasaron de 2 a 17. Las 288 ejecuciones experimentales coincidieron con la referencia en texto, estado y error, incluido el comercio equivocado para El Fogón Paisa. La equivalencia se comprobó en 48 entradas únicas. La mediana OCR por ronda con iniciales fue 347, 416 y 405 ms. La variación supera la mejora global de OCR. Se mantiene desactivado en la app.

Archivos locales fuera de Git en `ml/assistant-model/models/v31/lookup/`. El parche `lookup.patch` se aplica a una copia de `LlamaEngine.cpp` para compilar con `run.cpp`. Definir `SQ_LOOKUP_LITERAL` para omitir la conversión de mayúsculas. El ejecutable lee `v31.gguf`, `v31.prompt` y el archivo `cases` pasado como primer argumento. Ejecutar `python3 ml/assistant-model/models/v31/lookup/summary.py` para recalcular las métricas desde los TSV y registros guardados.
### Fast-Forward Tokens · POCO X8 Pro

El prototipo aislado de v3.1 incluye el token de apertura `[` en la entrada. En Buzón y OCR espera a que el modelo cierre el monto y abra la cadena siguiente. El código de transacción ya determina `expense` o `income` en la gramática. El motor verifica la dirección y los delimitadores con GBNF y los procesa junto con el último token del modelo. La elección de moneda sigue a cargo del modelo. La regla coincidió con las 343 transacciones de las 905 referencias guardadas.

Se midió Q8 con GBNF y recorte de entrada, sin Prompt Lookup, con prefijo caliente y 5/4 hilos. Se añadieron los 12 primeros ejemplos de chat de evaluación a las 48 entradas del experimento anterior. Orden de las seis rondas de 60 entradas únicas por ronda A B B A A B, con A como referencia y B como Fast-Forward. Tiempos nativos en ms.

| Tarea | Casos por ronda | p50 base | p50 Fast-Forward | p90 base | p90 Fast-Forward |
| --- | ---: | ---: | ---: | ---: | ---: |
| Buzón | 23 | 373,0 | 352,1 | 416,7 | 390,4 |
| OCR | 23 | 412,2 | 386,1 | 512,1 | 482,0 |
| Chat | 14 | 274,8 | 269,0 | 323,3 | 318,6 |
| Conjunto | 60 | 373,3 | 352,5 | 467,0 | 444,4 |

Las 180 ejecuciones experimentales conservaron texto, estado y error de la referencia. Cada ronda produjo 1675 tokens y evitó 146 pasos individuales de generación, 60 aperturas y dos tokens por cada una de 43 transacciones. El tiempo mediano de generación pasó de 296,0 a 272,1 ms. Los campos forzados podrían ocultar una discrepancia que la gramática rechazaría en otra entrada. Antes de activar el cambio, comparar también los rechazos y las direcciones en una evaluación completa.

El prototipo, parche, entradas y mediciones están en `ml/assistant-model/models/v31/fast-forward/` fuera de Git. Ejecutar `python3 ml/assistant-model/models/v31/fast-forward/summary.py` para recalcular las métricas.

### Fast-Forward y Prompt Lookup combinados · POCO X8 Pro

Se repitieron las 60 entradas anteriores en cuatro rondas por configuración con la misma versión Q8, GBNF, recorte, prefijo caliente y 5/4 hilos. Los 960 tiempos miden el motor aislado en ms. Orden de ejecución ABCD, BDAC, DCBA y CADB. Cada variante ocupó cada posición una vez. Prompt Lookup usa la adaptación de iniciales para OCR.

| Motor | Chat p50 | Buzón p50 | OCR p50 | Global p50 | Global p90 |
| --- | ---: | ---: | ---: | ---: | ---: |
| A · Base | 278,2 | 376,0 | 414,7 | 377,4 | 472,5 |
| B · Fast-Forward | 273,5 | 359,4 | 389,0 | 358,8 | 451,8 |
| C · Combinado | 270,7 | 329,3 | 393,0 | 327,4 | 442,9 |
| D · Prompt Lookup | 270,7 | 362,0 | 414,3 | 358,4 | 466,1 |

La mediana global agrupada bajó un 13,2 %. Comparando las medianas de cada entrada por separado, la combinación mejoró 59 de 60 frente a la base y el ahorro mediano fue 29,6 ms. Frente a Fast-Forward solo, mejoró 19 de 23 entradas de Buzón y 16 de 23 de OCR. En OCR el p90 bajó de 499,2 a 471,5 ms aunque la mediana agrupada subió 4 ms. En chat no se ejecuta la búsqueda de nombres. El RSS pico pasó de 324,7 a 327,2 MiB.

Cada ejecución conservó la salida, estado y error de la referencia en el POCO. Hubo 57 aciertos exactos de 60. Persisten el comercio equivocado en El Fogón Paisa, el rechazo del día 00 en Spotify y el estado de pago incorrecto de Gasolina moto.

En PC se ejecutaron de nuevo los motores A y C con las 905 entradas en dos particiones por motor. Las 905 predicciones coincidieron entre motores, con 863 respuestas exactas, 901 válidas, 600/605 montos, 581/585 fechas, 343/343 direcciones y monedas, 96/96 rechazos y 307/308 nombres correctos. Ninguna regresión financiera detectada por `compare-v31.ts`. Las cuatro salidas inválidas se interrumpieron por día 00.

Experimento aislado sin activar en la app. Parche, entradas, resultados y registros locales en `ml/assistant-model/models/v31/combined/` fuera de Git. Recalcular desde la raíz con `bun ml/assistant-model/models/v31/combined/summary.mjs`. Las claves base, fast, combo y title corresponden a A, B, C y D.
