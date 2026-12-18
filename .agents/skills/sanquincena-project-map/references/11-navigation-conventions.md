> Parte del mapa del proyecto SanQuincena (skill `sanquincena-project-map`). Índice: `../SKILL.md`. Si el código y este texto difieren, gana el código.

### 4.3 Convenciones de navegación

- `sheetOptions` (en `RootNavigator.tsx`): `presentation: 'modal'` en cada ruta sheet, `headerShown: false`, `sheetGrabberVisible: true` (grabber nativo visible) y `sheetCornerRadius: radii['2xl']`, sin detents base. `SheetFormLayout` fija los detents midiendo el contenido (`sheetAllowedDetents`/`sheetInitialDetentIndex` vía `navigation.setOptions`). La píldora propia de `SheetHeader.showGrabber` está OFF por defecto (`false`) y ninguna pantalla la activa: no la dupliques. Excepción registrada: `ComprobanteReviewSheet` usa `sheetGrabberVisible: false` y `sheetAllowedDetents: [1]`.
- El back de Android no se intercepta en pilas internas (`stackOptions` deja `onAndroidBackPress: undefined` para conservar predictive back). En `MainTabs`, `MainTabBackSync` registra un fallback en `AppSidebarProvider` (que posee `onAndroidBackPress` de `MainTabs` en `RootStack` para coordinar con el cierre del sidebar): desde la raíz de Plan, Plata o Asistente, Atrás lleva primero a `HoyTab` (`tabHomeTarget('HoyTab')`); solo desde `HoyTab` sale de la app. Las subpáginas internas, modales y búsqueda del header siguen teniendo prioridad sobre este fallback.
- `MainTabs` monta `MainTabBar` con `nativeTabBar={false}` dentro de `TabBarScrollProvider`. En móvil usa un dock flotante translúcido (`MenuSurface`) a la izquierda con las 4 pestañas que se compacta al hacer scroll hacia abajo (reportado desde `useScrollingHeader`) en un botón circular con la pestaña activa y se expande al scrollear arriba, tocar el botón o cambiar de pestaña; `QuickAddFab` vive como botón circular flotante separado a la derecha. Cada pestaña usa `tabHomeTarget` para regresar al inicio. Los enlaces a páginas de otra pila marcan `markExplicitSubPageNavigation()` y usan `initial: false` para conservar la raíz al volver.
- `sidebarDestinations.ts` agrupa Planificación y Gestión, incluida Mi moto. El gesto se reserva a las raíces. Hoy enlaza los vencidos por `initialOverdueBeforeISO` sobre la fecha programada. `AssistantLink` prepara consultas editables por `prompt` y `linkId`.
- Los detalles usan `sharedElementId` (`event-<key>`, `debt-<id>`) para la transición.
- Para editar, los formularios reciben el id; sin id crean. No agregues un parámetro `mode`.
- `MovimientoFormSheet` abierto sin `ruleId`/`draft` empieza en el selector de plantillas. Desde ahí, Atrás o la flecha del header vuelven al selector; el selector sí cierra el sheet. Con `ruleId`, `draft` o `templateId` de ruta no hay selector y Atrás cierra.
- `AsistenteTab` monta `AssistantStack` con `Asistente` como inicio. El historial y los formularios se abren en la pila raíz.
- «Editar» abre `MovimientoFormSheet` con `draft` para
  reutilizar la validación del formulario. La sesión de chat se mantiene al cambiar de pestaña.

