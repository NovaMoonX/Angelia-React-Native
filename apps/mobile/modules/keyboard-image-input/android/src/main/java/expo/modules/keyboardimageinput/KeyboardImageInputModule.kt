package expo.modules.keyboardimageinput

import android.content.ClipData
import android.content.ClipDescription
import android.content.ContentResolver
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.core.util.Predicate
import androidx.core.view.ContentInfoCompat
import androidx.core.view.OnReceiveContentListener
import androidx.core.view.ViewCompat
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.IOException
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Lets a React Native TextInput receive images: GIFs, stickers and images from the keyboard (the
 * Commit Content API) and images pasted from the clipboard.
 *
 * React Native's TextInput advertises no content types, so keyboards such as Gboard grey out their
 * GIF and sticker buttons ("This app does not support images here"). `attach` registers an
 * `OnReceiveContentListener` on the TextInput's EditText (AppCompatEditText advertises the types to
 * the keyboard and routes commitContent and paste to the listener, on every API level). Each image
 * is copied into the app's cache (the keyboard's content URI permission is short-lived and the file
 * must outlive it) and reported to JS in an `onImages` event as a `file://` URI with its type and
 * size. Bytes are copied as they are, so GIFs stay animated and PNG/WebP stickers keep transparency.
 */
class KeyboardImageInputModule : Module() {
  private val worker = Executors.newSingleThreadExecutor()
  private val mainHandler = Handler(Looper.getMainLooper())

  override fun definition() = ModuleDefinition {
    Name("KeyboardImageInput")

    Events(EVENT_IMAGES)

    // Idempotent: attaching again to the same view replaces the listener (and its size limit).
    // Resolves false when the native view doesn't exist (yet) or isn't a text field.
    AsyncFunction("attach") { viewTag: Int, maxBytes: Double ->
      val view = appContext.findView<View>(viewTag)
      if (view !is EditText) {
        return@AsyncFunction false
      }
      val context = view.context.applicationContext
      ViewCompat.setOnReceiveContentListener(
        view,
        ADVERTISED_MIME_TYPES,
        ImageReceiver(context, viewTag, maxBytes.toLong()),
      )
      // The keyboard reads the accepted types when it starts talking to the field; if it already is
      // (the field was focused before we attached), start that again.
      if (view.hasFocus()) {
        view.context.getSystemService(InputMethodManager::class.java)?.restartInput(view)
      }
      worker.execute { deleteStaleFiles(context) }
      true
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      worker.shutdown()
    }
  }

  private inner class ImageReceiver(
    private val context: Context,
    private val viewTag: Int,
    private val maxBytes: Long,
  ) : OnReceiveContentListener {
    override fun onReceiveContent(view: View, payload: ContentInfoCompat): ContentInfoCompat? {
      val resolver = context.contentResolver
      val description = payload.clip.description
      val split = payload.partition(Predicate { item -> imageMimeType(resolver, item, description) != null })
      val images: ContentInfoCompat = split.first ?: return payload

      val targets = mutableListOf<Pair<Uri, String>>()
      val clip = images.clip
      for (index in 0 until clip.itemCount) {
        val item = clip.getItemAt(index)
        val uri = item.uri ?: continue
        val mimeType = imageMimeType(resolver, item, description) ?: continue
        targets.add(Pair(uri, mimeType))
      }
      val source = if (images.source == ContentInfoCompat.SOURCE_INPUT_METHOD) "keyboard" else "paste"

      // Off the main thread: a GIF can be several MB. The keyboard's permission to read the URI
      // is held until its InputContentInfo is released, which is long after this starts.
      worker.execute {
        val copied = mutableListOf<Map<String, Any?>>()
        var tooLarge = 0
        var failed = 0
        for ((uri, mimeType) in targets) {
          try {
            copied.add(copyToCache(context, uri, mimeType, maxBytes))
          } catch (error: TooLargeException) {
            tooLarge += 1
          } catch (error: Exception) {
            failed += 1
          }
        }
        mainHandler.post {
          sendEvent(
            EVENT_IMAGES,
            mapOf(
              "viewTag" to viewTag,
              "source" to source,
              "images" to copied,
              "tooLargeCount" to tooLarge,
              "failedCount" to failed,
            ),
          )
        }
      }

      // Whatever wasn't an image (text pasted next to one, say) goes on to the default handling.
      return split.second
    }
  }

  private class TooLargeException : Exception()

  private fun copyToCache(context: Context, uri: Uri, mimeType: String, maxBytes: Long): Map<String, Any?> {
    val directory = File(context.cacheDir, CACHE_DIRECTORY)
    directory.mkdirs()
    val file = File(directory, "${UUID.randomUUID()}.${EXTENSIONS.getValue(mimeType)}")
    var total = 0L
    try {
      val input = context.contentResolver.openInputStream(uri) ?: throw IOException("No stream for $uri")
      input.use { source ->
        file.outputStream().use { sink ->
          val buffer = ByteArray(BUFFER_SIZE)
          while (true) {
            val read = source.read(buffer)
            if (read < 0) {
              break
            }
            total += read
            if (total > maxBytes) {
              throw TooLargeException()
            }
            sink.write(buffer, 0, read)
          }
        }
      }
    } catch (error: Exception) {
      file.delete()
      throw error
    }

    // Bounds only: nothing is decoded into memory (and it reads GIF, PNG and WebP headers).
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(file.absolutePath, bounds)

    return mapOf(
      "uri" to Uri.fromFile(file).toString(),
      "mimeType" to mimeType,
      "width" to maxOf(bounds.outWidth, 0),
      "height" to maxOf(bounds.outHeight, 0),
      "size" to total.toDouble(),
    )
  }

  private fun deleteStaleFiles(context: Context) {
    val cutoff = System.currentTimeMillis() - STALE_AFTER_MS
    File(context.cacheDir, CACHE_DIRECTORY).listFiles()?.forEach { file ->
      if (file.lastModified() < cutoff) {
        file.delete()
      }
    }
  }

  /** The image type of a clip item we accept, or null when it isn't one (text, links, other files). */
  private fun imageMimeType(resolver: ContentResolver, item: ClipData.Item, description: ClipDescription): String? {
    val uri = item.uri ?: return null
    val reported = try {
      resolver.getType(uri)
    } catch (error: Exception) {
      null
    }
    val fromDescription = (0 until description.mimeTypeCount)
      .map { description.getMimeType(it) }
      .firstOrNull { it.startsWith("image/") }
    val mimeType = (reported ?: fromDescription)?.lowercase() ?: return null
    return if (mimeType == "image/jpg") "image/jpeg" else mimeType.takeIf { EXTENSIONS.containsKey(it) }
  }

  companion object {
    private const val EVENT_IMAGES = "onImages"
    private const val CACHE_DIRECTORY = "keyboard-images"
    private const val BUFFER_SIZE = 8192
    private const val STALE_AFTER_MS = 3L * 24 * 60 * 60 * 1000

    /** What the keyboard is told the field takes. */
    private val ADVERTISED_MIME_TYPES = arrayOf("image/gif", "image/png", "image/webp", "image/jpeg")

    /** What we accept (a clipboard image can also be HEIC), and the file extension for each. */
    private val EXTENSIONS = mapOf(
      "image/gif" to "gif",
      "image/png" to "png",
      "image/webp" to "webp",
      "image/jpeg" to "jpg",
      "image/heic" to "heic",
      "image/heif" to "heif",
    )
  }
}
