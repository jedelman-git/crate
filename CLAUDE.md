# Crate: notes for Claude

A personal Android MP3 player. The owner is not a programmer: explain in plain words, make the change
for them, and finish the job (push, watch the build, fix it if it fails).

## Shipping an update
1. Make the change and run the checks below.
2. Replace the contents of `WHATS_NEW.md` with a few plain lines about this update. The app shows them.
3. Push to `main`. GitHub Actions (`.github/workflows/build.yml`) tests, builds, signs and publishes a
   release. This takes a few minutes. The version number is the Actions run number; never set it by hand.
4. Check that the run went green. If it failed, read the log and fix it.
5. Tell the owner: open Crate > My app > Check now > Install update.

Edits to other `.md` files alone do not trigger a build.

## Checks
- `node --test tests/*.test.js` checks the library, playlist and backup rules.
- `node preview/build.js` makes `preview/crate-preview.html`: the real screens with a fake phone behind
  them. Open it in a browser and look at what you changed, in light and dark, at about 360 px wide.
- `./gradlew testReleaseUnitTest assembleRelease` needs the Android SDK. Without it, rely on Actions.

## Layout
- `app/src/main/assets/www/`: all screens. Plain JavaScript, no framework, no build step.
  - `logic.js`: rules with no screen code (sorting, grouping, search, backups). Tested.
  - `app.js`: screens, taps, state. `style.css`: looks.
- `app/src/main/java/app/crate/player/`:
  - `MainActivity.kt`: shows the screens in a WebView and handles their requests in `handle()`.
  - `PlaybackService.kt`: owns the Media3 player, queue, sleep timer, play counts.
  - `VoiceSearch.kt` (tested): matches "play Gym on Crate" to a playlist, artist, album or song. Requests arrive
    through the `MEDIA_PLAY_FROM_SEARCH` intent (MainActivity) or the media session (PlaybackService), and search
    `voice.json`, which `shareNames()` in `app.js` keeps up to date.
  - `VoiceActivity.kt`: the "Crate Voice" icon, which listens on opening. Needed because the owner's phone uses
    Gemini, which refuses to play music in Crate ("I can't play music on the crate app").
  - `PlaylistFinder.kt`: reads other apps' playlists (Android's shared list, playlist files). Matching them to
    songs is `importLists()` in `logic.js`. Imported lists have `src`; set `mine = true` on any user edit.
  - `MusicLibrary.kt` (MediaStore scan, cover art), `Updater.kt` (GitHub releases), `Store.kt` (files), `QueueLogic.kt` (tested).

Screens call `Native.call(name, json)`; Kotlin answers with `window.onNative(event, data)`. A new phone
feature needs three edits: `handle()`, `app.js`, and `preview/fake-phone.js`.

## Never break these
- `applicationId` and the `SIGNING_KEY` secret. Change either and updates stop installing.
- Playlists. `user.json` is read through `normalizeUser()`; anything new saved there must be added to it,
  with a default, or it is dropped. Old files and backups must still load.
- Song names come from files and are untrusted. Put them in HTML only through `esc()`.
- Music files are read-only. Edited titles live in `user.edits`.
- No secrets in the repository: it is public so the app can download updates without a password.
- Bump library versions one step at a time (Gradle plugin, Kotlin, compileSdk and Media3 depend on each other).
