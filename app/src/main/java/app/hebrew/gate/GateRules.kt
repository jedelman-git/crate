package app.hebrew.gate

/**
 * Decides when YouTube must be covered. No Android code in here, so it can be tested.
 *
 * Finishing a review opens YouTube and starts a 15-minute window. Inside the window YouTube can be
 * left and reopened, or the phone locked, without a new review. A visit still going when the window
 * runs out is never interrupted; the next opening after it needs a review.
 */
class GateRules {
    private var pass = false
    private var earnedAt = 0L
    private var openedAt = -1L  // when YouTube first opened after the review; the window counts from here
    private var goneSince = -1L // when YouTube left the screen; -1 while it is showing

    fun earn(now: Long) { pass = true; earnedAt = now; openedAt = -1; goneSince = -1 }

    /** The phone was locked: that counts as leaving YouTube, straight away. */
    fun lock(now: Long) { if (pass && openedAt >= 0) goneSince = now - GONE_MS }

    /**
     * [onScreen]: true = YouTube is showing, false = something else is, null = can't tell
     * (notification shade, share menu, phone call). Returns true when the review must be shown.
     */
    fun look(onScreen: Boolean?, now: Long): Boolean {
        if (onScreen == null) return false
        if (!onScreen) {
            if (goneSince < 0) goneSince = now
            return false
        }
        if (pass) {
            // Windows flicker while YouTube changes screens, so "gone" has to last a moment.
            val left = goneSince >= 0 && now - goneSince >= GONE_MS
            pass = if (openedAt < 0) now - earnedAt <= OPEN_WITHIN_MS else !left || now - openedAt < WINDOW_MS
            if (pass && openedAt < 0) openedAt = now
        }
        goneSince = -1
        return !pass
    }

    companion object {
        const val WINDOW_MS = 15 * 60_000L
        const val GONE_MS = 600L
        const val OPEN_WITHIN_MS = 60_000L
    }
}
