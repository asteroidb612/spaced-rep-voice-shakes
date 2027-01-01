# Macbeth audio flashcards

A single-purpose spaced-repetition web app, with audio and text, for learning a part in *Macbeth*.
The twelve biggest parts are available so far; the other characters will follow after more checking.
Static site, no build step, hosted on GitHub Pages from `main` (root):
https://asteroidb612.github.io/spaced-rep-voice-shakes/

## How it works

- `index.html` is the app and `anki.js` the scheduler. `parts.json` lists the characters and how many cards each has and their permanent IDs.
- Pick a character. The address gets `#<part>` (for example `#banquo`), so it can be bookmarked.
- The list shows the most recently opened character first, then the unopened ones alphabetically.
  Open times are kept in `localStorage` (`macbeth.opened.v1`).
- Each card has a **cue** clip (the end of the previous speech) and a **line** clip (your lines):
  `audio/<part>/<id>c.mp3` and `audio/<part>/<id>l.mp3`. A speech that opens a scene has no
  line before it, so its cue is the act and scene, and any sounds or setting ("Act one, scene two. Alarum within.").
  Until that is voiced, the words are shown and a two-note chime plays.
- A speech of four or more script lines answers with its first two lines and a soft low chime. After a
  part's regular cards, each of those speeches has one more card: the opening and chime are the cue,
  and its last two lines are the answer. Wherever a clip is only the beginning of a speech, the app shows "…":
  after its words, and on the Show button before the answer. `more` in `parts.json` lists the
  cards that answer with a beginning, by their place in the list.
- The cue's words stay on screen in the ↻ box. After Show, the line's words join them below, in the largest type on the
  screen, so both can be read and replayed for as long as the actor likes. A verse line too long for the screen wraps with an indent. They come from
  `audio/<part>/text.json` (`{ID: [cue, answer]}`), fetched when a part is opened. Without it the app is audio only.
- Verse is counted in lines. A prose line over 14 words is cut at the ends of sentences, then, if a sentence is
  still over 14 words, at colons and semicolons, then at commas, and each piece counts as one line.
- Progress is shown as **cues** (regular cards known) and **lines** (script lines the known cards
  cover, out of every line in the part). The middles of long speeches have no card, so the lines bar
  can't fill up; that share of it is hatched. In `parts.json`, `cues` is the number of regular cards,
  `lines` has a count per card and `total` is the part's real line count.
- The picker and the practice screen show how many **cards are left today**, and in
  brackets how many **checks** (Goods) they still need: two for a new card, one for a review or a missed review.
  As in Anki, a new card counts until it has had its second Good (or an Easy), and a review card until its first. When none are left, the app says "Done for
  today" and how many cards come next, and when.
- With the answer, the app says where the card stands (first time, still learning, missed earlier, or a review and when
  it was last heard). Each grade button says what it will do: "Once more today" (how many more Goods the card needs
  today), "Done until tomorrow" or "Done for 4 days".
- **See schedule** (`#<part>/schedule`) is a calendar from today to tech, February 1, 2027. The app's own scheduler plays out every day,
  expecting some reviews to be missed, and is redone each time it opens. It starts by guessing that 50% of
  just-learned cards are missed. Each pass in a row cuts a card's chance of a miss, by a quarter to begin with, and a miss
  starts it over. Both numbers move to fit the person's own results as they practice (`habits`, from `tally` in their
  progress: reviews graded and how many were Again, in total and by how many passes in a row came before). For practice
  from before there was a tally, the rate is worked out roughly from each card's
  misses and current wait (`roughTally`), until the tally covers half as many reviews. Which reviews are missed is made up, so the daily numbers are
  approximate. Below the calendar, the page says what the forecast assumes and what would change it. Days when every card was finished get a ✓, kept from this version on.
- The ↻ box replays the cue without revealing the lines. The area below it replays the current clip, which is the line after Show. The big bottom area flips the card and plays the line. After
  a flip the bottom splits into four grade buttons (Again / Hard / Good / Easy). Grading plays the
  next cue.
- Card order and scheduling follow Anki 26.11 with its default deck options, in `anki.js`: SM-2 (FSRS
  is off by default), but with fewer new cards a day than Anki's 20: about a tenth of the part, at least 3
  and at most 13 (`newPerDay` in `parts.json`). 200 reviews a day, learning steps of 1 and 10 minutes, new
  cards mixed in with reviews, and days that start at 4am. Each character is its own deck. There
  are three additions to be ready for tech, February 1, 2027 (`SHOW` in the code). Until then no card waits longer
  than half the days left (or 5 days, once that is more), so each is heard in the last five days, and late starters get more new cards a day if needed to meet them
  all before tech (aiming for about 10 days before, when there is time).
  And the 200-card limit is lifted for the last seven days, so nothing is held back. Run the tests with
  `node --test anki.test.js`.
- Browsers may keep files for 10 minutes. The `?v=` on `anki.js` in `index.html` is a hash of the file,
  so the two never mismatch; after changing `anki.js`, run the tests and they print the new value.
  A tab left open reloads when someone returns to it after a new publish, unless they are mid-card.
- Progress lives in the browser's `localStorage`, one key per character
  (`<part>.audio.v3`; `v2` is the older format, converted on first use); there is no server and no reset button by design.
  Cards are saved under their permanent ID. Before saving a grade, the app picks up anything another tab saved, so
  two open tabs don't overwrite each other.
- Browsers can delete `localStorage`; Safari does after about a week away. So a second copy of everyone's progress goes in
  the page's address, `#<place>~<progress>`, which history, open tabs and bookmarks keep. `backup.js` packs it: about
  1,200 characters for Banquo and Macbeth, 4,700 for all 39 parts. Times are kept only to the day.
  - The address changes when the day's cards are done, on the way back to the list, and on leaving the page. Every change
    adds a line to the browser's history, so it doesn't change with each grade. A save made as the tab closes is too late
    for Safari's history (tested on iOS 27.3), so someone who closes the tab mid-session can lose the grades since the last save,
    but only if `localStorage` is lost too.
  - Opening an address with progress asks before using it, because someone else may have sent the link. A random number
    (`macbeth.me.v1`) marks each person's own links; those are merged quietly. The newest grade wins for each card.
  - A plain link restores nothing. **Share** on the list gives a plain link.
  - Old addresses stay in people's bookmarks: if the layout in `backup.js` changes, give it a new format number and keep
    reading format 1. Better, add new things after another `~`, as was done for `tally` and `run`: older versions of the
    app ignore them, so old and new open each other's links. Its `?v=` works like the one for `anki.js`; `node --test backup.test.js` prints the new value.

## Prose and verse chart

`prose-and-verse.html`, linked from `memorize.html`, plots each character's prose lines against
their verse lines. Lines are counted as laid out by shakespeareswords.com. The page is generated by a
script that is not in the repo, so edit that rather than the page.

## Where the audio came from

Clips were pre-rendered with Gemini 3.8 Flash TTS (voice Fola), with the pitch movement cut to 25% so
the reading suggests no acting choices, then converted to mono 48 kbps MP3 with ffmpeg. The
generation scripts and the cue scripts are **not** in the repo. `ids` in
`parts.json` lists each part's card IDs in order. An ID stays with its lines when the script changes and is never
reused, so saved progress can't move onto other lines. The build stops if a card goes missing unexpectedly.

## Source text

Cue scripts were made with cueballer from a First Folio text with modern spellings taken from
shakespeareswords.com. The full scripts are not committed, though earlier commits in git history contain an
older Banquo script, and `text.json` holds the words of every clip. Check the licence of that edition before promoting the site more widely.
