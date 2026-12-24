package app.hebrew.gate

/**
 * Decides when YouTube must be covered. No Android code in here, so it can be tested.
 *
 * Finishing a review earns ONE visit. The visit ends when YouTube leaves the screen or the phone
 * is locked, and the next visit needs a new review.
 */
class GateRules {
    private var pass = false
    private var visiting = false
    private var earnedAt = 0L
    private var goneSince = -1L

    fun earn(now: Long) { pass = true; visiting = false; earnedAt = now; goneSince = -1 }

    fun end() { pass = false; visiting = false; goneSince = -1 }

    /**
     * [onScreen]: true = YouTube is showing, false = something else is, null = can't tell
     * (notification shade, share menu, phone call). Returns true when the review must be shown.
     */
    fun look(onScreen: Boolean?, now: Long): Boolean {
        if (onScreen == null) return false
        if (onScreen) {
            goneSince = -1
            if (pass) visiting = true
            return !pass
        }
        if (pass && visiting) {
            // Windows flicker while YouTube changes screens, so "gone" has to last a moment.
            if (goneSince < 0) goneSince = now else if (now - goneSince >= GONE_MS) end()
        } else if (pass && now - earnedAt > OPEN_WITHIN_MS) end()
        return false
    }

    companion object {
        const val GONE_MS = 600L
        const val OPEN_WITHIN_MS = 60_000L
    }
}
