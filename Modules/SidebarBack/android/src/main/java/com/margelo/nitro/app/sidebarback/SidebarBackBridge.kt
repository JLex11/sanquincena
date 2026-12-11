package com.margelo.nitro.app.sidebarback

import android.os.Handler
import android.os.Looper
import androidx.activity.BackEventCompat
import androidx.activity.OnBackPressedCallback
import androidx.fragment.app.FragmentActivity
import com.margelo.nitro.core.Callback
import com.margelo.nitro.core.callOnUI
import com.margelo.nitro.renderer.AndroidHost
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Predictive-back bridge for the sidebar.
 *
 * The navigation stacks cannot drive the sidebar: `androidBackTransition`
 * only transforms stack screen surfaces, and registering `onAndroidBackPress`
 * (which the sidebar does while mounted) vetoes the stack preview entirely.
 * This bridge registers its own [OnBackPressedCallback] on the host
 * Activity's dispatcher and forwards the system back gesture's progress to
 * JS, where the sidebar provider maps it onto the panel imperatively.
 *
 * Arbitration: AndroidX picks the most recently registered enabled callback.
 * The stacks register theirs when their fragments start, so every
 * `setEnabled(true)` removes and re-adds this callback to become the newest
 * registration and win while the sidebar is open. On API < 34 the started /
 * progressed overrides simply never fire and the bridge degrades to the old
 * commit-only behavior.
 */
object SidebarBackBridge {
  private val main = Handler(Looper.getMainLooper())

  private val progressCallbacks =
    CopyOnWriteArraySet<Callback<(progress: Double, swipeEdge: String) -> Unit>>()
  private val cancelledCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()
  private val committedCallbacks = CopyOnWriteArraySet<Callback<() -> Unit>>()

  private var registeredActivity: FragmentActivity? = null

  /** Last enable state requested from JS; survives Activity recreates so
   * [reassertForActivity] can restore arbitration on every resume. */
  @Volatile private var desiredEnabled = false

  private val backCallback =
    object : OnBackPressedCallback(false) {
      override fun handleOnBackStarted(backEvent: BackEventCompat) {
        notifyProgress(backEvent)
      }

      override fun handleOnBackProgressed(backEvent: BackEventCompat) {
        notifyProgress(backEvent)
      }

      override fun handleOnBackCancelled() {
        for (callback in cancelledCallbacks) callback.callOnUI()
      }

      override fun handleOnBackPressed() {
        for (callback in committedCallbacks) callback.callOnUI()
      }
    }

  fun addProgressCallback(callback: Callback<(progress: Double, swipeEdge: String) -> Unit>) {
    // setOn* semantics are replacement: never accumulate duplicate handlers.
    progressCallbacks.clear()
    progressCallbacks.add(callback)
  }

  fun clearProgressCallbacks() {
    progressCallbacks.clear()
  }

  fun addCancelledCallback(callback: Callback<() -> Unit>) {
    cancelledCallbacks.clear()
    cancelledCallbacks.add(callback)
  }

  fun clearCancelledCallbacks() {
    cancelledCallbacks.clear()
  }

  fun addCommittedCallback(callback: Callback<() -> Unit>) {
    committedCallbacks.clear()
    committedCallbacks.add(callback)
  }

  fun clearCommittedCallbacks() {
    committedCallbacks.clear()
  }

  /**
   * Enables the callback on the current host Activity. Registration and the
   * remove/re-add arbitration happen on the main thread (hybrid methods run
   * on a JS thread); if no Activity exists yet, the next enable retries.
   */
  fun setEnabled(enabled: Boolean) {
    desiredEnabled = enabled
    main.post {
      if (!enabled) {
        backCallback.isEnabled = false
        runCatching { backCallback.remove() }
        registeredActivity = null
        return@post
      }
      // AndroidHost.activity throws when detached (recreate window) instead
      // of returning null; desiredEnabled keeps the intent for reassert.
      val activity = runCatching { AndroidHost.activity }.getOrNull() ?: return@post
      registerAsNewest(activity)
    }
  }

  /**
   * Re-wins arbitration for [activity] after its fragments re-register their
   * back callbacks (every ON_START: foreground return, Activity recreate,
   * programmatic navigation). Called from `MainActivity.onResume`, which
   * runs after the fragments' synchronous ON_START dispatch. No-op unless
   * JS last enabled the bridge.
   */
  fun reassertForActivity(activity: FragmentActivity) {
    if (!desiredEnabled) return
    registerAsNewest(activity)
  }

  private fun registerAsNewest(activity: FragmentActivity) {
    ensureRegistered(activity)
    // remove() + addCallback() re-registers as the newest callback, which
    // is what wins AndroidX back arbitration (there is no
    // dispatcher.removeCallback in AndroidX 1.10).
    backCallback.remove()
    activity.onBackPressedDispatcher.addCallback(activity, backCallback)
    backCallback.isEnabled = true
  }

  private fun ensureRegistered(activity: FragmentActivity) {
    if (registeredActivity === activity) return
    // The previous Activity (e.g. after a theme-change recreate) owns a dead
    // dispatcher; dropping our callback from it is best-effort cleanup.
    runCatching { backCallback.remove() }
    activity.onBackPressedDispatcher.addCallback(activity, backCallback)
    registeredActivity = activity
  }

  private fun notifyProgress(backEvent: BackEventCompat) {
    if (progressCallbacks.isEmpty()) return
    val progress = backEvent.progress.toDouble().coerceIn(0.0, 1.0)
    val swipeEdge =
      when (backEvent.swipeEdge) {
        BackEventCompat.EDGE_LEFT -> "left"
        BackEventCompat.EDGE_RIGHT -> "right"
        else -> "none"
      }
    for (callback in progressCallbacks) callback.callOnUI(progress, swipeEdge)
  }
}