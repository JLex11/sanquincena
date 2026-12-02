Este es el **Design System completo** estructurado como especificación maestra (listo para guardar como `DESIGN_SYSTEM.md` o referenciar desde `AGENTS.md`). Conserva todas las reglas, modos de visualización y ejemplos de la guía oficial de OpenAI, e integra la arquitectura, el catálogo real de componentes y las convenciones técnicas de **`@openai/apps-sdk-ui`**.

---

# Design System: Estética Nativa ChatGPT App

## 1. Filosofía y Principios Rectores

La interfaz debe sentirse como una extensión natural y silenciosa del flujo de la app: **canvas limpio, jerarquía visual obvia, divulgación progresiva y cero ruido decorativo**.

1. **Conversacional y no intrusiva:** La UI extiende lo que el usuario puede hacer sin romper el flujo principal. Usa tarjetas, carruseles o vistas de pantalla completa **solo cuando la interacción visual mejora el flujo de trabajo**.
2. **Predecible y acotada:** Cada superficie responde a un propósito concreto, desde confirmaciones rápidas hasta flujos inmersivos.
3. **Sistema primero, marca en acentos:** La plataforma define la neutralidad (fondos, superficies, tipografía, divisores); la marca aparece solo en acentos, badges, íconos o botones primarios dentro de la vista.
4. **Accesibilidad nativa:** Todo componente debe ser operable por teclado/lector de pantalla, respetar contraste mínimo **WCAG AA** y soportar escalado de texto sin romper el layout.

### Recursos Oficiales de Referencia

* **Librería oficial (Web / React 18–19 + Tailwind 4):** `@openai/apps-sdk-ui` (primitivas accesibles sobre Radix, tokens CSS, utilidades de modo oscuro y layouts responsivos).
* **Documentación interactiva:** `[https://openai.github.io/apps-sdk-ui/](https://openai.github.io/apps-sdk-ui/)`.
* **Figma Component Library:** `[https://www.figma.com/community/file/1625636989296445101](https://www.figma.com/community/file/1625636989296445101)`.

---

## 2. Fundamentos Visuales y Design Tokens

Si trabajas en web con React + Tailwind 4, importa los tokens directamente de `@openai/apps-sdk-ui/css`. Si construyes un sistema propio o multiplataforma, implementa estos tokens semánticos equivalentes a la estética de ChatGPT App:

### 2.1 Color y Superficies

El sistema usa una paleta neutra de alto contraste en modo claro y oscuro.

| Token Semántico | Uso Estricto | Modo Claro (Ref.) | Modo Oscuro (Ref.) |
| --- | --- | --- | --- |
| `--surface-canvas` | Fondo principal de la app / conversación | `#FFFFFF` | `#212121` |
| `--surface-card` | Fondo de tarjetas inline, modales y sheets | `#FFFFFF` / `#F9F9F9` | `#2F2F2F` |
| `--surface-subtle` | Fondos secundarios, pills inactivos, hover | `#F4F4F4` | `#383838` |
| `--border-default` | Bordes de tarjetas, inputs y divisores | `rgba(0,0,0,0.08)` | `rgba(255,255,255,0.10)` |
| `--text-primary` | Títulos, cuerpo principal e íconos activos | `#0D0D0D` | `#ECECEC` |
| `--text-secondary` | Metadatos, subtítulos, labels y texto de apoyo | `#5D5D5D` | `#B4B4B4` |
| `--text-tertiary` | Placeholders, timestamps y estados deshabilitados | `#8F8F8F` | `#8E8E8E` |
| `--accent-brand` | **Solo** botones primarios (CTA), badges y acentos de marca | Color de tu marca | Color de tu marca (ajustado a WCAG AA) |

**Reglas de color para agentes:**

* **Usar** colores del sistema para texto, íconos y elementos espaciales como divisores.
* **Usar** color de marca en botones primarios dentro de los modos de visualización, acentos y badges.
* **NO cambiar** el color del texto base ni el estilo de los componentes centrales del sistema.
* **NO aplicar** colores de fondo a áreas de texto (ej. bloques de texto sobre fondos de color sólido).
* **NO usar** gradientes personalizados ni patrones que rompan el aspecto minimalista.

---

### 2.2 Tipografía

Se hereda siempre la pila tipográfica nativa de la plataforma para garantizar legibilidad y accesibilidad inmediata:

* **iOS / macOS:** `SF Pro` (`-apple-system, BlinkMacSystemFont`)
* **Android:** Sans-serif nativa (`Roboto`)
* **Web fallback:** `system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`

| Escala | Tamaño / Line-Height | Peso | Uso |
| --- | --- | --- | --- |
| `heading-md` | `18px–20px` / `1.3` | `600` (Semibold) | Títulos de vista fullscreen o encabezados de sección |
| `heading-sm` | `15px–16px` / `1.35` | `600` (Semibold) | Títulos de tarjetas (documentos, listas con padre) |
| `body` | `14px–15px` / `1.45` | `400` (Regular) | Cuerpo principal y descripciones |
| `body-small` | `13px` / `1.4` | `400` / `500` | Metadatos de tarjetas, badges, acciones secundarias |
| `caption` | `12px` / `1.35` | `400` / `500` | Notas al pie, etiquetas de invocación, estados |

**Reglas de tipografía para agentes:**

* **NO usar fuentes personalizadas**, ni siquiera en modo *fullscreen*. Usar variables de fuente del sistema siempre que sea posible.
* Limitar al máximo la variación de tamaños: priorizar `body` y `body-small`.
* Usar estilos como **negrita**, *cursiva* o resaltados únicamente dentro de áreas de contenido, nunca para alterar la UI estructural.

---

### 2.3 Espaciado, Layout y Radios

Mantiene el contenido escaneable y predecible usando una grilla base de `4px`.

* **Padding interno de tarjetas:** `16px` (`p-4`), manteniendo respiración y evitando contenido apretado o texto de borde a borde (*edge-to-edge*).
* **Gap entre elementos internos:** `8px` (`gap-2`) para metadatos relacionados; `12px` (`gap-3`) entre bloques de contenido y pie de acciones.
* **Gap entre tarjetas de carrusel:** `12px` (`gap-3`).
* **Radios de borde (Corner Rounds):**
* Tarjetas inline y contenedores principales: `16px` (`rounded-2xl`).
* Imágenes internas / thumbnails: `12px` (`rounded-xl`).
* Botones y pills: `9999px` (`rounded-full`) o `10px–12px` según densidad del control.
* Badges: `6px–8px` (`rounded-md`) o pill completo.


* **Jerarquía obligatoria:** Orden claro de **Título (Headline) → Texto de apoyo / Metadatos → CTA**.

---

### 2.4 Iconografía e Imágenes

* **Estilo de íconos:** Monocromáticos y de contorno (*outlined*), coherentes con el sistema (trazo uniforme de `1.5px–2px`).
* **Sin duplicación de marca:** No incrustar el logo de la app dentro del cuerpo de la respuesta o tarjeta si el encabezado de invocación ya muestra el ícono y nombre de la app.
* **Imágenes y proporciones:** Toda imagen debe respetar relaciones de aspecto estrictas (`16:9`, `4:3`, `1:1`) con `object-cover` para evitar distorsiones, y llevar siempre atributo `alt` descriptivo.

---

## 3. Modos de Visualización (Display Modes)

Los agentes deben elegir exactamente **un modo de visualización** según la complejidad de la tarea. Toda interacción nace primero en modo **Inline**.

### 3.1 Modo Inline (Contenedor en el flujo)

Aparece directamente en el flujo de la conversación (siempre antes de la respuesta textual generada por el modelo).

**Estructura obligatoria del flujo:**

1. **Icon & tool call:** Etiqueta superior con el ícono y nombre de la app/herramienta.
2. **Inline display:** Superficie ligera embebida encima de la respuesta textual.
3. **Follow-up:** Respuesta corta generada después del widget sugiriendo ediciones, siguientes pasos o acciones relacionadas. **Nunca repetir** lo que ya muestra la tarjeta.

---

#### A. Inline Card (Tarjeta Inline)

Widget ligero de un solo propósito embebido directamente en el flujo.

* **Cuándo usar:**
* Una sola acción o decisión (ej. **confirmar una reserva**).
* Pequeña cantidad de datos estructurados (ej. **un mapa, resumen de pedido o estado rápido**).
* Un widget o herramienta autocontenida (ej. **un reproductor de audio o una tarjeta de puntuación / score card**).


* **Anatomía del layout:**
* **Title:** Incluirlo si la tarjeta está basada en un documento o agrupa ítems con un elemento padre (ej. **canciones dentro de una playlist**).
* **Expand:** Botón para abrir modo *fullscreen* si contiene medios ricos o interactividad compleja (ej. **un mapa o un diagrama interactivo**).
* **Show more:** Control para revelar ítems adicionales si se muestran varios resultados en lista.
* **Edit controls:** Soporte de edición directa inline sin saturar la conversación.
* **Primary actions:** Ubicadas al pie de la tarjeta. **Máximo 2 acciones** (1 CTA primario + 1 CTA secundario opcional) que disparen un turno conversacional o una llamada a herramienta.


* **Patrones de interacción:**
* **Persistencia de estado:** Las ediciones directas realizadas en la tarjeta se conservan.
* **Edición directa básica:** Texto editable inline cuando tenga sentido para ajustes rápidos sin obligar a escribir un prompt.
* **Layout dinámico:** La altura se ajusta automáticamente al contenido, con tope en la altura del área visible móvil.


* **Reglas estrictas (Rules of thumb):**
* Máximo **2 acciones primarias** por tarjeta (1 CTA primario + 1 secundario opcional).
* **Cero navegación profunda o múltiples vistas** dentro de una tarjeta (sin pestañas/tabs ni *drill-ins* anidados; dividir en tarjetas o acciones separadas).
* **Cero scroll anidado:** La tarjeta debe autoajustarse a su contenido sin barras de desplazamiento internas.
* **Sin inputs duplicados:** No replicar el compositor ni controles nativos del sistema anfitrión dentro de una tarjeta.



---

#### B. Inline Carousel (Carrusel Inline)

Conjunto de tarjetas lado a lado para escanear y elegir rápidamente entre opciones similares.

* **Cuándo usar:**
* Presentar una lista pequeña de elementos similares (ej. **restaurantes, playlists, eventos**).
* Elementos que tienen más contenido visual y metadatos de los que caben en filas simples.


* **Anatomía de cada tarjeta del carrusel:**
* **Image:** Siempre incluir una imagen o visual con proporción fija.
* **Title:** Título claro que explique el ítem.
* **Metadata:** Solo la información más relevante en el contexto de la respuesta (**máximo 2–3 líneas de texto**).
* **Badge:** Contexto de apoyo cuando aporte valor (ej. estado, categoría, calificación).
* **Actions:** Un único CTA claro por ítem cuando sea posible (ej. **"Book"** o **"Play"**).


* **Reglas estrictas:**
* Mantener entre **3 y 8 ítems por carrusel** para buena legibilidad.
* Jerarquía visual idéntica en todas las tarjetas del carrusel.
* Máximo **1 CTA opcional** por tarjeta.



---

### 3.2 Fullscreen (Pantalla Completa)

Experiencia inmersiva que se expande desde una tarjeta inline para flujos multipaso o exploración profunda, manteniendo el compositor flotante superpuesto.

* **Cuándo usar:**
* Tareas ricas que no caben en una tarjeta (ej. **un mapa interactivo con pines, un lienzo de edición rico o un diagrama interactivo**).
* Exploración de contenido detallado (ej. **listados inmobiliarios, menús completos**).


* **Anatomía del layout:**
* **System close:** Botón nativo del sistema para cerrar la vista/sheet.
* **Fullscreen view:** Área principal de contenido interactivo.
* **Composer:** Compositor nativo superpuesto para seguir "hablando con la app" en contexto.


* **Patrones de interacción:**
* **Chat sheet:** Mantiene el contexto conversacional accesible junto a la vista fullscreen.
* **Thinking:** El input del compositor muestra efecto *shimmer* mientras la respuesta hace streaming.
* **Response:** Al terminar, aparece un snippet efímero y truncado encima del compositor; tocarlo abre el *chat sheet*.


* **Reglas estrictas:**
* Diseñar la UX asumiendo que el compositor del sistema siempre está presente abajo (dejar margen inferior seguro y soportar comandos conversacionales que disparen acciones en la vista).
* Usar fullscreen solo cuando el espacio extra mejore realmente la tarea; si se embeben editores o paneles administrativos existentes, cumplir con la política **CSP** (ver Sección 6).



---

### 3.3 Picture-in-Picture (PiP)

Ventana flotante persistente optimizada para sesiones en vivo o continuas que corren en paralelo a la conversación.

* **Cuándo usar:**
* Actividades paralelas a la conversación (ej. **un juego, colaboración en vivo, quiz o sesión de aprendizaje**).
* Escenarios donde el widget reacciona a lo que el usuario escribe en el chat (ej. **continuar una ronda de juego o refrescar datos en vivo**).


* **Ciclo de vida e interacción:**
* **Activated:** Al hacer scroll, la ventana PiP queda fija en la parte superior del área visible.
* **Pinned:** Permanece fija hasta que el usuario la descarta o la sesión termina.
* **Session ends:** Al finalizar, regresa a posición inline y se desplaza con el historial.


* **Reglas estrictas:**
* El estado del PiP debe actualizarse en respuesta a las interacciones del compositor.
* **Cerrar automáticamente** el PiP al terminar la sesión.
* No sobrecargar el PiP con controles complejos ni contenido estático (eso pertenece a inline o fullscreen).



---

## 4. Catálogo Oficial de Componentes (`@openai/apps-sdk-ui`)

Para mantener consistencia con el sistema oficial de OpenAI, los agentes deben mapear cada necesidad de UI a estos componentes base (construidos sobre Radix para accesibilidad):

| Categoría | Componentes Disponibles |
| --- | --- |
| **Acciones y Navegación** | `Button`, `ButtonLink`, `TextLink`, `Menu`, `SegmentedControl` |
| **Entrada y Formularios** | `Input`, `Textarea`, `Checkbox`, `RadioGroup`, `Switch`, `Select`, `SelectControl`, `Slider`, `TagInput` |
| **Feedback y Estados** | `Alert`, `Badge`, `Indicator` (dots y progreso circular), `EmptyMessage`, `Tooltip`, `CopyTooltip` |
| **Superficies y Overlays** | `Modal`, `Popover` |
| **Contenido y Medios** | `Avatar`, `AvatarGroup`, `Icon`, `Image`, `Markdown`, `CodeBlock` |
| **Movimiento y Layout** | `Animate`, `AnimateLayout`, `AnimateLayoutGroup`, `TransitionGroup` |
| **Infraestructura** | `AppsSDKUIProvider` (contexto compartido de links/tema) |

### Configuración Base (React 18/19 + Tailwind 4)

```css
/* main.css - debe importarse antes de renderizar componentes */
@import "tailwindcss";
@import "@openai/apps-sdk-ui/css";
@source "../node_modules/@openai/apps-sdk-ui";

```

### Estructura de Referencia de una Inline Card

```tsx
// Ejemplo basado en la estructura oficial de ReservationCard
<div className="w-full max-w-sm rounded-2xl border border-default surface shadow-lg p-4 flex flex-col gap-3">
  {/* 1. Header / Title + Badge opcional */}
  <div className="flex items-start justify-between gap-2">
    <h3 className="text-[15px] font-semibold text-primary">Reserva confirmada</h3>
    <Badge color="success">Confirmado</Badge>
  </div>

  {/* 2. Metadatos estructurados (sin scroll interno) */}
  <div className="flex flex-col gap-1.5 text-[13px] text-secondary">
    <div className="flex items-center gap-2">
      <Calendar className="size-4 shrink-0" />
      <span>Jueves, 19:30 · 2 personas</span>
    </div>
  </div>

  {/* 3. Pie de acciones: máximo 2 CTAs (1 primario + 1 secundario) */}
  <div className="flex items-center gap-2 pt-1">
    <Button color="primary" className="flex-1">Confirmar</Button>
    <Button variant="outline" className="flex-1">Modificar</Button>
  </div>
</div>

```

---

## 5. Convenciones y Checklist para Agentes de Código (`AGENTS.md`)

Copia esta sección en las instrucciones de tus agentes para estandarizar cómo diseñan y validan cada pantalla o widget:

### Árbol de Decisión de Superficie

1. ¿El usuario necesita solo texto? → **No renderizar widget.**
2. ¿Es 1 acción, resumen estructurado o widget autocontenido? → **Inline Card.**
3. ¿Son de 3 a 8 opciones comparables con imagen? → **Inline Carousel.**
4. ¿Es un editor, mapa interactivo o listado detallado? → **Inline Card con botón Expand → Fullscreen.**
5. ¿Es una actividad en vivo paralela al chat (juego, quiz, seguimiento)? → **Picture-in-Picture (PiP).**

### Convenciones de Archivos (Referencia `apps-sdk-ui`)

* Componente: `ComponentName.tsx`
* Estilos (si usa CSS Modules): `ComponentName.module.css`
* Tests: `ComponentName.test.tsx`
* Hooks reutilizables: `hooks/` (ej. `useAutoGrowTextarea`, `useBreakpoints`)
* Tokens y tema global: `styles/`

### Guardrails de Validación (Bloqueantes antes de entregar UI)

* [ ] **Colores:** ¿Fondos y textos usan tokens neutros del sistema? ¿El color de marca está limitado a CTAs primarios, acentos y badges?
* [ ] **Tipografía:** ¿Se usa exclusivamente la fuente del sistema sin fuentes externas?
* [ ] **Acciones:** ¿Cada Inline Card tiene máximo 2 CTAs y cada ítem de Carousel máximo 1 CTA?
* [ ] **Navegación y Scroll:** ¿La tarjeta evita tabs, sub-vistas profundas y scroll interno anidado?
* [ ] **Duplicación:** ¿Se evitó incluir el logo repetido dentro de la tarjeta y no se replicó el input/compositor del sistema?
* [ ] **Accesibilidad:** ¿Contraste WCAG AA, `alt` en todas las imágenes y layout estable al escalar el texto?

---

## 6. Seguridad y Content Security Policy (CSP)

Si renderizas vistas embebidas o iframes (especialmente en modo *fullscreen* o widgets externos):

* Configura una **Content Security Policy (CSP)** explícita cubriendo los dominios exactos para peticiones de red (`connect-src`), recursos cargados (`img-src`, `script-src`, `style-src`) y frames embebidos (`frame-src`).
* Mantén cada *allowlist* lo más estrecha posible para la funcionalidad del componente; evita comodines amplios (`*`) que introduzcan riesgos de seguridad.