package com.margelo.nitro.app.contactpicker

import com.margelo.nitro.core.Promise
import com.margelo.nitro.renderer.AndroidHost

class HybridContactPicker : HybridContactPickerSpec() {
  override fun pickContact(): Promise<Variant_NullType_PickedContact> {
    val result = Promise<Variant_NullType_PickedContact>()
    val activity = AndroidHost.activity
    if (activity == null) {
      result.reject(IllegalStateException("No hay una actividad para mostrar el selector de contactos."))
      return result
    }
    activity.runOnUiThread {
      val picker = ContactPickerFragment()
      try {
        picker.beginPick(result)
        activity.supportFragmentManager.beginTransaction().add(picker, null).commitNow()
        picker.launchPick()
      } catch (error: Throwable) {
        // If launching fails, detach the fragment we already added and settle
        // the promise instead of leaving both behind.
        ContactPickerFragment.PendingPick.promise = null
        runCatching {
          activity.supportFragmentManager.beginTransaction().remove(picker)
            .commitAllowingStateLoss()
        }
        result.reject(error)
      }
    }
    return result
  }

  companion object : HybridContactPickerSpec.Companion {
    override fun constructor() = HybridContactPicker()
  }
}
