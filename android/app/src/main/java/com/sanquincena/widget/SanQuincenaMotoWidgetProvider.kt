package com.sanquincena.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import com.margelo.nitro.app.homewidget.HomeWidgetContract
import com.sanquincena.MainActivity
import com.sanquincena.R
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Widget «Mi moto» de la pantalla de inicio, gemelo visual del widget «Hoy»:
 * misma raíz degradada, cabecera de estado, bloque héroe y métricas en tres
 * columnas. Solo pinta el snapshot que publica JS a través de
 * [HomeWidgetContract]: no calcula countdowns ni montos. JS precalcula los
 * próximos 7 días y este proveedor elige el del día local. De fondo, una moto
 * translúcida en el tono de estado apoyada sobre la línea divisoria bajo los
 * documentos; el snapshot sigue trayendo chart/markerIndex, pero este widget
 * ya no los pinta (el reemplazo de la onda es solo visual, sin tocar Hoy).
 *
 * Zonas táctiles: raíz → Mi moto · bloque héroe → pagar el vencido (acción
 * mark_paid) o su detalle · cada documento → su visor o su captura · línea del
 * segundo vencimiento (expandido) → su detalle.
 */
class SanQuincenaMotoWidgetProvider : AppWidgetProvider() {
  override fun onUpdate(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetIds: IntArray,
  ) {
    for (appWidgetId in appWidgetIds) {
      render(context, appWidgetManager, appWidgetId)
    }
  }

  /**
   * Al cambiar la configuración del sistema (p. ej. día/noche) se repinta todo
   * cuando el broadcast llega: refresca textos derivados del snapshot sin
   * esperar al update periódico. Los colores por recurso del layout (estado y
   * etiquetas, por variantes apiladas) ya se re-resuelven solos al re-inflar.
   */
  override fun onReceive(context: Context, intent: Intent) {
    super.onReceive(context, intent)
    if (intent.action == Intent.ACTION_CONFIGURATION_CHANGED) {
      val manager = AppWidgetManager.getInstance(context)
      val ids = manager.getAppWidgetIds(
        ComponentName(context, SanQuincenaMotoWidgetProvider::class.java),
      )
      for (appWidgetId in ids) {
        render(context, manager, appWidgetId)
      }
    }
  }

  /** Redimensionar el widget vuelve a pintarlo con el layout del nuevo tamaño. */
  override fun onAppWidgetOptionsChanged(
    context: Context,
    appWidgetManager: AppWidgetManager,
    appWidgetId: Int,
    newOptions: Bundle,
  ) {
    render(context, appWidgetManager, appWidgetId, newOptions)
    val appContext = context.applicationContext
    Handler(Looper.getMainLooper()).postDelayed({
      render(appContext, AppWidgetManager.getInstance(appContext), appWidgetId)
    }, 800)
  }

  companion object {
    private const val DEEP_LINK_EXTRA = "sanquincena.reminder.deepLink"
    private const val ACTION_EXTRA = "sanquincena.reminder.action"
    private const val DEEP_LINK_MOTO = "moto"

    /** Tamaño asumido mientras el launcher no reporta opciones (4x2). */
    private const val FALLBACK_WIDTH_DP = 250
    private const val FALLBACK_HEIGHT_DP = 110

    /** Bajo este alto el widget es de una fila (≈4x1): quedan cabecera y héroe. */
    private const val COMPACT_HEIGHT_DP = 96

    /** Bajo este ancho el widget tiene dos columnas (≈2x2): una sola columna de métricas. */
    private const val NARROW_WIDTH_DP = 176

    /**
     * Sobre este alto hay sitio para el panel extra. Es más alto que el umbral
     * de «Hoy» (170) porque la moto suma la tira de documentos: con 170 el
     * panel extra se disparaba en widgets de 2 filas y cortaba las métricas.
     * 200 es la cota inferior de 3 filas que ya maneja «Hoy».
     */
    private const val EXPANDED_HEIGHT_DP = 200

    private val DOC_KINDS = listOf("soat", "tecno", "tarjeta_propiedad", "licencia")
    private val DOC_CELL_IDS = intArrayOf(
      R.id.sq_moto_doc_soat,
      R.id.sq_moto_doc_tecno,
      R.id.sq_moto_doc_tarjeta_propiedad,
      R.id.sq_moto_doc_licencia,
    )
    private val DOC_DOT_IDS = intArrayOf(
      R.id.sq_moto_doc_soat_dot,
      R.id.sq_moto_doc_tecno_dot,
      R.id.sq_moto_doc_tarjeta_propiedad_dot,
      R.id.sq_moto_doc_licencia_dot,
    )
    private val DOC_LABEL_IDS = intArrayOf(
      R.id.sq_moto_doc_soat_label,
      R.id.sq_moto_doc_tecno_label,
      R.id.sq_moto_doc_tarjeta_propiedad_label,
      R.id.sq_moto_doc_licencia_label,
    )
    private val DOC_GRID_CELL_IDS = intArrayOf(
      R.id.sq_moto_gdoc_soat,
      R.id.sq_moto_gdoc_tecno,
      R.id.sq_moto_gdoc_tarjeta_propiedad,
      R.id.sq_moto_gdoc_licencia,
    )
    private val DOC_GRID_DOT_IDS = intArrayOf(
      R.id.sq_moto_gdoc_soat_dot,
      R.id.sq_moto_gdoc_tecno_dot,
      R.id.sq_moto_gdoc_tarjeta_propiedad_dot,
      R.id.sq_moto_gdoc_licencia_dot,
    )
    private val DOC_GRID_LABEL_IDS = intArrayOf(
      R.id.sq_moto_gdoc_soat_label,
      R.id.sq_moto_gdoc_tecno_label,
      R.id.sq_moto_gdoc_tarjeta_propiedad_label,
      R.id.sq_moto_gdoc_licencia_label,
    )
    private val DOC_MUTED_LABEL_IDS = intArrayOf(
      R.id.sq_moto_doc_soat_label_muted,
      R.id.sq_moto_doc_tecno_label_muted,
      R.id.sq_moto_doc_tarjeta_propiedad_label_muted,
      R.id.sq_moto_doc_licencia_label_muted,
    )
    private val DOC_GRID_MUTED_LABEL_IDS = intArrayOf(
      R.id.sq_moto_gdoc_soat_label_muted,
      R.id.sq_moto_gdoc_tecno_label_muted,
      R.id.sq_moto_gdoc_tarjeta_propiedad_label_muted,
      R.id.sq_moto_gdoc_licencia_label_muted,
    )
    private val STATUS_TEXT_IDS = intArrayOf(
      R.id.sq_moto_status_ok,
      R.id.sq_moto_status_tight,
      R.id.sq_moto_status_short,
    )

    fun render(
      context: Context,
      manager: AppWidgetManager,
      appWidgetId: Int,
      optionsOverride: Bundle? = null,
    ) {
      val views = RemoteViews(context.packageName, R.layout.sq_moto_widget)
      val options = optionsOverride ?: manager.getAppWidgetOptions(appWidgetId)
      val widthDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, FALLBACK_WIDTH_DP)
      val heightDp = options.sizeDp(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, FALLBACK_HEIGHT_DP)
      val compact = heightDp < COMPACT_HEIGHT_DP
      val narrow = widthDp < NARROW_WIDTH_DP
      val expanded = heightDp >= EXPANDED_HEIGHT_DP && (!narrow || heightDp >= 200)
      val bgScale = motoBgScale(widthDp, heightDp)

      applyFrame(context, views, compact, expanded)

      val snapshot = readSnapshot(context)
      if (snapshot == null) {
        renderEmpty(context, views, compact, narrow)
      } else {
        renderSnapshot(context, views, snapshot, appWidgetId, compact, narrow, expanded, bgScale, heightDp)
      }

      views.setOnClickPendingIntent(
        R.id.sq_moto_root,
        openIntent(context, appWidgetId, DEEP_LINK_MOTO, appWidgetId),
      )
      manager.updateAppWidget(appWidgetId, views)
    }

    /**
     * Padding vertical reducido fuera del expandido: el contenido de la moto
     * (héroe + documentos) es más alto que el de «Hoy» y en 2 filas debe caber
     * sin comerse las métricas. En compacto se iguala al de «Hoy» (9dp).
     */
    private fun applyFrame(
      context: Context,
      views: RemoteViews,
      compact: Boolean,
      expanded: Boolean,
    ) {
      when {
        compact -> views.setViewPadding(
          R.id.sq_moto_content,
          dp(context, 16),
          dp(context, 9),
          dp(context, 16),
          dp(context, 9),
        )
        !expanded -> views.setViewPadding(
          R.id.sq_moto_content,
          dp(context, 16),
          dp(context, 10),
          dp(context, 16),
          dp(context, 8),
        )
        else -> Unit
      }
    }

    private fun renderSnapshot(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      appWidgetId: Int,
      compact: Boolean,
      narrow: Boolean,
      expanded: Boolean,
      bgScale: Float,
      heightDp: Int,
    ) {
      val status = json.optString("statusLabel")
      val tone = json.optString("statusTone", "ok")
      val updated = json.optString("updatedAtText")
      val plateText = json.optString("plateText")
      val dueCompact = json.optString("dueCompactText")

      val activeStatusId =
        when (tone) {
          "tight" -> R.id.sq_moto_status_tight
          "short" -> R.id.sq_moto_status_short
          else -> R.id.sq_moto_status_ok
        }
      for (statusId in STATUS_TEXT_IDS) {
        views.setViewVisibility(
          statusId,
          if (statusId == activeStatusId) View.VISIBLE else View.GONE,
        )
      }
      views.setTextViewText(activeStatusId, status)
      views.setImageViewResource(R.id.sq_moto_status_dot, toneDot(tone))
      views.setViewVisibility(R.id.sq_moto_status_dot, View.VISIBLE)

      // En compacto la cabecera derecha lleva «placa · vencimiento» (como el
      // «total · pago · días» de Hoy) y se conserva también en angosto: sin
      // caption ni métricas sería el único sitio con esa información.
      val headerRight =
        if (compact && dueCompact.isNotBlank()) {
          context.getString(R.string.sq_moto_compact_format, plateText, dueCompact)
        } else {
          updated
        }
      views.setTextViewText(R.id.sq_moto_updated, headerRight)
      views.setViewVisibility(
        R.id.sq_moto_updated,
        if (narrow && !compact) View.GONE else View.VISIBLE,
      )

      val hero = json.optString("heroText").ifBlank { "—" }
      views.setTextViewText(R.id.sq_moto_hero, hero)
      views.setTextViewTextSize(
        R.id.sq_moto_hero,
        TypedValue.COMPLEX_UNIT_SP,
        heroSize(hero, compact, narrow, heightDp),
      )
      views.setViewVisibility(R.id.sq_moto_hero, View.VISIBLE)

      val caption = json.optString("captionText")
      views.setTextViewText(R.id.sq_moto_caption, caption)
      // En compacto el caption se oculta: su información va en la cabecera derecha.
      views.setViewVisibility(
        R.id.sq_moto_caption,
        if (compact || caption.isBlank()) View.GONE else View.VISIBLE,
      )

      applyBgIcon(
        context,
        views,
        tone,
        compact,
        narrow,
        expanded && json.optString("spentYearDetailText").isNotBlank(),
        bgScale,
      )

      // Zona del héroe: pagar directo si venció (acción mark_paid que ya consume
      // ReminderSync), detalle si no, y la ficha si no hay vencimientos.
      val payActionJson = json.optString("payActionJson")
      val dueKey = json.optString("dueOccurrenceKey")
      val heroIntent =
        when {
          payActionJson.isNotBlank() ->
            openIntent(context, appWidgetId, DEEP_LINK_MOTO, appWidgetId + 100_000, payActionJson)
          dueKey.isNotBlank() ->
            openIntent(context, appWidgetId, "moto:due:$dueKey", appWidgetId + 100_000)
          else -> openIntent(context, appWidgetId, DEEP_LINK_MOTO, appWidgetId + 100_000)
        }
      views.setOnClickPendingIntent(R.id.sq_moto_hero_block, heroIntent)
      val dueA11y = json.optString("dueA11yText")
      if (dueA11y.isNotBlank()) {
        views.setContentDescription(R.id.sq_moto_hero_block, dueA11y)
      }

      // Rejilla desde 180dp (3+ filas en el launcher); el panel extra cede el
      // hueco en ese rango para no desbordar, y vuelve con alto de sobra (≥250dp).
      val showGrid = heightDp >= 180 && !compact && !narrow
      applyDocs(context, views, json, appWidgetId, compact || narrow, showGrid)
      applyExtra(
        context,
        views,
        json,
        appWidgetId,
        expanded && !compact && !narrow && (!showGrid || heightDp >= 250),
      )

      // Métricas en tres columnas, calcadas de «Hoy»: en angosto queda solo TU MOTO.
      views.setTextViewText(
        R.id.sq_moto_label_moto,
        context.getString(
          if (json.optBoolean("hasPlate")) R.string.sq_moto_label_plate else R.string.sq_moto_label_moto,
        ),
      )
      views.setTextViewText(R.id.sq_moto_plate, plateText.ifBlank { "—" })
      views.setTextViewText(R.id.sq_moto_provision, json.optString("provisionText").ifBlank { "—" })
      views.setTextViewText(R.id.sq_moto_spent_month, json.optString("spentMonthText").ifBlank { "—" })
      val spentYear = json.optString("spentYearDetailText")
      views.setTextViewText(R.id.sq_moto_spent_year, spentYear)
      // El detalle 12m solo cabe en expandido; en estándar la fila de métricas
      // quedaría cortada por la altura de 2 filas (cabecera+héroe+documentos).
      views.setViewVisibility(
        R.id.sq_moto_spent_year,
        if (!expanded || compact || narrow || spentYear.isBlank()) View.GONE else View.VISIBLE,
      )
      views.setViewVisibility(R.id.sq_moto_col_provision, if (narrow) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_moto_col_spent, if (narrow) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_moto_metrics, if (compact) View.GONE else View.VISIBLE)
      views.setViewVisibility(R.id.sq_moto_divider, if (compact) View.GONE else View.VISIBLE)

      val rootA11y = json.optString("rootA11yText")
      if (rootA11y.isNotBlank()) {
        views.setContentDescription(R.id.sq_moto_root, rootA11y)
      }
    }

    private fun applyDocs(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      appWidgetId: Int,
      hidden: Boolean,
      showGrid: Boolean,
    ) {
      // Tira o cuadrícula: ambas visibilidades se fijan siempre (sin fiarse del XML).
      views.setViewVisibility(
        R.id.sq_moto_docs,
        if (hidden || showGrid) View.GONE else View.VISIBLE,
      )
      views.setViewVisibility(
        R.id.sq_moto_docs_grid,
        if (hidden || !showGrid) View.GONE else View.VISIBLE,
      )
      if (hidden) return
      val cellIds = if (showGrid) DOC_GRID_CELL_IDS else DOC_CELL_IDS
      val dotIds = if (showGrid) DOC_GRID_DOT_IDS else DOC_DOT_IDS
      val labelIds = if (showGrid) DOC_GRID_LABEL_IDS else DOC_LABEL_IDS
      val mutedLabelIds = if (showGrid) DOC_GRID_MUTED_LABEL_IDS else DOC_MUTED_LABEL_IDS
      val docs = json.optJSONArray("documents")
      val byKind = mutableMapOf<String, JSONObject>()
      if (docs != null) {
        for (i in 0 until docs.length()) {
          val doc = docs.optJSONObject(i) ?: continue
          byKind[doc.optString("kind")] = doc
        }
      }
      for ((index, kind) in DOC_KINDS.withIndex()) {
        val cellId = cellIds[index]
        val doc = byKind[kind]
        if (doc == null) {
          views.setViewVisibility(cellId, View.GONE)
          continue
        }
        val saved = doc.optBoolean("saved")
        views.setViewVisibility(cellId, View.VISIBLE)
        val labelText = doc.optString("shortLabelText")
        views.setTextViewText(labelIds[index], labelText)
        views.setTextViewText(mutedLabelIds[index], labelText)
        // Guardado: etiqueta primaria; sin guardar: atenuada. Ambas por @color en
        // el XML (variantes apiladas), re-resueltas en día/noche sin re-pintar.
        views.setViewVisibility(labelIds[index], if (saved) View.VISIBLE else View.GONE)
        views.setViewVisibility(mutedLabelIds[index], if (saved) View.GONE else View.VISIBLE)
        views.setImageViewResource(
          dotIds[index],
          if (saved) R.drawable.sq_widget_dot_ok else R.drawable.sq_widget_dot_none,
        )
        views.setViewVisibility(dotIds[index], View.VISIBLE)
        val link = (if (saved) "moto:doc:" else "moto:add:") + kind
        views.setOnClickPendingIntent(
          cellId,
          openIntent(context, appWidgetId, link, appWidgetId + 200_000 + index),
        )
        val a11y = doc.optString("a11yText")
        if (a11y.isNotBlank()) {
          views.setContentDescription(cellId, a11y)
        }
      }
    }

    /** Panel extra expandido: líneas secundarias + siguiente vencimiento en negrita. */
    private fun applyExtra(
      context: Context,
      views: RemoteViews,
      json: JSONObject,
      appWidgetId: Int,
      show: Boolean,
    ) {
      val license = json.optString("licenseText")
      val meta = json.optString("metaText")
      val secondText = json.optString("secondDueText")
      val secondKey = json.optString("secondDueOccurrenceKey")
      if (!show || (license.isBlank() && meta.isBlank() && secondText.isBlank())) {
        views.setViewVisibility(R.id.sq_moto_extra, View.GONE)
        return
      }
      views.setViewVisibility(R.id.sq_moto_extra, View.VISIBLE)
      views.setTextViewText(R.id.sq_moto_extra_1, license)
      views.setViewVisibility(R.id.sq_moto_extra_1, if (license.isBlank()) View.GONE else View.VISIBLE)
      views.setTextViewText(R.id.sq_moto_extra_2, meta)
      views.setViewVisibility(R.id.sq_moto_extra_2, if (meta.isBlank()) View.GONE else View.VISIBLE)
      val anyLine = license.isNotBlank() || meta.isNotBlank()
      views.setTextViewText(R.id.sq_moto_extra_second, secondText)
      views.setViewVisibility(
        R.id.sq_moto_extra_second,
        if (secondText.isBlank()) View.GONE else View.VISIBLE,
      )
      views.setViewVisibility(
        R.id.sq_moto_extra_divider,
        if (anyLine && secondText.isNotBlank()) View.VISIBLE else View.GONE,
      )
      if (secondText.isNotBlank() && secondKey.isNotBlank()) {
        views.setOnClickPendingIntent(
          R.id.sq_moto_extra_second,
          openIntent(context, appWidgetId, "moto:due:$secondKey", appWidgetId + 300_000),
        )
        views.setContentDescription(R.id.sq_moto_extra_second, secondText)
      }
    }

    /**
     * Moto de fondo: glifo translúcido por tono (como la antigua onda, el color
     * sigue a statusTone), apoyado sobre la línea divisoria bajo los documentos.
     * En compacto no hay divisoria (queda cabecera y héroe) y en angosto taparía
     * la única columna: se oculta en ambos. La moto escala con el widget
     * ([motoBgScale]) pivotando en las ruedas (124dp, 100dp dentro de la caja de
     * 128dp: borde derecho y fondo del glifo), así crecer no mueve el apoyo ni
     * el borde derecho. Cuando se muestra el detalle 12m, la divisoria sube
     * y se compensa con translationY (ese desplazamiento no depende de la
     * escala, a diferencia de mover el pivot). −11dp medido en dispositivo:
     * −13dp dejaba las ruedas flotando ~2dp sobre la línea.
     */
    private fun applyBgIcon(
      context: Context,
      views: RemoteViews,
      tone: String,
      compact: Boolean,
      narrow: Boolean,
      spentYearShown: Boolean,
      scale: Float,
    ) {
      if (compact || narrow) {
        views.setViewVisibility(R.id.sq_moto_bg_icon, View.GONE)
        return
      }
      views.setImageViewResource(R.id.sq_moto_bg_icon, toneBgIcon(tone))
      views.setViewVisibility(R.id.sq_moto_bg_icon, View.VISIBLE)
      views.setFloat(R.id.sq_moto_bg_icon, "setScaleX", scale)
      views.setFloat(R.id.sq_moto_bg_icon, "setScaleY", scale)
      views.setFloat(R.id.sq_moto_bg_icon, "setPivotX", dp(context, 124).toFloat())
      views.setFloat(R.id.sq_moto_bg_icon, "setPivotY", dp(context, 100).toFloat())
      views.setFloat(
        R.id.sq_moto_bg_icon,
        "setTranslationY",
        if (spentYearShown) -dp(context, 11).toFloat() else 0f,
      )
    }

    /** Estado vacío: invita a registrar la moto, sin datos inventados. */
    private fun renderEmpty(
      context: Context,
      views: RemoteViews,
      compact: Boolean,
      narrow: Boolean,
    ) {
      views.setViewVisibility(R.id.sq_moto_status_dot, View.GONE)
      for (statusId in STATUS_TEXT_IDS) {
        views.setViewVisibility(statusId, View.GONE)
      }
      views.setViewVisibility(R.id.sq_moto_divider, View.GONE)
      views.setViewVisibility(R.id.sq_moto_metrics, View.GONE)
      views.setViewVisibility(R.id.sq_moto_docs, View.GONE)
      views.setViewVisibility(R.id.sq_moto_extra, View.GONE)
      views.setViewVisibility(R.id.sq_moto_bg_icon, View.GONE)

      views.setTextViewText(R.id.sq_moto_hero, context.getString(R.string.sq_moto_empty_title))
      views.setTextViewTextSize(
        R.id.sq_moto_hero,
        TypedValue.COMPLEX_UNIT_SP,
        when {
          narrow -> 15f
          compact -> 17f
          else -> 20f
        },
      )
      views.setViewVisibility(R.id.sq_moto_hero, View.VISIBLE)
      views.setTextViewText(R.id.sq_moto_caption, context.getString(R.string.sq_moto_empty_caption))
      views.setViewVisibility(R.id.sq_moto_caption, View.VISIBLE)

      views.setViewVisibility(R.id.sq_moto_updated, View.VISIBLE)
      views.setTextViewText(R.id.sq_moto_updated, context.getString(R.string.sq_moto_empty_hint))

      views.setContentDescription(
        R.id.sq_moto_root,
        context.getString(R.string.sq_moto_a11y_empty),
      )
    }

    private fun openIntent(
      context: Context,
      appWidgetId: Int,
      deepLink: String,
      requestCode: Int,
      actionJson: String = "",
    ): PendingIntent {
      val intent =
        Intent(context, MainActivity::class.java).apply {
          addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
              Intent.FLAG_ACTIVITY_CLEAR_TOP or
              Intent.FLAG_ACTIVITY_SINGLE_TOP,
          )
          putExtra(DEEP_LINK_EXTRA, deepLink)
          if (actionJson.isNotBlank()) {
            putExtra(ACTION_EXTRA, actionJson)
          }
        }
      return PendingIntent.getActivity(
        context,
        requestCode,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    /**
     * Lee el snapshot moto y, si JS precalculó el día de hoy en future, lo
     * superpone sobre la raíz (conservando updatedAtText). Pasada la ventana
     * precalculada se pinta el estado vacío en vez de cifras caducadas.
     */
    private fun readSnapshot(context: Context): JSONObject? {
      val raw =
        HomeWidgetContract.prefs(context).getString(HomeWidgetContract.KEY_MOTO_SNAPSHOT, null)
          ?: return null
      val root = runCatching { JSONObject(raw) }.getOrNull() ?: return null
      val future = root.optJSONArray("future") ?: return root
      val today = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())
      for (i in 0 until future.length()) {
        val day = future.optJSONObject(i) ?: continue
        if (day.optString("dateISO") != today) continue
        val merged = JSONObject(root.toString())
        val keys = day.keys()
        while (keys.hasNext()) {
          val key = keys.next()
          merged.put(key, day.opt(key))
        }
        merged.put("dateISO", today)
        return merged
      }
      val last = if (future.length() > 0) future.optJSONObject(future.length() - 1) else null
      if (last != null && today > last.optString("dateISO")) return null
      return root
    }

    /**
     * El héroe llega ya formateado; solo se reduce el tamaño cuando es largo.
     * Con alto disponible crece un poco (30sp en el mínimo → 34/37sp), sin tocar
     * el tamaño en widgets bajos donde el contenido ya va justo.
     */
    private fun heroSize(text: String, compact: Boolean, narrow: Boolean, heightDp: Int): Float {
      val base =
        when {
          compact && narrow -> 18f
          compact -> 22f
          narrow -> if (heightDp >= 180) 27f else 24f
          heightDp >= 180 -> 37f
          heightDp >= 140 -> 34f
          else -> 30f
        }
      val scale =
        when {
          text.length >= 14 -> 0.72f
          text.length >= 12 -> 0.82f
          text.length >= 10 -> 0.92f
          else -> 1f
        }
      return base * scale
    }

    private fun toneDot(tone: String): Int =
      when (tone) {
        "tight" -> R.drawable.sq_widget_dot_tight
        "short" -> R.drawable.sq_widget_dot_short
        else -> R.drawable.sq_widget_dot_ok
      }

    private fun toneBgIcon(tone: String): Int =
      when (tone) {
        "tight" -> R.drawable.sq_moto_bg_tight
        "short" -> R.drawable.sq_moto_bg_short
        else -> R.drawable.sq_moto_bg_ok
      }

    /**
     * Escala de la moto con el widget: crece con el alto (tope 190dp de caja) y
     * se frena con el ancho en widgets angostos; suelo en el tamaño base (128dp).
     * A 110dp de alto la escala es 1 y la moto se ve como en el diseño mínimo.
     */
    private fun motoBgScale(widthDp: Int, heightDp: Int): Float {
      val target =
        (heightDp * 1.02f)
          .coerceAtMost(190f)
          .coerceAtMost(widthDp * 0.62f)
          .coerceAtLeast(128f)
      return target / 128f
    }

    private fun Bundle.sizeDp(key: String, fallback: Int): Int {
      val value = getInt(key, 0)
      return if (value > 0) value else fallback
    }

    private fun dp(context: Context, value: Int): Int =
      TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP,
        value.toFloat(),
        context.resources.displayMetrics,
      ).toInt()
  }
}
