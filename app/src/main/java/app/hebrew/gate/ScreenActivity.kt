package app.hebrew.gate

import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.Configuration
import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import org.json.JSONObject
import java.io.ByteArrayInputStream

/**
 * Hosts the screens (assets/www) and connects them to the phone.
 * Screens call Native.call(name, json); this class answers with window.onNative(event, data).
 */
abstract class ScreenActivity : ComponentActivity() {
    private val host = "appassets.androidplatform.net" // reserved by Google for local app pages
    protected val main = Handler(Looper.getMainLooper())
    protected var pageReady = false
        private set
    private lateinit var root: FrameLayout
    private lateinit var web: WebView

    /** "words" or "review": which screens the page shows. */
    protected abstract val screen: String

    /** The page has loaded and can be sent things. Main thread. */
    protected open fun onReady() = Unit

    /** Requests only one of the two activities understands. Main thread. */
    protected open fun handle(name: String, a: JSONObject) = Unit

    /** Back was pressed and the page had nothing to close. */
    protected abstract fun leave()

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
        val fill = FrameLayout.LayoutParams.MATCH_PARENT
        root.addView(web, FrameLayout.LayoutParams(fill, fill))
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
                    if (handled != "true") leave()
                }
            }
        })
        web.loadUrl("https://$host/index.html?screen=$screen")
    }

    override fun onStart() {
        super.onStart()
        if (pageReady) sendAll() // the other screen may have changed the words, or Settings the gate
    }

    override fun onConfigurationChanged(config: Configuration) {
        super.onConfigurationChanged(config)
        root.setBackgroundColor(getColor(R.color.ground))
        sendApp()
    }

    override fun onDestroy() {
        root.removeView(web)
        web.destroy()
        super.onDestroy()
    }

    protected fun emit(event: String, json: String) {
        main.post { if (!isDestroyed) web.evaluateJavascript("window.onNative && window.onNative(${JSONObject.quote(event)},$json)", null) }
    }

    protected fun toast(text: String) = emit("toast", JSONObject().put("text", text).toString())

    protected fun sendAll() {
        sendApp()
        emit("user", Store.user())
    }

    private fun sendApp() {
        val night = resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES
        val bars = WindowCompat.getInsetsController(window, web)
        bars.isAppearanceLightStatusBars = !night
        bars.isAppearanceLightNavigationBars = !night
        emit(
            "app", JSONObject()
                .put("version", BuildConfig.VERSION_NAME)
                .put("repo", BuildConfig.UPDATE_REPO)
                .put("phone", "${Build.MANUFACTURER} ${Build.MODEL}, Android ${Build.VERSION.RELEASE}")
                .put("night", night)
                .put("gateOn", GateService.isOn(this))
                .put("gateRunning", GateService.running)
                .put("problem", Store.readProblem())
                .toString()
        )
    }

    /** Opens the Claude app with the text filled in; any other app that takes text as a fallback. */
    private fun askClaude(text: String) {
        val share = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
        try {
            startActivity(Intent(share).setPackage("com.anthropic.claude"))
        } catch (e: ActivityNotFoundException) {
            startActivity(Intent.createChooser(share, "Send request"))
        }
    }

    private inner class Bridge {
        @JavascriptInterface
        fun call(name: String, json: String) {
            main.post {
                if (isDestroyed) return@post
                try {
                    val a = JSONObject(json)
                    when (name) {
                        "ready" -> { pageReady = true; sendAll(); onReady() }
                        "save" -> Store.saveUser(a.toString())
                        "askClaude" -> askClaude(a.getString("text"))
                        "problem" -> Store.saveProblem(a.getString("text"))
                        "clearProblem" -> { Store.clearProblem(); sendApp() }
                        else -> handle(name, a)
                    }
                } catch (e: Exception) {
                    Store.saveProblem("While doing \"$name\":\n" + android.util.Log.getStackTraceString(e))
                    toast("Something went wrong. Details are saved in the app under Gate.")
                }
            }
        }
    }

    /** Serves the bundled screens and refuses every other address. */
    private inner class LocalPages : WebViewClient() {
        private val types = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css")

        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true

        override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse {
            val url = request.url
            return try {
                if (url.host != host) missing() else {
                    val file = url.pathSegments.joinToString("/")
                    WebResourceResponse(types[file.substringAfterLast('.')] ?: "text/plain", "utf-8", assets.open("www/$file"))
                }
            } catch (e: Exception) { missing() }
        }

        private fun missing() = WebResourceResponse(
            "text/plain", "utf-8", 404, "Not Found", emptyMap(), ByteArrayInputStream(ByteArray(0))
        )
    }
}
