package app.crate.player

import android.content.ContentUris
import android.content.Context
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.nio.ByteBuffer
import java.nio.charset.CharacterCodingException
import java.nio.charset.Charset

/**
 * Finds playlists that other apps left on the phone. Only reads. The entries inside playlist files
 * are matched to songs in logic.js.
 */
object PlaylistFinder {
    private val playlistTypes = setOf("m3u", "m3u8", "pls", "wpl", "xspf")
    private const val MAX_BYTES = 2_000_000

    /** Playlists in Android's shared list, which many music apps write to. */
    fun shared(context: Context): JSONArray {
        val lists = JSONArray()
        @Suppress("DEPRECATION") val base: Uri = MediaStore.Audio.Playlists.EXTERNAL_CONTENT_URI
        try {
            context.contentResolver.query(base, arrayOf("_id", "name", "_data"), null, null, null)?.use { c ->
                while (c.moveToNext()) {
                    val uri = ContentUris.withAppendedId(base, c.getLong(0))
                    val path = c.getString(2) ?: ""
                    lists.put(
                        JSONObject()
                            .put("key", path.ifEmpty { uri.toString() })
                            .put("path", path)
                            .put("name", c.getString(1) ?: "")
                            .put("ids", members(context, uri))
                            // Not every phone allows this; the ids above are the main source.
                            .put("text", try { context.contentResolver.openInputStream(uri)?.use { read(it) } ?: "" } catch (e: Exception) { "" })
                    )
                }
            }
        } catch (e: Exception) {
            android.util.Log.w("PlaylistFinder", "No shared playlists", e)
        }
        return lists
    }

    private fun members(context: Context, playlist: Uri): JSONArray {
        val ids = JSONArray()
        try {
            context.contentResolver.query(
                Uri.withAppendedPath(playlist, "members"), arrayOf("audio_id"), null, null, "play_order"
            )?.use { c -> while (c.moveToNext()) ids.put(c.getLong(0)) }
        } catch (e: Exception) {
            android.util.Log.w("PlaylistFinder", "Could not read members", e)
        }
        return ids
    }

    /** Whether the user has allowed Crate to look through every folder. */
    fun canSearchFiles(context: Context): Boolean =
        if (Build.VERSION.SDK_INT >= 30) Environment.isExternalStorageManager() else MusicLibrary.allowed(context)

    /** Slow: walks all shared folders and memory cards for playlist files. */
    fun searchFiles(context: Context): JSONArray {
        val lists = JSONArray()
        fun walk(dir: File, depth: Int) {
            for (f in dir.listFiles() ?: return) {
                if (f.isDirectory) {
                    if (depth < 20 && !f.name.startsWith(".") && !(depth == 0 && f.name == "Android")) walk(f, depth + 1)
                } else if (f.extension.lowercase() in playlistTypes) {
                    try {
                        lists.put(fileJson(f.path, f.path, f.nameWithoutExtension, f.inputStream().use { read(it) }))
                    } catch (e: Exception) { android.util.Log.w("PlaylistFinder", "Could not read a playlist file", e) }
                }
            }
        }
        // The app's own folder on each storage is <root>/Android/data/..., which gives us each root.
        context.getExternalFilesDirs(null).filterNotNull()
            .map { File(it.path.substringBefore("/Android/")) }.distinct()
            .forEach { walk(it, 0) }
        return lists
    }

    fun fileJson(key: String, path: String, name: String, text: String): JSONObject =
        JSONObject().put("key", key).put("path", path).put("name", name).put("ids", JSONArray()).put("text", text)

    /** Old playlist files are often not UTF-8. */
    fun read(input: InputStream): String {
        val bytes = input.readBytes()
        if (bytes.size > MAX_BYTES) return ""
        return try {
            Charsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString()
        } catch (e: CharacterCodingException) {
            String(bytes, Charset.forName("windows-1252"))
        }
    }
}
