# Handoff: Banquo audio flashcards

_Written 2026-12-18 15:44 UTC. Every claim below was true at that time but may have moved on. Check state (branches, deploys, the live site) before acting on it._

## What this is
A single-purpose, audio-only spaced-repetition web app for learning Banquo's lines in *Macbeth*. Static site, no build step, hosted on GitHub Pages from `main` (root): https://asteroidb612.github.io/spaced-rep-voice-shakes/

## How it works
- `index.html` is the whole app. No text is shown, only icons.
- Each card has a **cue** clip (the end of the previous speech) and a **line** clip (Banquo's lines): `audio/<n>c.mp3` and `audio/<n>l.mp3`, 31 cards (`N = 31` in the script).
- Top area replays the current clip. The big bottom area flips the card and plays the line. After a flip the bottom splits into four grade buttons (Again / Hard / Good / Easy). Grading plays the next cue.
- Scheduling is SM-2. Progress lives in the browser's `localStorage` (key `banquo.audio.v1`); there is no server and no reset button by design.

## Where the audio came from
Clips were pre-rendered with Piper (open-source TTS, `piper-tts` on PyPI) using the `en_US-ryan-high` voice from the `rhasspy/piper-voices` collection on Hugging Face, then converted to mono 48 kbps MP3 with ffmpeg. The generation script and the voice model are **not** in the repo. To change the voice or text, regenerate every clip and keep `N` in sync.

## Source text
The lines come from a cue-script `.docx` supplied by the project owner (Folio-style Macbeth, cues marked with `———`). The docx is not committed, and the page no longer embeds the text, but earlier commits in git history contain it. The text is a modernised edition from shakespeareswords.com; check its licence before promoting the site more widely.

## Branches and deploys
- Development branch: `claude/funny-ride-tr09e3`. `main` is updated by pushing that branch to it. No pull requests have been opened.
- GitHub Pages was enabled by the owner in the repo settings (source `main`, root). Pushes to `main` redeploy in a minute or two.

## Gotchas
- Browsers block audio until a tap, so the first cue starts only after the owner taps the speaker icon.
- The piper log reports a missing phoneme for one character; harmless so far, but listen for odd pronunciations of archaic words.
- I have not listened to the generated voice, only confirmed the files load.
- The Qball app the owner mentioned was not found, so no Qball code is used.

## Suggested skills
- `run`: launch the page and check a change in a real browser.
- `code-review` or `simplify`: after any edit to the single script in `index.html`.
- `security-review`: before sharing the site publicly.
