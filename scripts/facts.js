globalThis.Bestiary ??= {};

// What each band tells of a creature, read from its stat block in plain words, never numbers unless the GM allows them.
// The same reading as Lorekeeper's Size Up, so a party that learns a band in either place reads the same facts here.
(() => {
  const B = globalThis.Bestiary;
  const itemsOf = (actor) => (actor?.items?.contents ?? actor?.items ?? []);
  const NOT_GIFTS = /^(multiattack|spellcasting|innate spellcasting|legendary actions?|lair actions?|reactions?)$/i;
  const UNIVERSAL = new Set(["readyAction", "readySpell", "underwater", "fall", "search", "checkCover", "disengage", "grapple", "stabilize", "hide", "help", "dash", "dodge", "shove", "squeeze", "influence", "study", "utilize", "magic"]);
  // CPR 2 (Foundry 14) adds the same actions from its Miscellaneous pack, through CAT, named by the item's own kebab-case identifier.
  const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const UNIVERSAL_CAT = new Set([...[...UNIVERSAL].map(kebab), "generic-actions", "jump", "knock-out", "hold-breath", "healing-surge", "ready"]);
  const fromCprTwo = (item) => !!item?.flags?.cat || /^Compendium\.chris-premades\.(CPRMisc|cpr-)/.test(String(item?._stats?.compendiumSource ?? ""));
  const isUniversal = (item) => UNIVERSAL.has(item?.flags?.["chris-premades"]?.info?.identifier)
    || (fromCprTwo(item) && UNIVERSAL_CAT.has(String(item?.system?.identifier ?? "")));
  const listOf = (trait) => {
    const v = trait?.value;
    const base = v instanceof Set ? [...v] : Array.isArray(v) ? v : [];
    const raw = String(trait?.custom ?? "").split(";").map((x) => x.trim()).filter(Boolean);
    // An imported sheet ticks the first words of the rule as types and types the rest ("And Slashing From Nonmagical Attacks").
    const ran = raw.some((x) => /^and\s+slashing\b.*non-?\s?magical/i.test(x));
    return { base: ran ? base.filter((k) => !/^(?:bludgeoning|piercing|slashing)$/.test(k)) : base, custom: raw.map(B.sheetHarm).filter(Boolean) };
  };
  // ---- 0.59.4 (the owner: "clean it up"): a sheet's game text said in plain words, the same rules as Lorekeeper's Size Up (1.73.2) ----
  // One line of a roll table filed as its own item: "Eye Rays: 1: Devour Magic Ray", "1-2: Blazing Red".
  const OPTION = /^(?:(.+?):\s*)?\d+(?:\s*[\u2013\u2014-]\s*\d+)?:\s*(.+)$/;
  /** "Acid Spit (Recharge 4-6)" is Acid Spit, "Longsword +1" a Longsword. A name that is nothing else is left as it was. Pure. */
  B.sheetName = (name) => {
    const raw = String(name ?? "").trim();
    const x = raw.replace(/\s*[([][^)\]]*[)\]]/g, "").replace(/^variant:\s*/i, "").replace(/,?\s*\+\d+\b/g, "").replace(/\s*-\s*(?:\d+|two|one)[- ]?h(?:and(?:s|ed)?)?$/i, "").replace(/\s+\d+\/d(?:ay)?$/i, "").replace(OPTION, "$2").replace(/\s+thrown$/i, "").replace(/[\s.,;:]+$/, "")
      .replace(/(\S\s+)(And|Or|Of|The|With|From|In|To)(?=\s)/g, (m, before, w) => before + w.toLowerCase()).trim();
    return x || raw;
  };
  /** Each name once; "Hurl Skegg\u00f8x" or "Spear Throw" is not told beside the Skegg\u00f8x or the Spear itself. Pure. */
  B.sheetNames = (names = []) => {
    const heads = new Set(names.map((n) => B.sheetName(n).toLowerCase()));
    names = names.filter((n) => { const m = /^(.+?):\s/.exec(String(n ?? "").trim()); return !m?.[1] || !heads.has(m[1].toLowerCase()); });
    const all = [...new Map(names.map(B.sheetName).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()], have = new Set(all.map((x) => x.toLowerCase()));
    return all.filter((x) => { const m = /^(?:hurl(?:ed)?|throw|thrown)\s+(.+)$|^(.+?)\s+(?:throw|toss)$/i.exec(x); return !m || !have.has((m[1] ?? m[2]).toLowerCase()); });
  };
  /** "Bludgeoning, Piercing, And Slashing From Nonmagical Attacks" is nonmagical blows. Pure. */
  B.sheetHarm = (text) => String(text ?? "").replace(/\s+senses\b.*$/i, "").replace(/\s*\([^)]*\)/g, "")
    .replace(/(?:non-?\s?magical\s+)?(?:bludgeoning,?\s*(?:and\s+)?)?(?:piercing,?\s*)?(?:and\s+)?slashing(?:\s+(?:damage\s+)?from\s+non-?\s?magical\s+(?:attacks|weapons)(.*))?$/i, (m, but) => {
      if (!/non-?\s?magical/i.test(m)) return m.replace(/^and\s+/i, "");
      const metal = /silver/i.test(but ?? "") ? "silver" : /adamantine/i.test(but ?? "") ? "adamantine" : "";
      return metal ? `blows neither magical nor ${metal}` : "nonmagical blows";
    }).trim();
  /** A trait that works against its bearer (Sunlight Sensitivity): its flaw, never a gift. Pure. */
  B.isFlaw = (name) => /\b(?:sensitivity|hypersensitivity|susceptibility|(?<!\bon )weakness(?:es)?|aversion|forbiddance|vulnerability)\b|\bfear of\b/i.test(String(name ?? ""));
  // No gifts: a legendary action filed as a feature, an order a companion is given, Lorekeeper's own Size Up, a sheet's headings.
  const NOT_TRAITS = /\(costs? \d+ actions?\)|\(companion action\)|^size up\b|^(?:regional effects|lair actions|description|trigger)$/i;
  const named = (keys, labels) => keys.map((k) => labels?.[k] ?? k);
  const saveOf = (ability) => { const s = ability?.save; const n = Number(typeof s === "object" && s !== null ? s.value : s); return Number.isFinite(n) ? n : null; };

  /**
   * The lines of every band for a creature, from its sheet: `{ folk: [], hunters: [], few: [] }`.
   * `labels` are the system's words for damage types, conditions, abilities, sizes and creature types; `numbers` adds
   * the armour class and the hit points as numbers at Hunters.
   */
  /** "on the wing and on foot", "through water, up walls and on foot" (0.57.2: the ways read as one phrase). Pure. */
  B.wayList = (ways, t = (k) => k) => (ways.length < 2 ? ways.join("") : `${ways.slice(0, -1).join(", ")} ${t("BESTIARY.Way.And")} ${ways.at(-1)}`);
  B.factsOf = (actor, { labels = {}, t = (k) => k, numbers = false } = {}) => {
    const out = { folk: [], hunters: [], few: [] };
    const attrs = actor?.system?.attributes;
    if (!attrs) return out;
    // ---- Folk: what anyone sees ----
    const sheet = B.sheetOf(actor);
    const size = labels.sizes?.[sheet.size] ?? sheet.size, type = labels.types?.[sheet.group] ?? sheet.group;
    if (size || (type && type !== "unknown")) out.folk.push(t("BESTIARY.Fact.Kind", { size: size ?? "", type: type === "unknown" ? "" : type }).trim());
    const move = attrs.movement ?? {};
    const ways = [["fly", "Fly"], ["swim", "Swim"], ["burrow", "Burrow"], ["climb", "Climb"]].filter(([k]) => Number(move[k]) > 0).map(([, w]) => t(`BESTIARY.Way.${w}`));
    if (Number(move.walk) > 0) ways.push(t("BESTIARY.Way.Walk"));
    const fastest = Math.max(0, ...["walk", "fly", "swim", "burrow", "climb"].map((k) => Number(move[k]) || 0));
    // On foot alone, only speed is worth a word; with wings, water or earth, say the ways.
    const onlyFoot = ways.length === 1 && Number(move.walk) > 0;
    if (onlyFoot && fastest >= 40) out.folk.push(t("BESTIARY.Fact.FastFoot"));
    else if (!onlyFoot && ways.length) out.folk.push(t(fastest >= 40 ? "BESTIARY.Fact.MovesFast" : "BESTIARY.Fact.Moves", { ways: B.wayList(ways, t) }));
    const ac = Number(attrs.ac?.value);
    if (Number.isFinite(ac) && ac > 0) out.folk.push(t(`BESTIARY.Fact.Armour.${ac <= 12 ? "light" : ac <= 16 ? "medium" : "heavy"}`));
    const weapons = B.sheetNames(itemsOf(actor).filter((i) => i?.type === "weapon").map((i) => i.name)).slice(0, 4);
    if (weapons.length) out.folk.push(t("BESTIARY.Fact.Fights", { list: weapons.join(", ") }));
    // dnd5e 5.3 moved the ranges under senses.ranges and warns on every read of the old keys: the new place first, the old
    // keys only on a sheet that has no ranges (0.43.0).
    const s = attrs.senses?.ranges ?? attrs.senses ?? {};
    if (Number(s.truesight) > 0) out.folk.push(t("BESTIARY.Fact.Truesight"));
    if (Number(s.blindsight) > 0 || Number(s.tremorsense) > 0) out.folk.push(t("BESTIARY.Fact.Blindsight"));
    if (Number(s.darkvision) > 0) out.folk.push(t("BESTIARY.Fact.Darkvision"));
    // ---- Hunters: what hurts it, what it shrugs off, where it is soft ----
    const traits = actor?.system?.traits ?? {};
    const join = (trait, map) => { const x = listOf(trait); return [...named(x.base, map), ...x.custom].join(", "); };
    const weak = join(traits.dv, labels.damage); if (weak) out.hunters.push(t("BESTIARY.Fact.Weak", { list: weak }));
    const resists = join(traits.dr, labels.damage); if (resists) out.hunters.push(t("BESTIARY.Fact.Resists", { list: resists }));
    const ignores = [join(traits.di, labels.damage), join(traits.ci, labels.conditions)].filter(Boolean).join(", "); if (ignores) out.hunters.push(t("BESTIARY.Fact.Ignores", { list: ignores }));
    const abilities = Object.entries(actor?.system?.abilities ?? {});
    const saves = abilities.map(([k, a]) => [k, saveOf(a)]).filter(([, n]) => n !== null).sort((a, b) => a[1] - b[1]);
    if (saves.length) out.hunters.push(t("BESTIARY.Fact.WeakSave", { ability: labels.abilities?.[saves[0][0]] ?? saves[0][0] }));
    const otherWays = ["fly", "swim", "burrow", "climb"].some((k) => Number(move[k]) > 0);
    if (Number(move.walk) > 0 && Number(move.walk) < 30 && !otherWays) out.hunters.push(t("BESTIARY.Fact.Slow"));
    const senseKeys = ["darkvision", "blindsight", "tremorsense", "truesight"];
    if (senseKeys.some((k) => s[k] !== undefined) && !senseKeys.some((k) => Number(s[k]) > 0)) out.hunters.push(t("BESTIARY.Fact.NoSenses"));
    if (Number.isFinite(ac) && ac > 0 && ac <= 12) out.hunters.push(t("BESTIARY.Fact.ThinGuard"));
    const feeble = abilities.filter(([, a]) => Number.isFinite(Number(a?.value)) && Number(a.value) <= 6).map(([k]) => labels.abilities?.[k] ?? k);
    if (feeble.length) out.hunters.push(t("BESTIARY.Fact.Feeble", { list: feeble.join(", ") }));
    const legres = actor?.system?.resources?.legres ?? {};
    if (Number(legres.max) > 0) out.hunters.push(Number(legres.max) === 1 ? t("BESTIARY.Fact.LegResOne") : t("BESTIARY.Fact.LegRes", { count: Number(legres.max) }));
    if (numbers) {
      if (Number.isFinite(ac) && ac > 0) out.hunters.push(t("BESTIARY.Fact.Ac", { ac }));
      const max = Number(attrs.hp?.max); if (Number.isFinite(max) && max > 0) out.hunters.push(t("BESTIARY.Fact.Hp", { hp: max }));
    }
    // ---- Few: its gifts and its spells ----
    const counted = Number(legres.max) > 0;
    const traitsOf = B.sheetNames(itemsOf(actor).filter((i) => i?.type === "feat" && !NOT_TRAITS.test(String(i.name ?? "").trim()) && !isUniversal(i)).map((i) => i.name))
      .filter((n) => !NOT_GIFTS.test(n) && !(counted && /^legendary resistance\b/i.test(n)));
    const gifts = traitsOf.filter((n) => !B.isFlaw(n)).slice(0, 6), flaws = traitsOf.filter(B.isFlaw).slice(0, 3);
    if (gifts.length) out.few.push(t("BESTIARY.Fact.Gifts", { list: gifts.join(", ") }));
    if (flaws.length) out.few.push(t("BESTIARY.Fact.Flaws", { list: flaws.join(", ") }));
    const spells = B.sheetNames(itemsOf(actor).filter((i) => i?.type === "spell").map((i) => i.name)).slice(0, 6);
    if (spells.length) out.few.push(t("BESTIARY.Fact.Spells", { list: spells.join(", ") }));
    return out;
  };

  // ---- 0.63.4: the facts kept in the book, so a page still reads when its sheet is gone ----
  /** The sheet behind a page: the first of its sheets still in the world (its own, or one folded into it), or null. */
  B.sheetActorOf = (k) => (k?.keys ?? [k?.key]).map((kk) => { const m = /^Actor\.(.+)$/.exec(String(kk ?? "")); return m ? game.actors?.get?.(m[1]) ?? null : null; }).find(Boolean) ?? null;
  /** What the book keeps of a sheet: each band's lines, and apart from them the lines in numbers (`nums`). Null when it says nothing. */
  B.keptFacts = (actor, { labels = {}, t = (k) => k } = {}) => {
    const plain = B.factsOf(actor, { labels, t }), nums = B.factsOf(actor, { labels, t, numbers: true }).hunters.filter((l) => !plain.hunters.includes(l));
    if (!B.BANDS.some((b) => plain[b].length)) return null;
    return { ...plain, ...(nums.length ? { nums } : {}) };
  };
  /** A page's lines by band: from its sheet while one is in the world, else from what the book kept. */
  B.factsFor = (k, { labels = {}, t = (x) => x, numbers = false } = {}) => {
    const actor = B.sheetActorOf(k);
    if (actor) return B.factsOf(actor, { labels, t, numbers });
    const kept = k?.facts; if (!kept) return {};
    return { folk: kept.folk ?? [], hunters: [...(kept.hunters ?? []), ...(numbers ? kept.nums ?? [] : [])], few: kept.few ?? [] };
  };
  /** The pages whose kept facts are missing (or, with `all`, out of date), as `{ key, facts, sheet }` rows for a "facts" op. */
  B.factsDue = (book, { all = false } = {}) => {
    // The players' copy is never filled in: the vault's whole book is (vault-book.js asks again once it is read).
    if (book?.safe) return [];
    const out = [], labels = B.labels();
    for (const k of Object.values(book?.kinds ?? {})) {
      if (k.facts && !all) continue;
      const actor = B.sheetActorOf(k); if (!actor) continue;
      const facts = B.keptFacts(actor, { labels, t: B.t }); if (!facts) continue;
      const sheet = B.sheetOf(actor), bare = (!k.img && sheet.img) || (!k.size && sheet.size) || (B.groupWord(k.group) === "unknown" && B.groupWord(sheet.group) !== "unknown");
      if (bare || JSON.stringify(facts) !== JSON.stringify(k.facts)) out.push({ key: k.key, facts, sheet });
    }
    return out;
  };

  // ── 0.65.0: what a fight showed, kept on the page: what the creature did to the party, and what the party tried on it ──
  const slugOf = (name) => String(name ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  /** The name of an attack or spell as the page says it: without the sheet's own note in brackets. Pure. */
  B.deedName = (name) => String(name ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim().slice(0, 60);
  const DEED_WORDS = [["bite", /\b(bite|fangs?|jaws?|beak|gore|devour|swallow)/i], ["claw", /\b(claws?|talons?|rend|rake|pincers?)/i], ["tail", /\b(tails?|tentacles?|whip|lash|vines?|tendrils?|constrict)/i],
    ["breath", /\b(breath|spit|spray|flames?|fire)/i], ["eye", /\b(gaze|eyes?|stare|glare|charm|frightful|presence|fear|dominat)/i], ["slam", /\b(slam|fists?|hoo[fv]e?s?|stomp|unarmed|punch|trample|ram)\b/i]];
  /** Which small picture an attack gets: by its name, else by what sort of item it is. Pure. */
  B.deedPicture = (name, { type = "", ranged = false, attack = true } = {}) => DEED_WORDS.find(([, re]) => re.test(String(name ?? "")))?.[0]
    ?? (type === "spell" ? "spell" : ranged ? "bow" : attack ? "blade" : "burst");
  const count = (list, by, n) => { const has = list.find((x) => x.by === by); if (has) has.n += n; else if (list.length < 20) list.push({ by, n }); };
  /** The most names a page keeps of each sort. */
  B.FIGHT_ROWS = 24;
  /** The "fight" op: `pages` are { key, did: [{ name, pic, by, n }], tried: [{ name, how: held|shook|never, by, n }] }. Only a new name is news. */
  B.putFights = (pages, pageOf, now) => {
    for (const p of pages ?? []) {
      const k = pageOf(p?.key); if (!k) continue;
      for (const side of ["did", "tried"]) for (const r of p[side] ?? []) {
        const name = B.deedName(r?.name), id = slugOf(name), by = String(r?.by ?? "").slice(0, 100), n = Math.max(1, Math.min(99, Math.floor(Number(r?.n)) || 1));
        if (!id || (side === "tried" && !["held", "shook", "never"].includes(r.how))) continue;
        const rows = (k[side] ??= {});
        if (!rows[id]) { if (Object.keys(rows).length >= B.FIGHT_ROWS) continue; rows[id] = side === "did" ? { name, pic: String(r.pic ?? "blade"), who: [], at: now } : { name, held: [], shook: [], at: now }; k.changed = now; }
        const row = rows[id];
        if (side === "did") count(row.who, by, n); else if (r.how === "never") row.never = true; else count(row[r.how], by, n);
      }
    }
  };
  /** Two pages made one: every count is added. */
  B.mergeFights = (into, from) => {
    const pages = [{ key: "x", did: Object.values(from?.did ?? {}).flatMap((r) => r.who.map((w) => ({ name: r.name, pic: r.pic, ...w }))),
      tried: Object.values(from?.tried ?? {}).flatMap((r) => [...(r.never ? [{ name: r.name, how: "never" }] : []), ...["held", "shook"].flatMap((how) => r[how].map((w) => ({ name: r.name, how, ...w })))]) }];
    const was = into.changed; B.putFights(pages, () => into, from?.changed ?? null); if (was) into.changed = was; else delete into.changed;
  };
  const sum = (list) => (list ?? []).reduce((a, w) => a + (Number(w.n) || 1), 0);
  /** Tally strokes as one drawn path: every fifth crosses the four before it. Pure. */
  B.strokes = (n) => { let d = "", x = 3; for (let i = 1; i <= n; i++) { if (i % 5 === 0) { d += `M${x - 29} 12L${x - 1} 4`; x += 5; } else { d += `M${x + 1} 2L${x} 14`; x += 7; } } return { d, w: x }; };
  /** Both parts as the page draws them. Pure. */
  B.fightView = (k, t = (x) => x) => {
    const times = (n) => (n < 2 ? "" : n === 2 ? t("BESTIARY.Fight.Twice") : t("BESTIARY.Fight.Times", { count: n }));
    const names = (list) => list.map((w) => w.by).filter(Boolean).join(", ");
    const each = (list) => list.map((w) => [w.by, times(w.n)].filter(Boolean).join(" ")).filter(Boolean).join(", ");
    const did = Object.values(k?.did ?? {}).map((r) => ({ name: r.name, pic: r.pic, n: sum(r.who), who: names(r.who), title: `${r.name}: ${each(r.who)}` }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name)).map((r) => ({ ...r, ...(r.n <= 10 ? { tally: B.strokes(r.n) } : { times: times(r.n) }) }));
    const col = (how) => Object.values(k?.tried ?? {}).filter((r) => r[how].length || (how === "shook" && r.never))
      .map((r) => ({ name: r.name, n: sum(r[how]), by: how === "shook" && r.never ? t("BESTIARY.Fight.Never") : [names(r[how]), times(sum(r[how]))].filter(Boolean).join(", ") }))
      .sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
    const held = col("held"), shook = col("shook"), more = (list, max) => (list.length > max ? t("BESTIARY.Fight.More", { names: list.slice(max).map((r) => r.name).join(", ") }) : "");
    return { did: did.slice(0, 6), didMore: more(did, 6), tried: held.length || shook.length ? { held: held.slice(0, 6), shook: shook.slice(0, 6), heldMore: more(held, 6), shookMore: more(shook, 6) } : null };
  };
  /**
   * The slip beside a target: what the party already knows of it, cut to what fits a glance. `e` is the page's own entry as
   * this viewer reads it, so nothing here can say more than the page. Null when there is nothing to say. Pure.
   */
  B.slipView = (e, t = (x) => x) => {
    if (!e || e.unknown || e.heardOnly) return null;
    const bands = e.bands ?? [], names = (list) => list.slice(0, 4).join(", ");
    const lines = bands.filter((b) => b.held).flatMap((b, i) => (b.lines ?? []).slice(0, i ? 3 : 2)).slice(0, 7);
    const told = [];
    for (const [how, word] of [["deep", "Deep"], ["little", "Little"], ["nothing", "Nothing"]]) {
      const types = (e.struck ?? []).filter((s) => s.how === how).map((s) => s.label);
      if (types.length) told.push({ word: t(`BESTIARY.Slip.${word}`), text: names(types) });
    }
    for (const how of ["held", "shook"]) if (e.tried?.[how]?.length) told.push({ word: t(`BESTIARY.Fight.${how}`), text: names(e.tried[how].map((r) => r.name)) });
    const next = bands.find((b) => !b.held);
    return { name: e.name, seals: bands.map((b) => ({ id: b.id, numeral: b.numeral, held: b.held })), wound: e.wound?.seen ?? "", lines, told,
      locked: next ? t("BESTIARY.Slip.Locked", { band: next.label }) : "" };
  };
  /** The same, in words, for the book as a journal: one line a part. Pure. */
  B.fightLines = (e, t = (x) => x) => [...(e?.did?.length ? [[t("BESTIARY.Fight.Did"), e.did.map((r) => r.title).join("; ")]] : []),
    ...(e?.tried ? ["held", "shook"].filter((h) => e.tried[h].length).map((h) => [t(`BESTIARY.Fight.${h}`), e.tried[h].map((r) => `${r.name}${r.by ? ` (${r.by})` : ""}`).join(", ")]) : [])];
})();
