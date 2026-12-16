package expo.modules.keyboardimageinput

import android.content.ClipData
import android.content.ContentResolver
import android.content.Context
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.ActionMode
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.view.inputmethod.InputContentInfo
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import androidx.core.os.BundleCompat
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
import java.util.concurrent.RejectedExecutionException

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
      trackActionModes(view)
      // The keyboard reads the accepted types when it starts talking to the field; if it already is
      // (the field was focused before we attached), start that again.
      if (view.hasFocus()) {
        view.context.getSystemService(InputMethodManager::class.java)?.restartInput(view)
      }
      submit { deleteStaleFiles(context) }
      true
    }.runOnQueue(Queues.MAIN)

    OnDestroy {
      worker.shutdown()
      mainHandler.removeCallbacksAndMessages(null)
    }
  }

  private inner class ImageReceiver(
    private val context: Context,
    private val viewTag: Int,
    private val maxBytes: Long,
  ) : OnReceiveContentListener {
    override fun onReceiveContent(view: View, payload: ContentInfoCompat): ContentInfoCompat? {
      val resolver = context.contentResolver
      // The type of each item is asked of the resolver once (it can be a provider round trip, and
      // this runs on the main thread); the copy below reuses the answers.
      val mimeTypes = HashMap<Uri, String>()
      val split = payload.partition(
        Predicate { item ->
          val mimeType = imageMimeType(resolver, item)
          if (mimeType != null) {
            mimeTypes[item.uri] = mimeType
          }
          mimeType != null
        },
      )
      val images: ContentInfoCompat = split.first ?: return payload
      // A text paste closes the Paste / selection toolbar because the text changes; an image changes
      // no text, so the toolbar would stay up. Close it ourselves.
      finishActionModes(view)

      val targets = mutableListOf<Pair<Uri, String>>()
      val clip = images.clip
      for (index in 0 until clip.itemCount) {
        val uri = clip.getItemAt(index).uri ?: continue
        val mimeType = mimeTypes[uri] ?: continue
        targets.add(Pair(uri, mimeType))
      }
      val source = if (images.source == ContentInfoCompat.SOURCE_INPUT_METHOD) "keyboard" else "paste"
      // The keyboard's temporary read permission lasts as long as this object does (it is only
      // released when the object is collected), so the copy holds on to it and gives it back itself.
      val grant = keyboardGrant(payload)

      // Off the main thread: a GIF can be several MB.
      val queued = submit {
        try {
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
            try {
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
            } catch (error: Exception) {
              // The module was torn down while the copy ran: nobody is listening.
            }
          }
        } finally {
          releaseGrant(grant)
        }
      }
      if (!queued) {
        // Torn down: nobody will take the images.
        releaseGrant(grant)
      }

      // Whatever wasn't an image (text pasted next to one, say) goes on to the default handling.
      return split.second
    }
  }

  /**
   * Remembers the text action mode (the floating Paste / selection toolbar) the EditText opens, so
   * it can be closed after an image paste. TextView has no public call to end it, and React Native
   * already sets its own callbacks on both kinds, so wrap those: everything is passed through.
   * Safe to call again (an earlier wrapper is kept).
   */
  private fun trackActionModes(view: EditText) {
    if (view.customSelectionActionModeCallback !is ActionModeTracker) {
      view.customSelectionActionModeCallback = ActionModeTracker(view.customSelectionActionModeCallback)
    }
    if (view.customInsertionActionModeCallback !is ActionModeTracker) {
      view.customInsertionActionModeCallback = ActionModeTracker(view.customInsertionActionModeCallback)
    }
  }

  private fun finishActionModes(view: View) {
    if (view !is EditText) {
      return
    }
    (view.customSelectionActionModeCallback as? ActionModeTracker)?.finish()
    (view.customInsertionActionModeCallback as? ActionModeTracker)?.finish()
  }

  /** Passes every call to `delegate` (when there is one) and keeps the mode that is open. */
  private class ActionModeTracker(private val delegate: ActionMode.Callback?) : ActionMode.Callback {
    private var mode: ActionMode? = null

    fun finish() {
      mode?.finish()
      mode = null
    }

    override fun onCreateActionMode(mode: ActionMode, menu: Menu): Boolean {
      val created = delegate?.onCreateActionMode(mode, menu) ?: true
      this.mode = if (created) mode else null
      return created
    }

    override fun onPrepareActionMode(mode: ActionMode, menu: Menu): Boolean =
      delegate?.onPrepareActionMode(mode, menu) ?: false

    override fun onActionItemClicked(mode: ActionMode, item: MenuItem): Boolean =
      delegate?.onActionItemClicked(mode, item) ?: false

    override fun onDestroyActionMode(mode: ActionMode) {
      delegate?.onDestroyActionMode(mode)
      if (this.mode === mode) {
        this.mode = null
      }
    }
  }

  /** Runs `task` on the worker; false (instead of a crash) when the module has been destroyed. */
  private fun submit(task: () -> Unit): Boolean {
    return try {
      worker.execute(task)
      true
    } catch (error: RejectedExecutionException) {
      false
    }
  }

  /** The keyboard's `InputContentInfo` (with its read grant) that androidx puts in a commit's extras. */
  private fun keyboardGrant(payload: ContentInfoCompat): InputContentInfo? {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N_MR1) {
      return null
    }
    val extras = payload.extras ?: return null
    return try {
      BundleCompat.getParcelable(extras, EXTRA_INPUT_CONTENT_INFO, InputContentInfo::class.java)
    } catch (error: Exception) {
      null
    }
  }

  private fun releaseGrant(grant: InputContentInfo?) {
    try {
      grant?.releasePermission()
    } catch (error: Exception) {
      // Already released.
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
            // storage.rules take sizes strictly under the limit.
            if (total >= maxBytes) {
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

  /**
   * The image type of a clip item we accept, or null when it isn't one (text, links, other files).
   * Only `content://` URIs, and only the type the owning provider reports for that item: a clip's
   * own label is whatever the sender wrote, and a `file://` URI would be read with this app's
   * access (its private files included).
   */
  private fun imageMimeType(resolver: ContentResolver, item: ClipData.Item): String? {
    val uri = item.uri ?: return null
    if (uri.scheme != ContentResolver.SCHEME_CONTENT) {
      return null
    }
    val reported = try {
      resolver.getType(uri)
    } catch (error: Exception) {
      null
    }
    val mimeType = reported?.lowercase() ?: return null
    return if (mimeType == "image/jpg") "image/jpeg" else mimeType.takeIf { EXTENSIONS.containsKey(it) }
  }

  companion object {
    private const val EVENT_IMAGES = "onImages"
    private const val CACHE_DIRECTORY = "keyboard-images"
    private const val BUFFER_SIZE = 8192
    /** Where androidx.core's commit-content bridge puts the keyboard's `InputContentInfo` (a private constant there). */
    private const val EXTRA_INPUT_CONTENT_INFO = "androidx.core.view.extra.INPUT_CONTENT_INFO"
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
