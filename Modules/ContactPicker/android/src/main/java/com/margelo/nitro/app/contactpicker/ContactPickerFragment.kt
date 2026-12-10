package com.margelo.nitro.app.contactpicker

import android.content.Intent
import android.provider.ContactsContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.Fragment
import com.margelo.nitro.core.NullType
import com.margelo.nitro.core.Promise

/**
 * Presents the system contact picker and resolves with the picked phone row.
 * The system picker grants temporary access to the picked row, so no contacts
 * permission is declared or requested.
 */
class ContactPickerFragment : Fragment() {
  // The promise lives in a process-level holder, not a fragment field: if the
  // system recreates this fragment (rotation, don't-keep-activities), a fresh
  // instance's callback must still find and settle the original promise.
  private var pickResult: Promise<Variant_NullType_PickedContact>?
    get() = PendingPick.promise
    set(value) {
      PendingPick.promise = value
    }

  private val pickContact =
    registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
      val promise = pickResult
      pickResult = null
      if (promise == null) {
        finish()
        return@registerForActivityResult
      }
      val uri = result.data?.data
      if (uri == null) {
        promise.resolve(Variant_NullType_PickedContact.create(NullType.NULL))
        finish()
        return@registerForActivityResult
      }
      try {
        val resolver = requireContext().applicationContext.contentResolver
        val projection =
          arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER,
          )
        resolver
          .query(uri, projection, null, null, null)
          ?.use { cursor ->
            if (!cursor.moveToFirst()) {
              promise.resolve(Variant_NullType_PickedContact.create(NullType.NULL))
            } else {
              val nameIndex =
                cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
              val numberIndex =
                cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
              val name = if (nameIndex >= 0) cursor.getString(nameIndex) else null
              val number = if (numberIndex >= 0) cursor.getString(numberIndex) else null
              if (name.isNullOrBlank() || number.isNullOrBlank()) {
                promise.resolve(Variant_NullType_PickedContact.create(NullType.NULL))
              } else {
                promise.resolve(
                  Variant_NullType_PickedContact.create(PickedContact(name, number))
                )
              }
            }
          }
          ?: promise.resolve(Variant_NullType_PickedContact.create(NullType.NULL))
      } catch (error: Throwable) {
        promise.reject(error)
      }
      finish()
    }

  fun beginPick(result: Promise<Variant_NullType_PickedContact>) {
    pickResult = result
  }

  fun launchPick() {
    val intent =
      Intent(Intent.ACTION_PICK, ContactsContract.CommonDataKinds.Phone.CONTENT_URI)
    pickContact.launch(intent)
  }

  private fun finish() {
    if (!isAdded) return
    runCatching {
      parentFragmentManager.beginTransaction().remove(this).commitAllowingStateLoss()
    }
  }

  internal object PendingPick {
    @Volatile var promise: Promise<Variant_NullType_PickedContact>? = null
  }
}