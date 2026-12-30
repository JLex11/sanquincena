# Inventario y aceptación adaptativa de Android

Línea base en MobileDev API 35 a 720 × 1600, densidad 280. Hoy en ambos temas, giro a la izquierda con cámara en el borde izquierdo, barra inferior aún presente, gráfico con ancho anterior. Recorrido movimiento-atras de 37 pasos en verde antes de la migración. Repetir con el mismo estado y comparar cabecera, barra, espaciado, menús y contenido. Las filas siguientes describen pruebas requeridas, no resultados.

| Rutas | Composición y prueba |
| --- | --- |
| MainTabs, HoyTab, PlanTab, PlataTab, AsistenteTab | Cambiar pestaña, contraer el lateral y girar sin duplicar destino |
| HoyHome, PlanHome, MiMotoHome, MetasHome, NominaEquipoHome | Columnas con importes largos, urgencias y vacíos, comprobar acciones y scroll |
| Historial | Abrir la búsqueda desde la lupa del header (campo superpuesto en la fila), escribir por nombre con teclado abierto, cerrarla con la flecha para revisar los totales, cambiar de mes y volver desde el detalle sin perder la búsqueda |
| LineaTemporalHome, MovimientoDetalle, DeudasHome, DeudaDetalle, PorCobrarDeudor, MovimientosHome, ReglaDetalle, BolsilloDetalle | Seleccionar, filtrar, girar y volver conservando origen y selección, también desde Hoy y enlaces |
| Asistente, HistorialAsistenteSheet | Historial y conversación, girar al escribir y durante generación |
| PerfilConfig, Prestaciones, HistorialSalarialSheet, PrestacionDetalleSheet | Secciones, detalle y configuración, verificar regreso y selección |
| Onboarding | Dos pasos y editor mensual. Girar con teclado abierto. Conservar saldo explícito de $0, días personalizados y pagos al volver. Comprobar ingreso variable sin calendario. |
| EjemploSheet | Cambiar el almuerzo con el teclado abierto, girar y salir sin modificar el saldo personal |
| BandejaSheet, AnalizarMensajeSheet, Comprobantes, EscanearComprobante, ComprobanteReview, ComprobanteReviewSheet, SharedImageDestinationSheet | Lista, previsualización y revisión, girar durante OCR o recepción sin duplicar |
| VehicleDocumentCaptureSheet, VehicleDocumentViewerSheet | Previsualización, captura y cierre accesibles en ambos giros |
| WhatIfSheet, CreditSimulatorSheet, SimularAbonoSheet, DeudaPlanSheet, PlanPrimaSheet, ResumenAnualSheet, SalarioNetoSheet, VacacionesSheet, LiquidacionSheet, HorasExtraSheet | Entradas y resultados, cambiar valor y girar conservando cálculo |
| RepartoDeudaSheet | Consultar el reparto y sus versiones, editar con teclado y girar sin perder el borrador. Confirmar solo al cuadrar el total, revisar bloqueo con una cuota posterior. |
| MovimientoFormSheet, DeudaFormSheet, PorCobrarFormSheet, PorCobrarCuentaSheet, RegistrarCobroSheet, TransferirBolsillosSheet, ConfigurarBolsilloSheet, ControlSheet, AjustarSaldoSheet, EditarPisoSheet, ExcepcionPuntualSheet, PagoParcialSheet, CierreQuincenaSheet, MarcarPagoSheet, MetaFormSheet | Formulario, teclado, giro con borrador y cancelar sin escribir |
| MotoDetalleSheet, MotoCalendarioSheet, MotoFormSheet, MotoAhorroSheet, MotoGastoSheet, EmpleadoFormSheet, CorridaNominaSheet, NovedadNominaSheet | Detalle o formulario, comprobar cierre y valores con teclado |
| RecordatoriosSheet, BancosSheet, MensajesSheet, DiasPagoSheet, PrestacionesConfigSheet, RespaldoJsonSheet | Configuración centrada, desplazamiento y confirmaciones accesibles |
| :quickadd, :inboxaction | Ventana independiente, girar con formulario abierto y comprobar un solo registro |

Responsabilidad compartida en geometría, navegación, cabeceras, formularios y Hoy. A mantiene planificación y simulaciones, B movimientos y recepción, C asistente, perfil y prestaciones. Los tres grupos consumen el mismo contrato de presentación.

## Evidencia de la validación interna del 13 de diciembre

- En el emulador API 35, Hoy vertical coincidió con la referencia de Argent en claro y oscuro a 180 × 400. Se revisaron también ambos giros, ventanas de teléfono y tablet cambiando tamaño o densidad y fuente del sistema a 1,4.
- En el POCO, tras girar en ambos sentidos, la comparación de Hoy vertical a 318 × 692 señaló la barra de gestos del sistema. El teléfono quedó en vertical con la instalación DEV actualizada.
- `adaptive-portrait.yaml` requiere una instalación con Hoy inicializado. Comprueba el formulario de movimiento y el regreso. `adaptive-tablet.yaml` requiere una ventana de al menos 1200 puntos con el lateral expandido, altura suficiente para el panel de historial y espacio para las cuatro pestañas. En la última compilación pasaron los 41 y 17 pasos respectivamente, incluida la contracción y expansión de navegación e historial.
- Se comprobó el importe de un borrador durante el giro, el regreso desde la edición y la selección de una deuda al estrechar y ensanchar la ventana. El teclado del emulador puede usar su editor de pantalla completa en horizontal.
- Se revisaron las composiciones principales de Plan, Plata y Asistente con datos del emulador. La cobertura documental de las 64 rutas no equivale a ejecutar todos sus escenarios.
- En la revisión de paneles se desplazó la agenda de Hoy y Plan dejando el resumen en su sitio y se recorrieron movimientos con los bolsillos visibles. En tablet se desplazó el menú entre Registrar y Perfil. En el Asistente se comprobó la alineación del selector al abrir y cerrar el historial.
- El formulario de movimiento conservó un importe de $275.000 al pasar entre ambas orientaciones horizontales, la ventana de tablet y vertical. Comprobar también las filas de deuda, cuenta por cobrar, bolsillo y transferencia en un dispositivo físico. La última revisión de paneles se hizo en el emulador API 35.

### Selectores y vistas secundarias

- Reproducir `adaptive-debts.yaml` en vertical desde Hoy con datos de ejemplo. En el emulador pasaron los 12 pasos. Al girar desde el menú de páginas ya cerrado, comprobar que Perfil y su degradado permanecen fuera de la ventana. En la revisión de Deudas vertical, Argent informó un 0 % de diferencia a 180 × 400 en tema oscuro.
- Alternar Deudas y Por cobrar, expandir un grupo, girar y volver. En la versión anterior el indicador conservaba la anchura de la columna previa. Se comprobó su posición tras el cambio y la conservación del grupo. Repetir con Préstamo y Tarjeta en el formulario y con los tres filtros de Línea temporal.
- Se comprobó la ventana de 1268 × 2756 a densidad 526 en el emulador con ambos giros. El POCO mostraba el desfase antes del cambio y se desconectó antes de instalar esta revisión. En tablet se comprobó el detalle de deuda con su tabla y el resumen de Línea temporal al filtrar y elegir un movimiento. En Metas y Mi moto se revisaron los estados vacíos. Queda validar ambas con registros.

Pendiente antes de distribuir: recorrer las demás rutas en dispositivo con datos controlados, validar pantalla dividida real y tres botones, cambios durante OCR y generación, recepción externa, avisos, burbuja y confirmaciones, y comparar rendimiento y memoria con la línea base. La selección automática de composición está activa en Android. No publicar esta compilación DEV.
