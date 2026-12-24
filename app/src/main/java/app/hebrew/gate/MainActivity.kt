package app.hebrew.gate

import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.provider.OpenableColumns
import android.provider.Settings
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.IntentCompat
import org.json.JSONObject
import java.util.concurrent.Executors

/** The app itself: the word list, the gate's on/off help, and updates. */
class MainActivity : ScreenActivity() {
    override val screen = "words"
    private val worker = Executors.newSingleThreadExecutor()
    private lateinit var updater: Updater
    private var exportText = ""

    private val pickFiles = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) readFiles(uris)
    }
    private val exportFile = registerForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { uri ->
        val text = exportText
        if (uri != null) worker.execute {
            val ok = try {
                contentResolver.openOutputStream(uri, "wt")?.use { it.write(text.toByteArray()) } != null
            } catch (e: Exception) { false }
            toast(if (ok) "Word list saved" else "Couldn't save the word list")
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        updater = Updater(this) { emit("update", it) }
        if (savedInstanceState != null) setIntent(Intent()) // already handled before the restart
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (pageReady) takeShared()
    }

    override fun onReady() = takeShared()

    override fun onDestroy() {
        updater.close()
        worker.shutdown()
        super.onDestroy()
    }

    override fun leave() { moveTaskToBack(true) }

    /** Words or a file shared into the app from WhatsApp, Claude, Notes... */
    private fun takeShared() {
        val shared = intent ?: return
        if (shared.action != Intent.ACTION_SEND) return
        setIntent(Intent())
        val file = IntentCompat.getParcelableExtra(shared, Intent.EXTRA_STREAM, Uri::class.java)
        val text = shared.getStringExtra(Intent.EXTRA_TEXT)
        if (file != null) readFiles(listOf(file))
        else if (text != null) emit("words", JSONObject().put("name", "").put("text", text).toString())
    }

    private fun readFiles(uris: List<Uri>) = worker.execute {
        for (uri in uris) try {
            // Only files other apps hand over, never this app's own private ones.
            if (uri.scheme != "content") throw IllegalArgumentException("Not a shared file")
            val name = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "file"
            val bytes = contentResolver.openInputStream(uri)?.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buffer = ByteArray(64 * 1024)
                while (out.size() <= LIMIT) { val n = input.read(buffer); if (n < 0) break; out.write(buffer, 0, n) }
                out.toByteArray()
            } ?: ByteArray(0)
            when {
                bytes.size > LIMIT -> toast("$name is too big to be a word list")
                isPacked(bytes) -> emit("cantRead", JSONObject().put("name", name).toString())
                else -> emit("words", JSONObject().put("name", name).put("text", decode(bytes)).toString())
            }
        } catch (e: Exception) { toast("Couldn't open that file") }
    }

    /** Word, Excel, PDF and pictures aren't plain text; those go through Claude. */
    private fun isPacked(b: ByteArray): Boolean {
        val start = b.take(4).map { it.toInt() and 0xff }
        if (start.take(2) == listOf(0xff, 0xfe) || start.take(2) == listOf(0xfe, 0xff)) return false // UTF-16 text
        return start == listOf(0x25, 0x50, 0x44, 0x46) || b.take(2000).any { it.toInt() == 0 }
    }

    private fun decode(b: ByteArray): String {
        val a = b.getOrNull(0)?.toInt()?.and(0xff)
        val c = b.getOrNull(1)?.toInt()?.and(0xff)
        return when {
            a == 0xff && c == 0xfe -> String(b, Charsets.UTF_16)
            a == 0xfe && c == 0xff -> String(b, Charsets.UTF_16)
            else -> String(b, Charsets.UTF_8)
        }.removePrefix("\uFEFF")
    }

    override fun handle(name: String, a: JSONObject) {
        when (name) {
            "pickFiles" -> pickFiles.launch(arrayOf("*/*"))
            "export" -> { exportText = a.getString("text"); exportFile.launch("hebrew-words.csv") }
            "openAccess" -> startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            "openAppSettings" -> startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            )
            "checkUpdate" -> updater.check()
            "installUpdate" -> updater.install()
        }
    }

    private companion object { const val LIMIT = 8 * 1024 * 1024 }
}
