package app.hebrew.gate

import android.content.Context
import android.util.Log
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors

/**
 * The owner's words and progress, in the app's private storage. Writes go to a temporary file
 * first and the previous version is kept as .bak, so a crash or full disk can't wipe them.
 * The review and the word list are two screens over the same data, so the newest copy is also
 * held in memory: a screen that opens right after a save never sees the older one.
 */
object Store {
    private const val USER = "user.json"
    private const val PROBLEM = "problem.txt"

    private val writer = Executors.newSingleThreadExecutor()
    private lateinit var dir: File
    private var cached: String? = null

    fun init(context: Context) { dir = context.filesDir }

    @Synchronized
    fun user(): String {
        cached?.let { return it }
        for (file in listOf(File(dir, USER), File(dir, "$USER.bak"))) {
            try {
                if (file.exists()) return JSONObject(file.readText()).toString().also { cached = it }
            } catch (e: Exception) { Log.w("Store", "Could not read ${file.name}", e) }
        }
        return "{}"
    }

    @Synchronized
    fun saveUser(text: String) {
        cached = text
        writer.execute {
            try {
                val file = File(dir, USER)
                val temp = File(dir, "$USER.tmp")
                temp.writeText(text)
                if (file.exists()) file.copyTo(File(dir, "$USER.bak"), overwrite = true)
                if (!temp.renameTo(file)) Log.w("Store", "Could not replace $USER")
            } catch (e: Exception) { Log.w("Store", "Could not write $USER", e) }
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
