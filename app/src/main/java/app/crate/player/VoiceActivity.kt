package app.crate.player

import android.content.ActivityNotFoundException
import android.content.Intent
import android.os.Bundle
import android.provider.MediaStore
import android.speech.RecognizerIntent
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts

/**
 * The "Crate Voice" icon. Listens as soon as it opens, then hands what it heard to MainActivity.
 * It exists because Gemini will open an app by name but won't ask Crate to play something.
 * The phone's own speech screen does the listening, so Crate needs no microphone permission.
 */
class VoiceActivity : ComponentActivity() {
    private val listen = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val heard = result.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)
        if (result.resultCode == RESULT_OK && !heard.isNullOrEmpty()) {
            startActivity(
                Intent(this, MainActivity::class.java)
                    .setAction(MediaStore.INTENT_ACTION_MEDIA_PLAY_FROM_SEARCH)
                    .putStringArrayListExtra(EXTRA_HEARD, heard)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            )
        }
        finish()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (savedInstanceState != null) return // turned sideways while listening
        try {
            listen.launch(
                Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_PROMPT, "Which playlist?")
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            )
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "This phone has no speech screen for Crate to use", Toast.LENGTH_LONG).show()
            finish()
        }
    }

    companion object {
        /** Everything the phone thinks was said, best guess first. */
        const val EXTRA_HEARD = "app.crate.player.HEARD"
    }
}
