package app.crate.player

import android.Manifest
import android.annotation.SuppressLint
import android.app.SearchManager
import android.content.ActivityNotFoundException
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.database.ContentObserver
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.provider.Settings
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.media3.session.MediaController
import androidx.media3.session.SessionToken
import com.google.common.util.concurrent.ListenableFuture
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.util.concurrent.Executor
import java.util.concurrent.Executors

/**
 * Hosts the screens (assets/www) and connects them to the phone.
 * Screens call Native.call(name, json); this class answers with window.onNative(event, data).
 */
class MainActivity : ComponentActivity() {
    private val host = "appassets.androidplatform.net" // reserved by Google for local app pages
    private val main = Handler(Looper.getMainLooper())
    private val worker = Executors.newSingleThreadExecutor()

    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var updater: Updater
    private var controller: ListenableFuture<MediaController>? = null
    private val waiting = ArrayList<(PlaybackService) -> Unit>()
    private var pageReady = false
    private val searcher = Executors.newSingleThreadExecutor()
    private var searched = false                      // files searched since the app opened

    private val askPermission = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (!MusicLibrary.allowed(this) && !shouldShowRequestPermissionRationale(MusicLibrary.permission)) {
            emit("blocked", "{}") // Android won't ask again, so the screen points to Settings instead
        }
        sendLibrary()
    }
    private val exportFile = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) worker.execute {
            val ok = try {
                val data = Store.readJson(Store.USER) ?: JSONObject()
                contentResolver.openOutputStream(uri)?.use { it.write(data.toString(2).toByteArray()) } != null
            } catch (e: Exception) { false }
            toast(if (ok) "Backup saved" else "Couldn't save the backup")
        }
    }
    private val importFile = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) worker.execute {
            try {
                val text = contentResolver.openInputStream(uri)?.use { it.readBytes().decodeToString() } ?: ""
                emit("imported", JSONObject(text).toString())
            } catch (e: Exception) { toast("That file isn't a Crate backup") }
        }
    }
    private val pickPlaylists = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { uris ->
        if (uris.isNotEmpty()) worker.execute {
            val lists = JSONArray()
            for (uri in uris) try {
                val file = contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                    ?.use { if (it.moveToFirst()) it.getString(0) else null } ?: "Playlist"
                val text = contentResolver.openInputStream(uri)?.use { PlaylistFinder.read(it) } ?: ""
                lists.put(PlaylistFinder.fileJson("picked:$file", "", file.substringBeforeLast('.'), text))
            } catch (e: Exception) { toast("Couldn't open one of those files") }
            emit("playlists", JSONObject().put("from", "picked").put("lists", lists).toString())
        }
    }
    private val rescan = Runnable { sendLibrary() }
    private val observer = object : ContentObserver(main) {
        override fun onChange(selfChange: Boolean) {
            main.removeCallbacks(rescan)
            main.postDelayed(rescan, 2000) // copying many files fires many changes: wait for a pause
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this)
        root.setBackgroundColor(getColor(R.color.ground))
        web = WebView(this)
        web.setBackgroundColor(Color.TRANSPARENT)
        web.settings.javaScriptEnabled = true
        web.settings.allowFileAccess = false
        web.settings.allowContentAccess = false
        web.isVerticalScrollBarEnabled = false
        web.webViewClient = LocalPages()
        web.addJavascriptInterface(Bridge(), "Native")
        root.addView(web, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        setContentView(root)

        // Keep the screens clear of the status bar, gesture bar, camera cut-out and keyboard.
        ViewCompat.setOnApplyWindowInsetsListener(root) { view, insets ->
            val b = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
            )
            view.setPadding(b.left, b.top, b.right, b.bottom)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                web.evaluateJavascript("window.onBack ? window.onBack() : false") { handled ->
                    if (handled != "true") moveTaskToBack(true)
                }
            }
        })

        updater = Updater(this) { emit("update", it) }
        PlaybackService.onEvent = { event, json -> emit(event, json) }
        connect()
        contentResolver.registerContentObserver(MusicLibrary.collection, true, observer)
        web.loadUrl("https://$host/index.html")
        if (savedInstanceState == null) playFromVoice(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        playFromVoice(intent)
    }

    private fun playFromVoice(intent: Intent?) {
        if (intent?.action != MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH) return
        val heard = intent.getStringArrayListExtra(VoiceActivity.EXTRA_HEARD)
            ?: arrayListOf(intent.getStringExtra(SearchManager.QUERY) ?: "")
        val extras = intent.extras
        player { it.playFromVoice(heard, extras) }
    }

    override fun onStart() {
        super.onStart()
        if (pageReady) {
            PlaybackService.instance?.sendAll()
            sendLibrary() // catches a permission changed in Settings
            if (!searched) searchFiles()
        }
    }

    override fun onDestroy() {
        PlaybackService.onEvent = null
        contentResolver.unregisterContentObserver(observer)
        main.removeCallbacks(rescan)
        controller?.let { MediaController.releaseFuture(it) }
        updater.close()
        worker.shutdown()
        searcher.shutdown()
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    /** Binding a controller is what starts the playback service and keeps it while we're open. */
    private fun connect() {
        val future = MediaController.Builder(this, SessionToken(this, ComponentName(this, PlaybackService::class.java))).buildAsync()
        controller = future
        future.addListener({
            PlaybackService.instance?.let { service ->
                service.sendAll()
                waiting.forEach { it(service) }
                waiting.clear()
            }
        }, Executor { main.post(it) })
    }

    private fun player(action: (PlaybackService) -> Unit) {
        val service = PlaybackService.instance
        if (service != null) action(service) else waiting.add(action)
    }

    private fun emit(event: String, json: String) {
        main.post { if (!isDestroyed) web.evaluateJavascript("window.onNative && window.onNative(${JSONObject.quote(event)},$json)", null) }
    }

    private fun toast(text: String) = emit("toast", JSONObject().put("text", text).toString())

    private fun sendLibrary() {
        if (worker.isShutdown) return
        worker.execute {
            val allowed = MusicLibrary.allowed(this)
            val songs = try { if (allowed) MusicLibrary.scan(this) else JSONArray() } catch (e: Exception) {
                toast("Couldn't read the music list: ${e.message}")
                return@execute
            }
            emit("library", JSONObject().put("allowed", allowed).put("songs", songs).toString())
            if (allowed) emit("playlists", JSONObject().put("from", "shared").put("lists", PlaylistFinder.shared(this)).toString())
        }
    }

    /** Only does anything once the user has turned on access to all files. */
    private fun searchFiles() {
        if (searcher.isShutdown || !MusicLibrary.allowed(this) || !PlaylistFinder.canSearchFiles(this)) return
        searched = true
        searcher.execute {
            try {
                emit("playlists", JSONObject().put("from", "files").put("lists", PlaylistFinder.searchFiles(this)).toString())
            } catch (e: Exception) { toast("The file search stopped early: ${e.message}") }
        }
    }

    private fun openFileAccess() {
        if (PlaylistFinder.canSearchFiles(this)) { searchFiles(); return }
        if (Build.VERSION.SDK_INT < 30) return
        searched = false // search as soon as the user comes back with it turned on
        try {
            startActivity(Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION, Uri.parse("package:$packageName")))
        } catch (e: ActivityNotFoundException) {
            startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
        }
    }

    private fun sendAppInfo() {
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        emit(
            "app", JSONObject()
                .put("version", BuildConfig.VERSION_NAME)
                .put("repo", BuildConfig.UPDATE_REPO)
                .put("phone", "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}")
                .put("night", night)
                .put("problem", Store.readProblem())
                .toString()
        )
    }

    /** Runs on the main thread. */
    private fun handle(name: String, a: JSONObject) {
        when (name) {
            "ready" -> {
                pageReady = true
                sendAppInfo()
                emit("user", (Store.readJson(Store.USER) ?: JSONObject()).toString())
                sendLibrary()
                searchFiles()
                PlaybackService.instance?.sendAll()
            }
            "allowMusic" -> {
                val ask = mutableListOf(MusicLibrary.permission)
                if (Build.VERSION.SDK_INT >= 33 &&
                    checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                ) ask.add(Manifest.permission.POST_NOTIFICATIONS)
                askPermission.launch(ask.toTypedArray())
            }
            "openSettings" -> startActivity(
                Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName"))
            )
            "rescan" -> { sendLibrary(); searchFiles() }
            "searchFiles" -> openFileAccess()
            "pickPlaylists" -> pickPlaylists.launch(arrayOf("*/*"))
            "save" -> Store.write(Store.USER, a.toString())
            "voice" -> Store.write(Store.VOICE, a.toString())
            "export" -> exportFile.launch("crate-backup.json")
            "import" -> importFile.launch(arrayOf("application/json", "application/octet-stream", "text/plain"))
            "look" -> {
                root.setBackgroundColor(Color.parseColor(a.getString("ground")))
                val light = !a.getBoolean("dark")
                val bars = WindowCompat.getInsetsController(window, web)
                bars.isAppearanceLightStatusBars = light
                bars.isAppearanceLightNavigationBars = light
            }
            "askClaude" -> askClaude(a.getString("text"))
            "checkUpdate" -> updater.check()
            "installUpdate" -> updater.install()
            "problem" -> Store.saveProblem(a.getString("text"))
            "clearProblem" -> Store.clearProblem()

            "play" -> player { it.play(a.getJSONArray("songs"), a.optInt("index", 0), a.optBoolean("shuffle")) }
            "add" -> player { it.add(a.getJSONArray("songs"), a.optBoolean("next")) }
            "toggle" -> player { it.toggle() }
            "next" -> player { it.next() }
            "previous" -> player { it.previous() }
            "seek" -> player { it.seek(a.getLong("ms")) }
            "skip" -> player { it.skip(a.getLong("ms")) }
            "jump" -> player { it.jump(a.getInt("index")) }
            "speed" -> player { it.setSpeed(a.getDouble("value").toFloat()) }
            "repeat" -> player { it.cycleRepeat() }
            "shuffle" -> player { it.toggleShuffle() }
            "removeAt" -> player { it.removeAt(a.getInt("index")) }
            "move" -> player { it.move(a.getInt("from"), a.getInt("to")) }
            "sleep" -> player { it.sleep(a.getInt("minutes")) }
        }
    }

    /** Opens the Claude app with the request filled in; any other app that takes text as a fallback. */
    private fun askClaude(text: String) {
        val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        try {
            startActivity(Intent(share).setPackage("com.anthropic.claude"))
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "Claude app not found. Pick where to send it.", Toast.LENGTH_LONG).show()
            startActivity(Intent.createChooser(share, "Send request"))
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun call(name: String, json: String) {
            main.post {
                if (isDestroyed) return@post
                try { handle(name, JSONObject(json)) } catch (e: Exception) {
                    Store.saveProblem("While doing \"$name\":\n" + android.util.Log.getStackTraceString(e))
                    toast("Something went wrong. Details are saved under My app.")
                    sendAppInfo()
                }
            }
        }
    }

    /** Serves the bundled screens and cover art, and refuses every other address. */
    private inner class LocalPages : WebViewClient() {
        private val types = mapOf(
            "html" to "text/html", "js" to "text/javascript", "css" to "text/css", "svg" to "image/svg+xml"
        )

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val url = request.url
            if (url.host != host) return missing()
            val parts = url.pathSegments
            return try {
                if (parts.size == 3 && parts[0] == "art") {
                    val size = (url.getQueryParameter("s")?.toIntOrNull() ?: 160).coerceIn(64, 800)
                    val art = MusicLibrary.art(this@MainActivity, parts[1].toLong(), parts[2].toLong(), size)
                    if (art == null) missing() else WebResourceResponse(
                        "image/jpeg", null, 200, "OK", mapOf("Cache-Control" to "max-age=86400"), ByteArrayInputStream(art)
                    )
                } else {
                    val file = parts.joinToString("/")
                    WebResourceResponse(types[file.substringAfterLast('.')] ?: "text/plain", "utf-8", assets.open("www/$file"))
                }
            } catch (e: Exception) { missing() }
        }

        private fun missing() = WebResourceResponse(
            "text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0))
        )
    }
}
