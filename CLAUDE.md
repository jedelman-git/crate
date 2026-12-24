# Hebrew Gate: notes for Claude

A personal Android app. Opening YouTube brings up 30 Hebrew cards (`ROUND` in `logic.js`); finishing them opens YouTube
and starts a 15-minute window of free reopening. The owner is not a programmer: explain in plain words, make the change for them, and finish the job
(push, watch the build, fix it if it fails). Give them a step only when it has to be theirs.

## Where it lives
This app is the `hebrew-gate` branch of `jedelman-git/crate`. `main` is a different app, Crate. The branches share
no history: never merge them. They share the repository so the owner's one `SIGNING_KEY` secret works for both.

## Shipping an update
1. Make the change; run `node --test tests/*.test.js`; look at `node preview/build.js` output
   (`preview/preview.html?screen=review` or `?screen=words`, add `&on` and `&dark`) at about 380 px wide.
2. Replace `WHATS_NEW.md` with a few plain lines. The app shows them.
3. Push to `hebrew-gate`. `.github/workflows/hebrew-gate.yml` tests, builds, signs and releases `hebrew-vN`.
4. Check the run is green and the release has its APK, then tell the owner: Hebrew Gate > Check now > Install update.

The Android SDK is usually missing in Claude's workspace, so GitHub does the real build.

## Adding words for the owner
They can add words in the app. If they send Claude a list instead, add to `words.js` with new ids (`b:w485`, ...)
and give each one three sentences in `sentences.js` (tests check this).
Words they already added themselves would show twice, so check with them first.

## Layout
- `app/src/main/assets/www/`: screens, plain JavaScript. `logic.js` rules (tested), `app.js` screens, `words.js` deck,
  `sentences.js` past/present/future sentences for the deck, by word id.
- `app/src/main/java/app/hebrew/gate/`: `GateService.kt` (accessibility service: sees which app is on screen),
  `GateRules.kt` (review and 15-minute window, tested), `GateActivity.kt` (the review), `MainActivity.kt` (word list,
  files, updates), `ScreenActivity.kt` (what both share), `Store.kt` (saved data), `Updater.kt`.

## Never break these
- `applicationId` and the signing key. Change either and updates stop installing.
- `--latest=false` in the workflow: Crate updates itself from this repository's "latest" release.
- Word ids in `words.js`, and old saved data: `user.json` is read through `normalizeUser()`; add new fields there.
- The 15-minute window (`WINDOW_MS` in `GateRules.kt`), which the owner asked for on 24 December 2026 in place of "every single
  time": it counts from when YouTube opens after a review. Reopening or locking inside it is free and does not restart it.
  A visit still going when it runs out is not interrupted; the next opening needs a review.
- The service reads only app names, never what is on the screen.
- Words come from files and are untrusted: put them in HTML only through `esc()`.
- No secrets here: the repository is public.

## Known limits
Covers the YouTube app only, not youtube.com in a browser. Reads text, CSV, JSON and web pages, not Word, Excel or PDF.
