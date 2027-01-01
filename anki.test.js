// node --test anki.test.js
// Expected numbers marked "Anki" come from the unit tests in Anki 26.11's own source.
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('./anki.js');
const NOON = new Date(2026, 11, 26, 12).getTime() / 1000, D = 86400, T = A.dayOf(NOON);
const deck = (n, cards = {}) => ({n, cards});
const rev = (due, ivl = 5, more = {}) => ({q: 'review', relearn: false, left: 0, due, ivl, ease: 2500, lapses: 0, mod: 1, ok: true, ...more});
const fixed = x => () => x, missRate = d => A.habits(d).rate;
const near = (x, y, by) => assert.ok(Math.abs(x - y) <= by, `${x} should be within ${by} of ${y}`);

test('index.html loads this version of anki.js', () => {
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, name));
  const version = require('node:crypto').createHash('sha256').update(read('anki.js')).digest('hex').slice(0, 8);
  assert.ok(read('index.html').includes(`src="anki.js?v=${version}"`), `index.html should load anki.js?v=${version}`);
});
test('mixing two lists (Anki)', () => {
  const a = [1, 2, 3];
  assert.deepEqual(A.mix(a, [11, 22, 33]), [1, 11, 2, 22, 3, 33]);
  assert.deepEqual(A.mix(a, [11, 22]), [1, 11, 2, 22, 3]);
  assert.deepEqual(A.mix(a, [11, 22, 33, 44, 55, 66]), [11, 1, 22, 33, 2, 44, 55, 3, 66]);
  assert.deepEqual(A.mix(a, [11, 22, 33, 44, 55, 66, 77, 88]), [11, 22, 1, 33, 44, 2, 55, 66, 3, 77, 88]);
  assert.deepEqual(A.mix(a, []), a);
});
test('fuzz (Anki)', () => {
  for (const [ivl, min, lo, mid, hi] of [[1,1,1,1,1], [2.49,1,2,2,2], [2.5,1,2,3,4], [7,1,5,7,9], [17,1,14,17,20],
    [37,1,33,37,41], [2,2,2,2,2], [2,3,3,4,4], [6.9,3,5,7,9], [7.1,3,5,7,9], [19.9,3,17,20,23], [20.1,3,17,20,23], [100,101,101,105,108]])
    assert.deepEqual([0, .5, .99].map(x => A.fuzz(ivl, min, null, fixed(x))), [lo, mid, hi], `${ivl} from ${min}`);
});
test('learning steps (Anki)', () => {
  const all = (s, left) => [0, 1, 2].map(r => A.stepDelay(s, left, r));
  assert.deepEqual(all(A.LEARN, 2), [60, 330, 600]);
  assert.deepEqual(all(A.LEARN, 1), [60, 600, null]);
  assert.deepEqual(all(A.RELEARN, 1), [600, 900, null]);
});
test('leeches (Anki)', () => {
  assert.deepEqual([...Array(14).keys()].filter(A.isLeech), [8, 12]);
});
test('review intervals (Anki)', () => {
  assert.deepEqual(A.reviewIntervals(rev(T, 1, {ease: 1300}), T, null, fixed(0)), [2, 3, 4]);
});
test('late reviews count half for Good and fully for Easy', () => {
  const mids = A.reviewIntervals(rev(T - 10, 10), T, null, fixed(.5));
  assert.deepEqual(mids, [13, 38, 65]);   // 10*1.2 (range cut to 11-14), (10+5)*2.5, (10+10)*2.5*1.3
});
test('the load balancer prefers quiet days', () => {
  const load = Array(100).fill(20); load[8] = 0;
  assert.equal(A.fuzz(7, 1, load, fixed(.5)), 8);
});
test('queue: reviews by due day, new cards mixed in, script order for new', () => {
  const d = deck(8, {5: rev(T), 6: rev(T - 2), 7: rev(T - 1)});
  assert.deepEqual(A.build(d, NOON).main.slice(0, 1), [0]);
  assert.deepEqual(A.build(d, NOON).main.filter(i => i < 5), [0, 1, 2, 3, 4]);
  assert.deepEqual(A.build(d, NOON).main.filter(i => i > 4), [6, 7, 5]);
});
test('same-day reviews are shuffled, and the shuffle is stable', () => {
  const d = deck(30, Object.fromEntries([...Array(30).keys()].map(i => [i, rev(T)])));
  const order = A.build(d, NOON).main;
  assert.notDeepEqual(order, [...order].sort((a, b) => a - b));
  assert.deepEqual(A.build(d, NOON).main, order);
});
test('limits: 20 new, 200 reviews, and new cards share the review limit', () => {
  assert.equal(A.build(deck(211), NOON).main.length, 20);
  const many = deck(260, Object.fromEntries([...Array(195).keys()].map(i => [i, rev(T)])));
  assert.equal(A.build(many, NOON).main.length, 200);
  assert.equal(A.build({...deck(211), today: {day: T, new: 15, rev: 0}}, NOON).main.length, 5);
});
test('a missed review returns after 10 minutes, ahead of waiting reviews', () => {
  const d = deck(30, Object.fromEntries([...Array(30).keys()].map(i => [i, rev(T)])));
  let q = A.build(d, NOON);
  const missed = A.next(q, NOON);
  q = A.answer(d, q, missed, 0, NOON, fixed(0));
  assert.deepEqual([d.cards[missed].due - NOON, d.cards[missed].ease, d.cards[missed].ivl], [600, 2300, 1]);
  let now = NOON + 300, up = A.next(q, now);
  assert.notEqual(up, missed);
  q = A.answer(d, q, up, 2, now, fixed(0));
  up = A.next(q, now);
  assert.notEqual(up, missed);
  q = A.answer(d, q, up, 2, NOON + 601, fixed(0));
  assert.equal(A.next(q, NOON + 601), missed);
  q = A.answer(d, q, missed, 2, NOON + 610, fixed(0));
  assert.deepEqual([d.cards[missed].q, d.cards[missed].due], ['review', T + 1]);
});
test('new card: Good, Good graduates to tomorrow; Easy to about 4 days', () => {
  const d = deck(1);
  let q = A.answer(d, A.build(d, NOON), 0, 2, NOON, fixed(0));
  assert.equal(d.cards[0].due, NOON + 600);
  assert.equal(A.next(q, NOON), 0);         // nothing else left, so shown early
  q = A.answer(d, q, 0, 2, NOON + 5, fixed(0));
  assert.equal(d.cards[0].due, T + 1);
  assert.equal(A.next(q, NOON + 5), -1);
  const e = deck(1); A.answer(e, A.build(e, NOON), 0, 3, NOON, fixed(.5));
  assert.equal(e.cards[0].ivl, 4);
});
test('cards left today: Good finishes a review; a new card needs Good twice', () => {
  const d = deck(2, {0: rev(T)});
  let q = A.build(d, NOON);
  assert.equal(A.left(q), 2);
  q = A.answer(d, q, 0, 2, NOON, fixed(0));
  assert.equal(A.left(q), 1);
  q = A.answer(d, q, 1, 2, NOON + 5, fixed(0));
  assert.deepEqual([A.left(q), A.next(q, NOON + 5)], [1, 1]);
  q = A.answer(d, q, 1, 2, NOON + 10, fixed(0));
  assert.deepEqual([A.left(q), A.next(q, NOON + 10)], [0, -1]);
});
test('cards left matches what is shown, and Again keeps the card in', () => {
  const d = deck(1, {0: rev(T)});
  let q = A.build(d, NOON);
  q = A.answer(d, q, 0, 0, NOON, fixed(0));
  assert.deepEqual([A.left(q), A.next(q, NOON)], [1, 0]);
  assert.equal(A.left(A.build(d, NOON + 5)), 1);   // the same after reopening
});
test('checks left today: two for a new card, one for a review or a missed review', () => {
  const d = deck(2, {0: rev(T)});
  let q = A.build(d, NOON), at = NOON;
  const after = (i, grade) => { q = A.answer(d, q, i, grade, at += 5, fixed(0)); return [A.left(q), A.checks(d, q)]; };
  assert.deepEqual([A.left(q), A.checks(d, q)], [2, 3]);
  assert.deepEqual(after(0, 0), [2, 3]);   // a missed review still needs one
  assert.deepEqual(after(1, 0), [2, 3]);   // a missed new card still needs two
  assert.deepEqual(after(1, 2), [2, 2]);
  assert.deepEqual(after(1, 0), [2, 3]);   // missed halfway: back to two
  assert.equal(A.checks(d, A.build(d, at)), 3);   // the same after reopening
  assert.deepEqual(after(0, 2), [1, 2]);
  assert.deepEqual(after(1, 2), [1, 1]);
  assert.deepEqual(after(1, 2), [0, 0]);
});
test('where a card stands', () => {
  const d = deck(2, {1: rev(T, 5, {mod: NOON - 3 * D})});
  let q = A.build(d, NOON);
  assert.deepEqual(A.status(d, 0, NOON), {kind: 'new', days: null});
  assert.deepEqual(A.status(d, 1, NOON), {kind: 'review', days: 3});
  q = A.answer(d, q, 0, 0, NOON, fixed(0));
  assert.deepEqual(A.status(d, 0, NOON), {kind: 'learning', days: 0});
  q = A.answer(d, q, 1, 0, NOON, fixed(0));
  assert.deepEqual(A.status(d, 1, NOON), {kind: 'missed', days: 0});
});
test('a part can have its own number of new cards a day', () => {
  const d = {...deck(211), newPerDay: 15}, plan = A.forecast(d, NOON);
  assert.equal(A.left(A.build(d, NOON)), 15);
  assert.equal(Math.max(...plan.map(x => x.fresh)), 15);
  assert.equal(plan.findIndex(x => x.cards.includes(210)), 14);   // the last card is met on day 15
  const late = new Date(2027, 0, 20, 12).getTime() / 1000;        // but a late starter still gets enough
  assert.equal(A.left(A.build({...deck(211), newPerDay: 15}, late)), A.newNeeded(A.dayOf(late), 211));
});
test('no daily limit in the last week before the show', () => {
  const on = left => {
    const now = new Date(2027, 1, 1 - left, 12).getTime() / 1000, day = A.dayOf(now);
    return A.left(A.build(deck(211, Object.fromEntries([...Array(211).keys()].map(i => [i, rev(day)]))), now));
  };
  assert.deepEqual([8, 7, 2, 1, 0].map(on), [200, 211, 211, 211, 200]);
});
test('the forecast to the show', () => {
  for (const n of [46, 211]) {
    const d = deck(n), before = JSON.stringify(d), days = A.forecast(d, NOON);
    assert.equal(JSON.stringify(d), before);
    assert.deepEqual([days[0].day, days.at(-1).day], [T, A.SHOW - 1]);
    assert.deepEqual([days[0].cards.length, days[0].fresh], [20, 20]);
    assert.equal(days.reduce((sum, x) => sum + x.fresh, 0), n);
    // Every card is heard in the last five days, and those days are no busier than the learning days.
    const busiest = list => Math.max(...list.map(x => x.cards.length));
    assert.equal(new Set(days.slice(-5).flatMap(x => x.cards)).size, n);
    assert.ok(busiest(days.slice(-10)) <= busiest(days.slice(0, -10)));
    for (const x of days) assert.equal(new Set(x.cards).size, x.cards.length);
  }
  // Tomorrow's number is the one on the Done screen.
  const d = deck(46); let q = A.build(d, NOON), up;
  while ((up = A.next(q, NOON)) >= 0) q = A.answer(d, q, up, 2, NOON, fixed(.5));
  const [today, tomorrow] = A.forecast(d, NOON);
  assert.deepEqual([today.cards.length, {days: 1, cards: tomorrow.cards.length}], [0, A.upcoming(d, NOON)]);
  assert.deepEqual(A.forecast(d, new Date(2027, 1, 1, 12).getTime() / 1000), []);
});
test('the forecast expects misses, at the rate this person makes them', () => {
  const d = deck(3, {0: rev(T, 1), 1: rev(T, 1)});
  assert.equal(missRate(d), .5);
  assert.equal(missRate({...d, tally: {seen: 20, missed: 2}}), .3);   // 20 reviews count as much as the guess
  let q = A.build(d, NOON);
  q = A.answer(d, q, 0, 0, NOON, fixed(0));
  q = A.answer(d, q, 0, 2, NOON + 600, fixed(0));   // relearning it is not another review
  q = A.answer(d, q, 1, 2, NOON + 605, fixed(0));
  A.answer(d, q, 2, 0, NOON + 610, fixed(0));       // nor is a new card
  assert.deepEqual(d.tally, {seen: 2, missed: 1, byRun: [[2, 1]]});
  const total = missed => A.forecast({...deck(211), tally: {seen: 1000, missed}}, NOON).reduce((sum, x) => sum + x.cards.length, 0);
  const totals = [0, 300, 500].map(total);
  console.log(`cards to the show, missing 0%, 30%, 50%: ${totals}`);
  assert.ok(totals[0] < totals[1] && totals[1] < totals[2]);
  assert.deepEqual(A.forecast(deck(211), NOON), A.forecast(deck(211), NOON));
});
test('the forecast expects fewer misses of cards passed many times', () => {
  // Cards due today that come back tomorrow were missed.
  const missed = ivl => {
    const cards = Object.fromEntries([...Array(200).keys()].map(i => [i, rev(T, ivl)]));
    const days = A.forecast({...deck(200, cards), tally: {seen: 100000, missed: 50000}}, NOON);
    return days[1].cards.length / 200;
  };
  const [learned, twice, more] = [1, 8, 50].map(missed);
  console.log(`missed after 0, 2 and more passes: ${[learned, twice, more]}`);
  assert.ok(learned > twice && twice > more && more > 0);
});
test('without a tally, the miss rate is worked out roughly from the cards', () => {
  assert.deepEqual(A.roughTally(deck(5)), {seen: 0, missed: 0});
  // Just learned; passed twice; missed just now; missed, then passed once.
  assert.deepEqual(A.roughTally(deck(5, {0: rev(T, 1), 1: rev(T, 8), 2: rev(T, 1, {q: 'learn', relearn: true, lapses: 1}),
    3: rev(T, 3, {lapses: 2, ease: 2100})})), {seen: 6, missed: 3});
  // The tally takes over at half the reviews the cards show.
  const met = {0: rev(T, 8), 1: rev(T, 8)};   // 4 reviews, none missed
  near(missRate({...deck(5, met), tally: {seen: 1, missed: 1}}), 10 / 23.5, .02);   // a second pass counts as .75
  near(missRate({...deck(5, met), tally: {seen: 2, missed: 2}}), 12 / 21.75, .02);
  // Practice at known rates, with some Hard and Easy, then compare.
  for (const n of [46, 211]) for (const days of [5, 10, 15]) for (const rate of [.1, .3, .5, .7]) {
    let real = 0, guess = 0, seen = 0;
    for (let seed = 1; seed <= 10; seed++) {
      let x = seed * 7919;
      const rnd = () => (x = x * 16807 % 2147483647) / 2147483647, d = deck(n);
      for (let day = 0; day < days; day++) {
        let now = NOON + day * D, q = A.build(d, now), up;
        while ((up = A.next(q, now)) >= 0) {
          const r = rnd(), review = (d.cards[up] || {}).q === 'review';
          q = A.answer(d, q, up, review && r < rate ? 0 : rnd() < .15 ? 1 : rnd() < .9 ? 2 : 3, now, rnd); now += 15;
        }
      }
      for (const c of Object.values(d.cards)) delete c.run;
      const rough = A.roughTally(d);
      real += d.tally.missed / d.tally.seen / 10; guess += rough.missed / rough.seen / 10; seen += rough.seen / 10;
      delete d.tally;
      assert.ok(missRate(d) >= (rough.missed + 10) / (rough.seen + 20) - .02);   // first reviews are the hardest
    }
    console.log(`${n} cards, day ${days}: missed ${Math.round(100 * real)}%, worked out ${Math.round(100 * guess)}% from ${Math.round(seen)} reviews`);
    assert.ok(Math.abs(real - guess) < .15);
  }
});
test('passes in a row are counted, and a miss starts them over', () => {
  const d = deck(1);
  let now = NOON;
  for (const grade of [2, 1, 3, 0, 2]) {                // each on the day the card is due, then relearned if missed
    if (d.cards[0]) now = NOON + (d.cards[0].due - T) * D;
    let q = A.build(d, now);
    q = A.answer(d, q, 0, grade, now, fixed(0));
    while (d.cards[0].q === 'learn') { now += 600; q = A.answer(d, q, 0, 2, now, fixed(0)); }
  }
  assert.deepEqual([d.tally, d.cards[0].run], [{seen: 4, missed: 1, whole: true, byRun: [[2, 0], [1, 0], [1, 1]]}, 1]);
  const old = deck(1, {0: rev(T, 8)});                  // a card from before the count: guessed from its wait
  A.answer(old, A.build(old, NOON), 0, 2, NOON, fixed(0));
  assert.deepEqual([old.tally.byRun, old.cards[0].run], [[[0, 0], [0, 0], [1, 0]], 3]);
});
test('how much easier cards get is learned from practice', () => {
  assert.deepEqual(A.habits(deck(5)), {rate: .5, easier: .75});
  // Reviews from before the count only move the rate.
  assert.equal(A.habits({...deck(5, {0: rev(T, 8), 1: rev(T, 8)}), tally: {seen: 500, missed: 100}}).easier, .75);
  for (const n of [46, 211]) for (const days of [5, 15, 25]) for (const rate of [.3, .5]) for (const easier of [.5, .75, 1]) {
    let error = 0, rateError = 0, sum = 0;
    for (let seed = 1; seed <= 20; seed++) {
      let x = seed * 7919 + n;
      const rnd = () => (x = x * 16807 % 2147483647) / 2147483647, d = deck(n), run = {};
      for (let day = 0; day < days; day++) {
        let now = NOON + day * D, q = A.build(d, now), up;
        while ((up = A.next(q, now)) >= 0) {
          let grade = rnd() < .15 ? 1 : rnd() < .9 ? 2 : 3;
          if ((d.cards[up] || {}).q === 'review') {
            const past = run[up] || 0;
            if (rnd() < rate * easier ** past) grade = 0;
            run[up] = grade ? past + 1 : 0;
          }
          q = A.answer(d, q, up, grade, now, rnd); now += 15;
        }
      }
      for (const i in run) assert.equal(d.cards[i].run, run[i]);
      const h = A.habits(d);
      error += (h.easier - easier) ** 2 / 20; rateError += (h.rate - rate) ** 2 / 20; sum += h.easier / 20;
    }
    console.log(`${n} cards, day ${days}, really ${rate} and ${easier}: easier averages ${sum.toFixed(2)}, usually within ${Math.sqrt(error).toFixed(2)}; rate within ${Math.sqrt(rateError).toFixed(2)}`);
    if (days === 25) assert.ok(Math.sqrt(error) < .2);
  }
});
test('Easy on new cards is not taken for passed reviews', () => {
  const meet = d => { let q = A.build(d, NOON), up; while ((up = A.next(q, NOON)) >= 0) q = A.answer(d, q, up, 3, NOON, fixed(.5)); };
  const d = deck(46);
  meet(d);
  assert.deepEqual([d.tally, missRate(d)], [{seen: 0, missed: 0, whole: true}, .5]);
  d.today = {day: T + 1, new: 0, rev: 5};               // still so on later days
  assert.equal(missRate(d), .5);
  const lost = deck(46);
  meet(lost); delete lost.tally;                        // or with no tally, on a day with no reviews
  assert.equal(missRate(lost), .5);
  const before = deck(46, {0: rev(T, 8)});              // practice from before the tally: it isn't whole
  A.answer(before, A.build(before, NOON), 0, 2, NOON, fixed(.5));
  assert.equal(before.tally.whole, undefined);
});
test('what each grade would do', () => {
  const at = (cards, i = 0) => { const d = deck(1, cards); return A.preview(d, A.build(d, NOON), i, NOON, () => fixed(.5)); };
  const learning = (left, relearn = false) => ({q: 'learn', relearn, left, due: NOON, ivl: relearn ? 1 : 0, ease: 2500, lapses: 0, mod: 1, ok: true});
  assert.deepEqual(at({}), [{more: 2}, {more: 2}, {more: 1}, {days: 4}]);
  assert.deepEqual(at({0: learning(1)}), [{more: 2}, {more: 1}, {days: 1}, {days: 4}]);
  assert.deepEqual(at({0: learning(1, true)}), [{more: 1}, {more: 1}, {days: 1}, {days: 2}]);
  assert.deepEqual(at({0: rev(T, 4)}).map(x => Object.keys(x)[0]), ['more', 'days', 'days', 'days']);
});
test('the preview comes true and changes nothing', () => {
  let seed = 7;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let n = 0; n < 200; n++) for (const rating of [0, 1, 2, 3]) {
    const d = deck(3, {0: rev(T - n % 4, 1 + n % 15), 1: rev(T + 5, 5)}), q = A.build(d, NOON), i = n % 2 ? 0 : 2;
    const rolls = Array.from({length: 8}, rnd), same = () => { let k = 0; return () => rolls[k++ % 8]; };
    const before = JSON.stringify([d, q]), told = A.preview(d, q, i, NOON, same)[rating];
    assert.equal(JSON.stringify([d, q]), before);
    A.answer(d, q, i, rating, NOON, same());
    const c = d.cards[i];
    assert.deepEqual(told, c.q === 'learn' ? {more: c.left} : {days: c.due - T});
  }
});
test('the next day with cards', () => {
  const d = deck(46);
  let q = A.build(d, NOON), up;
  while ((up = A.next(q, NOON)) >= 0) q = A.answer(d, q, up, 3, NOON, fixed(.5));
  const before = JSON.stringify(d), next = A.upcoming(d, NOON);
  assert.equal(JSON.stringify(d), before);
  assert.deepEqual(next, {days: 1, cards: A.left(A.build(d, NOON + D))});
  assert.deepEqual(A.upcoming(deck(1, {0: rev(T + 3)}), NOON), {days: 3, cards: 1});
  assert.equal(A.upcoming(deck(0), NOON), null);
});
test('with only learning cards left, the same card is not shown twice running', () => {
  const d = deck(2); let q = A.build(d, NOON);
  q = A.answer(d, q, 0, 2, NOON, fixed(0));
  q = A.answer(d, q, 1, 0, NOON + 5, fixed(0));
  assert.equal(A.next(q, NOON + 5), 0);
});
test('a retry that would cross 4am waits for the next day', () => {
  const late = new Date(2026, 11, 27, 3, 55).getTime() / 1000, d = deck(1);
  assert.equal(A.dayOf(late), T);
  A.answer(d, A.build(d, late), 0, 2, late, fixed(0));
  assert.deepEqual([d.cards[0].q, d.cards[0].due], ['daylearn', T + 1]);
});
test('old progress converts', () => {
  const day4 = new Date(2026, 11, 26, 4).getTime();
  const d = A.convert({0: {ef: 2.35, reps: 3, interval: 6, due: day4 + 2*D*1000, first: day4 - 9*D*1000},
    1: {ef: 2.5, reps: 0, interval: 0, due: NOON*1000, first: day4}, 2: {ef: 2.3, reps: 0, interval: 0, due: NOON*1000, first: 1},
    3: {ef: 2.5, reps: 0, interval: 0, due: 0}}, 5, NOON);
  assert.deepEqual([d.cards[0].q, d.cards[0].due, d.cards[0].ivl, d.cards[0].ease, d.cards[0].ok], ['review', T + 2, 6, 2350, true]);
  assert.deepEqual([d.cards[1].q, d.cards[1].relearn, d.cards[1].left], ['learn', false, 2]);
  assert.deepEqual([d.cards[2].relearn, d.cards[2].left, d.cards[2].ivl], [true, 1, 1]);
  assert.equal(d.cards[3], undefined);
  assert.equal(d.today.new, 1);
});
test('before the show, no wait is longer than half the days left, or 5 days', () => {
  const show = A.dayOf(new Date(2027, 1, 1, 12).getTime() / 1000);
  assert.deepEqual([37, 10, 3, 2, 1].map(left => A.maxIvl(show - left)), [18, 5, 5, 5, 5]);
  assert.equal(A.maxIvl(show), 36500);
  for (const x of [0, .5, .999]) for (const r of [1, 2, 3]) {
    const d = deck(1, {0: rev(T, 60)});
    A.answer(d, A.build(d, NOON), 0, r, NOON, fixed(x));
    assert.equal(d.cards[0].due, T + 18);
  }
  const d = deck(1, {0: rev(T + 90, 90)});
  A.build(d, NOON);
  assert.equal(d.cards[0].due, T + 18);
});
test('late starters meet every card before the show', () => {
  const show = A.dayOf(new Date(2027, 1, 1, 12).getTime() / 1000);
  assert.deepEqual([37, 21, 20, 11, 1].map(left => A.newNeeded(show - left, 211)), [8, 20, 22, 36, 211]);
  assert.equal(A.newNeeded(show, 211), 0);
  for (let left = 1; left <= 37; left++) {
    const d = deck(211);
    for (let day = 37 - left; day < 37; day++) {
      let now = NOON + day * D, q = A.build(d, now), up;
      while ((up = A.next(q, now)) >= 0) { q = A.answer(d, q, up, 2, now, fixed(.5)); now += 5; }
      assert.equal(A.build(d, now).main.length, 0);   // reopening the same day adds nothing
    }
    assert.equal(Object.keys(d.cards).length, 211, `${left} days left`);
  }
});
test('a month of daily practice stays consistent', () => {
  const d = deck(211); let seed = 1;
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let day = 0; day < 37; day++) {
    const before = {...d.cards};
    let now = NOON + day * D, q = A.build(d, now), plays = 0, up;
    while ((up = A.next(q, now)) >= 0) {
      const r = rnd();
      q = A.answer(d, q, up, r < .1 ? 0 : r < .2 ? 1 : r < .9 ? 2 : 3, now, rnd);
      now += 15;
      assert.ok(++plays < 1000);
    }
    assert.ok(d.today.new <= 20 && (day >= 30 || d.today.new + d.today.rev <= 200));
    for (const [i, c] of Object.entries(d.cards)) if (c !== before[i] && c.q === 'review') assert.ok(c.due <= T + day + A.maxIvl(T + day));
    if (day === 10) assert.equal(Object.keys(d.cards).length, 211);
  }
  const idle = Object.values(d.cards).filter(c => c.mod < NOON + 23 * D).length;
  console.log(`by February 1, ${idle} of 211 cards were last heard two weeks ago or more`);
});
