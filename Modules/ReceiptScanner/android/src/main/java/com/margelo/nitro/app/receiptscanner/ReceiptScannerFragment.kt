package com.margelo.nitro.app.receiptscanner

import android.app.Activity
import android.net.Uri
import android.os.Bundle
import androidx.activity.result.IntentSenderRequest
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.FileProvider
import androidx.fragment.app.Fragment
import com.google.mlkit.common.MlKit
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult
import java.io.File
import java.util.UUID

/**
 * Hosts the Activity Result launchers for the three intake paths. A fresh
 * fragment is added per request and removed after delivering its result, so
 * no result callback survives across screens.
 */
class ReceiptScannerFragment : Fragment() {
  companion object {
    const val MODE_SCANNER = "scanner"
    const val MODE_PICKER = "picker"
    const val MODE_CAMERA = "camera"

    private const val ARG_MODE = "mode"
    private const val ARG_LIMIT = "limit"
    private const val STATE_CAMERA_FILE = "pendingCameraFile"

    /**
     * Process-level callback holder so Activity/Fragment recreation while the
     * camera, picker or document scanner is open still settles the promise.
     */
    internal object PendingSession {
      @Volatile var onUris: ((List<Uri>) -> Unit)? = null
      @Volatile var onError: ((Throwable) -> Unit)? = null

      fun clear() {
        onUris = null
        onError = null
      }
    }

    fun newInstance(mode: String, limit: Int): ReceiptScannerFragment =
      ReceiptScannerFragment().apply {
        arguments =
          Bundle().apply {
            putString(ARG_MODE, mode)
            putInt(ARG_LIMIT, limit)
          }
      }
  }

  private var mode: String = MODE_SCANNER
  private var limit: Int = 10
  private var pendingCameraFile: File? = null

  private lateinit var scannerLauncher: androidx.activity.result.ActivityResultLauncher<IntentSenderRequest>
  private lateinit var singlePickerLauncher: androidx.activity.result.ActivityResultLauncher<PickVisualMediaRequest>
  private lateinit var multiplePickerLauncher: androidx.activity.result.ActivityResultLauncher<PickVisualMediaRequest>
  private lateinit var cameraLauncher: androidx.activity.result.ActivityResultLauncher<Uri>

  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    mode = requireArguments().getString(ARG_MODE) ?: MODE_SCANNER
    limit = requireArguments().getInt(ARG_LIMIT, 10).coerceIn(1, 20)
    pendingCameraFile = savedInstanceState?.getString(STATE_CAMERA_FILE)?.let { File(it) }

    scannerLauncher =
      registerForActivityResult(ActivityResultContracts.StartIntentSenderForResult()) { result ->
        val data = result.data
        val scanningResult =
          if (result.resultCode == Activity.RESULT_OK && data != null) {
            GmsDocumentScanningResult.fromActivityResultIntent(data)
          } else {
            null
          }
        deliver(scanningResult?.pages?.mapNotNull { it.imageUri } ?: emptyList())
      }

    singlePickerLauncher =
      registerForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        deliver(listOfNotNull(uri))
      }

    multiplePickerLauncher =
      registerForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(limit.coerceAtLeast(2)),
      ) { uris ->
        deliver(uris)
      }

    cameraLauncher =
      registerForActivityResult(ActivityResultContracts.TakePicture()) { success ->
        val file = pendingCameraFile
        pendingCameraFile = null
        if (success && file != null) {
          deliver(listOf(Uri.fromFile(file)))
        } else {
          file?.delete()
          deliver(emptyList())
        }
      }
  }

  fun begin(onUris: (List<Uri>) -> Unit, onError: (Throwable) -> Unit) {
    PendingSession.onUris = onUris
    PendingSession.onError = onError
  }

  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    pendingCameraFile?.absolutePath?.let { outState.putString(STATE_CAMERA_FILE, it) }
  }

  fun launch() {
    when (mode) {
      MODE_PICKER -> {
        val request = PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
        if (limit <= 1) singlePickerLauncher.launch(request) else multiplePickerLauncher.launch(request)
      }
      MODE_CAMERA -> launchCamera()
      else -> launchScanner()
    }
  }

  private fun launchScanner() {
    val options =
      GmsDocumentScannerOptions.Builder()
        .setGalleryImportAllowed(true)
        .setPageLimit(limit.coerceIn(1, 20))
        .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_JPEG)
        .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_BASE_WITH_FILTER)
        .build()

    // Same lazy ML Kit init as ReceiptOcr (the manifest provider is removed):
    // covers scanning as the first ML Kit use in a process. Idempotent.
    MlKit.initialize(requireContext().applicationContext)
    GmsDocumentScanning.getClient(options)
      .getStartScanIntent(requireActivity())
      .addOnSuccessListener { intentSender ->
        if (!isAdded) {
          fail(IllegalStateException("El escáner se cerró antes de abrir."))
          return@addOnSuccessListener
        }
        scannerLauncher.launch(IntentSenderRequest.Builder(intentSender).build())
      }
      .addOnFailureListener { error -> fail(error) }
  }

  private fun launchCamera() {
    try {
      val directory = File(requireContext().cacheDir, "receipts").apply { mkdirs() }
      val file = File(directory, "${UUID.randomUUID()}.jpg")
      pendingCameraFile = file
      val uri =
        FileProvider.getUriForFile(
          requireContext(),
          "${requireContext().packageName}.receipts",
          file,
        )
      cameraLauncher.launch(uri)
    } catch (error: Throwable) {
      fail(error)
    }
  }

  private fun deliver(uris: List<Uri>) {
    val callback = PendingSession.onUris
    PendingSession.clear()
    callback?.invoke(uris)
    removeSelf()
  }

  private fun fail(error: Throwable) {
    val callback = PendingSession.onError
    PendingSession.clear()
    callback?.invoke(error)
    removeSelf()
  }

  private fun removeSelf() {
    if (!isAdded) return
    runCatching {
      parentFragmentManager.beginTransaction().remove(this).commitAllowingStateLoss()
    }
  }

  override fun onDestroy() {
    val isRecreating = activity?.isChangingConfigurations == true
    val permanentRemoval = !isRecreating && (activity?.isFinishing == true || isRemoving)
    if (permanentRemoval) {
      val error = PendingSession.onError
      PendingSession.clear()
      pendingCameraFile?.delete()
      pendingCameraFile = null
      error?.invoke(IllegalStateException("El selector se cerró antes de terminar."))
    }
    super.onDestroy()
  }
}