globalThis.Bestiary ??= {};

// The book itself, pure: a kind for every creature the party has met, and every change as an op applied to a copy.
// Nothing here touches Foundry, so every rule is tested outside it.
(() => {
  const B = globalThis.Bestiary;

  B.emptyBook = () => ({ v: 1, kinds: {}, same: {} });

  /** The kind a key lives under once folded into another (by the GM, or by name on its own): the key that keeps it. */
  B.resolveKey = (book, key) => { let k = key; for (let i = 0; i < 8 && book?.same?.[k]; i++) k = book.same[k]; return k; };
  const nameKey = (name) => String(name ?? "").trim().toLowerCase();
  /** A kind already in the book with this name, so "Winter Wolf" from two sheets stays one page. */
  B.kindNamed = (book, name) => { const n = nameKey(name); return n ? Object.values(book?.kinds ?? {}).find((k) => nameKey(k.name) === n) ?? null : null; };
  /** A kind the party calls by this name. */
  B.kindAliased = (book, name) => { const n = nameKey(name); return n ? Object.values(book?.kinds ?? {}).find((k) => nameKey(k.alias) === n) ?? null : null; };
  /** The key of a page made from a file alone, with no sheet behind it: folds into the sheet's page by name when the party meets one. */
  B.bookKey = (name) => `Book.${nameKey(name).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "x"}`;

  // ---- The entry standard (docs/entry-standard.md): reading a file, planning a paste, the formula for an AI ----
  const BAND_KEYS = { folk: ["folk", "common"], hunters: ["hunters", "learned"], few: ["few", "secret"] };
  const asLines = (v) => (Array.isArray(v) ? v : v == null ? [] : [v]).map((x) => String(x ?? "").trim()).filter(Boolean);
  /** One entry of the standard from a raw object; null when it has no name. */
  const entryOf = (name, raw) => {
    if (!name || !raw || typeof raw !== "object") return null;
    const lore = {};
    for (const b of B.BANDS) { const lines = BAND_KEYS[b].flatMap((k) => asLines(raw[k])); if (lines.length) lore[b] = [...new Set(lines)]; }
    return { name: String(name).trim(), aliases: asLines(raw.aliases), lore, tale: String(raw.rumour ?? raw.tale ?? "").trim(),
      group: String(raw.group ?? "").trim().toLowerCase() || null, size: String(raw.size ?? "").trim().toLowerCase() || null,
      picture: String(raw.picture ?? raw.img ?? "").trim() || null };
  };
  /**
   * Entries from pasted text: an object keyed by name, or { entries: object | [ { name, ... } ] }. Markdown fences and prose
   * around the object are stripped. Returns { entries, errors }, never throws.
   */
  B.parseEntries = (text) => {
    const errors = [];
    let s = String(text ?? "").trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s); if (fence) s = fence[1].trim();
    const a = s.indexOf("{"), z = s.lastIndexOf("}"); if (a > 0 || (z >= 0 && z < s.length - 1)) s = s.slice(a, z + 1);
    let raw; try { raw = JSON.parse(s); } catch (err) { return { entries: [], errors: [String(err?.message ?? err)] }; }
    let src = raw && typeof raw === "object" && !Array.isArray(raw) && raw.entries !== undefined ? raw.entries : raw;
    const out = [];
    if (Array.isArray(src)) { for (const r of src) { const e = entryOf(r?.name, r); if (e) out.push(e); else errors.push("an entry without a name"); } }
    else if (src && typeof src === "object") { for (const [name, r] of Object.entries(src)) { if (["$comment", "bestiary", "prompt", "output_shape", "rules", "example", "campaign", "write_these"].includes(name)) continue; const e = entryOf(name, r); if (e) out.push(e); else errors.push(`"${name}" is not an entry`); } }
    else errors.push("not an object of entries");
    return { entries: out, errors };
  };
  /** What a paste would do, written nowhere: each entry's landing (join a page, or make one by rumour) and its lines per band. */
  B.planImport = (book, entries = []) => {
    const rows = entries.map((e) => {
      const match = B.kindNamed(book, e.name) ?? B.kindAliased(book, e.name) ?? (e.aliases ?? []).map((a) => B.kindNamed(book, a) ?? B.kindAliased(book, a)).find(Boolean) ?? null;
      const counts = Object.fromEntries(B.BANDS.map((b) => [b, (e.lore?.[b] ?? []).filter((l) => !(match?.lore?.[b] ?? []).includes(l)).length]));
      return { name: e.name, how: match ? "join" : "make", page: match?.name ?? "", lines: counts,
        total: Object.values(counts).reduce((n, x) => n + x, 0), alias: !match?.alias && e.aliases?.[0] ? e.aliases[0] : "", tale: !!e.tale,
        picture: !!e.picture };
    });
    return { rows, total: rows.length, join: rows.filter((r) => r.how === "join").length, make: rows.filter((r) => r.how === "make").length, lines: rows.reduce((n, r) => n + r.total, 0) };
  };
  /**
   * The file for an AI: the formula with the campaign voice and the creatures to write (each with what its sheet says, so the
   * lines agree with the stat block). `voice`: { setting, use, never, secrets } or null.
   */
  B.formulaFile = (formula, { example = true, voice = null, campaign = "", creatures = [], words = null } = {}) => {
    const v = voice && (voice.setting || voice.use?.length || voice.never?.length || voice.secrets?.length) ? voice : null;
    const out = { $comment: formula?.$comment ?? "", prompt: formula?.prompt ?? "" };
    if (campaign || v) out.campaign = { ...(campaign ? { name: campaign } : {}),
      ...(v ? { setting: v.setting || "", words_to_use: [...(v.use ?? [])], words_never: [...(v.never ?? [])], keep_secret: [...(v.secrets ?? [])] } : {}) };
    if (words) out.bands_at_this_table = Object.fromEntries(B.BANDS.map((b) => [b, words[b]?.name ?? b]));
    out.output_shape = formula?.output_shape ?? {};
    out.rules = [...(formula?.rules ?? [])];
    if (example && formula?.example) out.example = formula.example;
    if (creatures.length) out.write_these = creatures.map((c) => ({ name: c.name, ...(c.kind ? { what: c.kind } : {}),
      ...(c.facts?.length ? { facts: c.facts } : {}), ...(c.alias ? { the_party_calls_it: c.alias } : {}) }));
    return out;
  };
  /** The same as text for a chat: the ask, then the file. */
  B.formulaText = (file) => `${file?.prompt ?? ""}\n\n${JSON.stringify(file ?? {}, null, 2)}`;

  /** The key a creature kind lives under: its base actor's id, so every token of that actor is one kind. */
  B.kindKeyOf = (actor) => {
    const base = actor?.isToken ? (actor.token?.baseActor ?? null) : null;
    const id = base?.id ?? actor?.id ?? null;
    return id ? `Actor.${id}` : null;
  };

  /** Which creature actors the book keeps: non-character actors that are not the party's friends. */
  B.isCreature = (actor, { tokenDoc = null, includeFriendly = false } = {}) => {
    if (!actor || actor.type === "character" || actor.type === "vehicle" || actor.type === "group") return false;
    // Something wearing another shape (Polymorph, a druid's wild shape): it is still what it was, and drops back to that at 0.
    if (B.inShape(actor)) return false;
    if (actor.hasPlayerOwner) return false;
    // 0.55.1: something another module put on the map that is not a creature (a wall section) says so with this flag.
    if (actor.flags?.["the-bestiary"]?.notCreature || tokenDoc?.flags?.["the-bestiary"]?.notCreature) return false;
    const disposition = tokenDoc?.disposition ?? actor.prototypeToken?.disposition;
    if (!includeFriendly && disposition === 1) return false;
    return true;
  };

  /** Whether an actor is in another shape: dnd5e's transformation, wild shape or Polymorph. */
  B.inShape = (actor) => !!(actor?.flags?.dnd5e?.isPolymorphed ?? actor?.getFlag?.("dnd5e", "isPolymorphed"));

  /** A bounty's suggested reward from a creature's challenge: ten gold a point, five at the least. */
  B.bountyReward = (cr) => { const c = Number(cr); return Number.isFinite(c) && c > 0 ? Math.max(5, Math.round(c * 10)) : 5; };
  /** A bounty's words on the page: "50 gp a fang, the Blue Water Inn". */
  B.bountyText = ({ gp = 0, part = "", payer = "" } = {}, t = (k) => k) => {
    const p = String(part ?? "").trim().toLowerCase();
    return t("BESTIARY.Wanted.Bounty", { gp: Number(gp) || 0, a: p ? (/^[aeiou]/.test(p) ? "an" : "a") : "a", part: p || t("BESTIARY.Wanted.Head"), by: payer || t("BESTIARY.Wanted.AnyPayer") });
  };
  /**
   * The gold coin over a creature's tokens (pick C): the best reward on it, or null. The GM sees every bounty; the table
   * sees one only on a page they can read, and never the GM's hidden one.
   */
  B.coinFor = (k, { isGM = false, bounties = [] } = {}) => {
    if (!k) return null;
    const open = isGM || (!k.hidden && (k.first || k.rumour || k.shapes?.length) && !(k.mystery && !k.alias));
    if (!open) return null;
    const rewards = [...(k.wanted && (isGM || !k.wanted.hidden) && Number(k.wanted.gp) > 0 ? [Number(k.wanted.gp)] : []),
      ...bounties.filter((b) => !k.wanted?.posterId || b.id !== k.wanted.posterId).map((b) => Number(b.gp)).filter((g) => g > 0)];
    if (!rewards.length) return k.wanted && (isGM || !k.wanted.hidden) ? { gp: 0, hidden: !!k.wanted.hidden } : null;
    return { gp: Math.max(...rewards), hidden: !!(isGM && k.wanted?.hidden && Number(k.wanted.gp) === Math.max(...rewards)) };
  };

  /** A trader's bounty in the page's words: "15 gp a head, Hallr's Forge", or with the part that proves it. */
  B.traderBountyText = (row, t = (k) => k) => {
    const part = row?.proof === "part" ? String(row.part ?? "").trim().toLowerCase() : "";
    return t("BESTIARY.Wanted.Bounty", { gp: Number(row?.perGp) || 0, a: part && /^[aeiou]/.test(part) ? "an" : "a",
      part: part || t("BESTIARY.Wanted.Head"), by: row?.shop?.name || t("BESTIARY.Wanted.AnyPayer") });
  };
  /** Where the party's kills stand on a trader's bounty: how many wait to be turned in, or that all were paid. */
  B.traderBountySince = (row, t = (k) => k) => {
    const slain = Number(row?.slain) || 0, waiting = Number(row?.waiting) || 0;
    if (row?.proof === "part" || !slain) return "";
    return waiting ? t(waiting === 1 ? "BESTIARY.Wanted.WaitingOne" : "BESTIARY.Wanted.Waiting", { count: waiting }) : t("BESTIARY.Wanted.AllPaid");
  };
  /** The bounty a Size Up stamps: the best price among the open ones, and who pays it. */
  B.bestBounty = (rows) => {
    const open = (rows ?? []).filter((r) => r && r.open !== false && Number(r.perGp) > 0);
    if (!open.length) return null;
    const best = open.reduce((a, b) => (Number(b.perGp) > Number(a.perGp) ? b : a));
    return { gp: Number(best.perGp), by: String(best.shop?.name ?? ""), count: open.length };
  };
  /** Whether a page's bounty is the GM's alone: a hidden page, a mystery (named or not), or a creature Lorekeeper still keeps one. */
  B.bountyHeldBack = (k, { mystery = false } = {}) => !!(mystery || k?.hidden || k?.mystery);
  /** The stamp a viewer sees on a Size Up card, or null: the GM always, a player never on a page held back. */
  B.stampFor = (k, wanted, { isGM = false } = {}) => (wanted && Number(wanted.gp) > 0 && (isGM || !B.bountyHeldBack(k)) ? { gp: Number(wanted.gp), by: String(wanted.by ?? "") } : null);
  /** Wound stages, lightest first, as Lorekeeper names them. */
  B.WOUNDS = Object.freeze(["hurt", "bloodied", "failing"]);
  /** How hurt a creature is by its hit points: null while it is whole or barely scratched, and at 0 (that is a kill). */
  B.woundOf = (hp, max) => { const v = Number(hp),
    m = Number(max); if (!(m > 0) || !(v > 0)) return null; const f = v / m; return f > 0.75 ? null : f > 0.5 ? "hurt" : f > 0.25 ? "bloodied" : "failing"; };
  /** A damage multiplier as the party saw it: 0 nothing, under 1 little, over 1 deep, else as usual. */
  B.struckHow = (mult) => { const m = Number(mult); return !Number.isFinite(m) ? "usual" : m <= 0 ? "nothing" : m < 1 ? "little" : m > 1 ? "deep" : "usual"; };
  /** Struck words in the order a hunter wants them: what does nothing, what does little, what bites deep, then the rest. */
  B.STRUCK_ORDER = Object.freeze(["nothing", "little", "deep", "usual"]);
  /** Whether a name is in another as a whole word, plurals and case aside: a bounty on wolves takes a Winter Wolf, not a Werewolf. */
  B.nameHas = (outer, inner) => {
    const norm = (x) => String(x ?? "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).map((w) => w.replace(/ves$/, "f").replace(/ies$/, "y").replace(/(?<=[a-z]{2}[^s])s$/, ""));
    const o = norm(outer), i = norm(inner); if (!i.length) return false;
    for (let x = 0; x + i.length <= o.length; x++) if (i.every((w, y) => o[x + y] === w)) return true;
    return false;
  };

  /**
   * One creature's page of the book to keep, in plain journal HTML: its picture, what is known of it by band, what hurt
   * it, its deeds and the party's notes. Pure: it reads the page as bookModel drew it for a player.
   */
  B.keepHtml = (e, { t = (k) => k } = {}) => {
    const x = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    const meta = [e.kindLine, e.first ? `${t("BESTIARY.Entry.FirstMet")} ${e.first}` : "", e.noMet ? "" : `${t("BESTIARY.Entry.Met")} ${e.met}`, e.seenBy].filter(Boolean);
    const deeds = [e.deeds?.slain ? e.deeds.line : "", e.escaped?.word ?? "", e.trophy ? [e.trophy.title, e.trophy.sub].filter(Boolean).join(", ") : ""].filter(Boolean);
    // Foundry heads each page with its name, so the page opens with the party's own name for it, if any.
    const cap = (v) => String(v ?? "").charAt(0).toUpperCase() + String(v ?? "").slice(1);
    const out = e.alias ? [`<p><em>“${x(e.alias)}”</em></p>`] : [];
    if (e.img) out.push(`<img src="${x(e.img)}" alt="" style="float:right;max-width:150px;margin:0 0 8px 14px;border-radius:6px">`);
    if (meta.length) out.push(`<p><em>${meta.map((v) => x(cap(v))).join(". ")}.</em></p>`);
    if (deeds.length) out.push(`<p>${deeds.map((v) => x(cap(v))).join(". ")}.</p>`);
    for (const w of e.wanted ?? []) out.push(`<p><strong>${x(t("BESTIARY.Wanted.Word"))}:</strong> ${x(w.text)}</p>`);
    for (const s of e.shapes ?? []) out.push(`<p><em>${x(s.line)}</em></p>`);
    for (const b of e.bands ?? []) {
      out.push(`<h3>${x(b.label)}</h3>`);
      if (!b.held) { out.push(`<p><em>${x(t("BESTIARY.Keep.NotYet"))}</em></p>`); continue; }
      if (b.lines?.length) out.push(`<ul>${b.lines.map((l) => `<li>${x(l)}</li>`).join("")}</ul>`);
      for (const l of b.lore ?? []) out.push(`<p><em>${x(l)}</em></p>`);
      if (b.signer) out.push(`<p style="text-align:right">${x(b.signer)}</p>`);
    }
    if (e.struck?.length) out.push(`<h3>${x(t("BESTIARY.Struck.Title"))}</h3><p>${e.struck.map((s) => `${x(s.label)}: ${x(s.word)}`).join(", ")}</p>`); for (const [head, line] of B.fightLines?.(e, t) ?? []) out.push(`<h3>${x(head)}</h3><p>${x(line)}</p>`);
    if (e.notes?.length) {
      out.push(`<h3>${x(t("BESTIARY.Notes.Title"))}</h3>`);
      for (const n of e.notes) out.push(`<blockquote><p>${x(n.text)}</p><p><em>${x(n.byName)}${n.when ? `, ${x(n.when)}` : ""}${n.stamp ? `. ${x(n.stamp)}` : ""}</em></p></blockquote>`);
    }
    return out.join("\n");
  };

  /** A type without the book's own note: "humanoid (any race)" is a humanoid (0.59.4). A page kept from before reads right too. Pure. */
  B.groupWord = (word) => B.typeSpelled(String(word ?? "").replace(/\s*\((?:any\b[^)]*\)|[^)]*$)/i, "").trim()) || "unknown";
  // 0.62.0: an imported sheet misspells its type now and then ("swarm of tiny contructs"). A long word a letter off one of
  // dnd5e's type words (two for the longest) is that type, as Lorekeeper reads it; short ones are left alone. Pure.
  const TYPE_WORDS = ["humanoid", "celestial", "aberration", "elemental", "construct", "monstrosity"];
  const editsApart = (a, b) => {
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  };
  B.typeSpelled = (type) => String(type ?? "").replace(/[A-Za-z]{7,}/g, (w) => {
    const lower = w.toLowerCase(), plural = /s$/.test(lower) ? "s" : "", stem = plural ? lower.slice(0, -1) : lower;
    if (TYPE_WORDS.includes(stem) || TYPE_WORDS.includes(lower)) return w;
    const hit = TYPE_WORDS.find((t) => !stem.startsWith(t) && editsApart(stem, t) <= (t.length >= 9 ? 2 : 1));
    if (!hit) return w;
    const out = hit + plural;
    return w[0] === w[0].toUpperCase() ? out[0].toUpperCase() + out.slice(1) : out;
  });
  /**
   * 0.62.0: a band's lines on the page. Lorekeeper's told lines lead; the page's own follow, but not a monster-book line
   * Lorekeeper tells a clue at a time (`book`, the lines it counts), and not one that repeats a told line or holds it whole
   * ("Beetles nest ... walks around." told, the full note it starts kept back). Pure.
   */
  B.pageLore = (told = [], own = [], book = []) => {
    const plain = (x) => String(x ?? "").replace(/[\u2018\u2019]/g, "'").replace(/\s+/g, " ").trim().toLowerCase();
    const said = told.map(plain).filter(Boolean), fromBook = new Set(book.map(plain));
    const kept = own.filter((l) => { const p = plain(l); return p && !fromBook.has(p) && !said.some((s) => p.includes(s) || s.includes(p)); });
    return [...told, ...kept];
  };
  /**
   * 0.62.0: what Lorekeeper has told the party that the book does not hold yet: a band held for the whole party on a
   * creature Lorekeeper knows (by a Size Up, research, a ruling, a Tell, a fact said aloud), on a page the book has, that
   * the page has not opened. One row a page, its deepest band. Pure.
   */
  B.lorekeeperGaps = (book, record) => {
    const out = new Map();
    const pageOf = (key) => {
      const k = book?.kinds?.[B.resolveKey(book, key)];
      return k ?? Object.values(book?.kinds ?? {}).find((x) => (x.keys ?? []).includes(key)) ?? null;
    };
    for (const [key, s] of Object.entries(record?.subjects ?? {})) {
      const k = pageOf(key); if (!k) continue;
      for (const [lk, band] of Object.entries(B.FROM_LOREKEEPER)) {
        const held = s?.bands?.[lk];
        if (!held || held.privateTo || k.bands?.[band]) continue;
        const was = out.get(k.key);
        if (!was || B.BANDS.indexOf(band) > B.BANDS.indexOf(was.band)) out.set(k.key, { key: k.key, band });
      }
    }
    return [...out.values()];
  };
  /** The book's group for a creature type: dnd5e's type word, "unknown" when the sheet has none. */
  B.groupOf = (actor) => {
    const type = actor?.system?.details?.type;
    const word = String(typeof type === "object" && type !== null ? type.value || type.custom : type ?? "").trim().toLowerCase();
    return B.groupWord(word);
  };

  /** What a creature's sheet says of it, kept on the kind so the book still reads once the token is gone. */
  B.sheetOf = (actor) => ({
    // A token's actor is named for the token ("Wolf 3"); the kind is named for the actor it came from.
    name: B.baseName(actor?.isToken ? (actor.token?.baseActor?.name ?? actor.name) : actor?.name),
    img: actor?.img ?? actor?.prototypeToken?.texture?.src ?? null,
    group: B.groupOf(actor),
    size: String(actor?.system?.traits?.size ?? "").trim() || null
  });

  /**
   * `from` is the key the op came in under. Only the page's own sheet may rename or repaint it: a second sheet folded
   * into a page (by name or by the GM) never flips its name or picture.
   */
  const ensure = (book, key, sheet = null, now, { rumour = false, unmet = false, from = null } = {}) => {
    if (!book.kinds[key]) {
      // A new sheet with a name the book already has folds into that page on its own.
      const twin = sheet?.name ? B.kindNamed(book, sheet.name) : null;
      if (twin && twin.key !== key) { book.same ??= {}; book.same[key] = twin.key; twin.keys ??= [twin.key]; if (!twin.keys.includes(key)) twin.keys.push(key); return B.fillBlanks(twin, sheet); }
      book.kinds[key] = { key, keys: [key], name: sheet?.name ?? "", img: sheet?.img ?? null, picture: null, group: sheet?.group ?? "unknown", size: sheet?.size ?? null, alias: "",
        first: null, meetings: [], bands: {}, slain: [], fell: [], notes: [], lore: {}, tale: "", mystery: false, hidden: false, rumour, added: now, ...(unmet ? { unmet: true } : {}) };
      return book.kinds[key];
    }
    const k = book.kinds[key];
    if (sheet && (from == null || from === k.key)) { if (sheet.name) k.name = sheet.name; if (sheet.img) k.img = sheet.img; if (sheet.group) k.group = sheet.group; if (sheet.size) k.size = sheet.size; }
    return B.fillBlanks(k, sheet);
  };

  // ---- What the party may know: ONE rule for every view, card, page and moment the table sees ----
  /** Heard, not seen: only a sound so far, so the party has no name or face for it yet. */
  B.heardOnly = (k) => !!k?.heard && !k.first && !k.shapes?.length;
  /** Met in person: seen in a fight or out of one, or worn as a shape. A rumour page or a sound is not. */
  B.metInPerson = (k) => !!(k?.first || k?.shapes?.length);
  /** Whether the party has this page at all: not hidden by the GM, and not one the book only knows from a kill nobody saw. */
  B.partySees = (k) => !!k && !k.hidden && !k.unmet;
  /** What the party calls a page, or null when they may not see it: a mystery or a sound goes by their own word for it. */
  B.publicName = (k, { t = (x) => x, unknown = "BESTIARY.Unknown" } = {}) => {
    if (!B.partySees(k)) return null;
    if (k.mystery || B.heardOnly(k)) return k.alias || t(B.heardOnly(k) ? "BESTIARY.Heard.Name" : unknown);
    return k.name;
  };
  /** The picture the party may see for a page: none for a mystery, a sound, or a page they do not have. */
  B.publicPicture = (k) => (!B.partySees(k) || k.mystery || B.heardOnly(k) ? null : B.pictureOf(k));
  /** A kill or a fall the party saw happen. One of a creature nobody saw (hidden, or never met) is the GM's alone. */
  B.publicRow = (row) => !!row && !row.unseen;
  /** A page's kills or falls as a viewer may count them. */
  B.deedsOf = (k, list = "slain", { isGM = false } = {}) => (k?.[list] ?? []).filter((r) => isGM || B.publicRow(r));
  /**
   * Why the party did not see a kill or a fall, decided in the write queue so a sighting just ahead of it counts: the op's own
   * word ("hidden": its token or tracker line was hidden), else, for a deed from the table (`unlessMet`), "unmet" when the
   * party has never had this creature in front of them. Null when they saw it.
   */
  const unseenOf = (book, key, op) => {
    if (op?.unseen) return String(op.unseen);
    if (!op?.unlessMet) return null;
    const k = book?.kinds?.[key];
    return B.metInPerson(k) && !k.unmet ? null : "unmet";
  };
  /** The party has now met it: the page is theirs, and kills that waited only on that are theirs too. Hidden ones stay hidden. */
  const nowMet = (k) => { delete k.unmet; for (const r of [...(k.slain ?? []), ...(k.fell ?? [])]) if (r.unseen === "unmet") delete r.unseen; };

  /**
   * One change to the book, applied to a copy. `op.kind` says which:
   * meet, learn, unread, kill, fall, note, judge, alias, mystery, hide, remove, add, merge.
   */
  B.applyOp = (book, op, now = new Date().toISOString()) => {
    const next = structuredClone(book ?? B.emptyBook());
    next.kinds ??= {}; next.same ??= {};
    const key = B.resolveKey(next, op?.key);
    const from = op?.key ?? null;
    switch (op?.kind) {
      case "add": { const k = ensure(next, key, op.sheet, now, { rumour: !!op.rumour, from }); delete k.unmet; break; }
      case "meet": {
        const pages = Object.keys(next.kinds).length;
        const k = ensure(next, key, op.sheet, now, { from });
        // A Size Up's sighting (0.55.0) keeps what it changed, so the GM can take the whole read back later.
        const undo = op.read ? { made: Object.keys(next.kinds).length > pages, unmet: !!k.unmet, rumour: !!k.rumour, mystery: !!k.mystery, mysteryAuto: !!k.mysteryAuto,
          lifted: [...(k.slain ?? []), ...(k.fell ?? [])].filter((r) => r.unseen === "unmet").map((r) => r.at) } : null;
        nowMet(k);
        // A player's target is a sighting: it opens the page once, and the first real meeting takes its place, so no one is counted twice.
        if (op.glimpse && k.first) break;
        if (!op.glimpse) k.meetings = k.meetings.filter((m) => !m.glimpse);
        k.rumour = false;
        const read = op.read ? { read: String(op.read) } : {};
        // Facing it is how anyone learns what anyone sees: the first meeting opens Folk when the table says so.
        if (op.teaches && !k.bands.folk) k.bands.folk = { at: now, by: null, byName: "", how: "meet", ...read };
        // Lorekeeper already keeps this one a mystery: so does the book, before anyone sees its name or face.
        if (op.mystery && !k.first) { k.mystery = true; k.mysteryAuto = true; }
        const same = k.meetings.find((m) => m.combat && m.combat === op.combat);
        if (same) same.count = Math.max(same.count, Number(op.count) || 1);
        else k.meetings.push({ at: now, scene: op.scene ?? "", combat: op.combat ?? null, count: Number(op.count) || 1, ...(op.glimpse ? { glimpse: true } : {}), ...(undo ? { ...read, undo } : {}) });
        k.first ??= { at: now, scene: op.scene ?? "", ...read };
        // Who laid eyes on it first: a player's own sighting says so.
        if (op.seenBy && !k.first.by) k.first.by = String(op.seenBy);
        break;
      }
      case "heard": {
        // Heard, not seen: a page with no name or face for the party until someone sees it.
        const k = ensure(next, key, op.sheet, now, { from });
        k.rumour = false; delete k.unmet;
        if (!k.first && !k.heard) k.heard = { at: now, scene: op.scene ?? "", byName: op.byName ?? "" };
        break;
      }
      case "struck": {
        // What a blow showed: the creature shrugged a type off, took nothing, took it hard, or took it as anything would.
        const k = next.kinds[key]; if (!k) break;
        k.struck ??= {};
        for (const h of op.hits ?? []) {
          const type = String(h?.type ?? "").trim(); if (!type) continue;
          const how = B.struckHow(h.mult);
          const was = k.struck[type];
          k.struck[type] = { how, at: was?.at ?? now, byName: was?.byName || op.byName || "" };
        }
        break;
      }
      case "wound": {
        // The worst the party has seen it: hurt, bloodied, failing. Only a worse wound writes over a lighter one.
        const k = next.kinds[key]; if (!k) break;
        const rank = B.WOUNDS.indexOf(op.stage); if (rank < 0) break;
        if (rank > B.WOUNDS.indexOf(k.wound?.stage)) k.wound = { stage: op.stage, at: now, scene: op.scene ?? "", round: Number(op.round) || 0 };
        break;
      }
      case "escape": {
        // Still standing when a fight it was in ended, or taken off the field alive.
        const k = next.kinds[key]; if (!k) break;
        k.escaped ??= [];
        const same = op.combat ? k.escaped.find((e) => e.combat === op.combat) : null;
        if (same) same.count = Math.max(same.count, Number(op.count) || 1);
        else k.escaped.push({ at: now, scene: op.scene ?? "", combat: op.combat ?? null, count: Number(op.count) || 1 });
        break;
      }
      case "wanted": {
        // The GM's own bounty notice on a page: its words and, if given, how many are wanted.
        const k = next.kinds[key]; if (!k) break;
        const text = String(op.text ?? "").trim();
        if (!text) { k.wanted = null; break; }
        // From the bounty form (0.38.0): its reward and proof, the Grand Bazaar poster it put up, and whether it is the GM's alone.
        const same = k.wanted?.text === text;
        k.wanted = { text, want: Math.max(0, Math.round(Number(op.want) || 0)), at: same ? k.wanted.at : now,
          ...(Number(op.gp) > 0 ? { gp: Math.round(Number(op.gp) * 100) / 100 } : {}), ...(op.part ? { part: String(op.part) } : {}),
          ...(op.payer ? { payer: String(op.payer) } : {}), ...(op.payerUuid ? { payerUuid: String(op.payerUuid) } : {}), ...(op.note ? { note: String(op.note) } : {}),
          ...(op.board ? { board: String(op.board) } : {}), ...(op.posterId ? { posterId: String(op.posterId) } : {}),
          ...(op.hidden ? { hidden: true } : {}), ...(op.cover ? { cover: String(op.cover) } : {}) };
        break;
      }
      case "shape": {
        // A character took this shape: whoever wears a creature knows it in full, and no one calls it a mystery.
        const k = ensure(next, key, op.sheet, now, { from });
        k.rumour = false; k.mystery = false; nowMet(k);
        for (const b of B.BANDS) if (!k.bands[b]) k.bands[b] = { at: now, by: op.by ?? null, byName: op.byName ?? "", how: "shape" };
        k.shapes ??= [];
        if (!k.shapes.some((x) => x.by === op.by && x.byName === op.byName)) k.shapes.push({ at: now, by: op.by ?? null, byName: op.byName ?? "" });
        break;
      }
      case "learn": {
        const k = next.kinds[key]; if (!k || !B.BANDS.includes(op.band)) break;
        // Every band up to the one earned: a Hunters read teaches Folk too.
        for (const b of B.BANDS.slice(0, B.BANDS.indexOf(op.band) + 1)) k.bands[b] ??= { at: now, by: op.by ?? null,
          byName: op.byName ?? "", how: op.how ?? "roll", ...(op.read ? { read: String(op.read) } : {}) };
        break;
      }
      case "unread": {
        // The GM takes back a Size Up made by mistake (0.55.0): the bands it opened, the sighting it made, and the page if
        // the read made it and nothing else is on it. A kill, a fight, a note or a GM's tell stays.
        const k = next.kinds[key]; if (!k) break;
        const parts = B.readParts(k, op.read);
        // Deepest first: a band of the read stays while a deeper one learned another way rests on it.
        let deeper = false;
        for (const b of [...B.BANDS].reverse()) {
          if (parts.bands.includes(b) && !deeper) delete k.bands[b];
          else if (k.bands[b]) deeper = true;
        }
        const m = parts.meeting >= 0 ? k.meetings[parts.meeting] : null;
        if (m) {
          k.meetings.splice(parts.meeting, 1);
          if (k.first && (k.first.read === op.read || (!k.first.read && k.first.at === m.at))) {
            const rest = [...k.meetings].sort((a, b) => String(a.at).localeCompare(String(b.at)))[0];
            k.first = rest ? { at: rest.at, scene: rest.scene ?? "" } : null;
          }
          const undo = m.undo ?? {};
          if (!B.metInPerson(k)) {
            if (undo.unmet) { k.unmet = true; for (const r of [...(k.slain ?? []), ...(k.fell ?? [])]) if ((undo.lifted ?? []).includes(r.at) && !r.unseen) r.unseen = "unmet"; }
            if (undo.rumour) k.rumour = true;
            if ("mystery" in undo) { k.mystery = !!undo.mystery; k.mysteryAuto = !!undo.mysteryAuto; }
          }
          if (parts.made && B.pageIsBare(k)) { delete next.kinds[key]; for (const kk of k.keys ?? []) delete next.same[kk]; }
        }
        break;
      }
      case "unlearn": {
        // The GM takes back bands told by mistake: only bands the GM told, never one a roll or a kill earned (D-BE1).
        const k = next.kinds[key]; if (!k) break;
        for (const b of op.bands ?? []) if (B.BANDS.includes(b) && k.bands[b]?.how === "gm") delete k.bands[b];
        break;
      }
      case "kill": {
        // A kill nobody saw ("hidden": a hidden token or combatant; "unmet": a kind the party never met) is kept for the
        // GM and teaches nothing; a page it makes stays out of the party's book until they meet the creature.
        const unseen = unseenOf(next, key, op);
        const k = ensure(next, key, op.sheet, now, { from, unmet: !!unseen });
        if (op.ref && k.slain.some((s) => s.ref === op.ref)) break;
        k.slain.push({ at: now, by: op.by ?? null, byName: op.byName ?? "", ref: op.ref ?? null, scene: op.scene ?? "", how: op.how ?? null,
          combat: op.combat ?? null, ...(op.big ? { big: true } : {}), ...(unseen ? { unseen } : {}) });
        if (unseen) break;
        if (op.teaches && !k.bands.folk) k.bands.folk = { at: now, by: op.by ?? null, byName: op.byName ?? "", how: "kill" };
        // Practice teaches, where the table wants it: enough of them slain opens a band, and every band below it.
        const seenKills = B.deedsOf(k, "slain").length;
        if (op.practice) for (const b of B.BANDS) if (seenKills >= (B.PRACTICE[b] ?? B.PRACTICE.hunters)) k.bands[b] ??= { at: now, by: op.by ?? null, byName: op.byName ?? "", how: "kill" };
        break;
      }
      case "fall": {
        const unseen = unseenOf(next, key, op);
        const k = ensure(next, key, op.sheet, now, { from, unmet: !!unseen });
        if (op.ref && k.fell.some((s) => s.ref === op.ref)) break;
        k.fell.push({ at: now, who: op.who ?? null, whoName: op.whoName ?? "", ref: op.ref ?? null, scene: op.scene ?? "",
          how: op.how ?? null, combat: op.combat ?? null, ...(unseen ? { unseen } : {}) });
        break;
      }
      case "note": {
        const k = next.kinds[key]; if (!k) break;
        const text = String(op.text ?? "").trim().slice(0, 500); if (!text) break;
        k.notes.push({ id: op.id ?? B.uid(), text, by: op.by ?? null, byName: op.byName ?? "", at: now, verdict: null });
        break;
      }
      case "judge": {
        const n = next.kinds[key]?.notes?.find((x) => x.id === op.id); if (!n) break;
        n.verdict = op.verdict === true ? true : op.verdict === false ? false : null;
        break;
      }
      // A player may withdraw or reword their own note until the GM has stamped it; the GM's op carries no `by` and does anything.
      case "unnote": { const k = next.kinds[key]; if (!k) break; const n = k.notes.find((x) => x.id === op.id); if (!n) break; if (op.by != null && (n.by !== op.by || n.verdict !== null)) break; k.notes = k.notes.filter((x) => x.id !== op.id); break; }
      case "amend": {
        const n = next.kinds[key]?.notes?.find((x) => x.id === op.id); if (!n) break;
        if (op.by != null && (n.by !== op.by || n.verdict !== null)) break;
        const text = String(op.text ?? "").trim().slice(0, 500); if (!text || text === n.text) break;
        n.text = text; n.edited = now;
        break;
      }
      case "alias": { const k = next.kinds[key]; if (k) k.alias = String(op.alias ?? "").trim().slice(0, 80); break; }
      case "picture": { const k = next.kinds[key]; if (!k) break; const img = String(op.img ?? "").trim(); if (img && !B.fairPicture(img)) break; k.picture = img || null; break; }
      case "gmnote": { const k = next.kinds[key]; if (k) k.gmNote = String(op.text ?? "").trim().slice(0, 2000); break; }
      case "import": {
        // Entries in the standard (docs/entry-standard.md): each joins the page of its name or alias, else makes one by rumour.
        for (const e of op.entries ?? []) {
          const match = B.kindNamed(next, e.name) ?? B.kindAliased(next, e.name) ?? (e.aliases ?? []).map((a) => B.kindNamed(next, a) ?? B.kindAliased(next, a)).find(Boolean) ?? null;
          const k = match ?? ensure(next, B.bookKey(e.name), { name: e.name, group: e.group ?? "unknown", size: e.size ?? null, img: null }, now, { rumour: true });
          if (!k.alias && e.aliases?.[0]) k.alias = String(e.aliases[0]).trim().slice(0, 80);
          if (e.tale) k.tale = String(e.tale).trim();
          if (e.picture) k.picture = String(e.picture).trim();
          k.lore ??= {};
          for (const b of B.BANDS) {
            const lines = (e.lore?.[b] ?? []).map((x) => String(x).trim()).filter(Boolean);
            if (!lines.length) continue;
            const have = op.replace ? [] : (k.lore[b] ?? []);
            k.lore[b] = [...have, ...lines.filter((l) => !have.includes(l))];
          }
          k.changed = now;
        }
        break;
      }
      // The GM's correction to the record: another name on a kill or a fall, or the entry struck out. Its blow and fight stay.
      case "deed": {
        const k = next.kinds[key], rows = op.list === "fell" ? k?.fell : k?.slain, row = rows?.[op.i]; if (!row) break;
        if (op.remove) { rows.splice(op.i, 1); break; }
        if (op.list === "fell") { row.who = op.id ?? null; row.whoName = op.name ?? ""; } else { row.by = op.id ?? null; row.byName = op.name ?? ""; }
        break;
      }
      // 0.62.0: pages' notes brought up to their monster book (B.bookLoreNow), all in one op; bands, tale and name stay as they were.
      case "relore": {
        for (const r of op.pages ?? []) { const k = next.kinds[B.resolveKey(next, r?.key)]; if (k && r.lore && typeof r.lore === "object") { k.lore = r.lore; k.changed = now; } }
        break;
      }
      case "fight": B.putFights(op.pages, (kk) => next.kinds[B.resolveKey(next, kk)], now); break; case "facts": B.putFacts(op.pages, (kk) => next.kinds[B.resolveKey(next, kk)]); break;
      case "mystery": { const k = next.kinds[key]; if (k) { k.mystery = !!op.on; k.mysteryAuto = !!op.on && !!op.auto; } break; }
      case "shadow": { const k = next.kinds[key]; if (k) k.shadow = String(op.img ?? "").trim() || null; break; }
      case "hide": { const k = next.kinds[key]; if (k) k.hidden = !!op.on; break; }
      case "remove": { const k = next.kinds[key]; delete next.kinds[key]; for (const kk of k?.keys ?? []) delete next.same[kk]; break; }
      case "merge": {
        // `op.into` takes everything `key` held; the earlier first meeting wins. The folded keys point at the keeper from now on.
        const intoKey = B.resolveKey(next, op.into);
        const from = next.kinds[key], into = next.kinds[intoKey]; if (!from || !into || key === intoKey) break;
        B.mergeInto(into, from);
        into.keys ??= [into.key]; for (const kk of [key, ...(from.keys ?? [])]) { if (!into.keys.includes(kk)) into.keys.push(kk); next.same[kk] = intoKey; }
        delete next.kinds[key];
        break;
      }
      default: break;
    }
    // News for the party: the page's change stamp, read against when each player last opened the book. Only a real
    // change moves it, and never a deed the party did not see.
    if (NEWS.has(op?.kind) && !((op.kind === "kill" || op.kind === "fall") && unseenOf(book ?? B.emptyBook(), B.resolveKey(book, op.key), op))) {
      const target = op.kind === "merge" ? B.resolveKey(next, op.into) : key, k = next.kinds[target];
      if (k && JSON.stringify(k) !== JSON.stringify(book?.kinds?.[target] ?? null)) k.changed = now;
    }
    return next;
  };

  /** Fold one page into another, every field of it: the earlier meeting wins, one fight is one meeting, nothing written is lost. */
  B.mergeInto = (into, from) => {
    const sameRef = (list, r) => r.ref && list.some((x) => x.ref === r.ref);
    into.meetings ??= []; into.slain ??= []; into.fell ??= []; into.notes ??= []; into.bands ??= {};
    for (const m of from.meetings ?? []) {
      const same = m.combat ? into.meetings.find((x) => x.combat === m.combat) : null;
      if (same) { same.count = Math.max(Number(same.count) || 1, Number(m.count) || 1); if (String(m.at) < String(same.at)) same.at = m.at; }
      else into.meetings.push({ ...m });
    }
    if (into.meetings.some((m) => !m.glimpse)) into.meetings = into.meetings.filter((m) => !m.glimpse);
    for (const r of from.slain ?? []) if (!sameRef(into.slain, r)) into.slain.push(r);
    for (const r of from.fell ?? []) if (!sameRef(into.fell, r)) into.fell.push(r);
    for (const n of from.notes ?? []) if (!into.notes.some((x) => x.id === n.id)) into.notes.push(n);
    for (const b of B.BANDS) if (!into.bands[b] && from.bands?.[b]) into.bands[b] = from.bands[b];
    if (from.first && (!into.first || from.first.at < into.first.at)) into.first = { ...from.first, by: from.first.by ?? into.first?.by };
    else if (into.first && !into.first.by && from.first?.by) into.first.by = from.first.by;
    into.lore ??= {};
    for (const b of B.BANDS) { const have = into.lore[b] ?? [], more = (from.lore?.[b] ?? []).filter((l) => !have.includes(l)); if (more.length) into.lore[b] = [...have, ...more]; }
    into.tale ||= from.tale ?? ""; if (!into.facts && from.facts) into.facts = from.facts;
    if (from.struck) { into.struck ??= {}; for (const [type, v] of Object.entries(from.struck)) into.struck[type] ??= v; } if (from.did || from.tried) B.mergeFights(into, from);
    if (from.escaped?.length) {
      into.escaped ??= [];
      for (const e of from.escaped) { const same = e.combat ? into.escaped.find((x) => x.combat === e.combat) : null; if (same) same.count = Math.max(Number(same.count) || 1, Number(e.count) || 1); else into.escaped.push({ ...e }); }
    }
    if (from.shapes?.length) { into.shapes ??= []; for (const s of from.shapes) if (!into.shapes.some((x) => x.by === s.by && x.byName === s.byName)) into.shapes.push(s); }
    if (from.wound && B.WOUNDS.indexOf(from.wound.stage) > B.WOUNDS.indexOf(into.wound?.stage)) into.wound = from.wound;
    into.wanted ??= from.wanted ?? null; if (!into.wanted) delete into.wanted;
    if (from.gmNote && from.gmNote !== into.gmNote) into.gmNote = [into.gmNote, from.gmNote].filter(Boolean).join("\n").slice(0, 2000);
    into.shadow ||= from.shadow ?? null; if (!into.shadow) delete into.shadow;
    if (!into.first && !into.heard && from.heard) into.heard = from.heard;
    into.alias ||= from.alias; into.picture ||= from.picture; into.rumour = into.rumour && from.rumour;
    if (into.unmet && !from.unmet) delete into.unmet;
    if (B.metInPerson(into)) { delete into.unmet; for (const r of [...into.slain, ...into.fell]) if (r.unseen === "unmet") delete r.unseen; }
    if (from.added && (!into.added || from.added < into.added)) into.added = from.added;
    return into;
  };
  const NEWS = new Set(["add", "shape", "heard", "struck", "escape", "wanted", "wound", "meet", "learn", "kill", "fall", "note", "amend", "judge", "unnote", "alias", "picture", "mystery", "merge"]);

  /** A page picture (0.57.1): a file path or a web address of at most 1,000 characters, never a data or script address. Pure. */
  B.fairPicture = (img) => { const s = String(img ?? "").trim(); return !!s && s.length <= 1000 && !/^\s*(data|javascript|blob|vbscript):/i.test(s); };
  /** The most notes one player keeps on one page (0.57.1). */
  B.PLAYER_NOTES = 30;

  /** What a player may ask the GM's client to do: a note, a verdict on nothing, and a name for a kind where allowed. */
  B.playerMayOp = (op, { playersName = true,
    playersDraw = true } = {}) => op?.kind === "note" || op?.kind === "shape" || op?.kind === "amend" || op?.kind === "unnote" || (op?.kind === "alias" && playersName) || (op?.kind === "picture" && playersDraw);

  /**
   * The bands a GM's tell of `band` adds: every band up to it not yet held (D-BE1). Pure.
   * @returns {string[]}
   */
  B.bandsTold = (k, band) => (B.BANDS.includes(band) ? B.BANDS.slice(0, B.BANDS.indexOf(band) + 1).filter((b) => !k?.bands?.[b]) : []);
  /**
   * Whether band `b` can be taken back: told by the GM this session, and every deeper band held was too, so taking it
   * back takes those with it and leaves no Few above an empty Folk (D-BE1). Pure.
   */
  B.canTakeBack = (k, b, told = () => false) => {
    if (!k?.bands?.[b] || k.bands[b].how !== "gm" || !told(k.key, b)) return false;
    return B.BANDS.slice(B.BANDS.indexOf(b) + 1).every((x) => !k.bands[x] || (k.bands[x].how === "gm" && told(k.key, x)));
  };
  /**
   * The Size Up a band came from (0.55.0): its stamp, or for a read from before 0.55.0 (signed by a roll, no stamp) its time
   * and reader, which every band of one read shares. Null for a band learned another way. Pure.
   */
  B.readOf = (band) => (band?.read ? String(band.read) : band?.how === "roll" ? `legacy:${band.at}|${band.by ?? band.byName ?? ""}` : null);
  /** How close an old read's sighting is to its bands: the writer saves the two one after the other. */
  B.READ_GAP = 2000;
  const msOf = (iso) => { const n = Date.parse(iso); return Number.isFinite(n) ? n : NaN; };
  /**
   * What one Size Up left on a page: its bands, the index of the sighting it made (-1 for none), and whether it made the page.
   * A read from before 0.55.0 is matched by its time: the sighting a moment before its bands, Folk by sight with it. Pure.
   * @returns {{bands: string[], meeting: number, made: boolean, by: string}}
   */
  B.readParts = (k, read) => {
    const out = { bands: [], meeting: -1, made: false, by: "" };
    if (!k || !read) return out;
    const id = String(read);
    for (const b of B.BANDS) if (k.bands?.[b] && B.readOf(k.bands[b]) === id) { out.bands.push(b); out.by ||= k.bands[b].byName ?? ""; }
    const meetings = k.meetings ?? [];
    if (!id.startsWith("legacy:")) {
      out.meeting = meetings.findIndex((m) => m.read === id);
      out.made = !!meetings[out.meeting]?.undo?.made;
      return out;
    }
    const at = msOf(k.bands?.[out.bands[0]]?.at);
    if (!out.bands.length || !Number.isFinite(at)) return out;
    // A player's own sighting (a target) signs the first meeting with their name; a read's never does, so it is never taken.
    out.meeting = meetings.findIndex((m) => m.glimpse && !m.read && at - msOf(m.at) >= 0 && at - msOf(m.at) <= B.READ_GAP && !(k.first?.at === m.at && k.first?.by));
    const m = meetings[out.meeting];
    if (m) {
      const folk = k.bands?.folk;
      if (folk?.how === "meet" && !folk.read && Math.abs(msOf(folk.at) - msOf(m.at)) <= 1000 && !out.bands.includes("folk")) out.bands.unshift("folk");
      out.made = Math.abs(msOf(k.added) - msOf(m.at)) <= 1000;
    }
    return out;
  };
  /** Whether a page holds nothing a read did not give it: no meeting, band, deed, note, mark or name of the party's. Pure. */
  B.pageIsBare = (k) => !!k && !k.first && !(k.meetings ?? []).length && !Object.keys(k.bands ?? {}).length && !(k.slain ?? []).length && !(k.fell ?? []).length
    && !(k.notes ?? []).length && !(k.escaped ?? []).length && !(k.shapes ?? []).length && !k.heard && !Object.keys(k.struck ?? {}).length && !Object.keys(k.did ?? {}).length && !Object.keys(k.tried ?? {}).length && !k.wound && !k.wanted
    && !k.alias && !k.picture && !k.gmNote;
  /** The bands taking back `b` removes: it and every deeper band held. Pure. */
  B.bandsTakenBack = (k, b) => B.BANDS.slice(B.BANDS.indexOf(b)).filter((x) => k?.bands?.[x]);
  /** E7: the knowledge skill for a creature type (the 5e habit), the DC when Lorekeeper sets none, and what a roll does. */
  const RECALL_SKILL = { aberration: "arc", construct: "arc", elemental: "arc", fey: "arc", beast: "nat", dragon: "nat", giant: "nat",
    monstrosity: "nat", ooze: "nat", plant: "nat", celestial: "rel", fiend: "rel", undead: "rel", humanoid: "his" };
  // The type's own word, wherever it stands: "humanoid (any race)", "Swarm of Tiny beasts" and "beast" all find theirs (0.43.0).
  B.recallSkill = (group) => {
    const words = String(group ?? "").toLowerCase().match(/[a-z]+/g) ?? [];
    for (const w of words) { const hit = RECALL_SKILL[w] ?? RECALL_SKILL[w.replace(/s$/, "")]; if (hit) return hit; }
    return "nat";
  };
  /** The type a recall rolls for: the creature's sheet (system.details.type.value) while its actor is here, else the page's group. */
  B.recallType = (k, actor = null) => {
    const type = actor?.system?.details?.type;
    const value = typeof type === "object" && type !== null ? type.value : type;
    return String(value ?? "").trim() || k?.group || "";
  };
  B.RECALL_DCS = Object.freeze({ folk: 10, hunters: 15, few: 20 });
  B.recallDc = (band, words = null) => Number(words?.[band]?.dc) || B.RECALL_DCS[band] || 15;
  /** "fail", "open" (a pass opens it) or "ask" (a pass waits for the GM). Pure. */
  B.recallVerdict = ({ total, dc, mode = "approve" } = {}) => (Number(total) < Number(dc) ? "fail" : mode === "auto" ? "open" : "ask");
  /** The index's chips, in order (E6). */
  B.INDEX_CHIPS = Object.freeze(["fight", "notes", "veiled", "fresh"]);
  /** Bands rare enough to ask before telling (D-BE1). */
  B.ASK_BEFORE = Object.freeze(["hunters", "few"]);

  /** The deepest band a kind holds, or null. */
  B.deepest = (k) => [...B.BANDS].reverse().find((b) => k?.bands?.[b]) ?? null;

  /** How many of a kind the party has faced: tokens across every meeting. */
  B.metCount = (k) => (k?.meetings ?? []).reduce((n, m) => n + (Number(m.count) || 1), 0);
  /** The latest meeting of a kind, or null. */
  B.lastMeeting = (k) => (k?.meetings ?? []).reduce((best, m) => (!best || String(m.at) > String(best.at) ? m : best), null);
  /**
   * The news other modules hear when the book records a meeting, a creature getting away, or one of the party falling to
   * it (the "bestiary.met" hook): which page, where (the scene's id and name), which sheet, and the page's tallies after the
   * write. GM eyes only: Angel's Emporium prices a shop's bounty from it. Null for any other op.
   */
  B.MET_NEWS = new Set(["meet", "escape", "fall"]);
  B.metNews = (op, before, after) => {
    if (!B.MET_NEWS.has(op?.kind)) return null;
    const key = B.resolveKey(after, op.key), k = after?.kinds?.[key]; if (!k) return null;
    const was = before?.kinds?.[B.resolveKey(before, op.key)];
    const fell = B.deedsOf(k, "fell", { isGM: true });
    return {
      kind: op.kind, key, name: k.name ?? "", publicName: B.publicName(k), img: B.publicPicture(k),
      sceneId: op.sceneId ?? null, sceneName: op.scene ?? "", actorUuid: op.actorUuid ?? null, actorId: op.actorId ?? null, combatId: op.combat ?? null,
      count: Number(op.count) || 1, first: op.kind === "meet" && !was?.first, glimpse: !!op.glimpse,
      met: B.metCount(k), slain: B.deedsOf(k, "slain", { isGM: true }).length,
      escaped: (k.escaped ?? []).reduce((n, e) => n + (Number(e.count) || 1), 0), escapedNow: op.kind === "escape" ? Number(op.count) || 1 : 0,
      fell: fell.length, fellNames: fell.map((f) => f.whoName).filter(Boolean),
      veiled: B.bountyHeldBack(k), hidden: !!k.hidden, mystery: !!k.mystery, unmet: !!k.unmet
    };
  };
  /** The book's pages as a file in the entry standard: what the GM or the party wrote, never the stat block's facts. */
  B.entriesFile = (book) => {
    const out = {};
    for (const k of Object.values(book?.kinds ?? {})) {
      const e = {};
      if (k.alias) e.aliases = [k.alias];
      for (const b of B.BANDS) if (k.lore?.[b]?.length) e[b] = [...k.lore[b]];
      if (k.tale) e.rumour = k.tale;
      if (k.group && k.group !== "unknown") e.group = k.group;
      if (k.size) e.size = k.size;
      if (k.picture) e.picture = k.picture;
      out[k.name] = e;
    }
    return out;
  };
  /** The whole book as a file, and the whole book read back from one: { book, error }. */
  B.bookFile = (book) => ({ bestiaryBook: 1, saved: new Date().toISOString(), book: structuredClone(book ?? B.emptyBook()) });
  B.parseBook = (text) => {
    try {
      const raw = JSON.parse(String(text ?? ""));
      const book = raw?.bestiaryBook && raw.book ? raw.book : raw;
      if (!book || typeof book !== "object" || !book.kinds || typeof book.kinds !== "object") return { book: null, error: "not a book" };
      return { book: { v: 1, kinds: book.kinds, same: book.same ?? {} }, error: null };
    } catch (err) { return { book: null, error: String(err?.message ?? err) }; }
  };
  /** How many times the party met a kind: fights, not heads. */
  B.fightCount = (k) => (k?.meetings ?? []).length;
  /** The picture a page shows: the party's own where one was set, else the sheet's. */
  B.pictureOf = (k) => k?.picture || k?.img || null;

  /**
   * What the table is told when an op changed the book: a band learned, a creature slain. Null when nothing is worth a
   * card (a hidden kind, a band already held, a note). A mystery kind is named by the party's word for it, or not at all.
   */
  B.cardFor = (op, before, after, { t = (k) => k, bandName = (b) => t(`BESTIARY.Band.${b}`) } = {}) => {
    const key = B.resolveKey(after, op?.key);
    const was = before?.kinds?.[B.resolveKey(before, op?.key)] ?? null, k = after?.kinds?.[key] ?? null;
    if (!k || !B.partySees(k)) return null;
    const name = B.publicName(k, { t, unknown: "BESTIARY.Card.Something" }), img = B.publicPicture(k);
    if (op.kind === "meet" && (!was || was.unmet)) {
      const folk = k.bands.folk?.how === "meet" ? t("BESTIARY.Card.MetFolk", { band: bandName("folk") }) : "";
      return { kind: "meet", key, title: name, img,
        lines: [op.scene ? t("BESTIARY.First.At", { scene: op.scene }) : t("BESTIARY.First.Bare"), folk].filter(Boolean),
        text: t("BESTIARY.Card.Met", { name }) + (folk ? ` ${folk}` : "") };
    }
    if (op.kind === "learn" && k.bands[op.band] && !was?.bands?.[op.band]) {
      const by = op.how === "gm" ? t("BESTIARY.Card.ByGM") : op.how === "kill" ? t("BESTIARY.Card.ByKill") : op.byName ? t("BESTIARY.Card.ByName", { name: op.byName }) : "";
      return { kind: "learn", key, title: name, band: op.band, bandWord: bandName(op.band), lines: [by].filter(Boolean),
        text: t("BESTIARY.Card.Learned", { name, band: bandName(op.band), by }).replace(/\s+\./g, ".").trim() };
    }
    if (op.kind === "kill" && k.slain.length > (was?.slain?.length ?? 0) && B.publicRow(k.slain.at(-1))) {
      const n = B.deedsOf(k, "slain").length;
      const count = n === 1 ? t("BESTIARY.Card.First") : t("BESTIARY.Card.Count", { count: n });
      return { kind: "kill", key, title: name,
        lines: [op.byName ? t("BESTIARY.Card.By", { by: op.byName }) : "", B.blowWords(op.how ? { ...op.how, round: 0 } : null, t), count].filter(Boolean),
        text: (op.byName ? t("BESTIARY.Card.SlainBy", { name, by: op.byName }) : t("BESTIARY.Card.Slain", { name })) + " " + count };
    }
    return null;
  };

  /** The kinds a viewer sees, in the book's order: by group, then name. A hidden kind is the GM's alone. */
  B.kindsFor = (book, { isGM = false } = {}) => Object.values(book?.kinds ?? {})
    .filter((k) => isGM || B.partySees(k))
    .sort((a, b) => { const ga = B.groupWord(a.group), gb = B.groupWord(b.group); return (ga === gb ? 0 : ga === "unknown" ? 1 : gb === "unknown" ? -1 : ga.localeCompare(gb)) || String(a.alias || a.name).localeCompare(String(b.alias || b.name)); });

  /** "Erling ×2, Astrid": who did a thing, most often first. */
  B.whoList = (rows = [], field = "byName", { unknown = "?" } = {}) => {
    const counts = new Map();
    for (const r of rows) { const n = String(r?.[field] || "").trim() || unknown; counts.set(n, (counts.get(n) ?? 0) + 1); }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([n, c]) => (c > 1 ? `${n} ×${c}` : n)).join(", ");
  };

  /** The party's tally: each character's slain and fallen counts, most kills first. */
  /** What the open page shows, to tell afterwards what just changed on it. */
  B.pageSnap = (book, key, { isGM = false } = {}) => {
    const k = key ? book?.kinds?.[B.resolveKey(book, key)] : null;
    return { key, slain: B.deedsOf(k, "slain", { isGM }).length, escaped: (k?.escaped ?? []).length,
      deeds: B.kindsFor(book, { isGM }).reduce((n, x) => n + B.deedsOf(x, "slain", { isGM }).length + B.deedsOf(x, "fell", { isGM }).length, 0),
      verdicts: Object.fromEntries((k?.notes ?? []).map((n) => [n.id, n.verdict ?? null])),
      bands: Object.fromEntries(Object.values(book?.kinds ?? {}).map((x) => [x.key, Object.keys(x.bands ?? {})])) };
  };
  /** What landed between two looks at the same page: a kill, stamps, bands on this page, and dots in the index for any kind. */
  B.pageNews = (a, b) => {
    const none = { kill: false, stamps: [], bands: [], dots: [], notes: [], full: false, deed: false, away: false };
    if (!a || !b || a.key !== b.key) return none;
    const dots = Object.entries(b.bands).flatMap(([key, held]) => held.filter((x) => a.bands[key] && !a.bands[key].includes(x)).map((band) => [key, band]));
    return { kill: b.slain > a.slain, stamps: Object.keys(b.verdicts).filter((id) => b.verdicts[id] !== null && id in a.verdicts && a.verdicts[id] !== b.verdicts[id]),
      bands: dots.filter(([key]) => key === b.key).map(([, band]) => band), dots, notes: Object.keys(b.verdicts).filter((id) => !(id in a.verdicts)),
      full: (b.bands[b.key]?.length ?? 0) >= B.BANDS.length && (a.bands[b.key]?.length ?? 0) < B.BANDS.length, deed: b.deeds > a.deeds, away: (b.escaped ?? 0) > (a.escaped ?? 0) };
  };

  /**
   * The page that rises when several creatures are met at once, in the shape of the page of the fight. A hidden kind is left
   * out and a mystery keeps its secret, so null unless at least two are left to show.
   */
  B.newPage = (book, moments = [], { t = (k) => k } = {}) => {
    const seen = new Set(), rows = [];
    for (const m of moments) {
      const k = book?.kinds?.[B.resolveKey(book, m.key)]; if (!B.partySees(k) || seen.has(k.key)) continue;
      seen.add(k.key);
      rows.push({ title: B.publicName(k, { t, unknown: "BESTIARY.First.New" }), img: B.publicPicture(k),
        blow: m.scene ? t("BESTIARY.First.At", { scene: m.scene }) : t("BESTIARY.First.Bare"), plain: true });
    }
    if (rows.length < 2) return null;
    const MAX = 14, more = Math.max(0, rows.length - MAX + 1);
    return { title: t("BESTIARY.Recap.NewTitle"), rows: more > 1 ? rows.slice(0, MAX - 1) : rows, more: more > 1 ? more : 0,
      sum: t("BESTIARY.Recap.NewSum", { n: rows.length }), wide: rows.length > 7 };
  };
  /** The world's campaign, for what can be set up on its own: the look to offer and the monster book to read. */
  B.campaignOf = (...names) => { const s = names.join(" "); return /strahd|barovia/i.test(s) ? "strahd" : /raiders|serpent sea/i.test(s) ? "raiders" : /vecna|eve of ruin/i.test(s) ? "vecna" : null; };
  /** How many of a kind slain open a band, where practice teaches. */
  B.PRACTICE = Object.freeze({ hunters: 3, few: 10 });
  // 0.34.0: Vecna: Eve of Ruin reads Vecna's own book (Lorekeeper 0.189.0); 0.37.0 gives it The Lich's Pages, the owner's pick B.
  B.CAMPAIGN = Object.freeze({ strahd: { look: "gothic-ledger", book: "vanrichten" }, raiders: { look: "norse-log", book: "skald" }, vecna: { look: "vecna-pages", book: "vecna" } });
  /** The look for each voice a campaign pack can speak in (Lorekeeper's pack `tone`); any other is the Wandering Scholar's. */
  B.TONE_LOOK = Object.freeze({ norse: "norse-log", gothic: "gothic-ledger" });
  B.SCHOLAR_LOOK = "scholar-notes";
  /** Lorekeeper's four theme ids (its api.theme(), 1.29.0) to the Bestiary's ready-made looks. */
  B.THEME_LOOK = Object.freeze({ norse: "norse-log", gothic: "gothic-ledger", lich: "vecna-pages", scholar: "scholar-notes" });
  /**
   * The ready-made look to offer a world (0.49.0, "Bestiary should match Lorekeeper's themes"): the campaign Lorekeeper is
   * running, its three books by name and any other pack by its tone, packs a GM installed from a file included; a world with
   * Lorekeeper on and no campaign pack gets the Wandering Scholar's book, as Lorekeeper's own teller is the Scholar there.
   * Without Lorekeeper, the campaign by the world's name, else nothing.
   */
  /** 0.51.1: the theme (norse, gothic, lich, scholar) whose book is this look id, else null. Pure. */
  B.themeOfLook = (id) => Object.keys(B.THEME_LOOK).find((k) => B.THEME_LOOK[k] === id) ?? null;
  B.campaignLook = ({ lorekeeper = null, names = [], theme = null } = {}) => {
    // Lorekeeper 1.29.0 names the table's theme itself (api.theme(): norse, gothic, lich, scholar), the GM's own pick first.
    if (B.THEME_LOOK[theme]) return B.THEME_LOOK[theme];
    let pack = null;
    try { pack = lorekeeper?.packById?.(lorekeeper?.campaignNow?.()) ?? null; } catch { pack = null; }
    if (pack?.id && B.CAMPAIGN[pack.id]) return B.CAMPAIGN[pack.id].look;
    if (pack) return B.TONE_LOOK[pack.tone] ?? B.SCHOLAR_LOOK;
    const byName = B.CAMPAIGN[B.campaignOf(...names)]?.look;
    return byName ?? (lorekeeper ? B.SCHOLAR_LOOK : null);
  };
  /**
   * Which monster book a new page takes its lore from (0.34.0): the one Lorekeeper itself reads for this world (its villain's
   * book where that teller is on, else the campaign's or the GM's pick), else the campaign's by the world's name.
   */
  B.loreBookId = ({ lorekeeper = null, campaign = null } = {}) => {
    let id = null;
    try { id = lorekeeper?.tellerBookNow?.() || lorekeeper?.voiceNow?.() || null; } catch { id = null; }
    if (id && /^[a-z]+$/.test(String(id))) return String(id);
    return B.CAMPAIGN[campaign]?.book ?? null;
  };
  /** One book's entries from Lorekeeper's own data and Example Campaigns', the campaign's own creatures over the standard ones. */
  B.mergeBookEntries = (...lists) => { const out = new Map(); for (const list of lists) for (const e of list ?? []) if (e?.name) out.set(String(e.name).toLowerCase(), e); return out; };
  /**
   * 0.62.0: the names a sheet may be filed under in a monster book, nearest first, as Lorekeeper looks (its 1.76.0): as
   * written, then without a form ("Brask Holloway, 1st Form"), a role after a dash ("Pell - Vampire Spawn") or a title after a
   * comma ("Oswin, First Prisoner").
   */
  const bookName = (s) => String(s ?? "").replace(/[’‘]/g, "'").replace(/[“”]/g, "\"").replace(/\s+/g, " ").trim().toLowerCase();
  B.bookNameTries = (name) => {
    const raw = String(name ?? "").replace(/\s*\(?\d+\)?\s*$/, "").trim();
    const forms = [raw, raw.replace(/,?\s*\b\d+(?:st|nd|rd|th)\s+form$/i, ""), raw.replace(/\s+[-–—]\s+.*$/, ""), raw.replace(/,\s+.*$/, "")];
    return [...new Set(forms.map((x) => bookName(x)).filter(Boolean))];
  };
  /** A book's entry for a page's name (0.62.0): by its name or one of the entry's other names, trying each of the name's forms. */
  B.bookEntryFor = (map, name) => {
    if (!map?.get) return null;
    const all = [...map.values()];
    // As Lorekeeper looks (its monsterEntry): each name tried in turn, the book read in order, a name or an alias alike, so
    // an alias two creatures share ("the little devil") finds the one Lorekeeper tells.
    for (const n of B.bookNameTries(name)) {
      const hit = all.find((e) => bookName(e?.name) === n || (e?.aliases ?? []).some((a) => bookName(a) === n));
      if (hit) return hit;
    }
    return null;
  };
  /**
   * A note's fingerprint (0.62.0): 12 hex characters, two FNV-1a passes over the note with its spaces and quotes made plain.
   * data/retired-book-lines.json lists the notes a monster book has dropped this way, so no campaign's words ship here.
   */
  B.lineMark = (line) => {
    const s = bookName(line);
    let a = 0x811c9dc5, b = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193) >>> 0; b = Math.imul(b ^ c, 0x01000193 + 2) >>> 0; }
    return (a.toString(16).padStart(8, "0") + b.toString(16).padStart(8, "0")).slice(0, 12);
  };
  /**
   * A met page's notes brought up to its book (0.62.0), or null when nothing changes. A page whose notes still hold one the
   * book has since dropped (a mark in `retired`), or a page with no notes at all, is given the book's notes band by band,
   * followed by every line of the page's own that no book ever held (the GM's). Pure.
   */
  B.bookLoreNow = (kind, entry, retired) => {
    const lore = kind?.lore ?? {}, fresh = entry?.lore ?? {};
    if (!B.BANDS.some((b) => fresh[b]?.length)) return null;
    const empty = !B.BANDS.some((b) => lore[b]?.length);
    const stale = B.BANDS.some((b) => (lore[b] ?? []).some((l) => retired?.has?.(B.lineMark(l))));
    if (!empty && !stale) return null;
    const out = {};
    for (const b of B.BANDS) {
      const book = (fresh[b] ?? []).map((x) => String(x).trim()).filter(Boolean);
      const own = (lore[b] ?? []).filter((l) => !retired?.has?.(B.lineMark(l)) && !book.includes(l));
      const lines = [...new Set([...book, ...own])];
      if (lines.length) out[b] = lines;
    }
    return JSON.stringify(out) === JSON.stringify(Object.fromEntries(B.BANDS.filter((b) => lore[b]?.length).map((b) => [b, lore[b]]))) ? null : out;
  };
  /** An entry from a monster book as it goes in on its own: the lore only, never the book's own names or pictures for the page. Null when it has none. */
  B.autoEntry = (entry, name) => { const lore = entry?.lore ?? {}; return B.BANDS.some((b) => lore[b]?.length) ? { name, aliases: [], lore, tale: "", picture: null } : null; };
  /**
   * What a session added to the book, safe for the whole table: a hidden kind is left out and a mystery goes by the party's name
   * for it. Each part is { id, rows }; null when nothing happened between `since` and `until`.
   */
  B.nightPage = (book, { since = "", until = "\uffff", t = (k) => k, bandName = (b) => b } = {}) => {
    const inside = (at) => !!at && at > since && at <= until, parts = { met: [], slain: [], fell: [], learned: [] };
    for (const k of Object.values(book?.kinds ?? {})) {
      const kind = B.publicName(k, { t }); if (kind === null) continue;
      if (inside(k.first?.at)) parts.met.push({ at: k.first.at, text: k.first.scene ? t("BESTIARY.Night.MetAt", { kind, scene: k.first.scene }) : kind });
      for (const s of B.deedsOf(k, "slain")) if (inside(s.at)) parts.slain.push({ at: s.at,
        text: s.byName ? t("BESTIARY.Tally.SlainBy", { kind, who: s.byName }) : kind,
        small: B.blowWords(s.how ? { ...s.how, round: 0 } : null, t) });
      for (const f of B.deedsOf(k, "fell")) if (inside(f.at)) parts.fell.push({ at: f.at,
        text: t("BESTIARY.Tally.FellTo", { who: f.whoName, kind }), small: B.blowWords(f.how ? { ...f.how, round: 0 } : null, t) });
      for (const b of B.BANDS) { const h = k.bands?.[b]; if (inside(h?.at)) parts.learned.push({ at: h.at, text: h.byName ? t("BESTIARY.Night.LearnedBy", { kind, band: bandName(b), who: h.byName }) : t("BESTIARY.Night.Learned", { kind, band: bandName(b) }) }); }
    }
    const out = Object.entries(parts).filter(([, rows]) => rows.length).map(([id, rows]) => ({ id, rows: rows.sort((a, b) => String(a.at).localeCompare(String(b.at))) }));
    return out.length ? out : null;
  };
  /** The night's page as a journal page's text. */
  B.nightHtml = (parts, { t = (k) => k } = {}) => {
    const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    return parts.map((p) => `<h2>${esc(t(`BESTIARY.Night.${p.id}`))}</h2><ul>${p.rows.map((r) => `<li>${esc(r.text)}${r.small ? ` <em>(${esc(r.small)})</em>` : ""}</li>`).join("")}</ul>`).join("");
  };
  /** Notes waiting for the GM's stamp. */
  B.notesWaiting = (book, { isGM = false } = {}) => (isGM ? B.kindsFor(book, { isGM }).reduce((n, k) => n + (k.notes ?? []).filter((x) => x.verdict === null).length, 0) : 0);

  /** The gap between letters when the pen writes a name: quick on a long name, so every name takes about two seconds. */
  B.penStep = (letters) => Math.min(.075, 1.25 / Math.max(1, letters));
  /** Whether the pen writes this page's name: the first time this viewer opens the page, or when the name itself changes under their eyes. */
  B.penWrites = ({ first = false, before = null, after = null } = {}) => !!after && (first || (before?.key === after.key && !!before.name && before.name !== after.name));

  /**
   * A page being drawn (0.46.0, the owner's pick "Pen sketch"). The times of its beats in seconds from the start: the pen
   * works across the portrait, the colours come up under the sketch, the name inks in letter by letter, the band's seal
   * presses down and its ring goes out. `seal` and its ease are the Inked spec's.
   */
  B.DRAW = Object.freeze({ pen: [.2, 1.9], colour: [1.8, 2.3], name: 2, letter: .04, ink: .25, stamp: 2.5, afterKind: .3, between: .2, seal: .45, ping: .5, strokes: 9 });
  /** The pen starts and ends slowly (cubic in and out), as in the pick; its inverse turns ink laid down into time passed. */
  B.easeInOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  B.easeInOutInv = (p) => (p < .5 ? Math.cbrt(p / 4) : 1 - Math.cbrt(2 * (1 - p)) / 2);
  /**
   * The pen's strokes across a portrait: slanted bands laid side by side from the left, each drawn along its length and the
   * next one back the other way, as a hand shades. All in hundredths of the picture's box, so any size and shape of portrait
   * takes them. Each stroke: where the nib starts and ends, when (seconds), and its outline as a clip-path at rest (`full`)
   * and before it is drawn (`start`, the same points gathered at the nib's first touch, so the two can be tweened).
   * Neighbours overlap, so together they uncover the whole picture.
   */
  B.sketchStrokes = ({ count = B.DRAW.strokes, from = B.DRAW.pen[0], to = B.DRAW.pen[1] } = {}) => {
    const n = Math.max(1, Math.round(count)), ux = .42 / Math.hypot(.42, .91), uy = -.91 / Math.hypot(.42, .91), nx = -uy, ny = ux;
    // Across the strokes the box runs from 0 to 100 * (nx + ny); along them from 100 * uy to 100 * ux.
    const span = 100 * (nx + ny), step = span / n, half = step / 2;
    const at = (c, s) => [c * nx + s * ux, c * ny + s * uy];
    // Where a line across the box at `c` enters and leaves it.
    const inside = (c) => {
      let lo = -Infinity, hi = Infinity;
      for (const [p, d] of [[c * nx, ux], [c * ny, uy]]) { const a = (0 - p) / d, b = (100 - p) / d; lo = Math.max(lo, Math.min(a, b)); hi = Math.min(hi, Math.max(a, b)); }
      return hi > lo ? [lo, hi] : null;
    };
    // An uneven edge, the same every time: a hand's stroke is never ruled.
    const rough = (i, k) => { const x = Math.sin((i + 1) * 12.9898 + (k + 1) * 78.233) * 43758.5453; return .12 + .3 * (x - Math.floor(x)); };
    const round = (v) => Math.round(v * 100) / 100, poly = (pts) => `polygon(${pts.map(([x, y]) => `${round(x)}% ${round(y)}%`).join(", ")})`;
    const strokes = [];
    for (let i = 0; i < n; i++) {
      // The band's reach along its length: where its edges and middle cross the box, and any corner of the box inside it.
      const c = (i + .5) * step, runs = [c - half, c, c + half].map(inside).filter(Boolean);
      for (const [x, y] of [[0, 0], [100, 0], [0, 100], [100, 100]]) { const s = x * ux + y * uy; if (Math.abs(x * nx + y * ny - c) <= half + 1e-9) runs.push([s, s]); }
      const lo = Math.min(...runs.map((r) => r[0])) - 3, hi = Math.max(...runs.map((r) => r[1])) + 3;
      const [s0, s1] = i % 2 ? [hi, lo] : [lo, hi], cuts = [0, 1 / 3, 2 / 3, 1];
      const edge = (side, grown) => cuts.map((f, k) => at(c + side * half * (1 + rough(i, side > 0 ? k : k + 4)), s0 + (grown ? f : 0) * (s1 - s0)));
      const shape = (grown) => poly([...edge(-1, grown), ...edge(1, grown).reverse()]);
      strokes.push({ from: at(c, s0).map(round), to: at(c, s1).map(round), length: Math.abs(s1 - s0), start: shape(false), full: shape(true) });
    }
    // Time by ink laid down: half the pick's slow start and finish, so the first short corner stroke does not dawdle.
    const total = strokes.reduce((sum, s) => sum + s.length, 0), when = (p) => from + (to - from) * (p + B.easeInOutInv(p)) / 2;
    let laid = 0;
    for (const s of strokes) { const a = laid / total; laid += s.length; s.at = [when(a), when(Math.min(1, laid / total))]; }
    return strokes;
  };
  /**
   * When each beat of the page-drawn moment plays, in seconds, for a name of `letters` letters and `seals` bands held, after
   * `wait` (the cover or a turning leaf). `end` is when everything has landed and the page is as it will stay.
   */
  B.drawTimes = ({ letters = 0, seals = 0, wait = 0 } = {}) => {
    const D = B.DRAW, n = Math.max(0, Math.round(letters)), m = Math.max(0, Math.round(seals));
    const name = wait + D.name, named = name + Math.max(0, n - 1) * D.letter + D.ink;
    // The kind line starts as the name's last letter lands, and the first seal presses only after it has begun: name,
    // kind line, seal, in that order (0.46.0 pressed the seal at a fixed time, before a long name's kind line).
    const kind = Math.max(name, named - D.ink);
    const first = Math.max(wait + D.stamp, kind + D.afterKind);
    const stamps = Array.from({ length: m }, (_, i) => first + i * D.between);
    const last = stamps.length ? stamps.at(-1) + D.seal + D.ping : 0;
    return { pen: [wait + D.pen[0], wait + D.pen[1]], colour: [wait + D.colour[0], wait + D.colour[1]], name, named, kind, stamps, end: Math.max(wait + D.colour[1], named + .6, last) };
  };
  /**
   * A page is read: its "new" mark goes. `first` is the first time this viewer reads it at all (the pen writes a name then);
   * `draws` is whether the page is drawn in for them now: once, the first time they read it while they may see the creature.
   * A page read only while it was a mystery or a sound (`veiled`) has not been seen yet, so it is still drawn in the first
   * time it is read after that lifts. Returns the viewer's reading as it now stands.
   */
  B.readPage = (seen, key, { veiled = false, now = new Date().toISOString() } = {}) => {
    const keys = { ...(seen?.keys ?? {}) }, kept = { ...(seen?.veiled ?? {}) };
    const first = !keys[key], wasVeiled = !!kept[key];
    keys[key] = now;
    if (veiled) { if (first || wasVeiled) kept[key] = true; } else delete kept[key];
    return { first, draws: !veiled && (first || wasVeiled), seen: { ...seen, keys, veiled: kept } };
  };
  /** The bands of a kind that lit since the tracker was last dressed: none the first time, so opening it never replays one. */
  B.litBands = (before, after) => (Array.isArray(before) ? (after ?? []).filter((b) => !before.includes(b)) : []);

  /**
   * What fell in one fight, in the order it fell, for the page that rises when the fight ends. The whole table sees it, so a
   * hidden kind is left out and a mystery kind goes by the party's name for it, with no picture.
   */
  B.fightRecap = (book, combatId, { rounds = 0, t = (k) => k } = {}) => {
    const rows = [];
    for (const k of Object.values(book?.kinds ?? {})) {
      const kind = B.publicName(k, { t }), img = B.publicPicture(k); if (kind === null) continue;
      const add = (e, fell) => { if (e.combat !== combatId || !B.publicRow(e)) return; const who = fell ? e.whoName : e.byName;
        rows.push({ at: e.at, scene: e.scene ?? "", fell, img, blow: B.blowWords(e.how ? { ...e.how, round: 0 } : null, t),
          title: fell ? t("BESTIARY.Tally.FellTo", { who, kind }) : (who ? t("BESTIARY.Tally.SlainBy", { kind, who }) : kind) }); };
      for (const s of k.slain ?? []) add(s, false);
      for (const f of k.fell ?? []) add(f, true);
    }
    if (!combatId || !rows.length) return null;
    rows.sort((a, b) => String(a.at).localeCompare(String(b.at)));
    const slain = rows.filter((r) => !r.fell).length, fell = rows.length - slain, place = rows.find((r) => r.scene)?.scene ?? "";
    const parts = [];
    if (slain) parts.push(t("BESTIARY.Recap.Slain", { n: slain }));
    if (fell) parts.push(t("BESTIARY.Recap.Fell", { n: fell }));
    const sum = [rounds > 0 ? t(rounds === 1 ? "BESTIARY.Recap.Round" : "BESTIARY.Recap.Rounds", { n: rounds }) : "", `${parts.join(", ")}.`].filter(Boolean).join(" ");
    // A big fight still fits: two columns, and past that the rest is in the Tally.
    const MAX = 14, more = Math.max(0, rows.length - MAX + 1);
    return { title: place ? t("BESTIARY.Recap.Title", { place }) : t("BESTIARY.Recap.TitleBare"),
      rows: more > 1 ? rows.slice(0, MAX - 1) : rows, more: more > 1 ? more : 0, sum, wide: rows.length > 7 };
  };

  /** Whether a change to the book is a moment for the whole table: a first meeting, or a mystery lifted. */
  B.opMoment = (op, before, after) => {
    const key = B.resolveKey(after, op?.key), was = before?.kinds?.[B.resolveKey(before, op?.key)], now = after?.kinds?.[key];
    if (!now) return null;
    if (op.kind === "meet" && !was?.first) return { type: "first", key, scene: op.scene ?? "" };
    if (op.kind === "mystery" && !op.on && was?.mystery) return { type: "reveal", key, was: was.alias ?? "" };
    if (op.kind === "kill" && op.practice) { const band = Object.keys(B.PRACTICE).filter((b) => now.bands?.[b] && !was?.bands?.[b]).at(-1); if (band) return { type: "practice", key, band, n: B.deedsOf(now, "slain").length }; }
    return null;
  };

  /**
   * Whether a picture's alpha (n by n) has a creature's outline: clear corners, and not a filled disc, which would make its
   * shadow a plain black circle.
   */
  B.alphaIsCutout = (alpha, n) => {
    const at = (x, y) => alpha[y * n + x], last = n - 1;
    if (![at(0, 0), at(last, 0), at(0, last), at(last, last)].every((v) => v < 24)) return false;
    let inside = 0, solid = 0;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      if (Math.hypot(x - last / 2, y - last / 2) > n * .44) continue;
      inside++; if (at(x, y) > 200) solid++;
    }
    return solid / inside < .88;
  };

  /** Whether going from one row or page to another turns the page back, by their order in `list`. */
  B.turnsBack = (list, from, to) => { const a = list.indexOf(from), b = list.indexOf(to); return a >= 0 && b >= 0 && b < a; };

  /** The box round what is left of a picture once its background has gone, so the figure can fill the card. */
  B.opaqueBox = (rgba, w, h) => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (rgba[(y * w + x) * 4 + 3] > 32) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return x1 < 0 ? { x: 0, y: 0, w, h } : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
  };
  /**
   * Lift a plain background off a picture: find the one colour most of its edge shares and flood it in from the edges, softly
   * at the rim, so a figure comes away whole, even one cut off by the bottom of the frame. Null when there is no such colour
   * (a painted scene, a framed token) or when nearly nothing or nearly everything would go. `rgba` is left as it was.
   */
  B.floodCut = (rgba, w, h) => {
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
    const solid = edge.filter((i) => rgba[i * 4 + 3] > 200);
    if (solid.length < edge.length * .9) return null;
    const buckets = new Map();
    for (const i of solid) { const p = i * 4, b = (rgba[p] >> 4) << 8 | (rgba[p + 1] >> 4) << 4 | rgba[p + 2] >> 4; buckets.set(b, [...(buckets.get(b) ?? []), i]); }
    const main = [...buckets.values()].sort((a, b) => b.length - a.length)[0];
    if (main.length < solid.length * .4) return null;
    const ground = [0, 1, 2].map((k) => main.reduce((sum, i) => sum + rgba[i * 4 + k], 0) / main.length);
    const far = (i) => Math.hypot(rgba[i * 4] - ground[0], rgba[i * 4 + 1] - ground[1], rgba[i * 4 + 2] - ground[2]);
    const SOFT = 26, HARD = 44;
    const plain = solid.filter((i) => far(i) < SOFT);
    if (plain.length < solid.length * .65) return null;
    const out = Uint8ClampedArray.from(rgba), seen = new Uint8Array(w * h), todo = [...plain];
    let gone = 0;
    while (todo.length) {
      const i = todo.pop(); if (seen[i]) continue; seen[i] = 1;
      const d = far(i); if (d >= HARD) continue;
      out[i * 4 + 3] = d < SOFT ? 0 : Math.round(rgba[i * 4 + 3] * (d - SOFT) / (HARD - SOFT));
      gone++;
      const x = i % w, y = (i - x) / w;
      if (x > 0) todo.push(i - 1); if (x < w - 1) todo.push(i + 1); if (y > 0) todo.push(i - w); if (y < h - 1) todo.push(i + w);
    }
    const share = gone / (w * h);
    if (share <= .08 || share >= .94) return null;
    // Art close in colour to its ground comes away in shreds. A whole figure has a short rim for its size; measured on 70 cuts, sound ones stay under 15, shredded ones start near 20.
    const held = (x, y) => x >= 0 && y >= 0 && x < w && y < h && out[(y * w + x) * 4 + 3] > 128;
    let area = 0, rim = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (held(x, y)) { area++; if (!held(x - 1, y) || !held(x + 1, y) || !held(x, y - 1) || !held(x, y + 1)) rim++; }
    return rim / Math.sqrt(area) < 16 ? out : null;
  };

  /** Kills as tally strokes, in fives. Past 25 the strokes stop helping, so a five and the number. Only digits go in the markup. */
  B.tallyMarks = (n, label = "") => {
    const count = Math.max(0, Math.floor(Number(n) || 0)); if (!count) return "";
    const stroke = (i) => { const x = 3 + i * 5.5, lean = (i * 37 % 7) / 7 - .5; return `<path pathLength="1" d="M${(x + lean).toFixed(1)} 2 L${(x - lean).toFixed(1)} 22"/>`; };
    const five = (c) => `<svg viewBox="0 0 30 24" aria-hidden="true">${Array.from({ length: Math.min(c, 4) }, (_,
      i) => stroke(i)).join("")}${c === 5 ? '<path pathLength="1" d="M0 19 L25 5"/>' : ""}</svg>`;
    const groups = count > 25 ? [5] : Array.from({ length: Math.ceil(count / 5) }, (_, i) => Math.min(5, count - i * 5));
    return `<span class="bk-marks" role="img" aria-label="${String(label).replace(/["<&]/g, "")}">${groups.map(five).join("")}${count > 25 ? `<span class="n">${count}</span>` : ""}</span>`;
  };

  /** Whether a page changed since this viewer last looked, for the dot on the book's button. */
  B.hasNews = (book, { seen = null,
    isGM = false } = {}) => B.notesWaiting(book, { isGM }) > 0 || !!seen?.at && B.kindsFor(book, { isGM }).some((k) => k.changed && k.changed > (seen.keys?.[k.key] ?? seen.at));

  /** One blow in words: "Battleaxe, 23 damage, critical, round 3". Older deeds have none of it, so this is "". */
  B.blowWords = (how, t = (k) => k) => {
    if (!how) return "";
    const item = how.via ? (how.item ? t("BESTIARY.Tally.Via", { item: how.item, via: how.via }) : how.via) : how.item;
    return [item, Number(how.dmg) > 0 ? t("BESTIARY.Tally.Damage", { dmg: how.dmg }) : "", how.crit ? t("BESTIARY.Tally.Crit") : "", Number(how.round) > 0 ? t("BESTIARY.Tally.Round", { round: how.round }) : ""].filter(Boolean).join(", ");
  };

  /**
   * The Tally as both pages show it: heroes and creatures ranked on the left, the log on the right, newest first and
   * grouped by when and where. `filter` is "hero:<id>" or "kind:<key>" and narrows the log. A hidden kind is the GM's alone,
   * and a mystery kind goes by the party's name for it.
   */
  B.tallyView = (book, { isGM = false, filter = null, t = (k) => k, dateOf = (iso) => String(iso ?? "").slice(0, 10), faceOf = () => null } = {}) => {
    const nameOf = (k) => (isGM ? k.name : B.publicName(k, { t }));
    const seenRow = (r) => isGM || B.publicRow(r);
    // The GM's own record says which deeds the party never saw.
    const blowOf = (r) => [B.blowWords(r.how, t), isGM && r.unseen ? t("BESTIARY.Tally.Unseen") : ""].filter(Boolean).join(", ");
    const heroId = (id, name) => id ?? `name:${name}`;
    const events = [];
    for (const k of B.kindsFor(book, { isGM })) {
      const kind = nameOf(k);
      (k.slain ?? []).forEach((s, i) => { if (seenRow(s)) events.push({ at: s.at, fell: false, i, key: k.key, kind, hero: heroId(s.by, s.byName), heroName: s.byName, scene: s.scene ?? "", blow: blowOf(s) }); });
      (k.fell ?? []).forEach((f, i) => { if (seenRow(f)) events.push({ at: f.at, fell: true, i, key: k.key, kind, hero: heroId(f.who, f.whoName), heroName: f.whoName, scene: f.scene ?? "", blow: blowOf(f) }); });
    }
    events.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const count = (rows, id, name) => { const r = rows.get(id) ?? { id, name, slain: 0, fell: 0 }; rows.set(id, r); return r; };
    const heroes = new Map(), kinds = new Map();
    for (const e of events) {
      if (e.heroName) { const h = count(heroes, e.hero, e.heroName); if (e.fell) h.fell++; else h.slain++; }
      const k = count(kinds, e.key, e.kind); if (e.fell) k.fell++; else k.slain++;
    }
    // Hunting marks: the first of a kind slain, ten (25, 50) of a kind, a kind known in full by a hero's read, a great one felled.
    const marks = new Map();
    const mark = (id, name, word) => { if (!name) return; count(heroes, id, name); const list = marks.get(id) ?? []; if (!list.includes(word)) list.push(word); marks.set(id, list); };
    for (const k of B.kindsFor(book, { isGM })) {
      const kind = nameOf(k), slain = B.deedsOf(k, "slain", { isGM }).sort((a, b) => String(a.at).localeCompare(String(b.at)));
      const first = slain.find((x) => x.byName);
      if (first) mark(heroId(first.by, first.byName), first.byName, t("BESTIARY.Marks.First", { kind }));
      const per = new Map();
      for (const x of slain) if (x.byName) { const id = heroId(x.by, x.byName); per.set(id, { name: x.byName, n: (per.get(id)?.n ?? 0) + 1 }); }
      for (const [id, { name, n }] of per) { const step = [50, 25, 10].find((m) => n >= m); if (step) mark(id, name, t("BESTIARY.Marks.Many", { kind, n: step })); }
      if (B.BANDS.every((b) => k.bands?.[b])) {
        const last = B.BANDS.map((b) => k.bands[b]).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0];
        if (last?.byName && !["kill", "meet", "gm"].includes(last.how)) mark(heroId(last.by, last.byName), last.byName, t("BESTIARY.Marks.Full", { kind }));
      }
      for (const x of slain) if (x.big && x.byName) mark(heroId(x.by, x.byName), x.byName, t("BESTIARY.Marks.Felled", { kind }));
    }
    const rank = (m, prefix) => [...m.values()].sort((a, b) => b.slain - a.slain || a.fell - b.fell || a.name.localeCompare(b.name)).map((r) => ({ ...r,
      filter: `${prefix}:${r.id}`, on: filter === `${prefix}:${r.id}`, img: faceOf(r.id) ?? null,
      initials: String(r.name).trim().slice(0, 2), marks: prefix === "hero" ? (marks.get(r.id) ?? []).join(", ") : "" }));
    const shown = events.filter((e) => !filter || filter === `hero:${e.hero}` || filter === `kind:${e.key}`);
    const groups = [];
    for (const e of shown) {
      const when = dateOf(e.at), label = [when, e.scene].filter(Boolean).join(", ");
      let g = groups.at(-1); if (!g || g.label !== label) { g = { label, rows: [] }; groups.push(g); }
      g.rows.push({ hero: e.hero, fell: e.fell,
        title: e.fell ? t("BESTIARY.Tally.FellTo", { who: e.heroName, kind: e.kind }) : (e.heroName ? t("BESTIARY.Tally.SlainBy", { kind: e.kind, who: e.heroName }) : e.kind),
        blow: e.blow, key: e.key, list: e.fell ? "fell" : "slain", i: e.i, canFix: isGM });
    }
    const on = [...heroes.keys()].map((id) => `hero:${id}`).concat([...kinds.keys()].map((id) => `kind:${id}`)).includes(filter) ? filter : null;
    const name = on ? (on.startsWith("hero:") ? heroes.get(on.slice(5))?.name : kinds.get(on.slice(5))?.name) : "";
    return { heroes: rank(heroes, "hero"), kinds: rank(kinds, "kind"), groups, name, filtered: !!on, hasAny: events.length > 0, hasMarks: marks.size > 0 };
  };
})();
