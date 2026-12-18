# Macbeth audio flashcards

A single-purpose, audio-only spaced-repetition web app for learning a part in *Macbeth*.
Banquo and Macbeth are available so far; the other characters will follow after more checking.
Static site, no build step, hosted on GitHub Pages from `main` (root):
https://asteroidb612.github.io/spaced-rep-voice-shakes/

## How it works

- `index.html` is the whole app. `parts.json` lists the characters and how many cards each has.
- Pick a character. The address gets `#<part>` (for example `#banquo`), so it can be bookmarked.
- The list shows the most recently opened character first, then the unopened ones alphabetically.
  Open times are kept in `localStorage` (`macbeth.opened.v1`).
- Each card has a **cue** clip (the end of the previous speech) and a **line** clip (your lines):
  `audio/<part>/<n>c.mp3` and `audio/<part>/<n>l.mp3`. A speech with no cue (it opens a scene or
  follows an entrance) has a two-note chime for its cue.
- The ↻ button replays the cue without revealing the lines. Top area replays the current clip. The big bottom area flips the card and plays the line. After
  a flip the bottom splits into four grade buttons (Again / Hard / Good / Easy). Grading plays the
  next cue.
- Scheduling is SM-2. Progress lives in the browser's `localStorage`, one key per character
  (`<part>.audio.v2`); there is no server and no reset button by design.

## To-do list

`todo.html` shows what is left to do and what waits on what. It reads `todo.json`, a snapshot of
the project's beads issues, so it only changes when the snapshot is regenerated and pushed.

## Where the audio came from

Clips were pre-rendered with Piper (`piper-tts` on PyPI) using the `en_US-ryan-high` voice from
`rhasspy/piper-voices` on Hugging Face, then converted to mono 48 kbps MP3 with ffmpeg. The
generation script, the cue scripts and the voice model are **not** in the repo. Card numbers are
positions in the cue script, so changing a script can move saved progress onto other lines.

## Source text

Cue scripts were made with cueballer from a First Folio text with modern spellings taken from
shakespeareswords.com. They are not committed, though earlier commits in git history contain an
older Banquo script. Check the licence of that edition before promoting the site more widely.
