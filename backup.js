// Packs everyone's progress into text short enough to sit in the page's address, and reads it back.
// parts: {part id: {cards: {card ID: card}, today, finished, tally}}, the way index.html saves them.
// Text: a format number, then compressed bytes in base64url. If that layout changes, use a new number
// and keep reading the old ones: they live on in people's bookmarks and history.
// After a ~ come extras, compressed the same way: how many reviews each card has passed in a row (run), and
// the tally. They only shape the forecast. Versions from before them ignore everything after the ~, and links
// from those versions have none, so old and new open each other's links. Add anything new the same way, after another ~.
const Backup = (A => {
  const FORMAT = '1', KINDS = ['learn', 'daylearn', 'review'];
  // Noon on a day, in seconds. Times are stored only to the day.
  const noon = day => { const d = new Date(day * 864e5); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12).getTime() / 1000; };

  // Whole numbers, 7 bits to a byte. Signed ones alternate: 0, -1, 1, -2, 2...
  function writer() {
    const bytes = [];
    const put = n => { while (n > 127) { bytes.push(n % 128 + 128); n = Math.floor(n / 128); } bytes.push(n); };
    return {bytes, put, signed: n => put(n < 0 ? -2 * n - 1 : 2 * n)};
  }
  function reader(bytes) {
    let at = 0;
    const get = () => {
      for (let n = 0, scale = 1; ; scale *= 128) {
        if (at >= bytes.length) throw new Error('cut short');
        const b = bytes[at++];
        n += b % 128 * scale;
        if (b < 128) return n;
      }
    };
    return {get, signed: () => { const n = get(); return n % 2 ? -(n + 1) / 2 : n / 2; }, done: () => at === bytes.length};
  }
  const squeeze = async bytes => btoa(String.fromCharCode(...await through(new Uint8Array(bytes), new CompressionStream('deflate'))))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Fails if the text was cut short or changed: the compressed bytes carry a checksum.
  const expand = async text => reader(await through(Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0)), new DecompressionStream('deflate')));
  const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  // me: a random number that tells this person's links from someone else's.
  async function pack(me, parts) {
    const out = writer(), {put, signed} = out, extra = writer(), list = Object.entries(parts);
    let extras = false;
    // The last day practiced, not today: the text must not change unless the progress does.
    const day = Math.max(0, ...list.flatMap(([, p]) => [p.today ? p.today.day : 0, ...Object.values(p.cards).map(c => c.mod ? A.dayOf(c.mod) : 0)]));
    put(me); put(day); put(list.length);
    for (const [id, {cards, today, finished = [], tally}] of list) {
      const name = new TextEncoder().encode(id), count = Math.max(-1, ...Object.keys(cards).map(Number)) + 1;
      put(name.length); name.forEach(put);
      const same = today && today.day === day;
      put(same ? today.new : 0); put(same ? today.rev : 0);
      put(finished.length); finished.forEach(d => signed(day - d));
      put(count);
      // One kind of value at a time compresses better than one card at a time.
      for (let i = 0; i < count; i++) {
        const c = cards[i];
        put(c ? 1 + KINDS.indexOf(c.q) + 3 * !!c.relearn + 6 * !!c.ok + 12 * !!c.leech + 24 * c.left : 0);
      }
      const met = Object.keys(cards).map(Number).sort((a, b) => a - b).map(i => cards[i]);
      for (const c of met) if (c.q !== 'learn') signed(c.due - day);
      for (const c of met) put(c.ivl);
      for (const c of met) signed(Math.round((c.ease - 2500) / 10));
      for (const c of met) put(c.lapses);
      for (const c of met) put(c.mod ? Math.max(0, day - A.dayOf(c.mod)) + 1 : 0);
      for (const c of met) extra.put(c.run === undefined ? 0 : c.run + 1);
      extra.put(tally ? tally.whole ? 2 : 1 : 0);
      if (tally) {
        const {seen, missed, byRun = []} = tally;
        [seen, missed, byRun.length, ...byRun.flat()].forEach(extra.put);
      }
      extras ||= !!tally || met.some(c => c.run !== undefined);
    }
    return FORMAT + await squeeze(out.bytes) + (extras ? '~' + await squeeze(extra.bytes) : '');
  }
  // Adds the extras to parts, which are in the same order.
  async function addExtras(text, parts) {
    const {get, done} = await expand(text);
    const found = Object.values(parts).map(p => {
      const runs = Object.values(p.cards).map(get), kind = get();
      if (!kind) return {p, runs};
      const seen = get(), missed = get(), byRun = Array.from({length: get()}, () => [get(), get()]);
      return {p, runs, tally: {seen, missed, ...(kind === 2 && {whole: true}), ...(byRun.length && {byRun})}};
    });
    if (!done()) throw new Error('extra bytes');
    for (const {p, runs, tally} of found) {
      Object.values(p.cards).forEach((c, i) => { if (runs[i]) c.run = runs[i] - 1; });
      if (tally) p.tally = tally;
    }
  }
  async function unpack(text) {
    if (text[0] !== FORMAT) throw new Error('unknown format');
    const [main, extras] = text.slice(1).split('~'), {get, signed, done} = await expand(main);
    const me = get(), day = get(), parts = {};
    for (let left = get(); left > 0; left--) {
      const id = new TextDecoder().decode(Uint8Array.from({length: get()}, get));
      const today = {day, new: get(), rev: get()}, finished = Array.from({length: get()}, () => day - signed());
      const cards = {}, met = [];
      for (let i = 0, count = get(); i < count; i++) {
        const s = get() - 1;
        if (s >= 0) met.push(cards[i] = {q: KINDS[s % 3], relearn: s % 6 >= 3, ok: s % 12 >= 6, left: Math.floor(s / 24), ...(s % 24 >= 12 && {leech: true})});
      }
      // A card in the middle of being learned is due straight away.
      for (const c of met) c.due = c.q === 'learn' ? noon(day) - 8 * 3600 : day + signed();
      for (const c of met) c.ivl = get();
      for (const c of met) c.ease = 2500 + 10 * signed();
      for (const c of met) c.lapses = get();
      for (const c of met) { const ago = get(); c.mod = ago ? noon(day - ago + 1) : 0; }
      parts[id] = {cards, today, finished};
    }
    if (!done()) throw new Error('extra bytes');
    // Damaged extras are left out: the cards matter more, and the forecast can do without.
    if (extras) await addExtras(extras, parts).catch(() => {});
    return {me, day, parts};
  }
  // Add saved progress to what is here. The newest grade wins for each card; on the same day, what is here does.
  // Returns the combined progress and how many cards came from saved.
  function merge(here, saved) {
    const cards = {...here.cards}, graded = c => c.mod ? A.dayOf(c.mod) : -1;
    let taken = 0;
    for (const [id, c] of Object.entries(saved.cards))
      if (!cards[id] || graded(c) > graded(cards[id])) { cards[id] = c; taken++; }
    const [a, b] = [here.today || saved.today, saved.today];
    const today = a.day === b.day ? {day: a.day, new: Math.max(a.new, b.new), rev: Math.max(a.rev, b.rev)} : a.day > b.day ? a : b;
    // Two tallies may count the same reviews, so keep the longer one instead of adding them. It is still
    // whole only if every card came from the same side as it did.
    const theirs = saved.tally && !(here.tally && here.tally.seen >= saved.tally.seen), tally = theirs ? saved.tally : here.tally;
    const mixed = theirs ? taken < Object.keys(cards).length : taken > 0;
    return {taken, progress: {cards, today, ...(tally && {tally: {...tally, ...(mixed && {whole: false})}}), finished: [...new Set([...here.finished || [], ...saved.finished])].sort((x, y) => x - y)}};
  }
  return {pack, unpack, merge};
})(typeof module !== 'undefined' ? require('./anki.js') : Anki);
if (typeof module !== 'undefined') module.exports = Backup;
