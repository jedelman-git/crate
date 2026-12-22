package app.crate.player

import android.app.PendingIntent
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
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
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import org.json.JSONArray
import org.json.JSONObject

/**
 * Owns the player. Keeps running with the screen off or the app closed, and gives Android the
 * lock-screen, notification, headset and Bluetooth controls through the media session.
 * Everything here runs on the main thread.
 */
@OptIn(UnstableApi::class)
class PlaybackService : MediaSessionService() {

    companion object {
        /** The running service. The activity lives in the same process and talks to it directly. */
        var instance: PlaybackService? = null
            private set

        /** Set by the activity while it is alive: (event name, JSON). */
        var onEvent: ((String, String) -> Unit)? = null
    }

    private lateinit var player: ExoPlayer
    private var session: MediaSession? = null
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
        session = MediaSession.Builder(this, player).setSessionActivity(open).build()

        stats = Store.readJson(Store.STATS) ?: JSONObject()
        restoreQueue()
        instance = this
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = session

    override fun onDestroy() {
        handler.removeCallbacksAndMessages(null)
        saveQueue()
        instance = null
        session?.release()
        session = null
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
        val id = s.optLong("id")
        MediaItem.Builder()
            .setMediaId(id.toString())
            .setUri(MusicLibrary.uri(id))
            .setMediaMetadata(
                MediaMetadata.Builder()
                    .setTitle(s.optString("title"))
                    .setArtist(s.optString("artist"))
                    .setAlbumTitle(s.optString("album"))
                    .build()
            )
            .build()
    }
}
