globalThis.Bestiary ??= {};

// The codex (the owner's pick B1, Plate and Page): the book as real pages. A contents page at the front, one spread for
// each creature (its plate on the left, everything the party knows on the right, carried over the leaf when it runs long),
// then Our notes and the Tally at the back; the GM's Import and Look after them. Pure: which section sits on which pages,
// the page numbers (folios), the turn to the previous and next page, and a creature's name in runes.
(() => {
  const B = globalThis.Bestiary;

  /** The sections at the front and back of the book, in order around the creatures. */
  B.FRONT = Object.freeze(["contents"]);
  B.BACK = Object.freeze(["notes", "tally"]);
  B.GM_BACK = Object.freeze(["import", "look"]);
  /** The first folio: page 1 is the title under the cover, so the contents open on 2 (a left page) and 3. */
  B.FIRST_FOLIO = 2;

  /**
   * The book's plan for one viewer. `creatures` are { key, name } in the contents' order; `pages` holds each section's page
   * count as measured on screen (a section not yet measured has two: one spread). Every section starts on a left page, so a
   * section with an odd count leaves its last right page blank. Folios count pages from FIRST_FOLIO.
   */
  B.bookPlan = ({ creatures = [], isGM = false, pages = {}, names = {} } = {}) => {
    const ids = [...B.FRONT.map((id) => ({ id, kind: id })), ...creatures.map((c) => ({ id: c.key, kind: "creature",
      name: c.name })), ...B.BACK.map((id) => ({ id, kind: id })), ...(isGM ? B.GM_BACK.map((id) => ({ id, kind: id })) : [])];
    let at = B.FIRST_FOLIO;
    const sections = ids.map((s) => {
      const n = Math.max(1, Math.floor(Number(pages[s.id]) || 2));
      const out = { ...s, name: s.name ?? names[s.id] ?? s.id, pages: n, start: at };
      at += Math.ceil(n / 2) * 2;
      return out;
    });
    return { sections, last: at - 1 };
  };

  /** A section of the plan by id, or null. */
  B.sectionOf = (plan, id) => plan?.sections?.find((s) => s.id === id) ?? null;
  /** How many turns a section takes: one a spread, or one a page when the window is narrow. */
  B.leavesOf = (section, { single = false } = {}) => (section ? (single ? section.pages : Math.ceil(section.pages / 2)) : 0);

  /**
   * What lies open: the folios on view, and where a turn back or on goes. `leaf` may be "last" (or past the end) for the
   * section's last leaf. prev and next are { id, leaf, name, over } where `over` says the turn stays in the same section
   * (the text carries over the leaf); null at either end of the book.
   */
  B.spreadAt = (plan, id, leaf = 0, { single = false } = {}) => {
    const i = plan?.sections?.findIndex((s) => s.id === id) ?? -1;
    if (i < 0) return null;
    const s = plan.sections[i], leaves = B.leavesOf(s, { single });
    const at = leaf === "last" ? leaves - 1 : Math.max(0, Math.min(leaves - 1, Math.floor(Number(leaf) || 0)));
    const first = single ? at : at * 2;
    const folios = single ? [s.start + first] : [s.start + first, s.start + first + 1];
    const before = plan.sections[i - 1] ?? null, after = plan.sections[i + 1] ?? null;
    const prev = at > 0 ? { id: s.id, leaf: at - 1, name: s.name, over: true } : before ? { id: before.id, leaf: B.leavesOf(before, { single }) - 1, name: before.name, over: false } : null;
    const next = at < leaves - 1 ? { id: s.id, leaf: at + 1, name: s.name, over: true } : after ? { id: after.id, leaf: 0, name: after.name, over: false } : null;
    // A right page past the section's last is blank: it carries no folio of its own.
    const blank = !single && first + 1 >= s.pages;
    return { id: s.id, kind: s.kind, leaf: at, leaves, folios, left: folios[0], right: single ? null : folios[1], blank, prev, next, pages: single ? [first] : [first, first + 1] };
  };

  /** One turn back (-1) or on (+1) from where the book lies open: { id, leaf } or null at the end. */
  B.turnFrom = (plan, id, leaf, dir, { single = false } = {}) => {
    const now = B.spreadAt(plan, id, leaf, { single }); if (!now) return null;
    const to = dir < 0 ? now.prev : now.next;
    return to ? { id: to.id, leaf: to.leaf } : null;
  };

  /** The folio a section opens on, for the contents' page numbers. */
  B.folioOf = (plan, id) => B.sectionOf(plan, id)?.start ?? null;

  /** Which way a jump from one section to another turns the pages: true when it goes back. */
  B.turnsBackTo = (plan, fromId, fromLeaf, toId, toLeaf = 0) => {
    const a = plan?.sections?.findIndex((s) => s.id === fromId) ?? -1, b = plan?.sections?.findIndex((s) => s.id === toId) ?? -1;
    if (a < 0 || b < 0) return false;
    return b < a || (a === b && Number(toLeaf) < Number(fromLeaf));
  };

  /**
   * Elder Futhark, one rune a letter, as the Hunters' Log writes a creature's name in the serpent band: "th" and "ng" take
   * their own runes, a space is the word dot, and anything that is not a letter stays as it is (digits, marks).
   */
  B.RUNES = Object.freeze({ a: "ᚨ", b: "ᛒ", c: "ᚲ", d: "ᛞ", e: "ᛖ", f: "ᚠ", g: "ᚷ", h: "ᚺ", i: "ᛁ", j: "ᛃ", k: "ᚲ", l: "ᛚ", m: "ᛗ", n: "ᚾ",
    o: "ᛟ", p: "ᛈ", q: "ᚲ", r: "ᚱ", s: "ᛋ", t: "ᛏ", u: "ᚢ", v: "ᚹ", w: "ᚹ", x: "ᚲᛋ", y: "ᛃ", z: "ᛉ", th: "ᚦ", ng: "ᛜ" });
  B.RUNE_DOT = "᛫";
  B.runes = (name) => {
    // Letters with marks lose them first (Ægir, Ívar), so every name reads.
    const s = String(name ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/æ/g, "ae").replace(/ø/g, "o").replace(/þ/g, "th").replace(/ð/g, "d");
    let out = "", prevDot = false;
    for (let i = 0; i < s.length; i++) {
      const two = s.slice(i, i + 2);
      if (two === "th" || two === "ng") { out += B.RUNES[two]; i++; prevDot = false; continue; }
      const c = s[i];
      if (B.RUNES[c]) { out += B.RUNES[c]; prevDot = false; }
      else if (/\s|[-_'’.,]/.test(c)) { if (out && !prevDot) { out += B.RUNE_DOT; prevDot = true; } }
      else { out += c; prevDot = false; }
    }
    return out.endsWith(B.RUNE_DOT) ? out.slice(0, -1) : out;
  };

  /** The serpent band round a portrait: the name in runes, again and again with a word mark between, to fill about `fill` runes. */
  B.serpentText = (name, fill = 34) => {
    const one = B.runes(name); if (!one) return "";
    const parts = [one]; let len = [...one].length;
    while (len + [...one].length + 3 <= fill) { parts.push(one); len += [...one].length + 3; }
    return parts.join(" ᛬ ");
  };
  /** The band of runes at a page's head and foot: the book's title, three times. */
  /**
   * Where the book opens on this screen (0.50.0, the owner's pick A): the 1000 x 700 book scaled, as a whole, to the free space
   * between Foundry's left tools and its sidebar and the screen's height, and centred there; the page inside is today's page,
   * only bigger. Scale from 0.8 to 2 in steps of 0.01; null when even 0.8 will not fit (Foundry's own placement then).
   * `left` and `right` are the free space's edges in screen pixels, `height` the screen's height.
   */
  B.BOOK_SIZE = Object.freeze({ width: 1000, height: 700 });
  B.fitPosition = ({ left = 0, right = 0, height = 0, margin = 24, min = 0.8, max = 2 } = {}) => {
    const { width: w, height: h } = B.BOOK_SIZE, room = right - left - margin * 2, tall = height - margin * 2;
    if (!(room > 0 && tall > 0)) return null;
    const fit = Math.floor(Math.min(room / w, tall / h) * 100) / 100;
    if (fit < min) return null;
    const scale = Math.min(max, fit);
    return { width: w, height: h, scale, left: Math.round(left + (right - left - w * scale) / 2), top: Math.round(Math.max(margin, (height - h * scale) / 2)) };
  };
  /** A page number in Roman capitals (the Scholar's plates, 0.49.0); "" for anything that is not a whole number from 1 to 3999. */
  B.romanOf = (n) => {
    let v = Math.floor(Number(n)); if (!(v >= 1 && v < 4000)) return "";
    let out = ""; for (const [d, s] of [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]) while (v >= d) { out += s; v -= d; }
    return out;
  };
  B.runeBand = (title) => { const one = B.runes(title || "Bestiary"); return one ? [one, one, one].join(` ${B.RUNE_DOT} `) : ""; };

  /**
   * Kills as notches cut in a tally stick (the Hunters' Log): a notch each, every fifth cut across the four before it.
   * Past 25 the notches stop helping, so five and the number. Paths carry pathLength 1 so the newest can be cut with the pen.
   */
  B.tallyStick = (n, label = "") => {
    const count = Math.max(0, Math.floor(Number(n) || 0)); if (!count) return "";
    const shown = count > 25 ? 5 : count, cuts = [];
    let x = 14;
    for (let i = 0; i < shown; i++) {
      if (i % 5 === 4) { cuts.push(`<path pathLength="1" class="bk-cut" d="M${(x - 26).toFixed(1)} 15 L${(x - 2).toFixed(1)} 5"/>`); x += 8; continue; }
      cuts.push(`<path pathLength="1" d="M${x.toFixed(1)} 4 L${(x - 1.6).toFixed(1)} 16"/>`); x += 6;
    }
    const w = Math.max(60, x + 10);
    return `<span class="bk-stick" role="img" aria-label="${String(label).replace(/["<&]/g, "")}"><svg viewBox="0 0 ${w} 20" width="${w}" height="20" aria-hidden="true"><rect class="bk-stick-wood" x=".5" y=".5" width="${w - 1}" height="19" rx="9.5"/>${cuts.join("")}</svg>${count > 25 ? `<span class="n">${count}</span>` : ""}</span>`;
  };

  /** "at Vallaki, the 5th session": where and when, either may be missing. */
  B.whereWords = (scene, when, t = (k) => k) => [scene ? t("BESTIARY.Opening.At", { scene }) : "", when || ""].filter(Boolean).join(", ");

  /**
   * Lay a section's text out on real pages (in the window, so not pure). The template prints every block of the section's text
   * (a heading, a line, a note: each marked data-b) into a hidden `.bk-p-flow` as wide as a page; this cuts them into pages by
   * height, a heading never left alone at a page's foot, and puts the pages for `leaf` into the two `.bk-p-text` boxes (one
   * when `single`). A section with a fixed left page (a creature's plate) counts it as its first page. Blocks on other leaves
   * wait in the flow. Returns { pages, leaves, leaf }, or null when there is nothing to lay out or no room to measure.
   * With `place: false` it only counts.
   */
  B.paginate = (root, { leaf = 0, single = false, place = true } = {}) => {
    const flow = root?.querySelector?.(".bk-p-flow"); if (!flow) return null;
    const boxes = [...root.querySelectorAll(".bk-page .bk-p-text")].slice(0, single ? 1 : 2);
    const fixed = root.querySelector(".bk-left .bk-p-fixed[data-page]");
    // The book's order is the template's: numbered the first time the blocks are seen (all in the flow then), kept after.
    let n = 0; for (const el of flow.querySelectorAll(":scope > [data-b]:not([data-i])")) el.dataset.i = String(n++);
    const blocks = [...root.querySelectorAll("[data-b]")].sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i));
    // Every block back in the flow, in the book's order, to be measured where they all have the same width.
    for (const el of blocks) flow.append(el);
    const H = Math.max(0, ...boxes.map((b) => b.clientHeight));
    if (!boxes.length || H < 60) return null;
    // A window scaled as a whole (0.50.0, fit to the screen) reports its blocks' places scaled, but the page's height unscaled:
    // measure the blocks back in the page's own pixels.
    const tallest = boxes.reduce((a, b) => (b.clientHeight > a.clientHeight ? b : a));
    const zoom = (tallest.getBoundingClientRect().height / tallest.clientHeight) || 1;
    const top0 = flow.getBoundingClientRect().top, cut = [];
    let page = [], start = null;
    for (const el of blocks) {
      if (el.hidden) { page.push(el); continue; }
      const r = el.getBoundingClientRect(), top = (r.top - top0) / zoom, bottom = (r.bottom - top0) / zoom;
      if (start === null) start = top;
      if (bottom - start > H - 2 && page.some((x) => !x.hidden)) {
        // A heading (data-keep) never ends a page: it goes over with what it heads.
        const carry = [];
        while (page.length > 1 && page.at(-1).dataset.keep) carry.unshift(page.pop());
        cut.push(page); page = [...carry, el];
        start = ((carry[0] ?? el).getBoundingClientRect().top - top0) / zoom;
        continue;
      }
      page.push(el);
    }
    if (page.length || !cut.length) cut.push(page);
    const total = (fixed ? 1 : 0) + cut.length, per = single ? 1 : 2;
    const leaves = Math.max(1, Math.ceil(total / per));
    const at = leaf === "last" ? leaves - 1 : Math.max(0, Math.min(leaves - 1, Math.floor(Number(leaf) || 0)));
    if (place) {
      for (const box of root.querySelectorAll(".bk-page .bk-p-text")) box.replaceChildren();
      const first = at * per;
      if (fixed) fixed.hidden = first !== 0;
      boxes.forEach((box, bi) => {
        const n = first + bi - (fixed ? 1 : 0);
        // The plate stands where the left page's text would; the text box stays laid out (for measuring) but empty.
        box.classList.toggle("bk-p-off", !!fixed && first + bi === 0);
        if (fixed && first + bi === 0) return;
        for (const el of cut[n] ?? []) box.append(el);
      });
    }
    return { pages: total, leaves, leaf: at };
  };

  /** Counted in words up to twelve, as a book prints them; past that, the number. */
  B.countWord = (n, t = (k) => k) => { const v = Math.floor(Number(n) || 0); return v >= 1 && v <= 12 ? t(`BESTIARY.Num.${v}`) : String(v); };
  /** "once", "twice", "three times", "14 times". */
  B.timesWord = (n, t = (k) => k) => { const v = Math.floor(Number(n) || 0); return v === 1 ? t("BESTIARY.Num.Once") : v === 2 ? t("BESTIARY.Num.Twice") : t("BESTIARY.Num.Times", { n: B.countWord(v, t) }); };
  /** "by Mara five, Ismark two, Erling one": who did a thing and how often, most often first. */
  B.whoWords = (rows = [], field = "byName", { unknown = "?", t = (k) => k } = {}) => {
    const counts = new Map();
    for (const r of rows) { const n = String(r?.[field] || "").trim() || unknown; counts.set(n, (counts.get(n) ?? 0) + 1); }
    const list = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    // One name alone needs no count: "by Erling".
    return list.length === 1 ? list[0][0] : list.map(([n, c]) => `${n} ${B.countWord(c, t)}`).join(", ");
  };
  /**
   * 0.63.0: how the kept journal's pages move to the pages the party may read now. have: [{ id, key, name, html, sort }]
   * (pages with no key, from before 0.63.0, are dropped and written again); want: [{ key, name, html }] in the book's order.
   * Returns { add, change: [{ id, ... }], drop: [ids] }, untouched pages left out. Pure.
   */
  B.keepPlan = (have = [], want = []) => {
    const byKey = new Map(have.filter((p) => p.key).map((p) => [p.key, p]));
    const add = [], change = [], keep = new Set();
    want.forEach((w, i) => {
      const sort = (i + 1) * 100, old = byKey.get(w.key);
      if (!old || keep.has(old.id)) { add.push({ ...w, sort }); return; }
      keep.add(old.id);
      if (old.name !== w.name || old.html !== w.html || old.sort !== sort) change.push({ ...w, id: old.id, sort });
    });
    return { add, change, drop: have.filter((p) => !keep.has(p.id)).map((p) => p.id) };
  };

})();
