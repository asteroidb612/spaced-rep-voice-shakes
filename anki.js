// Card order and scheduling that follow Anki 26.11 with its default deck options:
// the SM-2 scheduler (FSRS is off by default) with the load balancer on.
// Three additions for the show: waits are capped so every card keeps coming back (see maxIvl), late
// starters get more new cards a day (see newNeeded), and the last week has no daily limit (see limit).
// Times are in seconds. Days are whole numbers that change at 4am local time.
const Anki = (() => {
  const LEARN = [60, 600], RELEARN = [600], AHEAD = 1200;
  const NEW_PER_DAY = 20, REVIEWS_PER_DAY = 200, MAX_IVL = 36500, LEECH = 8, RUNS = 10;
  const DAY = 86400, f = Math.fround;   // Anki works in 32-bit floats
  const clamp = (x, lo, hi) => Math.min(Math.max(x, lo), hi);

  const local = now => new Date((now - 4*3600) * 1000);
  const dayOf = now => { const d = local(now); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5; };
  const nextDayAt = now => { const d = local(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 4).getTime() / 1000; };

  // The day to be ready for: tech, February 1, 2027. This works like Anki's own "maximum interval" option.
  const SHOW = Date.UTC(2027, 1, 1) / 864e5;
  // Half the days left, but never under 5: a shorter cap would make the whole part due every day at
  // the end. With 5, each card is heard once more in the last five days, spread across them.
  const maxIvl = day => day < SHOW ? Math.max(5, Math.floor((SHOW - day) / 2)) : MAX_IVL;

  // Nothing is held back in the last week, however many cards have piled up.
  const limit = day => day < SHOW && SHOW - day <= 7 ? Infinity : REVIEWS_PER_DAY;

  // New cards needed today to meet them all about 10 days before the show.
  // With under 20 days left, the pace is set each day to finish in half the days left.
  function newNeeded(day, unmet) {
    const left = SHOW - day;
    return left > 0 ? Math.ceil(unmet / Math.max(left - 10, Math.ceil(left / 2))) : 0;
  }

  // The range of days a review may be moved within, so cards learned together spread out.
  function fuzzBounds(ivl, min, max = MAX_IVL) {
    min = Math.min(min, max);
    ivl = clamp(ivl, min, max);
    let delta = 0;
    if (ivl >= 2.5) {
      delta = 1;
      for (const [start, end, factor] of [[2.5, 7, .15], [7, 20, .1], [20, Infinity, .05]])
        delta = f(delta + f(f(factor) * Math.max(0, f(Math.min(ivl, end) - start))));
    }
    const lo = clamp(Math.round(f(ivl - delta)), min, max);
    let hi = clamp(Math.round(f(ivl + delta)), min, max);
    if (hi === lo && hi > 2 && hi < max) hi = lo + 1;
    return [lo, hi];
  }
  // Pick a day in that range, favouring days with fewer cards due. load[n] is the count n days out.
  function fuzz(ivl, min, load, rnd, max = MAX_IVL) {
    min = Math.max(1, min);
    const [lo, hi] = fuzzBounds(ivl, min, max);
    if (!load || Math.floor(ivl) > 90 || min > 90) return Math.floor(lo + rnd() * (1 + hi - lo));
    const weights = [];
    for (let d = lo; d <= hi; d++) weights.push(load[d] ? (1/load[d])**2.15 * (1/d)**3 : 1);
    let r = rnd() * weights.reduce((a, b) => a + b, 0);
    for (let k = 0; k < weights.length; k++) if ((r -= weights[k]) < 0) return lo + k;
    return hi;
  }
  // Hard, Good and Easy intervals for a review card. ease is in thousandths.
  function reviewIntervals(c, today, load, rnd, max = MAX_IVL) {
    const cur = Math.max(1, c.ivl), late = Math.max(0, today - c.due), ease = f(c.ease / 1000);
    const hard = fuzz(f(cur * f(1.2)), c.ivl + 1, load, rnd, max);
    const good = fuzz(f(f(cur + late/2) * ease), hard + 1, load, rnd, max);
    const easy = fuzz(f(f(f(cur + late) * ease) * f(1.3)), good + 1, load, rnd, max);
    return [hard, good, easy];
  }
  // Seconds until a learning card returns, or null when it graduates. left counts steps to go.
  function stepDelay(steps, left, rating) {
    const at = clamp(steps.length - left, 0, steps.length - 1);
    if (rating === 0) return steps[0];
    if (rating === 1) return at ? steps[at] : steps.length > 1 ? Math.floor((steps[0] + steps[1]) / 2) : Math.floor(steps[0] * 1.5);
    return rating === 2 && at + 1 < steps.length ? steps[at + 1] : null;
  }
  // At 8 lapses, then every 4. Anki's default is only to tag the card, not to hide it.
  const isLeech = lapses => lapses >= LEECH && (lapses - LEECH) % (LEECH / 2) === 0;

  // Mix two lists evenly.
  function mix(one, two) {
    const out = [], ratio = f((one.length + 1) / (two.length + 1));
    let a = 0, b = 0;
    while (a < one.length || b < two.length) {
      const takeTwo = a === one.length || (b < two.length && f((b + 1) * ratio) < a + 1);
      out.push(takeTwo ? two[b++] : one[a++]);
    }
    return out;
  }
  // Anki breaks ties by a hash of the card and when it last changed, so the order looks random
  // but does not reshuffle when the deck is reopened.
  function hash(i, mod) {
    let h = 0x811c9dc5;
    for (const x of [i, mod]) for (let s = 0; s < 32; s += 8) h = Math.imul(h ^ (x >>> s & 255), 0x01000193) >>> 0;
    h = Math.imul(h ^ h >>> 16, 0x85ebca6b); h = Math.imul(h ^ h >>> 13, 0xc2b2ae35);
    return (h ^ h >>> 16) >>> 0;
  }

  // deck: {n, cards: {i: card}, today: {day, new, rev}, newPerDay: optional, instead of NEW_PER_DAY,
  //        tally: {seen, missed, whole, byRun}, reviews graded and how many were Again; whole if none came before it;
  //        byRun[n] is [seen, missed] for reviews of cards that had passed n reviews in a row (the last n means or more)}
  // card: {q: 'learn' | 'daylearn' | 'review', relearn, left, due, ivl, ease, lapses, mod, ok, run}
  // run counts reviews passed in a row. It only shapes the forecast. Older cards may lack it (see passes).
  // due is a time for 'learn' and a day for the others. A card with no entry is new.
  function counts(deck, day) {
    if (!deck.today || deck.today.day !== day) deck.today = {day, new: 0, rev: 0};
    return deck.today;
  }
  function build(deck, now) {
    const day = dayOf(now), done = counts(deck, day), end = nextDayAt(now), latest = day + maxIvl(day);
    // Pull in any card that was scheduled without the cap.
    for (const c of Object.values(deck.cards)) if (c.q === 'review' && c.due > latest) c.due = latest;
    const seen = [], fresh = [];
    for (let i = 0; i < deck.n; i++) deck.cards[i] ? seen.push({i, ...deck.cards[i]}) : fresh.push(i);
    let room = Math.max(0, limit(day) - done.rev - done.new);
    const due = q => {
      const list = seen.filter(c => c.q === q && c.due <= day)
        .sort((a, b) => a.due - b.due || hash(a.i, a.mod) - hash(b.i, b.mod)).slice(0, room);
      room -= list.length;
      return list.map(c => c.i);
    };
    const dayLearn = due('daylearn'), reviews = due('review');
    // Anki's limits, but never fewer than needed for the show. Today's new cards count as unmet,
    // so the number holds steady through the day.
    const newRoom = Math.max(0, Math.min((deck.newPerDay || NEW_PER_DAY) - done.new, room), newNeeded(day, fresh.length + done.new) - done.new);
    const load = Array(100).fill(0);
    for (const c of seen) if (c.q !== 'learn' && c.due >= day && c.due < day + 99) load[c.due - day]++;
    return {
      day, cutoff: now, load: seen.some(c => c.q !== 'learn' && c.due >= day && c.due < day + 99) ? load : null,
      main: mix(mix(reviews, dayLearn), fresh.slice(0, newRoom)),
      learn: seen.filter(c => c.q === 'learn' && c.due < end).map(c => ({i: c.i, due: c.due})).sort((a, b) => a.due - b.due),
    };
  }
  // Learning cards that are due, then the main queue, then learning cards due within 20 minutes.
  function next(queue, now) {
    if (!queue.main.length && !queue.learn.some(e => e.due <= queue.cutoff + AHEAD)) queue.cutoff = now;
    const first = queue.learn[0];
    if (first && first.due <= queue.cutoff) return first.i;
    if (queue.main.length) return queue.main[0];
    return first && first.due <= queue.cutoff + AHEAD ? first.i : -1;
  }
  // rating: 0 Again, 1 Hard, 2 Good, 3 Easy. Returns the queue to use next.
  function answer(deck, queue, i, rating, now, rnd = Math.random) {
    const day = dayOf(now), done = counts(deck, day), old = deck.cards[i], max = maxIvl(day);
    const c = old ? {...old} : {q: 'new', relearn: false, left: LEARN.length, ivl: 0, ease: 2500, lapses: 0, run: 0};
    if (!old && !deck.tally && !Object.keys(deck.cards).length) deck.tally = {seen: 0, missed: 0, whole: true};
    if (c.q === 'new') done.new++;
    else if (c.q !== 'learn') done.rev++;
    let delay = null;
    if (c.q === 'review') {
      const {seen, missed} = deck.tally || {seen: 0, missed: 0};
      const run = passes(deck, c), byRun = Array.from((deck.tally || {}).byRun || [], x => [...x]), n = Math.min(run, RUNS - 1);
      while (byRun.length <= n) byRun.push([0, 0]);
      byRun[n][0]++; byRun[n][1] += rating === 0;
      deck.tally = {...deck.tally, seen: seen + 1, missed: missed + (rating === 0), byRun};
      c.run = rating === 0 ? 0 : run + 1;
      if (rating === 0) {
        c.lapses++;
        if (isLeech(c.lapses)) c.leech = true;
        c.ivl = 1; c.relearn = true; c.left = RELEARN.length; delay = RELEARN[0];
      } else c.ivl = reviewIntervals(c, day, queue.load, rnd, max)[rating - 1];
      c.ease = Math.max(rating < 2 ? 1300 : 0, c.ease + [-200, -150, 0, 150][rating]);
    } else {
      const steps = c.relearn ? RELEARN : LEARN;
      delay = stepDelay(steps, c.left, rating);
      if (rating === 0) c.left = steps.length;
      else if (delay !== null && rating === 2) c.left--;
      if (delay === null) {
        if (!c.relearn) c.ivl = fuzz(rating === 3 ? 4 : 1, 1, queue.load, rnd, max);
        else if (rating === 3) c.ivl = Math.min(c.ivl + 1, max);
      }
    }
    const untilNextDay = Math.floor(nextDayAt(now) - now);
    if (delay === null) { c.q = 'review'; c.relearn = false; c.left = 0; c.due = day + c.ivl; }
    else if (delay >= untilNextDay) { c.q = 'daylearn'; c.due = day + Math.floor((delay - untilNextDay) / DAY) + 1; }
    // Up to 25% longer, but no more than 5 minutes.
    else { c.q = 'learn'; c.due = Math.floor(now) + delay + Math.floor(rnd() * Math.floor(Math.min(delay * .25, 300))); }
    c.mod = Math.floor(now); c.ok = rating > 0;
    deck.cards[i] = c;

    if (queue.day !== day) return build(deck, now);
    const at = queue.learn.findIndex(e => e.i === i);
    if (at >= 0) queue.learn.splice(at, 1); else if (queue.main[0] === i) queue.main.shift();
    if (c.q === 'review' && queue.load && c.ivl < 99) queue.load[c.ivl]++;
    if (c.q === 'learn' && c.due < nextDayAt(now)) {
      const e = {i, due: c.due}, ahead = queue.cutoff + AHEAD, first = queue.learn[0];
      // When only learning cards remain, avoid showing the same one twice in a row.
      if (e.due <= ahead && !queue.main.length && first && first.due >= e.due && first.due + 1 < ahead) e.due = first.due + 1;
      const spot = queue.learn.findIndex(x => x.due > e.due);
      queue.learn.splice(spot < 0 ? queue.learn.length : spot, 0, e);
    }
    queue.cutoff = now;
    return queue;
  }

  // Cards still to finish today. Like Anki's counts, a card stays in until it has no more steps today.
  const left = queue => queue.main.length + queue.learn.length;
  // Goods still needed to finish those cards: two for a new card, one for a review, or the steps to go.
  const checks = (deck, queue) => [...queue.main, ...queue.learn.map(e => e.i)]
    .reduce((sum, i) => sum + (deck.cards[i] ? deck.cards[i].left || 1 : LEARN.length), 0);
  // Where a card stands before it is graded. kind: 'new' | 'learning' | 'missed' | 'review'.
  // days: how long ago it was last heard, or null if unknown.
  function status(deck, i, now) {
    const c = deck.cards[i];
    return {kind: !c ? 'new' : c.q === 'review' ? 'review' : c.relearn ? 'missed' : 'learning',
      days: c && c.mod ? dayOf(now) - dayOf(c.mod) : null};
  }
  // What each of the four grades would do: {more: Goods still needed today} or {days: until it returns}.
  // Waits are partly random, so pass rnd = () => a function, and give answer() the same rolls to match.
  function preview(deck, queue, i, now, rnd) {
    return [0, 1, 2, 3].map(rating => {
      const trial = structuredClone(deck);
      answer(trial, structuredClone(queue), i, rating, now, rnd());
      const c = trial.cards[i];
      return c.q === 'learn' ? {more: c.left} : {days: c.due - dayOf(now)};
    });
  }
  // The next day with cards to do: {days: 1, cards: 20} means 20 tomorrow. The deck is not changed.
  function upcoming(deck, now) {
    for (let days = 1, at = nextDayAt(now); days <= 60; days++, at = nextDayAt(at)) {
      const cards = left(build(structuredClone(deck), at));
      if (cards) return {days, cards};
    }
    return null;
  }

  // How many reviews in a row a card has passed. If that was not kept (practice from before run, or cards
  // restored from an old address), it is guessed from the wait, which grows by a known amount with each Good.
  // Easy on a new card gives it the same wait as one pass, so it can be mistaken for one, except on a
  // day with no reviews.
  function passes(deck, c) {
    if (c.run !== undefined) return c.run;
    const {day, rev} = deck.today || {}, justMet = rev === 0 && c.mod && dayOf(c.mod) === day;
    let passed = 0;
    if (c.q === 'review' && !justMet) for (let ivl = 1; passed < 20; passed++) {
      const longer = reviewIntervals({ivl, ease: c.ease, due: 0}, 0, null, () => .5)[1];
      if (c.ivl < (ivl + longer) / 2) break;   // nearer to this wait than the next one
      ivl = longer;
    }
    return passed;
  }
  // A tally worked out from the cards, for practice from before there was one, or if it was lost.
  // Cards count their misses. Passes before an earlier miss leave no trace and are left out.
  // In simulated practice of up to 15 days this came within about 14 points of the real rate, mostly closer.
  function roughTally(deck) {
    let seen = 0, missed = 0;
    for (const c of Object.values(deck.cards)) { seen += passes(deck, c) + c.lapses; missed += c.lapses; }
    return {seen, missed};
  }
  // What is known of this person's reviews: the tally, if it is whole or covers at least half of the
  // reviews the cards show, and otherwise what the cards show.
  function pastReviews(deck) {
    const tally = deck.tally || {seen: 0, missed: 0}, rough = roughTally(deck);
    return tally.whole || tally.seen >= rough.seen / 2 ? tally : rough;
  }
  // How this person does on reviews. rate: how likely they are to miss a card's first review after learning
  // or relearning it. easier: what each pass in a row multiplies that by. These start as guesses, .5 and
  // .75, and move to the values that best explain their reviews. The guess for rate counts as much as 20
  // reviews. The guess for easier is held loosely (a standard deviation of .2). In simulated practice,
  // easier needed about 15 days to be known to within about .1.
  function habits(deck) {
    const byRun = (deck.tally || {}).byRun || [], past = pastReviews(deck), {log} = Math;
    // Reviews from before byRun was kept: only their total is known. That says nothing about easier, so it
    // only moves rate, going by how many passes the cards show and the guess of .75.
    const seen = Math.max(0, past.seen - byRun.reduce((sum, x) => sum + x[0], 0));
    const missed = clamp(past.missed - byRun.reduce((sum, x) => sum + x[1], 0), 0, seen);
    const reviewed = [];   // reviewed[n]: reviews the cards show that came after n passes in a row
    if (seen) for (const c of Object.values(deck.cards)) {
      const run = passes(deck, c);
      if (c.lapses) reviewed[0] = (reviewed[0] || 0) + c.lapses;
      for (let n = 0; n < run; n++) reviewed[n] = (reviewed[n] || 0) + 1;
    }
    const shown = reviewed.reduce((a, b) => a + b, 0);
    const usual = shown ? reviewed.reduce((sum, count, n) => sum + count * .75 ** n, 0) / shown : 1;
    let best = {score: -Infinity};
    for (let e = 30; e <= 100; e++) {
      const easier = e / 100;
      const groups = [...byRun.map(([s, m], n) => [s, m, easier ** n]), [seen, missed, usual]].filter(x => x[0]);
      for (let r = 1; r <= 95; r++) {
        const rate = r / 100;
        let score = 10 * log(rate) + 10 * log(1 - rate) - (easier - .75) ** 2 / (2 * .2 ** 2);
        for (const [s, m, ease] of groups) score += m * log(rate * ease) + (s - m) * log(1 - rate * ease);
        if (score > best.score) best = {score, rate, easier};
      }
    }
    return {rate: best.rate, easier: best.easier};
  }
  // Every day from now to the show, if reviews are missed at this person's rate and then relearned.
  // Cards get easier with each pass in a row, and a miss starts them over:
  // [{day, cards: [card numbers], fresh: how many of them are new}]. The deck is not changed.
  // Which reviews are missed is made up, but by a hash, so the forecast is the same each time it opens.
  function forecast(deck, now) {
    const trial = structuredClone(deck), days = [], {rate, easier} = habits(deck);
    const grade = (i, day) => {
      const c = trial.cards[i];
      return c && c.q === 'review' && hash(i, day) / 2**32 < rate * easier ** passes(trial, c) ? 0 : 2;
    };
    for (let at = now, day = dayOf(at); day < SHOW; at = nextDayAt(at), day = dayOf(at)) {
      let queue = build(trial, at), up;
      const cards = [...queue.main, ...queue.learn.map(e => e.i)].sort((a, b) => a - b);
      days.push({day, cards, fresh: cards.filter(i => !trial.cards[i]).length});
      while ((up = next(queue, at)) >= 0) queue = answer(trial, queue, up, grade(up, day), at, () => .5);
    }
    return days;
  }

  // Progress saved by the site's earlier scheduler: {i: {ef, reps, interval, due, first}}, in milliseconds.
  function convert(old, n, now) {
    const deck = {n, cards: {}, today: {day: dayOf(now), new: 0, rev: 0}};
    for (const [i, c] of Object.entries(old)) {
      if (!c.due) continue;
      if (c.first && dayOf(c.first / 1000) === deck.today.day) deck.today.new++;
      const ease = Math.round(c.ef * 1000), relearn = !c.interval && ease !== 2500;
      const due = Math.floor(c.due / 1000);
      deck.cards[i] = {q: c.interval ? 'review' : 'learn', relearn, left: c.interval ? 0 : relearn ? 1 : 2,
        due: c.interval ? dayOf(due) : due, ivl: c.interval || (relearn ? 1 : 0), ease, lapses: 0, mod: 0, ok: c.reps > 0};
    }
    return deck;
  }
  return {SHOW, maxIvl, newNeeded, build, next, answer, left, checks, status, preview, upcoming, roughTally, pastReviews, habits, forecast, convert, dayOf, nextDayAt, fuzzBounds, fuzz, reviewIntervals, stepDelay, isLeech, mix, LEARN, RELEARN};
})();
if (typeof module !== 'undefined') module.exports = Anki;
