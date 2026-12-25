package app.crate.player

import java.text.Normalizer

/** Works out what a spoken request means. Kept free of Android so it can be unit tested. */
class VoiceSearch(private val songs: List<Song>, private val playlists: List<Playlist>) {
    data class Song(val id: Long, val title: String, val artist: String, val album: String)
    data class Playlist(val name: String, val ids: List<Long>)

    /** [name] is what to tell the user is playing. */
    data class Result(val name: String, val songs: List<Song>, val shuffle: Boolean)

    /**
     * [query] is everything after "play", as the assistant heard it. [playlist] is set when the
     * assistant itself worked out that a playlist was meant. Null when nothing fits.
     */
    fun find(query: String, playlist: String? = null, app: String = "crate"): Result? {
        var said = words(playlist?.takeIf { it.isNotBlank() } ?: query)
        val all = words(query)
        if (said.size > 2 && said.last() == app && said[said.size - 2] in setOf("on", "in", "from", "with", "using")) said = said.dropLast(2)
        val shuffle = all.firstOrNull() == "shuffle" || said.firstOrNull() == "shuffle"
        if (said.firstOrNull() in setOf("shuffle", "play") && said.size > 1) said = said.drop(1)
        val asked = said.joinToString(" ")
        val mustBePlaylist = !playlist.isNullOrBlank() || "playlist" in said

        val best = playlists.filter { it.ids.isNotEmpty() }
            .map { it to score(asked, it.name) }.maxByOrNull { it.second }
        if (best != null && best.second >= if (mustBePlaylist) 55 else 75) {
            val byId = songs.associateBy { it.id }
            val found = best.first.ids.mapNotNull { byId[it] }
            if (found.isNotEmpty()) return Result(best.first.name, found, shuffle)
        }
        // Better to play nothing than something the user didn't ask for.
        if (mustBePlaylist) return null

        for (field in listOf(Song::artist, Song::album)) {
            val name = songs.map(field).distinct().filter { it.isNotBlank() }
                .map { it to score(asked, it) }.filter { it.second >= 90 }.maxByOrNull { it.second }?.first ?: continue
            return Result(name, songs.filter { field(it) == name }, shuffle || field == Song::artist)
        }
        val wanted = said.filter { it != "by" }.toSet()
        if (wanted.isEmpty()) return null
        val hits = songs.filter { words(it.title + " " + it.artist).containsAll(wanted) }
            .sortedByDescending { score(asked.substringBefore(" by "), it.title) }
        return if (hits.isEmpty()) null else Result(hits.first().title, hits, shuffle)
    }

    /** Speech recognition offers several guesses. A playlist in any of them beats a song in the first. */
    fun findFirst(guesses: List<String>, playlist: String? = null): Result? {
        val found = guesses.mapNotNull { find(it, playlist) }
        val names = playlists.map { it.name }.toSet()
        return found.firstOrNull { it.name in names } ?: found.firstOrNull()
    }

    companion object {
        private val filler = setOf("the", "a", "an", "my", "playlist", "please", "some", "songs", "music")
        private val accents = Regex("\\p{Mn}+")
        private val gaps = Regex("[^\\p{L}\\p{N}]+")

        fun words(text: String): List<String> =
            accents.replace(Normalizer.normalize(text.lowercase(), Normalizer.Form.NFD), "")
                .replace("&", " and ").replace("'", "").replace("\u2019", "")
                .split(gaps).filter { it.isNotEmpty() }

        /** How well [asked] fits [name], 0 to 100. */
        fun score(asked: String, name: String): Int {
            val a = words(asked)
            val b = words(name)
            if (a.isEmpty() || b.isEmpty()) return 0
            if (a == b) return 100
            // "my gym playlist" means Gym, but a playlist called "The Playlist" keeps its words.
            val x = a.filter { it !in filler }.ifEmpty { a }
            val y = b.filter { it !in filler }.ifEmpty { b }
            if (x == y) return 95
            val xs = x.joinToString("")
            val ys = y.joinToString("")
            if (xs == ys) return 92 // "road trip" and "Roadtrip"
            if (y.containsAll(x)) return 75 + 15 * x.size / y.size
            val close = 100 - 100 * distance(xs, ys) / maxOf(xs.length, ys.length)
            val inside = if (ys.length >= 4 && ys.startsWith(xs) && xs.length >= 4) 76 else 0
            return maxOf(inside, if (close >= 70) close * 85 / 100 else 0)
        }

        private fun distance(a: String, b: String): Int {
            var row = IntArray(b.length + 1) { it }
            for (i in 1..a.length) {
                val next = IntArray(b.length + 1)
                next[0] = i
                for (j in 1..b.length) next[j] = minOf(row[j] + 1, next[j - 1] + 1, row[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
                row = next
            }
            return row[b.length]
        }
    }
}
