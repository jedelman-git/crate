# Crate

A personal MP3 player for Android that plays the music already on your phone, and that you can change by
asking Claude.

## Set it up once
1. **Make the project.** On [github.com](https://github.com), create a free account, then a new repository
   named `crate`. Choose **Public** and tick **Add a README file**. Your music is never part of it.
2. **Add the signing key.** In the repository: Settings > Secrets and variables > Actions > New repository
   secret. Name it `SIGNING_KEY` and paste the whole contents of `signing-key.txt`. Keep that file
   somewhere safe. It proves updates come from you, and a lost key means starting over with a fresh install.
3. **Put the code in.** Connect GitHub to Claude and ask it to push this project to your repository's `main` branch.
   GitHub then builds the app. Progress is under the Actions tab.
4. **Install it.** On your phone, open the repository's Releases page and tap `crate.apk`. Android asks you
   to allow installs from your browser; allow it, then tap Install.
5. **Open Crate** and tap **Find my music**.

## Change it
Open **My app**, type what you want, and tap **Send to Claude**. When the update is built, it appears on the
same screen. Tap **Install update**. Playlists and settings stay.

## Good habits
- Back up playlists now and then (My app > Back up playlists).
- Ask for one change at a time. It is easier to spot what caused a problem.
- If an update goes wrong, ask Claude to undo it. The fix arrives as another update.
