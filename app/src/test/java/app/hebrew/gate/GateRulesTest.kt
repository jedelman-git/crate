package app.hebrew.gate

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GateRulesTest {
    private val r = GateRules()
    private val min = 60_000L

    /** A review finished at 0, with YouTube open from then on. */
    private fun opened() { r.earn(0); assertFalse(r.look(true, 0)) }

    @Test fun coversYouTubeWithoutAReview() {
        assertTrue(r.look(true, 0))
        assertFalse(r.look(false, 10))
        assertTrue(r.look(true, 20))
    }

    @Test fun reopeningInsideTheWindowIsFree() {
        opened()
        r.look(false, 1 * min); assertFalse(r.look(true, 5 * min))
        r.look(false, 6 * min); assertFalse(r.look(true, 15 * min - 1))
    }

    @Test fun reopeningAfterTheWindowNeedsAReview() {
        opened()
        r.look(false, 1 * min)
        assertTrue(r.look(true, 15 * min))
        assertTrue(r.look(true, 15 * min + 500)) // and stays covered until the review is done
        r.earn(20 * min)
        assertFalse(r.look(true, 20 * min + 500))
    }

    @Test fun reopeningDoesNotRestartTheWindow() {
        opened()
        r.look(false, 9 * min); assertFalse(r.look(true, 10 * min))
        r.look(false, 11 * min); assertTrue(r.look(true, 16 * min))
    }

    @Test fun aLongVisitIsNotInterruptedButTheNextOneNeedsAReview() {
        opened()
        assertFalse(r.look(true, 14 * min))
        assertFalse(r.look(true, 60 * min))
        r.look(false, 61 * min)
        assertTrue(r.look(true, 62 * min))
    }

    @Test fun aFlickerDoesNotEndALongVisit() {
        opened()
        r.look(false, 20 * min)
        assertFalse(r.look(true, 20 * min + 300))
    }

    @Test fun shadeAndCallsDoNotEndALongVisit() {
        opened(); r.look(null, 20 * min); r.look(null, 25 * min)
        assertFalse(r.look(true, 25 * min + 100))
    }

    @Test fun lockingIsFreeInsideTheWindowAndLeavingAfterIt() {
        opened()
        r.lock(5 * min); assertFalse(r.look(true, 6 * min))
        r.lock(20 * min); assertTrue(r.look(true, 20 * min + 1))
    }

    @Test fun anUnusedPassRunsOut() {
        r.earn(0); r.look(false, 100)
        assertTrue(r.look(true, 2 * min))
    }
}
