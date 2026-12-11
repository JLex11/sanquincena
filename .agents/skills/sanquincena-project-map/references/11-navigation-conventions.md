> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

### 4.3 Convenciones de navegación

- `sheetOptions`: `presentation: 'modal'`, `sheetAllowedDetents: [0.9, 1]`, detent inicial completo,
  `sheetGrabberVisible: false` (la píldora la dibuja `SheetHeader`).
- El back de Android no se intercepta: `stackOptions` deja `onAndroidBackPress: undefined`.
- Los detalles usan `sharedElementId` (`event-<key>`, `debt-<id>`) para la transición.
- Para editar, los formularios reciben el id; sin id crean. No agregues un parámetro `mode`.
- `MovimientoFormSheet` abierto sin `ruleId`/`draft` empieza en el selector de plantillas. Desde ahí, Atrás o la flecha del header vuelven al selector; el selector sí cierra el sheet. Con `ruleId`, `draft` o `templateId` de ruta no hay selector y Atrás cierra.
- El asistente es una pantalla completa (`card`) de la pila raíz, no un sheet: el host del modal
  inserta la barra de navegación en la ventana del diálogo y recorta el fondo 20 dp. “Editar” abre `MovimientoFormSheet` con `draft` para
  reutilizar la validación del formulario; el chat no guarda su propio estado de movimientos.

