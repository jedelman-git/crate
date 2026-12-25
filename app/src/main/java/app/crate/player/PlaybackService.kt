package app.crate.player

import android.app.PendingIntent
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.provider.MediaStore
import androidx.annotation.OptIn
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory
import androidx.media3.extractor.DefaultExtractorsFactory
import androidx.media3.session.LibraryResult
import androidx.media3.session.MediaLibraryService
import androidx.media3.session.MediaSession
import androidx.media3.session.SessionError
import com.google.common.collect.ImmutableList
import com.google.common.util.concurrent.Futures
import com.google.common.util.concurrent.ListenableFuture
import com.google.common.util.concurrent.SettableFuture
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Owns the player. Keeps running with the screen off or the app closed, and gives Android the
 * lock-screen, notification, headset and Bluetooth controls through the media session.
 * It also lets Google's assistant ask for music by name, and other media controllers list the playlists.
 * Everything here runs on the main thread, except looking up a voice request.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaLibraryService() {

    companion object {
        /** The running service. The activity lives in the same process and talks to it directly. */
        var instance: PlaybackService? = null
            private set

        /** Set by the activity while it is alive: (event name, JSON). */
        var onEvent: ((String, String) -> Unit)? = null
    }

    private lateinit var player: ExoPlayer
    private var session: MediaLibrarySession? = null
    private val finder = Executors.newSingleThreadExecutor()
    private val handler = Handler(Looper.getMainLooper())

    private var shuffle = false
    private var original: List<Long> = emptyList()  // order before shuffling

    private var sleepAt = 0L                        // elapsedRealtime, 0 = off
    private var sleepAtEnd = false
    private var errorsInARow = 0

    private var stats = JSONObject()
    private var listenedMs = 0L
    private var counted = false
    private var lastTick = 0L
    private var ticks = 0

    override fun onCreate() {
        super.onCreate()
        player = ExoPlayer.Builder(this)
            // Lets MP3s without a seek table be scrubbed accurately enough.
            .setMediaSourceFactory(
                DefaultMediaSourceFactory(this, DefaultExtractorsFactory().setConstantBitrateSeekingEnabled(true))
            )
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(C.USAGE_MEDIA)
                    .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                    .build(),
                true // pause for calls, duck for navigation
            )
            .setHandleAudioBecomingNoisy(true) // pause when headphones are unplugged
            .setWakeMode(C.WAKE_MODE_LOCAL)
            .build()
        player.addListener(listener)

        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        session = MediaLibrarySession.Builder(this, player, requests).setSessionActivity(open).build()

        stats = Store.readJson(Store.STATS) ?: JSONObject()
        restoreQueue()
        instance = this
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaLibrarySession? = session

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        saveQueue()
        instance = null
        session?.release()
        session = null
        finder.shutdown()
        player.release()
        super.onDestroy()
    }

    // ---- Commands from the screens ----

    fun play(songs: JSONArray, index: Int, shuffled: Boolean) {
        val items = toItems(songs)
        if (items.isEmpty()) return
        val start = index.coerceIn(0, items.size - 1)
        original = items.map { idOf(it) }
        shuffle = shuffled
        errorsInARow = 0
        if (shuffled) {
            val first = if (index < 0) items.indices.random() else start
            val rest = items.filterIndexed { i, _ -> i != first }.shuffled()
            player.setMediaItems(listOf(items[first]) + rest, 0, 0L)
        } else {
            player.setMediaItems(items, start, 0L)
        }
        player.prepare()
        player.play()
    }

    fun toggle() {
        if (player.isPlaying) { player.pause(); return }
        if (player.mediaItemCount == 0) return
        if (player.playbackState == Player.STATE_IDLE) player.prepare()
        if (player.playbackState == Player.STATE_ENDED) player.seekTo(0, 0L)
        player.play()
    }

    fun next() {
        if (player.hasNextMediaItem()) player.seekToNextMediaItem()
        else if (player.mediaItemCount > 0) player.seekTo(0, 0L)
        wake()
    }

    fun previous() { player.seekToPrevious(); wake() }
    fun seek(ms: Long) { player.seekTo(ms.coerceAtLeast(0L)); wake() }
    fun skip(ms: Long) = seek(player.currentPosition + ms)

    fun jump(index: Int) {
        if (index !in 0 until player.mediaItemCount) return
        player.seekTo(index, 0L)
        wake()
        player.play()
    }

    fun setSpeed(speed: Float) {
        // Pitch stays at 1 so voices don't turn squeaky.
        player.playbackParameters = PlaybackParameters(speed.coerceIn(0.25f, 3f), 1f)
    }

    fun cycleRepeat() {
        player.repeatMode = when (player.repeatMode) {
            Player.REPEAT_MODE_OFF -> Player.REPEAT_MODE_ALL
            Player.REPEAT_MODE_ALL -> Player.REPEAT_MODE_ONE
            else -> Player.REPEAT_MODE_OFF
        }
    }

    /** Reorders the songs around the current one, so the sound never stops. */
    fun toggleShuffle() {
        val ids = queueIds()
        shuffle = !shuffle
        val at = player.currentMediaItemIndex
        if (ids.size > 1) {
            if (shuffle) original = ids
            reorderAroundCurrent(if (shuffle) QueueLogic.shuffled(ids, at) else QueueLogic.restored(original, ids))
        }
        sendState()
        sendQueue()
    }

    private fun reorderAroundCurrent(order: List<Long>) {
        val at = player.currentMediaItemIndex
        val pool = HashMap<Long, MediaItem>()
        for (i in 0 until player.mediaItemCount) player.getMediaItemAt(i).let { pool[idOf(it)] = it }
        val split = order.indexOf(idOf(player.getMediaItemAt(at)))
        if (split < 0) return
        val items = order.mapNotNull { pool[it] }
        player.removeMediaItems(at + 1, player.mediaItemCount)
        player.removeMediaItems(0, at)
        player.addMediaItems(items.subList(split + 1, items.size))
        player.addMediaItems(0, items.subList(0, split))
    }

    fun add(songs: JSONArray, next: Boolean) {
        val items = toItems(songs)
        if (items.isEmpty()) return
        val wasEmpty = player.mediaItemCount == 0
        val at = if (next && !wasEmpty) player.currentMediaItemIndex + 1 else player.mediaItemCount
        player.addMediaItems(at, items)
        original = original + items.map { idOf(it) }
        if (wasEmpty) player.prepare()
    }

    fun removeAt(index: Int) {
        if (index in 0 until player.mediaItemCount) player.removeMediaItem(index)
    }

    fun move(from: Int, to: Int) {
        val n = player.mediaItemCount
        if (from in 0 until n && to in 0 until n) player.moveMediaItem(from, to)
    }

    /** Minutes from now, 0 to turn off, -1 for the end of this song. */
    fun sleep(minutes: Int) {
        sleepAt = if (minutes > 0) SystemClock.elapsedRealtime() + minutes * 60_000L else 0L
        sleepAtEnd = minutes < 0
        player.pauseAtEndOfMediaItems = sleepAtEnd
        player.volume = 1f
        sendState()
    }

    // ---- Requests by voice, and from other media controllers ----

    /** A request that arrived by opening the app. */
    fun playFromVoice(heard: List<String>, extras: Bundle?) {
        val found = lookUp(heard, extras)
        found.addListener({
            val items = try { found.get() } catch (e: Exception) { return@addListener } // already explained
            player.setMediaItems(items.mediaItems, items.startIndex, items.startPositionMs)
            player.prepare()
            player.play()
        }, { handler.post(it) })
    }

    /** Finishes on the main thread, with the queue to play. [heard] has the best guess first. */
    private fun lookUp(heard: List<String>, extras: Bundle?): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
        val answer = SettableFuture.create<MediaSession.MediaItemsWithStartPosition>()
        val query = heard.firstOrNull() ?: ""
        @Suppress("DEPRECATION") val playlist = extras?.getString(MediaStore.EXTRA_MEDIA_PLAYLIST)
        // "Play music on Crate": carry on with whatever was playing.
        if (query.isBlank() && playlist.isNullOrBlank() && player.mediaItemCount > 0) {
            val queue = (0 until player.mediaItemCount).map { player.getMediaItemAt(it) }
            answer.set(MediaSession.MediaItemsWithStartPosition(queue, player.currentMediaItemIndex, player.currentPosition))
            return answer
        }
        finder.execute {
            val result = try {
                val index = readIndex()
                if (query.isBlank() && playlist.isNullOrBlank()) VoiceSearch.Result("all songs", index.first, true)
                else VoiceSearch(index.first, index.second).findFirst(heard, playlist)
            } catch (e: Exception) { null }
            handler.post {
                if (result == null || result.songs.isEmpty()) {
                    say("Couldn't find \"${playlist?.ifBlank { null } ?: query}\"")
                    answer.setException(IllegalArgumentException("No match"))
                } else {
                    say("Playing ${result.name}")
                    answer.set(queueOf(result.songs, result.shuffle))
                }
            }
        }
        return answer
    }

    private fun queueOf(songs: List<VoiceSearch.Song>, shuffled: Boolean): MediaSession.MediaItemsWithStartPosition {
        original = songs.map { it.id }
        shuffle = shuffled
        errorsInARow = 0
        val order = if (shuffled) songs.shuffled() else songs
        return MediaSession.MediaItemsWithStartPosition(order.map { toItem(it.id, it.title, it.artist, it.album) }, 0, 0L)
    }

    private fun say(text: String) = emit("toast", JSONObject().put("text", text).toString())

    /** The song and playlist names the screens last saved. */
    private fun readIndex(): Pair<List<VoiceSearch.Song>, List<VoiceSearch.Playlist>> {
        val saved = Store.readJson(Store.VOICE) ?: return Pair(emptyList(), emptyList())
        val songs = saved.optJSONArray("songs") ?: JSONArray()
        val lists = saved.optJSONArray("playlists") ?: JSONArray()
        return Pair(
            (0 until songs.length()).mapNotNull { songs.optJSONArray(it) }
                .map { VoiceSearch.Song(it.optLong(0), it.optString(1), it.optString(2), it.optString(3)) },
            (0 until lists.length()).mapNotNull { lists.optJSONObject(it) }.map { list ->
                val ids = list.optJSONArray("ids") ?: JSONArray()
                VoiceSearch.Playlist(list.optString("name"), (0 until ids.length()).map { ids.optLong(it) })
            }
        )
    }

    private fun playlistSongs(name: String): List<VoiceSearch.Song> {
        val (songs, lists) = readIndex()
        val byId = songs.associateBy { it.id }
        return lists.firstOrNull { it.name == name }?.ids.orEmpty().mapNotNull { byId[it] }
    }

    private val requests = object : MediaLibrarySession.Callback {
        private val root = "root"
        private val listPrefix = "playlist:"

        override fun onSetMediaItems(
            mediaSession: MediaSession, controller: MediaSession.ControllerInfo,
            mediaItems: MutableList<MediaItem>, startIndex: Int, startPositionMs: Long
        ): ListenableFuture<MediaSession.MediaItemsWithStartPosition> {
            val first = mediaItems.firstOrNull() ?: return Futures.immediateFailedFuture(IllegalArgumentException("Nothing asked for"))
            if (first.mediaId.startsWith(listPrefix)) {
                val songs = playlistSongs(first.mediaId.removePrefix(listPrefix))
                return if (songs.isEmpty()) Futures.immediateFailedFuture(IllegalArgumentException("Empty playlist"))
                else Futures.immediateFuture(queueOf(songs, false))
            }
            val query = first.requestMetadata.searchQuery
            if (query != null || first.mediaId.toLongOrNull() == null) return lookUp(listOf(query ?: ""), first.requestMetadata.extras)
            val items = known(mediaItems)
            if (items.isEmpty()) return Futures.immediateFailedFuture(IllegalArgumentException("Unknown songs"))
            original = items.map { idOf(it) }
            shuffle = false
            val start = if (startIndex in items.indices) startIndex else 0
            return Futures.immediateFuture(MediaSession.MediaItemsWithStartPosition(items, start, startPositionMs))
        }

        override fun onAddMediaItems(
            mediaSession: MediaSession, controller: MediaSession.ControllerInfo, mediaItems: MutableList<MediaItem>
        ): ListenableFuture<MutableList<MediaItem>> = Futures.immediateFuture(known(mediaItems).toMutableList())

        /** Other apps may only ask for songs by number; they can't hand us an address to open. */
        private fun known(items: List<MediaItem>): List<MediaItem> {
            val byId = readIndex().first.associateBy { it.id }
            return items.mapNotNull { byId[idOf(it)] }.map { toItem(it.id, it.title, it.artist, it.album) }
        }

        override fun onGetLibraryRoot(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, params: LibraryParams?
        ): ListenableFuture<LibraryResult<MediaItem>> =
            Futures.immediateFuture(LibraryResult.ofItem(folder(root, "Playlists", MediaMetadata.MEDIA_TYPE_FOLDER_PLAYLISTS, false), params))

        override fun onGetItem(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo, mediaId: String
        ): ListenableFuture<LibraryResult<MediaItem>> {
            val item = if (mediaId.startsWith(listPrefix)) playlistItem(mediaId.removePrefix(listPrefix))
            else readIndex().first.firstOrNull { it.id.toString() == mediaId }?.let { toItem(it.id, it.title, it.artist, it.album) }
            return Futures.immediateFuture(if (item == null) LibraryResult.ofError(SessionError.ERROR_BAD_VALUE) else LibraryResult.ofItem(item, null))
        }

        override fun onGetChildren(
            session: MediaLibrarySession, browser: MediaSession.ControllerInfo,
            parentId: String, page: Int, pageSize: Int, params: LibraryParams?
        ): ListenableFuture<LibraryResult<ImmutableList<MediaItem>>> {
            val all = when {
                parentId == root -> readIndex().second.filter { it.ids.isNotEmpty() }.map { playlistItem(it.name) }
                parentId.startsWith(listPrefix) -> playlistSongs(parentId.removePrefix(listPrefix)).map { toItem(it.id, it.title, it.artist, it.album) }
                else -> return Futures.immediateFuture(LibraryResult.ofError(SessionError.ERROR_BAD_VALUE))
            }
            val from = (page.toLong() * pageSize).coerceAtMost(all.size.toLong()).toInt()
            return Futures.immediateFuture(LibraryResult.ofItemList(all.drop(from).take(pageSize), params))
        }

        private fun playlistItem(name: String) = folder(listPrefix + name, name, MediaMetadata.MEDIA_TYPE_PLAYLIST, true)

        private fun folder(id: String, title: String, type: Int, playable: Boolean): MediaItem =
            MediaItem.Builder().setMediaId(id).setMediaMetadata(
                MediaMetadata.Builder().setTitle(title).setMediaType(type).setIsBrowsable(true).setIsPlayable(playable).build()
            ).build()
    }

    // ---- Player events ----

    private val listener = object : Player.Listener {
        override fun onEvents(p: Player, events: Player.Events) {
            sendState()
            if (events.contains(Player.EVENT_TIMELINE_CHANGED)) { sendQueue(); saveQueue() }
        }

        override fun onIsPlayingChanged(isPlaying: Boolean) {
            handler.removeCallbacks(ticker)
            if (isPlaying) {
                errorsInARow = 0
                lastTick = SystemClock.elapsedRealtime()
                handler.postDelayed(ticker, 1000)
            } else savePosition()
        }

        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
            if (reason == Player.MEDIA_ITEM_TRANSITION_REASON_PLAYLIST_CHANGED && mediaItem == null) return
            listenedMs = 0
            counted = false
            savePosition()
        }

        override fun onPlayWhenReadyChanged(playWhenReady: Boolean, reason: Int) {
            if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) sleep(0)
        }

        override fun onPlayerError(error: PlaybackException) {
            val title = player.currentMediaItem?.mediaMetadata?.title ?: "that song"
            emit("toast", JSONObject().put("text", "Couldn't play $title").toString())
            errorsInARow++
            // Skip a damaged or missing file, but don't spin through a whole broken queue.
            if (errorsInARow < 5 && player.hasNextMediaItem()) {
                player.seekToNextMediaItem()
                player.prepare()
                player.play()
            }
        }
    }

    private val ticker = object : Runnable {
        override fun run() {
            val now = SystemClock.elapsedRealtime()
            listenedMs += now - lastTick
            lastTick = now
            if (!counted && QueueLogic.countsAsPlayed(listenedMs, player.duration)) countPlay()
            if (sleepAt > 0) {
                val left = sleepAt - now
                if (left <= 0) { player.pause(); sleep(0) }
                else player.volume = (left / 15_000f).coerceIn(0f, 1f) // fade over the last 15 seconds
            }
            if (++ticks % 10 == 0) savePosition()
            if (player.isPlaying) handler.postDelayed(this, 1000)
        }
    }

    private fun countPlay() {
        counted = true
        val id = player.currentMediaItem?.mediaId ?: return
        val plays = (stats.optJSONArray(id)?.optInt(0) ?: 0) + 1
        stats.put(id, JSONArray().put(plays).put(System.currentTimeMillis()))
        Store.write(Store.STATS, stats.toString())
        emit("stats", stats.toString())
    }

    // ---- Telling the screens what is going on ----

    fun sendAll() { sendQueue(); sendState(); emit("stats", stats.toString()) }

    private fun sendState() {
        val left = if (sleepAt > 0) (sleepAt - SystemClock.elapsedRealtime()).coerceAtLeast(0) else 0
        emit(
            "state", JSONObject()
                .put("playing", player.isPlaying)
                .put("index", player.currentMediaItemIndex)
                .put("id", player.currentMediaItem?.let { idOf(it) } ?: 0L)
                .put("pos", player.currentPosition.coerceAtLeast(0))
                .put("dur", player.duration.coerceAtLeast(0))
                .put("speed", player.playbackParameters.speed.toDouble())
                .put("repeat", player.repeatMode) // 0 off, 1 one, 2 all
                .put("shuffle", shuffle)
                .put("sleepLeft", left)
                .put("sleepEnd", sleepAtEnd)
                .toString()
        )
    }

    private fun sendQueue() = emit("queue", JSONObject().put("ids", JSONArray(queueIds())).toString())
    private fun emit(event: String, json: String) { onEvent?.invoke(event, json) }

    // ---- Remembering the queue between launches ----

    private fun saveQueue() {
        val songs = JSONArray()
        for (i in 0 until player.mediaItemCount) {
            val item = player.getMediaItemAt(i)
            songs.put(
                JSONObject().put("id", idOf(item))
                    .put("title", item.mediaMetadata.title?.toString() ?: "")
                    .put("artist", item.mediaMetadata.artist?.toString() ?: "")
                    .put("album", item.mediaMetadata.albumTitle?.toString() ?: "")
            )
        }
        Store.write(Store.QUEUE, JSONObject().put("songs", songs).put("original", JSONArray(original)).toString())
        savePosition()
    }

    private fun savePosition() {
        val saved = JSONObject()
            .put("index", player.currentMediaItemIndex)
            .put("pos", player.currentPosition)
            .put("speed", player.playbackParameters.speed.toDouble())
            .put("repeat", player.repeatMode)
            .put("shuffle", shuffle)
        Store.write(Store.POSITION, saved.toString())
    }

    private fun restoreQueue() {
        val queue = Store.readJson(Store.QUEUE) ?: return
        val saved = Store.readJson(Store.POSITION) ?: JSONObject()
        setSpeed(saved.optDouble("speed", 1.0).toFloat())
        player.repeatMode = saved.optInt("repeat", 0).coerceIn(0, 2)
        shuffle = saved.optBoolean("shuffle")
        val order = queue.optJSONArray("original") ?: JSONArray()
        original = (0 until order.length()).map { order.optLong(it) }
        val items = toItems(queue.optJSONArray("songs") ?: JSONArray())
        if (items.isEmpty() || !MusicLibrary.allowed(this)) return
        player.setMediaItems(items, saved.optInt("index").coerceIn(0, items.size - 1), saved.optLong("pos").coerceAtLeast(0L))
        player.prepare()
    }

    private fun wake() { if (player.playbackState == Player.STATE_IDLE) player.prepare() }
    private fun idOf(item: MediaItem): Long = item.mediaId.toLongOrNull() ?: 0L
    private fun queueIds(): List<Long> = (0 until player.mediaItemCount).map { idOf(player.getMediaItemAt(it)) }

    private fun toItems(songs: JSONArray): List<MediaItem> = (0 until songs.length()).mapNotNull { i ->
        val s = songs.optJSONObject(i) ?: return@mapNotNull null
        toItem(s.optLong("id"), s.optString("title"), s.optString("artist"), s.optString("album"))
    }

    private fun toItem(id: Long, title: String, artist: String, album: String): MediaItem =
        MediaItem.Builder()
            .setMediaId(id.toString())
            .setUri(MusicLibrary.uri(id))
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(title)
                    .setArtist(artist)
                    .setAlbumTitle(album)
                    .setIsBrowsable(false)
                    .setIsPlayable(true)
                    .build()
            )
            .build()
}
