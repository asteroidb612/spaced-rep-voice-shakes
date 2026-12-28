# Macbeth audio flashcards

A single-purpose, audio-only spaced-repetition web app for learning a part in *Macbeth*.
Banquo and Macbeth are available so far; the other characters will follow after more checking.
Static site, no build step, hosted on GitHub Pages from `main` (root):
https://asteroidb612.github.io/spaced-rep-voice-shakes/

## How it works

- `index.html` is the app and `anki.js` the scheduler. `parts.json` lists the characters and how many cards each has.
- Pick a character. The address gets `#<part>` (for example `#banquo`), so it can be bookmarked.
- The list shows the most recently opened character first, then the unopened ones alphabetically.
  Open times are kept in `localStorage` (`macbeth.opened.v1`).
- Each card has a **cue** clip (the end of the previous speech) and a **line** clip (your lines):
  `audio/<part>/<n>c.mp3` and `audio/<part>/<n>l.mp3`. A speech with no cue (it opens a scene or
  follows an entrance) has a two-note chime for its cue.
- A speech of four or more script lines answers with its first two lines and a soft low chime. After a
  part's regular cards, each of those speeches has one more card: the opening and chime are the cue,
  and its last two lines are the answer.
- Progress is shown as **cues** (regular cards known) and **lines** (script lines the known cards
  cover, out of every line in the part). The middles of long speeches have no card, so the lines bar
  can't fill up; that share of it is hatched. In `parts.json`, `cues` is the number of regular cards,
  `lines` has a count per card and `total` is the part's real line count.
- The ↻ button replays the cue without revealing the lines. Top area replays the current clip. The big bottom area flips the card and plays the line. After
  a flip the bottom splits into four grade buttons (Again / Hard / Good / Easy). Grading plays the
  next cue.
- Card order and scheduling follow Anki 26.11 with its default deck options, in `anki.js`: SM-2 (FSRS
  is off by default), 20 new cards and 200 reviews a day, learning steps of 1 and 10 minutes, new
  cards mixed in with reviews, and days that start at 4am. Each character is its own deck. There
  are two additions for performance day, February 1, 2027 (`SHOW`). Until then no card waits longer
  than half the days left, and late starters get more than 20 new cards a day if needed to meet them
  all before the show (aiming for about 10 days before, when there is time). Run the tests with
  `node --test anki.test.js`.
- Browsers may keep files for 10 minutes. The `?v=` on `anki.js` in `index.html` is a hash of the file,
  so the two never mismatch; after changing `anki.js`, run the tests and they print the new value.
  A tab left open reloads when someone returns to it after a new publish, unless they are mid-card.
- Progress lives in the browser's `localStorage`, one key per character
  (`<part>.audio.v3`; `v2` is the older format, converted on first use); there is no server and no reset button by design.

## To-do list

`todo.html` shows what is left to do and what waits on what. It reads `todo.json`, a snapshot of
the project's beads issues, so it only changes when the snapshot is regenerated and pushed.

## Where the audio came from

Clips were pre-rendered with Gemini 3.8 Flash TTS (voice Fola), with the pitch movement cut to 25% so
the reading suggests no acting choices, then converted to mono 48 kbps MP3 with ffmpeg. The
generation scripts and the cue scripts are **not** in the repo. Card numbers are
positions in the cue script, so changing a script can move saved progress onto other lines.

## Source text

Cue scripts were made with cueballer from a First Folio text with modern spellings taken from
shakespeareswords.com. They are not committed, though earlier commits in git history contain an
older Banquo script. Check the licence of that edition before promoting the site more widely.
