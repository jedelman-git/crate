package app.crate.player

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class VoiceSearchTest {
    private val songs = listOf(
        VoiceSearch.Song(1, "Slow Tide", "Nina Vale", "Paper Rivers"),
        VoiceSearch.Song(2, "Pier Nine", "Harbor Trio", "Low Water"),
        VoiceSearch.Song(3, "Slow Tide", "Harbor Trio", "Low Water"),
    )
    private val lists = listOf("Gym", "RoadTrip Mix", "The Playlist", "Señor Beats", "Rock & Roll", "Empty")
        .mapIndexed { i, n -> VoiceSearch.Playlist(n, if (n == "Empty") emptyList() else listOf(i % 3 + 1L, 99L)) }
    private val search = VoiceSearch(songs, lists)
    private fun name(q: String, playlist: String? = null) = search.find(q, playlist)?.name

    @Test fun findsPlaylistsTheWayPeopleSayThem() {
        assertEquals("Gym", name("gym"))
        assertEquals("Gym", name("my gym playlist on Crate"))
        assertEquals("Gym", name("play the Gym playlist"))
        assertEquals("RoadTrip Mix", name("road trip mix"))
        assertEquals("RoadTrip Mix", name("road trip playlist"))
        assertEquals("Señor Beats", name("senor beats"))
        assertEquals("Rock & Roll", name("rock and roll playlist"))
        assertEquals("The Playlist", name("the playlist"))
        assertEquals("Gym", name("anything", "gym"))
    }

    @Test fun neverPlaysTheWrongThingForAMissingPlaylist() {
        assertNull(name("cooking playlist"))
        assertNull(name("empty playlist"))
        assertNull(name("slow tide", "cooking"))
        assertNull(name("zzz"))
    }

    @Test fun skipsMissingSongsAndUnderstandsShuffle() {
        val r = search.find("shuffle my gym playlist")!!
        assertEquals(listOf(1L), r.songs.map { it.id })
        assertTrue(r.shuffle)
    }

    @Test fun usesEveryGuessAndPrefersPlaylists() {
        assertEquals("Gym", search.findFirst(listOf("Jim", "gym"))!!.name)
        assertEquals("Gym", search.findFirst(listOf("slow tide", "gym"))!!.name)
        assertEquals("Slow Tide", search.findFirst(listOf("slow tide", "zzz"))!!.name)
        assertNull(search.findFirst(listOf("zzz")))
    }

    @Test fun findsArtistsAlbumsAndSongs() {
        assertEquals(listOf(2L, 3L), search.find("harbor trio")!!.songs.map { it.id })
        assertEquals("Paper Rivers", name("paper rivers"))
        assertEquals(1L, search.find("slow tide by nina vale")!!.songs.first().id)
    }
}
