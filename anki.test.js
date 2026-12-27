// node --test anki.test.js
// Expected numbers marked "Anki" come from the unit tests in Anki 26.11's own source.
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('./anki.js');
const NOON = new Date(2026, 11, 26, 12).getTime() / 1000, D = 86400, T = A.dayOf(NOON);
const deck = (n, cards = {}) => ({n, cards});
const rev = (due, ivl = 5, more = {}) => ({q: 'review', relearn: false, left: 0, due, ivl, ease: 2500, lapses: 0, mod: 1, ok: true, ...more});
const fixed = x => () => x;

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
test('before the show, no wait is longer than half the days left', () => {
  const show = A.dayOf(new Date(2027, 1, 1, 12).getTime() / 1000);
  assert.deepEqual([37, 10, 3, 2, 1].map(left => A.maxIvl(show - left)), [18, 5, 1, 1, 1]);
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
    assert.ok(d.today.new <= 20 && d.today.new + d.today.rev <= 200);
    for (const [i, c] of Object.entries(d.cards)) if (c !== before[i] && c.q === 'review') assert.ok(c.due <= T + day + A.maxIvl(T + day));
    if (day === 10) assert.equal(Object.keys(d.cards).length, 211);
  }
  const idle = Object.values(d.cards).filter(c => c.mod < NOON + 23 * D).length;
  console.log(`by February 1, ${idle} of 211 cards were last heard two weeks ago or more`);
});
