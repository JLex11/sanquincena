package com.margelo.nitro.app.quickaddoverlay

import android.app.ActivityManager
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.Point
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.ViewConfiguration
import android.view.WindowManager
import android.widget.FrameLayout
import android.widget.TextView
import android.widget.Toast
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import kotlin.math.abs
import kotlin.math.hypot

/**
 * Keeps a small add button above other apps.
 *
 * The service and the quick-add Activity both live in :quickadd. NitroUI only
 * supports one Activity per process, so the normal app process can never host
 * the translucent Activity.
 */
class QuickAddOverlayService : Service() {
  companion object {
    private const val CHANNEL_ID = "sanquincena.quickadd"
    private const val NOTIFICATION_ID = 4101
    private const val PREFS_NAME = "sanquincena.quickadd.bubble"
    const val EXTRA_ANCHOR = "sanquincena.quickadd.anchor"
    private const val EXTRA_HIDDEN = "sanquincena.quickadd.hidden"
    private const val EXTRA_DEV_SERVER = "NitroUIDevServerURL"

    private const val ACTION_START = "com.sanquincena.quickadd.START"
    private const val ACTION_STOP = "com.sanquincena.quickadd.STOP"
    private const val ACTION_READY = "com.sanquincena.quickadd.READY"
    private const val ACTION_CLOSED = "com.sanquincena.quickadd.CLOSED"
    private const val ACTION_APP_FOREGROUND = "com.sanquincena.quickadd.APP_FOREGROUND"
    private const val ACTION_APP_BACKGROUND = "com.sanquincena.quickadd.APP_BACKGROUND"
    private const val ACTION_THEME = "com.sanquincena.quickadd.THEME"
    private const val THEME_PREFS = "sanquincena.quickadd.theme"
    private const val ENABLED_PREFS = "sanquincena.quickadd.enabled"

    @Volatile
    var isRunning: Boolean = false
      private set

    private var instance: QuickAddOverlayService? = null

    fun setEnabled(context: Context, enabled: Boolean) {
      context
        .getSharedPreferences(ENABLED_PREFS, MODE_PRIVATE)
        .edit()
        .putBoolean("enabled", enabled)
        .apply()
    }

    fun isEnabled(context: Context): Boolean =
      context.getSharedPreferences(ENABLED_PREFS, MODE_PRIVATE).getBoolean("enabled", false)

    fun start(context: Context, hidden: Boolean, devServerUrl: String? = null) {
      val intent = Intent(context, QuickAddOverlayService::class.java)
        .setAction(ACTION_START)
        .putExtra(EXTRA_HIDDEN, hidden)
      if (devServerUrl != null) intent.putExtra(EXTRA_DEV_SERVER, devServerUrl)
      ContextCompat.startForegroundService(context, intent)
    }

    fun stop(context: Context) {
      context.stopService(Intent(context, QuickAddOverlayService::class.java))
    }

    fun broadcastAppForeground(context: Context, foreground: Boolean) {
      val action = if (foreground) ACTION_APP_FOREGROUND else ACTION_APP_BACKGROUND
      context.sendBroadcast(Intent(action).setPackage(context.packageName))
    }

    fun setBubbleTheme(
      context: Context,
      isDark: Boolean,
      background: String,
      foreground: String,
    ) {
      context
        .getSharedPreferences(THEME_PREFS, MODE_PRIVATE)
        .edit()
        .putBoolean("isDark", isDark)
        .putString("background", background)
        .putString("foreground", foreground)
        .apply()
      val intent =
        Intent(ACTION_THEME)
          .setPackage(context.packageName)
          .putExtra("isDark", isDark)
          .putExtra("background", background)
          .putExtra("foreground", foreground)
      context.sendBroadcast(intent)
    }

    fun onOverlayReady() {
      instance?.hideBubble()
    }

    fun onOverlayClosed() {
      instance?.handleOverlayClosed()
    }
  }

  private lateinit var windowManager: WindowManager
  private var bubble: FrameLayout? = null
  private var bubbleCircle: TextView? = null
  private var bubbleParams: WindowManager.LayoutParams? = null
  private var bubbleAdded = false
  private var appForeground = false
  private var overlayOpen = false
  private var startHidden = true
  private var bubbleBackground = "#006950"
  private var bubbleForeground = "#FFFFFF"
  private var devServerUrl: String? = null
  private val foregroundHandler = Handler(Looper.getMainLooper())
  private var foregroundCheckRunnable: Runnable? = null

  private val screenReceiver =
    object : BroadcastReceiver() {
      override fun onReceive(context: Context, intent: Intent) {
        when (intent.action) {
          ACTION_APP_FOREGROUND -> {
            appForeground = true
            cancelForegroundCheck()
            hideBubble()
          }
          ACTION_APP_BACKGROUND -> {
            appForeground = false
            maybeShowBubble()
          }
          ACTION_THEME -> {
            applyBubbleTheme(
              intent.getBooleanExtra("isDark", false),
              intent.getStringExtra("background"),
              intent.getStringExtra("foreground"),
            )
          }
        }
      }
    }

  override fun onCreate() {
    super.onCreate()
    instance = this
    isRunning = true
    windowManager = getSystemService(WindowManager::class.java)
    loadBubbleTheme()
    createNotificationChannel()
    startForegroundNotification()
    val filter =
      IntentFilter().apply {
        addAction(ACTION_APP_FOREGROUND)
        addAction(ACTION_APP_BACKGROUND)
        addAction(ACTION_THEME)
      }
    ContextCompat.registerReceiver(this, screenReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    when (intent?.action) {
      ACTION_STOP -> {
        stopSelf()
        return START_NOT_STICKY
      }
      ACTION_START -> {
        startHidden = intent.getBooleanExtra(EXTRA_HIDDEN, true)
        devServerUrl = intent.getStringExtra(EXTRA_DEV_SERVER) ?: devServerUrl
        // Starting from the app means the app is in front; keep the bubble out of its way.
        appForeground = startHidden
        startForegroundNotification()
        if (startHidden) {
          hideBubble()
          scheduleForegroundCheck()
        } else {
          maybeShowBubble()
        }
      }
      ACTION_READY -> hideBubble()
      ACTION_CLOSED -> handleOverlayClosed()
      null -> {
        // The system rebuilt the service after a kill. There is no app intent to read.
        startForegroundNotification()
        maybeShowBubble()
      }
      else -> maybeShowBubble()
    }
    return START_STICKY
  }

  override fun onConfigurationChanged(newConfig: Configuration) {
    super.onConfigurationChanged(newConfig)
    clampBubble()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onDestroy() {
    instance = null
    isRunning = false
    cancelForegroundCheck()
    removeBubble()
    runCatching { unregisterReceiver(screenReceiver) }
    super.onDestroy()
  }

  private fun createNotificationChannel() {
    val manager = getSystemService(NotificationManager::class.java)
    val channel =
      NotificationChannel(CHANNEL_ID, "Acceso rápido", NotificationManager.IMPORTANCE_LOW).apply {
        description = "Mantiene disponible el botón para registrar movimientos desde otras apps."
        setShowBadge(false)
      }
    manager.createNotificationChannel(channel)
  }

  private fun startForegroundNotification() {
    val launch =
      Intent()
        .setClassName(packageName, "com.sanquincena.MainActivity")
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
    val pending =
      PendingIntent.getActivity(
        this,
        0,
        launch,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    val iconId =
      resources.getIdentifier("ic_quickadd_notification", "drawable", packageName)
        .takeIf { it != 0 } ?: android.R.drawable.ic_menu_add
    val notification =
      NotificationCompat.Builder(this, CHANNEL_ID)
        .setSmallIcon(iconId)
        .setContentTitle("Acceso rápido activo")
        .setContentText("Toca para abrir SanQuincena")
        .setContentIntent(pending)
        .setOngoing(true)
        .setPriority(NotificationCompat.PRIORITY_LOW)
        .setSilent(true)
        .build()
    val type = if (Build.VERSION.SDK_INT >= 34) ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE else 0
    try {
      ServiceCompat.startForeground(this, NOTIFICATION_ID, notification, type)
    } catch (error: Exception) {
      // Android 15 can deny a foreground start from the background. It retries on the next launch.
      stopSelf()
    }
  }

  private fun scheduleForegroundCheck() {
    cancelForegroundCheck()
    val runnable =
      Runnable {
        foregroundCheckRunnable = null
        if (overlayOpen) return@Runnable
        val manager = getSystemService(ActivityManager::class.java)
        val main = manager.runningAppProcesses?.firstOrNull { it.processName == packageName }
        val visible =
          main != null &&
            main.importance <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE
        if (!visible) {
          appForeground = false
          maybeShowBubble()
        }
      }
    foregroundCheckRunnable = runnable
    foregroundHandler.postDelayed(runnable, 1_000)
  }

  private fun cancelForegroundCheck() {
    foregroundCheckRunnable?.let { foregroundHandler.removeCallbacks(it) }
    foregroundCheckRunnable = null
  }

  private fun maybeShowBubble() {
    if (appForeground || overlayOpen) return
    addBubble()
  }

  private fun addBubble() {
    if (bubbleAdded || !android.provider.Settings.canDrawOverlays(this)) return
    val density = resources.displayMetrics.density
    val windowSize = (72 * density).toInt()
    val circleSize = (56 * density).toInt()
    val backgroundColor =
      runCatching { Color.parseColor(bubbleBackground) }
        .getOrDefault(Color.parseColor("#006950"))
    val foregroundColor =
      runCatching { Color.parseColor(bubbleForeground) }
        .getOrDefault(Color.parseColor("#FFFFFF"))

    val frame = FrameLayout(this)
    val circle =
      TextView(this).apply {
        text = "+"
        textSize = 30f
        gravity = Gravity.CENTER
        setTextColor(foregroundColor)
        background =
          GradientDrawable().apply {
            shape = GradientDrawable.OVAL
            setColor(backgroundColor)
          }
        elevation = 8 * density
        contentDescription = "Abrir acciones rápidas de SanQuincena"
        importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
        isClickable = true
        setOnClickListener { openOverlay() }
      }
    frame.addView(circle, FrameLayout.LayoutParams(circleSize, circleSize, Gravity.CENTER))

    val screen = screenSize()
    val prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
    val defaultX = screen.x - windowSize
    val defaultY = (screen.y * 0.62f).toInt()
    val params =
      WindowManager.LayoutParams(
        windowSize,
        windowSize,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or
          WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
        PixelFormat.TRANSLUCENT,
      ).apply {
        gravity = Gravity.TOP or Gravity.START
        x = prefs.getInt("x", defaultX).coerceIn(0, (screen.x - windowSize).coerceAtLeast(0))
        y = prefs.getInt("y", defaultY).coerceIn(0, (screen.y - windowSize).coerceAtLeast(0))
      }

    var downRawX = 0f
    var downRawY = 0f
    var startX = 0
    var startY = 0
    var dragging = false
    val slop = ViewConfiguration.get(this).scaledTouchSlop
    circle.setOnTouchListener { view, event ->
      when (event.actionMasked) {
        MotionEvent.ACTION_DOWN -> {
          downRawX = event.rawX
          downRawY = event.rawY
          startX = params.x
          startY = params.y
          dragging = false
          true
        }
        MotionEvent.ACTION_MOVE -> {
          val dx = event.rawX - downRawX
          val dy = event.rawY - downRawY
          if (!dragging && hypot(dx.toDouble(), dy.toDouble()) > slop) {
            dragging = true
            haptic(VibrationEffect.EFFECT_TICK, 8L)
          }
          if (dragging) {
            val nextX = (startX + dx.toInt()).coerceIn(0, (screen.x - windowSize).coerceAtLeast(0))
            val nextY = (startY + dy.toInt()).coerceIn(0, (screen.y - windowSize).coerceAtLeast(0))
            if (nextX != params.x || nextY != params.y) {
              params.x = nextX
              params.y = nextY
              runCatching { windowManager.updateViewLayout(frame, params) }
            }
          }
          true
        }
        MotionEvent.ACTION_UP -> {
          if (dragging) {
            // Confirms the drop; the bubble then snaps to the nearest edge.
            haptic(VibrationEffect.EFFECT_CLICK, 18L)
            snapToEdge(params, screen, windowSize)
            prefs.edit().putInt("x", params.x).putInt("y", params.y).apply()
          } else {
            haptic(VibrationEffect.EFFECT_TICK, 8L)
            view.performClick()
          }
          true
        }
        MotionEvent.ACTION_CANCEL -> true
        else -> false
      }
    }

    try {
      windowManager.addView(frame, params)
      bubble = frame
      bubbleCircle = circle
      bubbleParams = params
      bubbleAdded = true
    } catch (_: Exception) {
      // Losing the permission while the service runs must not crash the app.
      stopSelf()
    }
  }

  /**
   * Best-effort haptic for the overlay process: `View.performHapticFeedback`
   * silently no-ops for CLOCK_TICK/VIRTUAL_KEY on some OEMs, so use the
   * predefined effects directly and honor the system touch-feedback setting.
   */
  private fun haptic(effect: Int, fallbackMilliseconds: Long) {
    val enabled =
      runCatching {
        Settings.System.getInt(contentResolver, Settings.System.HAPTIC_FEEDBACK_ENABLED, 1)
      }.getOrDefault(1) == 1
    if (!enabled) return
    val vibrator = ContextCompat.getSystemService(this, Vibrator::class.java) ?: return
    if (!vibrator.hasVibrator()) return
    runCatching {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        vibrator.vibrate(VibrationEffect.createPredefined(effect))
      } else {
        @Suppress("DEPRECATION")
        vibrator.vibrate(fallbackMilliseconds)
      }
    }
  }

  private fun snapToEdge(params: WindowManager.LayoutParams, screen: Point, windowSize: Int) {
    val nextX = if (params.x + windowSize / 2 < screen.x / 2) 0 else screen.x - windowSize
    val nextY = params.y.coerceIn(0, (screen.y - windowSize).coerceAtLeast(0))
    if (nextX != params.x || nextY != params.y) {
      params.x = nextX
      params.y = nextY
      runCatching { windowManager.updateViewLayout(bubble, params) }
    }
  }

  private fun clampBubble() {
    val params = bubbleParams ?: return
    val frame = bubble ?: return
    val screen = screenSize()
    val size = params.width
    val nextX = params.x.coerceIn(0, (screen.x - size).coerceAtLeast(0))
    val nextY = params.y.coerceIn(0, (screen.y - size).coerceAtLeast(0))
    if (nextX != params.x || nextY != params.y) {
      params.x = nextX
      params.y = nextY
      runCatching { windowManager.updateViewLayout(frame, params) }
    }
  }

  private fun hideBubble() {
    removeBubble()
  }

  private fun removeBubble() {
    val frame = bubble ?: return
    if (bubbleAdded) runCatching { windowManager.removeView(frame) }
    bubbleAdded = false
    bubble = null
    bubbleCircle = null
  }

  private fun openOverlay() {
    if (overlayOpen) return
    val params = bubbleParams ?: return
    overlayOpen = true
    val density = resources.displayMetrics.density
    val screen = screenSize()
    val windowSize = params.width
    val anchor =
      JSONObject().apply {
        put("x", (params.x + windowSize / 2f) / density)
        put("y", (params.y + windowSize / 2f) / density)
        put("size", 56)
        put("screenWidth", screen.x / density)
        put("screenHeight", screen.y / density)
        put("density", density)
        put("edge", if (params.x + windowSize / 2 < screen.x / 2) "left" else "right")
      }
    val intent =
      Intent(this, QuickAddActivity::class.java).apply {
        addFlags(
          Intent.FLAG_ACTIVITY_NEW_TASK or
            Intent.FLAG_ACTIVITY_CLEAR_TOP or
            Intent.FLAG_ACTIVITY_NO_ANIMATION or
            Intent.FLAG_ACTIVITY_EXCLUDE_FROM_RECENTS,
        )
        putExtra(EXTRA_ANCHOR, anchor.toString())
        if (devServerUrl != null) putExtra(EXTRA_DEV_SERVER, devServerUrl)
      }
    try {
      startActivity(intent)
    } catch (_: Exception) {
      overlayOpen = false
      Toast.makeText(this, "No se pudo abrir el registro rápido.", Toast.LENGTH_SHORT).show()
      maybeShowBubble()
    }
  }

  private fun handleOverlayClosed() {
    overlayOpen = false
    maybeShowBubble()
  }

  private fun loadBubbleTheme() {
    val dark =
      (resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) ==
        Configuration.UI_MODE_NIGHT_YES
    val prefs = getSharedPreferences(THEME_PREFS, MODE_PRIVATE)
    val isDark = prefs.getBoolean("isDark", dark)
    bubbleBackground =
      prefs.getString("background", if (isDark) "#19C37D" else "#006950") ?: "#006950"
    bubbleForeground =
      prefs.getString("foreground", if (isDark) "#052E1E" else "#FFFFFF") ?: "#FFFFFF"
  }

  private fun applyBubbleTheme(isDark: Boolean, background: String?, foreground: String?) {
    val defaultBackground = if (isDark) "#19C37D" else "#006950"
    val defaultForeground = if (isDark) "#052E1E" else "#FFFFFF"
    bubbleBackground = background ?: defaultBackground
    bubbleForeground = foreground ?: defaultForeground
    // Update the attached bubble in place: destroying and recreating the view
    // on every theme broadcast churns the window and loses the touch state.
    val circle = bubbleCircle ?: return
    if (!bubbleAdded) return
    val backgroundColor =
      runCatching { Color.parseColor(bubbleBackground) }
        .getOrDefault(Color.parseColor(defaultBackground))
    val foregroundColor =
      runCatching { Color.parseColor(bubbleForeground) }
        .getOrDefault(Color.parseColor(defaultForeground))
    circle.setTextColor(foregroundColor)
    val drawable = circle.background as? GradientDrawable
    if (drawable != null) {
      drawable.setColor(backgroundColor)
    } else {
      circle.background =
        GradientDrawable().apply {
          shape = GradientDrawable.OVAL
          setColor(backgroundColor)
        }
    }
  }

  private fun screenSize(): Point {
    return if (Build.VERSION.SDK_INT >= 30) {
      val bounds = windowManager.currentWindowMetrics.bounds
      Point(bounds.width(), bounds.height())
    } else {
      val point = Point()
      @Suppress("DEPRECATION") windowManager.defaultDisplay.getRealSize(point)
      point
    }
  }
}
