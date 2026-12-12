> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

### 4.3 Convenciones de navegación

- `sheetOptions` (en `RootNavigator.tsx`): `presentation: 'modal'` en cada ruta sheet, `headerShown: false`, `sheetGrabberVisible: true` (grabber nativo visible) y `sheetCornerRadius: radii['2xl']`, sin detents base. `SheetFormLayout` fija los detents midiendo el contenido (`sheetAllowedDetents`/`sheetInitialDetentIndex` vía `navigation.setOptions`). La píldora propia de `SheetHeader.showGrabber` está OFF por defecto (`false`) y ninguna pantalla la activa: no la dupliques. Excepción registrada: `ComprobanteReviewSheet` usa `sheetGrabberVisible: false` y `sheetAllowedDetents: [1]`.
- El back de Android no se intercepta: `stackOptions` deja `onAndroidBackPress: undefined`.
- Re-toque del tab activo en la barra inferior: el host de tabs emite `tabPress` también al re-seleccionar (parche de `nitro-ui-navigation`, ver `docs/patches.md`); `MainTabs` escucha con `screenListeners` y, si el tab ya estaba enfocado, navega a la home de ese tab (`TAB_HOME_ROUTES` de `tabReset.ts`, mismo navigate anidado que las filas tab del sidebar). Así, re-tocar Plan desde Mi Moto/Deudas/Metas/Línea temporal vuelve a `PlanHome` en vez de quedarse en la subpágina. El reset al *cambiar* de tab hacia una subpágina peer sigue viviendo en `AppSidebarProvider.reportFocusedRoute` (`shouldResetTabToHome`); son dos mecanismos distintos, no fusionarlos.
- Los detalles usan `sharedElementId` (`event-<key>`, `debt-<id>`) para la transición.
- Para editar, los formularios reciben el id; sin id crean. No agregues un parámetro `mode`.
- `MovimientoFormSheet` abierto sin `ruleId`/`draft` empieza en el selector de plantillas. Desde ahí, Atrás o la flecha del header vuelven al selector; el selector sí cierra el sheet. Con `ruleId`, `draft` o `templateId` de ruta no hay selector y Atrás cierra.
- El asistente es una pantalla completa (`card`) de la pila raíz, no un sheet: el host del modal
  inserta la barra de navegación en la ventana del diálogo y recorta el fondo 20 dp. “Editar” abre `MovimientoFormSheet` con `draft` para
  reutilizar la validación del formulario; el chat no guarda su propio estado de movimientos.

