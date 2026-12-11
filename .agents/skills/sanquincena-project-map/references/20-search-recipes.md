> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

## 13. Recetas de búsqueda

```bash
# Dónde se abre una ruta
rg -n "navigate\('WhatIfSheet'" src

# Definición y llamadas de una acción del store
rg -n "upsertRule" src

# Funciones puras de dominio
rg -n "^export function" src/domain

# Uso de una primitiva
rg -n "<SheetFormLayout|from '../components/ui'|from '../../components/ui'" src

# Textos en español de una pantalla
rg -n "titulo|Título|Guardar|Cancelar" src/screens/<feature>

# Recursos nativos y módulos
rg -n "app-backupfiles|app-accessibilitycontrol" src
```

Historial de conversaciones de OpenCode (si necesitas contexto de decisiones): base SQLite en
`~/.local/share/opencode/opencode.db`, tablas `session_v2`, `session_message` y
`session_part`; filtra por `directory = '/home/alexander/Proyectos/SanQuincena'`. No es una
fuente de verdad del código: úsalo solo para entender el porqué de una decisión.

