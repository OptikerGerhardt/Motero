package org.zotero.android.ereader

import android.os.Build
import android.view.View
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.api.device.epd.UpdateMode
import timber.log.Timber

internal object BooxFullRefresh {
    val available: Boolean
        get() = Build.MANUFACTURER.equals("ONYX", ignoreCase = true) ||
            Build.MANUFACTURER.equals("BOOX", ignoreCase = true) ||
            Build.BRAND.equals("BOOX", ignoreCase = true)

    fun request(view: View) {
        try {
            // Route the refresh through the active window's BOOX View hook.
            EpdController.refreshScreen(view.rootView, UpdateMode.GC)
        } catch (error: RuntimeException) {
            Timber.w(error, "BOOX full display refresh was unavailable")
        } catch (error: LinkageError) {
            Timber.w(error, "BOOX firmware does not expose the expected display API")
        } catch (error: AssertionError) {
            Timber.w(error, "BOOX SDK could not find the display refresh hook")
        }
    }
}
