package app.hebrew.gate

import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.os.SystemClock
import org.json.JSONObject

/** The review that stands in front of YouTube. Leaving early goes to the home screen, never to YouTube. */
class GateActivity : ScreenActivity() {
    override val screen = "review"

    // Holding the sound makes a video that already started behind us pause.
    private val quiet by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
            )
            .setOnAudioFocusChangeListener { }
            .build()
    }

    override fun onStart() {
        super.onStart()
        getSystemService(AudioManager::class.java).requestAudioFocus(quiet)
    }

    override fun onStop() {
        getSystemService(AudioManager::class.java).abandonAudioFocusRequest(quiet)
        super.onStop()
    }

    override fun handle(name: String, a: JSONObject) {
        when (name) {
            "openYouTube" -> {
                val youtube = packageManager.getLaunchIntentForPackage(GateService.YOUTUBE)
                if (youtube == null) { toast("YouTube isn't on this phone"); return }
                GateService.rules.earn(SystemClock.elapsedRealtime())
                startActivity(youtube)
                finishAndRemoveTask()
            }
            "leave" -> leave()
        }
    }

    override fun leave() {
        startActivity(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_HOME).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
