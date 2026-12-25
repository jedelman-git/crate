package app.crate.player

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * Small JSON files in the app's private storage. Writes go to a temporary file first and the
 * previous version is kept as .bak, so a crash or full disk can't wipe the playlists.
 */
object Store {
    const val USER = "user.json"       // playlists, favourites, settings (owned by the screens)
    const val STATS = "stats.json"     // play counts (owned by PlaybackService)
    const val QUEUE = "queue.json"     // what was playing (owned by PlaybackService)
    const val POSITION = "position.json" // where in the queue; small, written every few seconds
    const val VOICE = "voice.json"     // names and playlists for voice requests (written by the screens)
    const val PROBLEM = "problem.txt"  // last crash, offered to the user as a fix request

    private val writer = Executors.newSingleThreadExecutor()
    private lateinit var dir: File

    fun init(context: Context) { dir = context.filesDir }

    fun readJson(name: String): JSONObject? {
        for (file in listOf(File(dir, name), File(dir, "$name.bak"))) {
            try {
                if (file.exists()) return JSONObject(file.readText())
            } catch (e: Exception) {
                Log.w("Store", "Could not read ${file.name}", e)
            }
        }
        return null
    }

    fun write(name: String, text: String) {
        writer.execute { writeNow(name, text) }
    }

    private fun writeNow(name: String, text: String) {
        try {
            val file = File(dir, name)
            val temp = File(dir, "$name.tmp")
            temp.writeText(text)
            if (file.exists()) file.copyTo(File(dir, "$name.bak"), overwrite = true)
            if (!temp.renameTo(file)) Log.w("Store", "Could not replace $name")
        } catch (e: Exception) {
            Log.w("Store", "Could not write $name", e)
        }
    }

    fun readProblem(): String {
        val file = File(dir, PROBLEM)
        return try { if (file.exists()) file.readText() else "" } catch (e: Exception) { "" }
    }

    /** Synchronous on purpose: the app may be about to close. */
    fun saveProblem(text: String) {
        try { File(dir, PROBLEM).writeText(text.take(6000)) } catch (e: Exception) { Log.w("Store", "No problem file", e) }
    }

    fun clearProblem() { File(dir, PROBLEM).delete() }
}
