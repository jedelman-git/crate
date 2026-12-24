package app.hebrew.gate

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.FileProvider
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.Executors

/**
 * Looks at the project's GitHub releases, downloads a newer APK and hands it to Android's
 * installer. Android itself refuses an update that isn't signed with the same key.
 */
class Updater(private val context: Context, private val send: (String) -> Unit) {
    private val worker = Executors.newSingleThreadExecutor()
    private val main = Handler(Looper.getMainLooper())
    private var downloadUrl: String? = null
    private val apk: File get() = File(File(context.cacheDir, "updates").apply { mkdirs() }, "hebrew-gate.apk")

    fun check() = background {
        if (BuildConfig.UPDATE_REPO.isEmpty()) {
            tell("error", "This copy wasn't built on GitHub, so it has nowhere to look for updates.")
            return@background
        }
        tell("checking")
        val c = open("https://api.github.com/repos/${BuildConfig.UPDATE_REPO}/releases?per_page=100")
        when (c.responseCode) {
            200 -> Unit
            404 -> { tell("error", "No releases found. If the GitHub project is private, make it public."); return@background }
            403, 429 -> { tell("error", "GitHub is busy. Try again in an hour."); return@background }
            else -> throw IOException("GitHub answered ${c.responseCode}")
        }
        // The repository also holds Crate's releases ("v12"); this app's are tagged "hebrew-v12".
        val all = JSONArray(c.inputStream.bufferedReader().use { it.readText() })
        val release = (0 until all.length()).map { all.getJSONObject(it) }.maxByOrNull { buildOf(it) } ?: JSONObject()
        val build = buildOf(release)
        val assets = release.optJSONArray("assets")
        val url = (0 until (assets?.length() ?: 0))
            .map { assets!!.getJSONObject(it).optString("browser_download_url") }
            .firstOrNull { it.startsWith("https://github.com/") && it.endsWith(".apk") }
        if (build > BuildConfig.VERSION_CODE && url != null) {
            downloadUrl = url
            tell("available", release.optString("body"), "1.0.$build")
        } else tell("current")
    }

    private fun buildOf(release: JSONObject): Int {
        val tag = release.optString("tag_name")
        return if (tag.startsWith("hebrew-v")) tag.removePrefix("hebrew-v").toIntOrNull() ?: 0 else 0
    }

    fun install() = background {
        val url = downloadUrl ?: return@background
        if (!context.packageManager.canRequestPackageInstalls()) {
            tell("permission")
            main.post {
                context.startActivity(
                    Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${context.packageName}"))
                )
            }
            return@background
        }
        val c = open(url)
        if (c.responseCode != 200) throw IOException("Download answered ${c.responseCode}")
        val total = c.contentLengthLong
        var done = 0L
        var shown = -1
        c.inputStream.use { input ->
            apk.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    output.write(buffer, 0, n)
                    done += n
                    val percent = if (total > 0) (done * 100 / total).toInt() else 0
                    if (percent != shown) { shown = percent; tell("downloading", percent.toString()) }
                }
            }
        }
        if (total > 0 && done != total) throw IOException("Download was cut short")
        tell("ready")
        val file = FileProvider.getUriForFile(context, "app.hebrew.gate.files", apk)
        main.post {
            context.startActivity(
                Intent(Intent.ACTION_VIEW)
                    .setDataAndType(file, "application/vnd.android.package-archive")
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            )
        }
    }

    fun close() { worker.shutdown() }

    private fun open(url: String): HttpURLConnection = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        setRequestProperty("User-Agent", "HebrewGate-Android")
    }

    private fun background(job: () -> Unit) {
        worker.execute {
            try { job() } catch (e: Exception) {
                tell("error", if (e is IOException) "Couldn't reach GitHub. Check your connection and try again." else "Update failed: ${e.message}")
            }
        }
    }

    private fun tell(state: String, text: String = "", version: String = "") {
        val json = JSONObject().put("state", state).put("text", text).put("version", version).toString()
        main.post { send(json) }
    }
}
