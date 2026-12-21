package org.zotero.android.documentworker

import android.content.Context
import com.google.gson.Gson
import com.google.gson.annotations.SerializedName
import dagger.hilt.android.scopes.ViewModelScoped
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import androidx.core.util.writeBytes
import android.util.AtomicFile
import org.zotero.android.architecture.coroutines.Dispatchers
import org.zotero.android.documentworker.web.DocumentWorkerWebCallChainExecutor
import org.zotero.android.files.FileStore
import org.zotero.android.helpers.FileHelper
import java.io.File
import javax.inject.Inject

@ViewModelScoped
class DocumentWorkerController @Inject constructor(
    private val context: Context,
    private val dispatchers: Dispatchers,
    private val gson: Gson,
    private val fileStore: FileStore,
) {
    data class SDTPack(
        val bytes: ByteArray,
        val packVersion: Int,
        val schemaMajorVersion: Int,
    )

    private data class DocumentWorkerMetadata(
        @SerializedName("SDT_SCHEMA_VERSION") val schemaVersion: String,
        @SerializedName("SDT_PACK_VERSION") val packVersion: Int,
        @SerializedName("SDT_PROCESSOR_VERSIONS") val processors: Map<String, Int>? = null,
    )

    private fun readMetadata(): DocumentWorkerMetadata {
        val file = File(fileStore.documentWorkerDirectory(), "metadata.json")
        return gson.fromJson(file.readText(), DocumentWorkerMetadata::class.java)
    }

    private fun cacheFile(sourceHash: String, metadata: DocumentWorkerMetadata, contentType: String): File {
        // Source bytes alone do not identify the reflow. Outline and text mapping
        // change with the processor even when the pack format is unchanged.
        val processor = metadata.processors?.get(contentType.substringAfterLast('/')) ?: 0
        val version = "${metadata.packVersion}-${metadata.schemaVersion}-$processor"
        return File(fileStore.sdtCacheDirectory(), "$sourceHash-$version.sdt")
    }

    suspend fun getOrGenerateSDTPack(
        file: File,
        contentType: String = "application/pdf",
        password: String? = null,
        onProgress: (Int) -> Unit = {},
    ): SDTPack = withContext(dispatchers.io) {
        val metadata = readMetadata()
        val schemaMajorVersion = metadata.schemaVersion.substringBefore('.').toIntOrNull() ?: 0
        val sourceHash = FileHelper.cachedMD5(file)
            ?: throw IllegalStateException("Unable to hash file for SDT generation: ${file.absolutePath}")
        val cache = AtomicFile(cacheFile(sourceHash, metadata, contentType))
        val bytes = if (cache.baseFile.length() > 0) {
            cache.readFully()
        } else {
            val worker = DocumentWorkerWebCallChainExecutor(context, dispatchers, gson, fileStore)
            val generated = try {
                worker.start()
                withTimeout(600_000) {
                    worker.generateSDT(file, contentType, sourceHash, password, onProgress)
                }
            } finally {
                worker.close()
            }
            cache.writeBytes(generated)
            generated
        }
        SDTPack(
            bytes = bytes,
            packVersion = metadata.packVersion,
            schemaMajorVersion = schemaMajorVersion,
        )
    }
}