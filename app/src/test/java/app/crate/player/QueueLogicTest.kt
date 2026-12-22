package app.crate.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QueueLogicTest {
    private val ids = (1L..50L).toList()

    @Test fun shuffleKeepsCurrentFirstAndLosesNothing() {
        val out = QueueLogic.shuffled(ids, 7)
        assertEquals(8L, out.first())
        assertEquals(ids, out.sorted())
    }

    @Test fun restorePutsOriginalOrderBack() =
        assertEquals(ids, QueueLogic.restored(ids, QueueLogic.shuffled(ids, 20)))

    @Test fun restoreHandlesRemovedAndAddedSongs() =
        assertEquals(listOf(1L, 3L, 9L), QueueLogic.restored(listOf(1L, 2L, 3L), listOf(9L, 3L, 1L)))

    @Test fun restoreKeepsRepeatedSongs() =
        assertEquals(listOf(1L, 1L, 2L), QueueLogic.restored(listOf(1L, 2L), listOf(1L, 2L, 1L)).sorted())

    @Test fun playCounting() {
        assertTrue(QueueLogic.countsAsPlayed(30_000, 200_000))
        assertTrue(QueueLogic.countsAsPlayed(10_000, 20_000))
        assertFalse(QueueLogic.countsAsPlayed(10_000, 200_000))
        assertFalse(QueueLogic.countsAsPlayed(10_000, -1))
    }
}
