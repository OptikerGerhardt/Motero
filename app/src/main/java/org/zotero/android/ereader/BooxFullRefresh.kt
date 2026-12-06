package org.zotero.android.ereader

import android.os.Build
import com.onyx.android.sdk.api.device.epd.EpdController
import com.onyx.android.sdk.api.device.epd.UpdateMode
import timber.log.Timber

internal object BooxFullRefresh {
    val available: Boolean
        get() = Build.MANUFACTURER.equals("ONYX", ignoreCase = true) ||
            Build.MANUFACTURER.equals("BOOX", ignoreCase = true) ||
            Build.BRAND.equals("BOOX", ignoreCase = true)

    fun request() {
        try {
            EpdController.repaintEveryThing(UpdateMode.GC)
        } catch (error: RuntimeException) {
            Timber.w(error, "BOOX full display refresh was unavailable")
        } catch (error: LinkageError) {
            Timber.w(error, "BOOX firmware does not expose the expected display API")
        }
    }
}
