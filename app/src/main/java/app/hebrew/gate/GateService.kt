package app.hebrew.gate

import android.accessibilityservice.AccessibilityService
import android.app.KeyguardManager
import android.content.BroadcastReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityWindowInfo
import androidx.core.content.ContextCompat

/**
 * Watches which app is on the screen and puts the review in front of YouTube.
 * It looks only at each window's app name, never at what the window contains.
 */
class GateService : AccessibilityService() {
    private val main = Handler(Looper.getMainLooper())
    private var shownAt = 0L
    private var listening = false

    private val lookAgain = Runnable { look() }
    private val showReview = Runnable { openReview() }

    private val screen = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action == Intent.ACTION_SCREEN_OFF) rules.lock(SystemClock.elapsedRealtime()) else lookSoon()
        }
    }

    override fun onServiceConnected() {
        running = true
        if (!listening) {
            val filter = IntentFilter(Intent.ACTION_SCREEN_OFF).apply {
                addAction(Intent.ACTION_SCREEN_ON)
                addAction(Intent.ACTION_USER_PRESENT)
            }
            ContextCompat.registerReceiver(this, screen, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
            listening = true
        }
        lookSoon()
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent) = lookSoon()

    override fun onInterrupt() = Unit

    override fun onUnbind(intent: Intent?): Boolean { stop(); return super.onUnbind(intent) }

    override fun onDestroy() { stop(); super.onDestroy() }

    private fun stop() {
        running = false
        main.removeCallbacksAndMessages(null)
        if (listening) { unregisterReceiver(screen); listening = false }
    }

    /** The window list can lag behind the event, so look now and a few more times. */
    private fun lookSoon() {
        look()
        main.removeCallbacks(lookAgain)
        for (delay in longArrayOf(150, 400, 1000, 2500)) main.postDelayed(lookAgain, delay)
    }

    private fun look() {
        val now = SystemClock.elapsedRealtime()
        if (!getSystemService(PowerManager::class.java).isInteractive) return
        if (getSystemService(KeyguardManager::class.java).isKeyguardLocked) return
        if (!rules.look(youtubeOnScreen(), now)) return
        val since = now - shownAt
        if (since < 2000) return
        shownAt = now
        if (since < 4000) {
            // The review is up but YouTube is still visible, e.g. in split screen: clear the screen first.
            performGlobalAction(GLOBAL_ACTION_HOME)
            main.removeCallbacks(showReview)
            main.postDelayed(showReview, 500)
        } else openReview()
    }

    private fun openReview() {
        startActivity(
            Intent(this, GateActivity::class.java)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        )
    }

    private fun youtubeOnScreen(): Boolean? {
        var somethingElse = false
        for (window in windows) {
            if (window.type != AccessibilityWindowInfo.TYPE_APPLICATION) continue
            val app = window.root?.packageName?.toString() ?: continue
            if (app == YOUTUBE) {
                if (!window.isInPictureInPictureMode) return true
            } else if (app !in IN_BETWEEN) somethingElse = true
        }
        return if (somethingElse) false else null
    }

    companion object {
        const val YOUTUBE = "com.google.android.youtube"

        /** Screens that pop up over YouTube without the owner having left it. */
        private val IN_BETWEEN = setOf(
            "android", "com.android.systemui", "com.android.intentresolver",
            "com.google.android.permissioncontroller", "com.android.permissioncontroller",
            "com.google.android.gms", "com.android.incallui", "com.samsung.android.incallui",
            "com.google.android.dialer", "com.android.server.telecom"
        )

        val rules = GateRules()
        var running = false
            private set

        /** On in Android's settings, even if Android hasn't started it yet. */
        fun isOn(context: Context): Boolean {
            val on = Settings.Secure.getString(context.contentResolver, Settings.Secure.ENABLED_ACCESSIBILITY_SERVICES) ?: ""
            val me = ComponentName(context, GateService::class.java)
            return on.split(':').any { ComponentName.unflattenFromString(it) == me }
        }
    }
}
