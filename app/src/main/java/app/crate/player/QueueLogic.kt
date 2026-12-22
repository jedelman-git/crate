package app.crate.player

/** Queue order rules, kept free of Android so they can be unit tested. */
object QueueLogic {

    /** New order for [ids] with the song at [current] first and the rest shuffled. */
    fun shuffled(ids: List<Long>, current: Int, random: java.util.Random = java.util.Random()): List<Long> {
        if (current !in ids.indices) return ids.shuffled(random)
        val rest = ids.filterIndexed { i, _ -> i != current }
        return listOf(ids[current]) + rest.shuffled(random)
    }

    /**
     * Undo a shuffle: [current] put back in the order of [original]. Songs removed since are
     * left out, and songs added since go at the end.
     */
    fun restored(original: List<Long>, current: List<Long>): List<Long> {
        val left = HashMap<Long, Int>()
        current.forEach { left[it] = (left[it] ?: 0) + 1 }
        val out = ArrayList<Long>(current.size)
        fun take(id: Long) {
            val n = left[id] ?: 0
            if (n > 0) { out.add(id); left[id] = n - 1 }
        }
        original.forEach(::take)
        current.forEach(::take)
        return out
    }

    /** A song counts as played after 30 seconds of listening, or half of a shorter song. */
    fun countsAsPlayed(listenedMs: Long, durationMs: Long): Boolean =
        listenedMs >= 30_000 || (durationMs in 1 until 60_000 && listenedMs >= durationMs / 2)
}
