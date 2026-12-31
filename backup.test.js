// node --test backup.test.js
const test = require('node:test'), assert = require('node:assert/strict');
const A = require('./anki.js'), B = require('./backup.js');
const NOON = new Date(2026, 11, 26, 12).getTime() / 1000, D = 86400, T = A.dayOf(NOON);

// Practise a part for some days, with mixed grades and a few missed days.
function practise(n, days, seed = 7) {
  const rnd = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  const d = {n, cards: {}, finished: []};
  for (let day = 0; day < days; day++) {
    if (day && day < days - 1 && rnd() < .15) continue;
    let now = NOON + day * D, q = A.build(d, now), up, plays = 0;
    while ((up = A.next(q, now)) >= 0 && !(day === days - 1 && ++plays > 12)) {
      const r = rnd();
      q = A.answer(d, q, up, r < .12 ? 0 : r < .25 ? 1 : r < .9 ? 2 : 3, now, rnd); now += 15;
    }
    if (!A.left(q)) d.finished.push(q.day);
  }
  return {cards: d.cards, today: d.today, finished: d.finished, tally: d.tally};
}
// What should come back: times only to the day, and cards being learned due at once.
const rough = p => ({...p, cards: Object.fromEntries(Object.entries(p.cards).map(([i, c]) =>
  [i, {...c, mod: A.dayOf(c.mod), due: c.q === 'learn' ? 'now' : c.due}]))});

test('index.html loads this version of backup.js', () => {
  const read = name => require('node:fs').readFileSync(require('node:path').join(__dirname, name));
  const version = require('node:crypto').createHash('sha256').update(read('backup.js')).digest('hex').slice(0, 8);
  assert.ok(read('index.html').includes(`src="backup.js?v=${version}"`), `index.html should load backup.js?v=${version}`);
});
test('progress comes back the same', async () => {
  for (const days of [1, 3, 10, 20, 37, 60]) {
    const parts = {banquo: practise(46, days), macbeth: practise(211, days, 11)};
    const back = await B.unpack(await B.pack(4294967295, parts));
    assert.deepEqual([back.me, back.day], [4294967295, T + days - 1]);
    for (const id of Object.keys(parts)) assert.deepEqual(rough(back.parts[id]), rough(parts[id]), `${id}, ${days} days`);
  }
});
test('the day after, a restored deck gives the same cards', async () => {
  const p = practise(211, 12), back = (await B.unpack(await B.pack(1, {macbeth: p}))).parts.macbeth;
  const cards = x => { const q = A.build(structuredClone({...x, n: 211}), NOON + 12 * D); return [...q.main, ...q.learn.map(e => e.i)].sort((a, b) => a - b); };
  assert.deepEqual(cards(back), cards(p));
});
test('unusual cards: missing IDs, no grade time, long waits, leeches', async () => {
  const card = more => ({q: 'review', relearn: false, left: 0, due: T, ivl: 5, ease: 2500, lapses: 0, mod: NOON, ok: true, ...more});
  const parts = {'lady_macbeth': {cards: {3: card({mod: 0, ease: 1300}), 300: card({due: T + 36500, ivl: 36500}), 301: card({leech: true, lapses: 12, ok: false, due: T - 400})},
    today: {day: T, new: 3, rev: 200}, finished: []}};
  assert.deepEqual((await B.unpack(await B.pack(0, parts))).parts, parts);
});
test('addresses from before the extras still open', async () => {
  const card = more => ({q: 'review', relearn: false, left: 0, due: T + 3, ivl: 5, ease: 2500, lapses: 0, mod: NOON, ok: true, ...more});
  assert.deepEqual(await B.unpack('1eJxjP7uIkZEtKTGvsDSfkYmRiY2TgZOBQYqNjY2VlZXBn4GBiYGRkREAiRwEsg'), {me: 7, day: T, parts: {banquo: {
    cards: {0: card(), 2: card({lapses: 2, ease: 2100}), 5: card({q: 'daylearn', left: 1, ok: false})},
    today: {day: T, new: 1, rev: 2}, finished: [T - 1]}}});
});
test('a tally from before passes were counted comes back the same', async () => {
  const p = {cards: {}, today: {day: T, new: 0, rev: 0}, finished: [], tally: {seen: 300, missed: 40}};
  assert.deepEqual((await B.unpack(await B.pack(1, {banquo: p}))).parts.banquo, p);
});
test('if storage is lost, what the forecast has learned comes back', async () => {
  const p = practise(211, 15, 11), saved = (await B.unpack(await B.pack(1, {macbeth: p}))).parts.macbeth;
  const {progress} = B.merge({cards: {}}, saved), deck = x => structuredClone({...x, n: 211}), later = NOON + 15 * D;
  assert.deepEqual(progress.tally, p.tally);
  assert.deepEqual(A.habits(deck(progress)), A.habits(deck(p)));
  const sizes = x => A.forecast(deck(x), later).map(day => day.cards.length);
  // Times come back only to the day, which reorders cards within a day and nudges later days a little.
  const after = sizes(progress);
  assert.equal(after[0], sizes(p)[0]);
  sizes(p).forEach((n, i) => assert.ok(Math.abs(n - after[i]) <= 6, `${n} and ${after[i]}, ${i} days on`));
});
test('merging keeps the longer tally, and never adds them', () => {
  const at = day => ({mod: NOON + day * D}), today = {day: T, new: 0, rev: 0};
  const short = {seen: 4, missed: 1, whole: true, byRun: [[4, 1]]}, long = {seen: 9, missed: 2, whole: true, byRun: [[9, 2]]};
  const merged = (here, saved) => B.merge({today, ...here}, {today, finished: [], ...saved}).progress.tally;
  assert.deepEqual(merged({cards: {0: at(0)}, tally: short}, {cards: {0: at(1)}, tally: long}), long);
  assert.deepEqual(merged({cards: {0: at(1)}, tally: long}, {cards: {0: at(0)}, tally: short}), long);
  assert.deepEqual(merged({cards: {0: at(0)}, tally: short}, {cards: {1: at(0)}, tally: long}), {...long, whole: false});
  assert.deepEqual(merged({cards: {0: at(0)}}, {cards: {1: at(0)}, tally: long}), {...long, whole: false});
});
test('the text changes only when progress does', async () => {
  const p = practise(46, 5);
  assert.equal(await B.pack(1, {banquo: p}), await B.pack(1, {banquo: structuredClone(p)}));
});
test('it fits in an address', async () => {
  const both = await B.pack(4294967295, {banquo: practise(46, 20), macbeth: practise(211, 20, 11)});
  assert.match(both, /^1[\w-]+~[\w-]+$/);
  // All 39 characters, 876 cards.
  const sizes = [211, 79, 76, 62, 59, 46, 37, 32, 25, 24, 23, 21, 20, 20, 15, 14, 11, ...Array(22).fill(5)];
  const all = await B.pack(4294967295, Object.fromEntries(sizes.map((n, i) => ['part_number_' + i, practise(n, 20, i + 3)])));
  console.log(`day 20: Banquo and Macbeth ${both.length} characters, 39 characters ${all.length}`);
  assert.ok(both.length < 1300 && all.length < 5000);
});
test('a damaged address is refused', async () => {
  const [text, extras] = (await B.pack(5, {banquo: practise(46, 10)})).split('~'), swap = text[40] === 'A' ? 'B' : 'A';
  for (const bad of [text.slice(0, -10), text.slice(0, 30), '1', '9' + text.slice(1), text.slice(0, 40) + swap + text.slice(41), text + '.', 'hello'])
    await assert.rejects(B.unpack(bad), undefined, bad.slice(0, 20));
  // If only the extras are damaged, the cards still come back.
  const plain = await B.unpack(text);
  assert.equal(plain.parts.banquo.tally, undefined);
  for (const bad of ['', extras.slice(0, -9), 'x' + extras, '.']) assert.deepEqual(await B.unpack(text + '~' + bad), plain);
  assert.ok((await B.unpack(text + '~' + extras + '~later')).parts.banquo.tally);   // room for more after another ~
});
test('merging in cards from elsewhere means the tally no longer covers everything', () => {
  const card = {mod: NOON}, tally = {seen: 4, missed: 1, whole: true}, today = {day: T, new: 1, rev: 0};
  const here = {cards: {0: card}, today, finished: [], tally};
  assert.deepEqual(B.merge(here, {cards: {0: card}, today, finished: []}).progress.tally, tally);
  assert.equal(B.merge(here, {cards: {1: card}, today, finished: []}).progress.tally.whole, false);
});
test('merging: the newest grade wins for each card, and the same day keeps what is here', () => {
  const c = (day, ivl) => ({mod: day && NOON + (day - T) * D, ivl});
  const here = {cards: {0: c(T, 1), 1: c(T - 3, 1), 2: c(T, 1), 4: c(0, 1)}, today: {day: T, new: 2, rev: 9}, finished: [T - 1]};
  const saved = {cards: {0: c(T - 1, 2), 1: c(T - 1, 2), 2: c(T, 2), 3: c(T - 9, 2), 4: c(0, 2)}, today: {day: T, new: 5, rev: 1}, finished: [T - 2, T - 1]};
  const {taken, progress} = B.merge(here, saved);
  assert.deepEqual(Object.values(progress.cards).map(x => x.ivl), [1, 2, 1, 2, 1]);
  assert.deepEqual([taken, progress.today, progress.finished], [2, {day: T, new: 5, rev: 9}, [T - 2, T - 1]]);
  assert.equal(B.merge(progress, saved).taken, 0);   // doing it again adds nothing
  assert.deepEqual(B.merge(here, {...saved, today: {day: T - 1, new: 20, rev: 0}}).progress.today, here.today);
});
