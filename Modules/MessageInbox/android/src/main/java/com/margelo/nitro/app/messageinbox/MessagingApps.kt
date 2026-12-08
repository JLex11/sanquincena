package com.margelo.nitro.app.messageinbox

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.provider.Telephony

/**
 * Discovers installed apps that can receive SMS.
 *
 * The notification listener captures bank alerts through the SMS app's own
 * notifications, so the settings list must offer real handlers only. Two
 * filters keep personal messaging apps out: the package must resolve
 * `smsto:` and must request `SEND_SMS` (or be the current default handler).
 */
object MessagingApps {
  private const val SEND_SMS = "android.permission.SEND_SMS"

  fun installed(context: Context): Array<MessagingApp> {
    val packageManager = context.packageManager
    val defaultPackage = defaultSmsPackage(context)
    val packages = LinkedHashSet<String>()
    defaultPackage?.let(packages::add)
    for (scheme in listOf("smsto:", "sms:")) {
      val intent = Intent(Intent.ACTION_SENDTO, Uri.parse(scheme))
      val resolutions =
        runCatching { packageManager.queryIntentActivities(intent, 0) }.getOrElse { emptyList() }
      resolutions.forEach { resolution -> resolution.activityInfo?.packageName?.let(packages::add) }
    }
    return packages
      .asSequence()
      .filter { it != context.packageName }
      .filter { it == defaultPackage || requestsSendSms(packageManager, it) }
      .map { MessagingApp(it, appLabel(packageManager, it), it == defaultPackage) }
      .sortedWith(compareByDescending<MessagingApp> { it.isDefault }.thenBy { it.label.lowercase() })
      .toList()
      .toTypedArray()
  }

  @Suppress("DEPRECATION")
  private fun defaultSmsPackage(context: Context): String? =
    try {
      Telephony.Sms.getDefaultSmsPackage(context)
    } catch (_: Exception) {
      null
    }

  @Suppress("DEPRECATION")
  private fun requestsSendSms(packageManager: PackageManager, packageName: String): Boolean =
    try {
      val info: PackageInfo = packageManager.getPackageInfo(packageName, PackageManager.GET_PERMISSIONS)
      info.requestedPermissions?.contains(SEND_SMS) == true
    } catch (_: Exception) {
      false
    }

  private fun appLabel(packageManager: PackageManager, packageName: String): String =
    try {
      val info = packageManager.getApplicationInfo(packageName, 0)
      packageManager.getApplicationLabel(info).toString().trim().ifEmpty { packageName }
    } catch (_: Exception) {
      packageName
    }
}
