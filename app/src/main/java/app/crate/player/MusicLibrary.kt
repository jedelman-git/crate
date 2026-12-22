package app.crate.player

import android.Manifest
import android.content.ContentUris
import android.content.Context
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream

/** Reads the phone's own index of audio files. Never changes or moves a file. */
object MusicLibrary {
    val collection: Uri = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI

    val permission: String
        get() = if (Build.VERSION.SDK_INT >= 33) Manifest.permission.READ_MEDIA_AUDIO
        else Manifest.permission.READ_EXTERNAL_STORAGE

    fun allowed(context: Context): Boolean =
        context.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun uri(id: Long): Uri = ContentUris.withAppendedId(collection, id)

    /** Slow with a big collection: call off the main thread. */
    fun scan(context: Context): JSONArray {
        val columns = mutableListOf(
            "_id", "title", "artist", "album", "album_id", "duration", "_data", "date_added", "track", "year", "_size"
        )
        if (Build.VERSION.SDK_INT >= 30) columns.add("genre")
        val songs = JSONArray()
        context.contentResolver.query(
            collection, columns.toTypedArray(), "is_music != 0", null, null
        )?.use { c ->
            val at = columns.associateWith { c.getColumnIndex(it) }
            fun text(name: String): String = at[name]?.takeIf { it >= 0 }?.let { c.getString(it) } ?: ""
            fun number(name: String): Long = at[name]?.takeIf { it >= 0 }?.let { c.getLong(it) } ?: 0L
            while (c.moveToNext()) {
                songs.put(
                    JSONObject()
                        .put("id", number("_id"))
                        .put("title", text("title"))
                        .put("artist", text("artist"))
                        .put("album", text("album"))
                        .put("albumId", number("album_id"))
                        .put("dur", number("duration"))
                        .put("path", text("_data"))
                        .put("added", number("date_added"))
                        .put("track", number("track"))
                        .put("year", number("year"))
                        .put("size", number("_size"))
                        .put("genre", text("genre"))
                )
            }
        }
        return songs
    }

    /** Cover art as JPEG, or null when the file has none. */
    fun art(context: Context, id: Long, albumId: Long, size: Int): ByteArray? = try {
        if (Build.VERSION.SDK_INT >= 29) {
            val bitmap = context.contentResolver.loadThumbnail(uri(id), Size(size, size), null)
            ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.JPEG, 85, it) }.toByteArray()
        } else {
            val art = ContentUris.withAppendedId(Uri.parse("content://media/external/audio/albumart"), albumId)
            context.contentResolver.openInputStream(art)?.use { it.readBytes() }
        }
    } catch (e: Exception) {
        null
    }
}
