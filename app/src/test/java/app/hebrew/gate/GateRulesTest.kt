package app.hebrew.gate

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class GateRulesTest {
    private val r = GateRules()

    @Test fun coversYouTubeWithoutAReview() {
        assertTrue(r.look(true, 0))
        assertFalse(r.look(false, 10))
    }

    @Test fun oneReviewIsOneVisit() {
        r.earn(0)
        assertFalse(r.look(false, 100)) // YouTube is still opening
        assertFalse(r.look(true, 500))
        assertFalse(r.look(true, 3_600_000)) // a long visit is fine
        r.look(false, 3_600_100)
        r.look(false, 3_600_800)
        assertTrue(r.look(true, 3_601_000)) // back again: new review
    }

    @Test fun aFlickerDoesNotEndTheVisit() {
        r.earn(0); r.look(true, 100); r.look(false, 200)
        assertFalse(r.look(true, 500))
        r.look(false, 900)
        assertFalse(r.look(true, 1200))
    }

    @Test fun shadeAndCallsDoNotEndTheVisit() {
        r.earn(0); r.look(true, 100); r.look(null, 200); r.look(null, 90_000)
        assertFalse(r.look(true, 90_100))
    }

    @Test fun lockingThePhoneEndsTheVisit() {
        r.earn(0); r.look(true, 100); r.end()
        assertTrue(r.look(true, 200))
    }

    @Test fun anUnusedPassRunsOut() {
        r.earn(0); r.look(false, 61_000)
        assertTrue(r.look(true, 61_100))
    }
}
