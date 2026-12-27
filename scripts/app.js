globalThis.Bestiary ??= {};

// The book's window: the Folio. An index of every kind on the left, one kind's page on the right; Our notes and the
// Tally as tabs. The view is built first as a plain model (pure, tested), then handed to the template.
(() => {
  const B = globalThis.Bestiary;

  const dayOf = (iso) => { try { return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : ""; } catch { return ""; } };
  const bandBy = (held, t, when) => {
    const w = when(held?.at);
    if (held?.how === "kill") return t("BESTIARY.Band.ByKill", { when: w });
    if (held?.how === "meet") return t("BESTIARY.Band.ByMeet", { when: w });
    if (held?.how === "gm") return t("BESTIARY.Band.ByGM", { when: w });
    if (held?.how === "shape") return t("BESTIARY.Band.ByShape", { when: w });
    return w;
  };
  /** 0.57.4: who showed each struck type, and when, grouped by hunter and day, oldest first. Pure. */
  B.struckSources = (struck, { label = (x) => x, when = (x) => x, t = (k) => k, nobody = "" } = {}) => {
    const groups = new Map();
    for (const [type, v] of Object.entries(struck ?? {})) {
      const name = v?.byName || nobody, day = when(v?.at) || "";
      const key = `${name}\u0000${day}`;
      const g = groups.get(key) ?? { name, day, at: String(v?.at ?? ""), types: [] };
      g.types.push(label(type)); if (String(v?.at ?? "") < g.at) g.at = String(v?.at ?? "");
      groups.set(key, g);
    }
    return [...groups.values()].sort((a, b) => a.at.localeCompare(b.at))
      .map((g) => t("BESTIARY.Struck.By", { types: g.types.sort().join(", "), name: g.name, when: g.day }));
  };
  /** A band a character earned by a roll is signed at its foot, so its line says only when. */
  const signerOf = (held) => (held && !["kill", "meet", "gm"].includes(held.how) ? held.byName || "" : "");

  /**
   * The view of the whole book for one viewer. `factsFor(key)` gives the bands' lines from the live sheet (or {} when
   * the actor is gone); `loreFor(key, band)` Lorekeeper's lines. Pure given those two.
   */
  B.bookModel = (book, { isGM = false, viewerId = null, selected = null, tab = "creatures", search = "", t = (k) => k,
    factsFor = () => ({}), loreFor = () => [], bookLinesFor = () => [], playersName = true, playersDraw = true, labels = {}, words = null, dateOf = dayOf,
    bountiesFor = () => [], trophiesFor = () => [], importing = null, look = null, fonts = [], lookNote = "", ready = {},
    tallyFilter = null, faceOf = () => null, books = [], seen = null, editing = null, before = null, lookBefore = null, told = () => false,
    filters = [], fightKeys = [], recall = "off", pages = {}, leaf = 0, single = false, drawer = false, dossiers = [] } = {}) => {
    const kinds = B.kindsFor(book, { isGM });
    const when = (iso) => (iso ? dateOf(iso) : "");
    const word = (b) => words?.[b]?.name || t(`BESTIARY.Band.${b}`);
    const q = String(search ?? "").trim().toLowerCase();
    // Heard, not seen: only a sound so far, so the party has no name or face for it yet.
    const heardOnly = B.heardOnly;
    const shown = (k) => isGM || (!k.mystery && !heardOnly(k));
    const nameOf = (k) => (isGM ? k.name : B.publicName(k, { t }));
    // A deed the party never saw (a hidden token, a kind never met) counts for the GM alone.
    const slainOf = (k) => B.deedsOf(k, "slain", { isGM }), fellOf = (k) => B.deedsOf(k, "fell", { isGM });
    // Every row is in the index; a search only hides the misses, so the window can filter in place as the GM types.
    const searchText = (k) => `${nameOf(k)} ${k.alias ?? ""}`.toLowerCase();
    // New since this viewer last opened the book: the page changed after they last read it (or after that opening).
    const fresh = (k) => !!(seen?.at && k.changed && k.changed > (seen.keys?.[k.key] ?? seen.at));
    // The index's chips (E6, pick A): in this fight, notes waiting and hidden or mystery (the GM's), new since last read.
    const fightSet = new Set(fightKeys), on = new Set(filters);
    const flagsOf = (k) => [fightSet.has(k.key) && "fight", isGM && (k.notes ?? []).some((x) => x.verdict === null) && "notes", isGM && (k.hidden || k.mystery) && "veiled", fresh(k) && "fresh"].filter(Boolean);
    const passes = (k) => { const f = flagsOf(k); return [...on].every((x) => f.includes(x)); };
    const rows = kinds.map((k) => ({
      key: k.key, name: nameOf(k), alias: shown(k) ? (k.alias || (k.rumour ? t("BESTIARY.Entry.Rumour") : "")) : (k.alias || heardOnly(k) ? "" : t("BESTIARY.UnknownHint")), img: shown(k) ? B.pictureOf(k) : null, unknown: !shown(k), heard: !shown(k) && heardOnly(k),
      group: shown(k) ? B.groupWord(k.group) : "unknown", selected: k.key === selected, hidden: !!k.hidden, mystery: !!k.mystery, rumour: !!k.rumour,
      pack: B.metCount(k) > B.fightCount(k) ? B.metCount(k) : 0, slainWords: shown(k) && slainOf(k).length ? t("BESTIARY.Index.Slain", { count: slainOf(k).length }) : "", fresh: fresh(k), searchText: searchText(k), filterFlags: flagsOf(k).join(" "), hit: (!q || searchText(k).includes(q)) && passes(k),
      dots: B.BANDS.map((b) => { const on = shown(k) && !!k.bands[b]; return { band: b, on, title: t(on ? "BESTIARY.Index.DotOn" : "BESTIARY.Index.DotOff", { band: word(b) }) }; })
    }));
    // Groups in the book's order, the unknown last.
    const groups = [];
    for (const r of rows) { let g = groups.find((x) => x.id === r.group); if (!g) { g = { id: r.group, label: labels.types?.[r.group] ?? (r.group === "unknown" ? t("BESTIARY.Group.unknown") : r.group), rows: [], hit: false }; groups.push(g); } g.rows.push(r); g.hit ||= r.hit; }
    const chips = B.INDEX_CHIPS.filter((id) => isGM || id === "fight" || id === "fresh").map((id) => {
      const count = kinds.filter((k) => flagsOf(k).includes(id)).length;
      return { id, count, on: on.has(id), label: t(`BESTIARY.Index.Chip.${id}`) };
    }).filter((c) => c.count || c.on);
    const hits = rows.filter((r) => r.hit).length, freshCount = rows.filter((r) => r.fresh).length;
    // The codex: every creature a spread in the contents' order, the contents at the front, notes and Tally at the back.
    const names = { contents: t("BESTIARY.Tab.Contents"), notes: t("BESTIARY.Tab.Notes"), tally: t("BESTIARY.Tab.Tally"), import: t("BESTIARY.Tab.Import"), look: t("BESTIARY.Tab.Look") };
    const plan = B.bookPlan({ creatures: groups.flatMap((g) => g.rows).map((r) => ({ key: r.key, name: r.name })), isGM, pages, names });
    for (const r of rows) r.folio = B.folioOf(plan, r.key);
    const sectionId = tab === "creatures" ? (selected && rows.some((r) => r.key === selected) ? selected : "contents") : (B.sectionOf(plan, tab) ? tab : "contents");
    const at = B.spreadAt(plan, sectionId, leaf, { single });
    const waiting = B.notesWaiting(book, { isGM });
    const back = [...B.BACK, ...(isGM ? B.GM_BACK : [])].map((id) => ({ id, name: names[id], folio: B.folioOf(plan, id),
      waiting: id === "notes" ? waiting : 0, waitingHint: id === "notes" && waiting ? t("BESTIARY.Notes.Waiting", { n: waiting }) : "" }));
    const folioText = at ? (at.right && !at.blank ? `${at.left}–${at.right}` : String(at.left)) : "";
    const folioWords = at ? (at.right && !at.blank ? t("BESTIARY.Page.Folio", { from: at.left, to: at.right }) : t("BESTIARY.Page.FolioOne", { n: at.left })) : "";
    const k = kinds.find((x) => x.key === selected) ?? null;
    let entry = null;
    if (k) {
      const facts = shown(k) ? factsFor(k.key) : {};
      // The type is in the details under the name, so Folk does not open with it again.
      const typeLine = shown(k) ? [labels.sizes?.[k.size] ?? k.size, labels.types?.[B.groupWord(k.group)] ?? (B.groupWord(k.group) === "unknown" ? "" : B.groupWord(k.group))].filter(Boolean).join(" ").toLowerCase() : "";
      const bands = B.BANDS.map((b) => {
        const held = shown(k) ? k.bands[b] : null;
        const lines = held ? (facts[b] ?? []).filter((l, i) => !(b === "folk" && i === 0 && typeLine && String(l).replace(/\.$/, "").trim().toLowerCase() === typeLine)) : [];
        const lore = held ? B.pageLore(loreFor(k.key, b), k.lore?.[b] ?? [], bookLinesFor(k.key, b)) : [];
        const dc = words?.[b]?.dc ?? null;
        // A heading for the band: "What all folk know", or Lorekeeper's own name for it where the table renamed the bands.
        const own = words?.[b]?.name, rubric = own && own.toLowerCase() !== t(`BESTIARY.Band.${b}`).toLowerCase() ? own : t(`BESTIARY.Band.Rubric.${b}`);
        return { id: b, rubric, numeral: ["I", "II", "III"][B.BANDS.indexOf(b)], signer: signerOf(held), label: word(b),
          hint: words?.[b]?.meaning || t(`BESTIARY.Band.${b}Hint`), held: !!held,
          by: held ? bandBy(held, t, when) : t("BESTIARY.Band.NotYet"),
          lines, lore, empty: !!held && !lines.length && !lore.length,
          // 0.57.4: the band's signature sits under the lines it stands for; lore says where it came from itself.
          loreFrom: lore.length ? t("BESTIARY.Band.Lore") : "", locked: t(`BESTIARY.Band.Locked.${b}`) + (dc ? " " + t("BESTIARY.Band.Dc", { dc }) : ""), canTell: isGM && !held,
          // Take back what the GM told this session, while nothing deeper rests on it (D-BE1, 0.40.0).
          canTakeBack: isGM && !!held && held.how === "gm" && B.canTakeBack(k, b, told),
          // Take back a Size Up made by mistake, whole: any band a read opened, after a reload too (0.55.0).
          read: isGM && held ? B.readOf(held) : null,
          // A player tries to recall a band still locked (E7, pick A), when the GM allows it.
          canRecall: !isGM && recall !== "off" && !held && shown(k) && !k.rumour,
          recallLine: t("BESTIARY.Recall.Line", { skill: t(`BESTIARY.Recall.Skill.${(B.recallSkillOf?.(k) ?? B.recallSkill(k.group))}`), dc: B.recallDc(b, words) }) };
      });
      const heads = B.metCount(k), fights = B.fightCount(k);
      const slainRows = slainOf(k), fellRows = fellOf(k);
      const big = [...slainRows].reverse().find((x) => x.big) ?? null;
      const trophies = shown(k) ? trophiesFor(k) : [];
      const sinceOwn = k.wanted ? slainRows.filter((x) => String(x.at) >= String(k.wanted.at)).length : 0;
      const diamonds = (on, of) => Array.from({ length: of }, (_, i) => ({ on: i < on }));
      entry = {
        heardOnly: !shown(k) && heardOnly(k), heardFlag: isGM && heardOnly(k), unmetFlag: isGM && !!k.unmet,
        heardLine: heardOnly(k) ? [k.heard.scene, when(k.heard.at)].filter(Boolean).join(", ") : "",
        noMet: fights === 0 && (heardOnly(k) || !!k.shapes?.length),
        seenBy: shown(k) && k.first?.by ? t("BESTIARY.Entry.SeenBy", { name: k.first.by }) : "",
        shapes: shown(k) ? (k.shapes ?? []).map((x) => ({ initial: String(x.byName || "?").trim().charAt(0).toUpperCase(), line: t("BESTIARY.Shape.Seal", { name: x.byName }) })) : [],
        wound: shown(k) && k.wound ? { seen: t(`BESTIARY.Wound.${k.wound.stage}`),
          drops: B.WOUNDS.map((w, i) => ({ on: i <= B.WOUNDS.indexOf(k.wound.stage) })), word: t(`BESTIARY.Wound.${k.wound.stage}`),
          title: [k.wound.scene, k.wound.round ? t("BESTIARY.Tally.Round", { round: k.wound.round }) : "", when(k.wound.at)].filter(Boolean).join(", ") } : null,
        escaped: shown(k) && k.escaped?.length ? (() => { const n = k.escaped.reduce((a, e) => a + (Number(e.count) || 1), 0); return { word: n > 1 ? t("BESTIARY.Escape.Many", { count: n }) : t("BESTIARY.Escape.One"), title: k.escaped.map((e) => [e.scene, when(e.at)].filter(Boolean).join(", ")).join("; ") }; })() : null,
        struck: shown(k) && k.struck ? Object.entries(k.struck).map(([type, v]) => ({ type,
          label: labels.damage?.[type] ?? type.charAt(0).toUpperCase() + type.slice(1), how: v.how, word: t(`BESTIARY.Struck.${v.how}`),
          title: t("BESTIARY.Struck.Hint", { name: v.byName || t("BESTIARY.Deeds.Nobody"), when: when(v.at) }) }))
          .sort((a, b) => B.STRUCK_ORDER.indexOf(a.how) - B.STRUCK_ORDER.indexOf(b.how) || a.label.localeCompare(b.label)) : [],
        // 0.57.4: each blow's own signer and day under the vessels ("Fire: shown by Erling Luta, Dec 6"), one line per
        // hunter and day, so no line on the page reads as another's source.
        struckBy: shown(k) && k.struck ? B.struckSources(k.struck, { label: (type) => labels.damage?.[type] ?? type.charAt(0).toUpperCase() + type.slice(1),
          when, t, nobody: t("BESTIARY.Deeds.Nobody") }) : [], ...(shown(k) ? B.fightView?.(k, t) : {}),
        wanted: shown(k) ? [
          ...(k.wanted && (isGM || !k.wanted.hidden) ? [{ text: k.wanted.text, hidden: isGM && !!k.wanted.hidden,
            cover: isGM ? (k.wanted.cover ?? "") : "", marks: k.wanted.want ? diamonds(sinceOwn, k.wanted.want) : [],
            since: k.wanted.want ? "" : t("BESTIARY.Wanted.Since", { count: sinceOwn }) }] : []),
          // The poster this page put up is the same bounty: once is enough.
          ...bountiesFor(k).filter((b) => !k.wanted?.posterId || b.id !== k.wanted.posterId).map((b) => ({ text: b.text, marks: diamonds(b.count, b.of || b.count + 1), since: b.since ?? "" }))
        ] : [],
        hasBounty: isGM && !!k.wanted,

        trophy: trophies[0] ? { title: trophies[0].name, sub: t("BESTIARY.Trophy.Kept", { name: trophies[0].keeper }) }
          : shown(k) && big ? { title: t("BESTIARY.Trophy.Felled", { name: big.byName || t("BESTIARY.Deeds.Nobody") }), sub: [big.scene, when(big.at)].filter(Boolean).join(", ") } : null,
        shadow: isGM ? k.shadow ?? null : null,
        // The alias is the party's own name for it, so it stays theirs to see and change even while the kind is a mystery.
        key: k.key, name: nameOf(k), alias: k.alias, img: shown(k) ? B.pictureOf(k) : null, unknown: !shown(k), mystery: isGM && !!k.mystery, hidden: isGM && !!k.hidden,
        rumour: shown(k) && !!k.rumour, tale: shown(k) ? (k.tale ?? "") : "", ownPicture: shown(k) && !!k.picture, canDraw: shown(k) && (isGM || playersDraw),
        kindLine: shown(k) ? [labels.sizes?.[k.size] ?? k.size, labels.types?.[B.groupWord(k.group)] ?? (B.groupWord(k.group) === "unknown" ? "" : B.groupWord(k.group))].filter(Boolean).join(" ") : "",
        first: k.first ? [k.first.scene, when(k.first.at)].filter(Boolean).join(", ") : (k.rumour ? t("BESTIARY.Entry.Rumour") : ""),
        last: (() => { const m = fights > 1 ? B.lastMeeting(k) : null; return m ? [m.scene, when(m.at)].filter(Boolean).join(", ") : ""; })(),
        yet: shown(k) ? bands.filter((x) => !x.held).map((x) => (words?.[x.id]?.dc ? t("BESTIARY.Entry.YetDc", { band: x.label, dc: words[x.id].dc }) : x.label)).join(", ") : "",
        gmNote: isGM ? (k.gmNote ?? "") : "",
        // The people Lorekeeper keeps a dossier on who are this creature (0.45.0), for the GM only.
        dossiers: isGM ? dossiers : [],
        met: fights === 0 ? t("BESTIARY.Entry.MetNever") : heads > fights ? t(fights === 1 ? "BESTIARY.Entry.MetManyOnce" : "BESTIARY.Entry.MetMany", { count: fights,
          heads }) : fights === 1 ? t("BESTIARY.Entry.MetOnce") : t("BESTIARY.Entry.MetTimes", { count: fights }),
        bands,
        // The plate (left page) and the opening of the right page, in sentences.
        flags: isGM ? [k.mystery && { label: t("BESTIARY.GM.Mystery") }, k.hidden && { label: t("BESTIARY.GM.Hide") }, heardOnly(k) && { label: t("BESTIARY.Heard.Name") }, k.unmet && { label: t("BESTIARY.GM.Unmet"),
          hint: t("BESTIARY.GM.UnmetHint") }].filter(Boolean) : [],
        // The party's notes in the order they were written, as a page reads; a player's own unstamped ones in the drawer.
        glosses: k.notes.map((n) => ({ ...n, when: when(n.at), edited: !!n.edited,
          stamp: n.verdict === true ? t("BESTIARY.Notes.True") : n.verdict === false ? t("BESTIARY.Notes.False") : "",
          isTrue: n.verdict === true, isFalse: n.verdict === false })),
        mine: isGM ? [] : [...k.notes].reverse().filter((n) => n.by === viewerId && n.verdict === null).map((n) => ({ ...n, when: when(n.at), editing: editing === n.id })),
        canRecallAny: bands.some((x) => x.canRecall),
        // 0.59.3: a body to open up (autopsy.js): the first band given, the two deeper ones a harder roll.
        autopsy: bands.some((x) => x.canRecall) && B.bodyOf?.(k) ? B.autopsyLine(k, words, t, word) : "",
        fresh: fresh(k), runes: shown(k) ? B.serpentText(nameOf(k)) : "",
        slainLine: shown(k) ? (slainRows.length ? t("BESTIARY.Deeds.SlainLine", { times: B.timesWord(slainRows.length, t),
          who: B.whoWords(slainRows, "byName", { unknown: t("BESTIARY.Deeds.Nobody"), t }) }) : t("BESTIARY.Deeds.NoneSlain")) : "",
        fellLine: shown(k) && fellRows.length ? t("BESTIARY.Deeds.FellLine", { who: B.whoWords(fellRows, "whoName", { unknown: t("BESTIARY.Deeds.Nobody"), t }) }) : "",
        awayLine: shown(k) && k.escaped?.length ? (() => { const n = k.escaped.reduce((a, e) => a + (Number(e.count) || 1), 0),
          where = [...new Set(k.escaped.map((e) => e.scene).filter(Boolean))].join(", "); return t(where ? "BESTIARY.Escape.LineAt" : "BESTIARY.Escape.Line", { times: B.timesWord(n, t),
            where }); })() : "",
        stick: shown(k) && slainRows.length ? B.tallyStick(slainRows.length, t("BESTIARY.Index.Slain", { count: slainRows.length })) : "",
        opening: (() => {
          if (heardOnly(k)) return t("BESTIARY.Opening.Heard", { where: B.whereWords(k.heard.scene, when(k.heard.at), t) });
          if (!shown(k)) return t("BESTIARY.Opening.Unknown");
          if (k.rumour && !k.first) return t("BESTIARY.Entry.RumourHint");
          const out = [];
          if (fights > 0) out.push(heads > fights ? t("BESTIARY.Opening.MetMany", { times: B.timesWord(fights, t),
            heads: B.countWord(heads, t) }) : t("BESTIARY.Opening.Met", { times: B.timesWord(fights, t) }));
          if (k.first) { const w = B.whereWords(k.first.scene, when(k.first.at), t); if (w) out.push(t("BESTIARY.Opening.First", { where: w })); }
          const m = fights > 1 ? B.lastMeeting(k) : null; if (m) { const w = B.whereWords(m.scene, when(m.at), t); if (w) out.push(t("BESTIARY.Opening.Last", { where: w })); }
          if (!out.length && k.shapes?.length) out.push(t("BESTIARY.Opening.Shape"));
          return out.join(" ") || t("BESTIARY.Opening.Little");
        })(),
        deeds: (() => {
          const who = (rows, field) => B.whoList(rows, field, { unknown: t("BESTIARY.Deeds.Nobody") });
          const slain = slainRows.length, by = slain ? who(slainRows, "byName") : t("BESTIARY.Deeds.None"), fell = fellRows.length ? who(fellRows, "whoName") : t("BESTIARY.Deeds.None");
          const line = [slain ? t("BESTIARY.Deeds.ByLine", { who: by }) : "", fellRows.length ? t("BESTIARY.Deeds.FelledLine", { who: fell }) : ""].filter(Boolean).join("; ");
          return { slain, by, fell, line: line || t("BESTIARY.Deeds.NoneSlain"), marks: B.tallyMarks(slain, t("BESTIARY.Index.Slain", { count: slain })) };
        })(),
        // A note is its writer's to reword or withdraw until the GM stamps it.
        peek: k.notes.length ? { text: k.notes.at(-1).text } : null,
        peekMore: k.notes.length === 1 ? t("BESTIARY.Entry.NotesOne") : t("BESTIARY.Entry.NotesMany", { count: k.notes.length }),
        notes: [...k.notes].reverse().map((n) => ({ ...n, when: when(n.at), edited: !!n.edited, mine: n.by === viewerId,
          canFix: !isGM && n.by === viewerId && n.verdict === null, editing: editing === n.id,
          stamp: n.verdict === true ? t("BESTIARY.Notes.True") : n.verdict === false ? t("BESTIARY.Notes.False") : "",
          isTrue: n.verdict === true, isFalse: n.verdict === false })),
        canName: isGM || playersName, isGM, canRumour: isGM,
        others: isGM ? kinds.filter((x) => x.key !== k.key).map((x) => ({ key: x.key, name: x.alias ? `${x.name} (${x.alias})` : x.name })) : []
      };
    }
    const notes = kinds.filter(shown).flatMap((x) => x.notes.map((n) => ({ ...n, kind: nameOf(x), key: x.key, when: when(n.at),
      stamp: n.verdict === true ? t("BESTIARY.Notes.True") : n.verdict === false ? t("BESTIARY.Notes.False") : t("BESTIARY.Notes.Open"),
      isTrue: n.verdict === true, isFalse: n.verdict === false }))).sort((a, b) => String(b.at).localeCompare(String(a.at)));
    // The same notes under each creature, the page with the newest note first.
    const noteGroups = [];
    for (const n of notes) { let g = noteGroups.find((x) => x.key === n.key); if (!g) { g = { key: n.key, kind: n.kind, img: B.pictureOf(kinds.find((x) => x.key === n.key)), rows: [] }; noteGroups.push(g); } g.rows.push(n); }
    const tally = B.tallyView(book, { isGM, filter: tallyFilter, t, dateOf: when, faceOf });
    // A plate for each hero (0.35.0, the owner's pick B): their kills as tally strokes under the name.
    tally.heroes = (tally.heroes ?? []).map((h) => ({ ...h, strokes: h.slain ? B.tallyMarks(h.slain, t("BESTIARY.Tally.SlainN", { n: h.slain })) : "" }));
    const howFills = kinds.length ? null : B.BANDS.map((b, i) => ({ id: b, numeral: ["I", "II", "III"][i], label: word(b), text: t(`BESTIARY.Empty.${b}`) }));
    const totals = { kinds: kinds.length, slain: kinds.reduce((n, x) => n + slainOf(x).length, 0), fell: kinds.reduce((n, x) => n + fellOf(x).length, 0) };
    // The Import page (GM): the creatures still owing lore, the paste and its check.
    const owed = isGM ? kinds.filter((k) => !B.BANDS.some((b) => k.lore?.[b]?.length)).length : 0;
    const imp = isGM ? { text: importing?.text ?? "", replace: !!importing?.replace, owed, hasOwed: owed > 0, plan: importing?.plan ?? null,
      errors: importing?.errors ?? [], hasErrors: !!importing?.errors?.length, note: importing?.note ?? "", books,
      hasBooks: books.length > 0, hasKinds: kinds.length > 0,
      before: before?.book?.kinds ? { when: when(before.at), n: Object.keys(before.book.kinds).length } : null } : null;
    if (imp?.plan) imp.plan = { ...imp.plan,
      rows: imp.plan.rows.map((r) => ({ ...r, join: r.how === "join", lineWords: B.BANDS.filter((b) => r.lines[b]).map((b) => `${r.lines[b]} ${words?.[b]?.name || t(`BESTIARY.Band.${b}`)}`).join(", ") })) };
    const lookView = isGM ? B.lookView(look, { fonts, t, note: lookNote, ready, before: lookBefore }) : null;
    const drawerFor = at?.kind === "creature" ? !!entry : at?.kind === "tally" ? isGM : false;
    return { isGM, notesWaiting: B.notesWaiting(book, { isGM }), tab, plan, at, back, single, section: sectionId, drawerFor, drawer: drawer && drawerFor,
      kindsLine: t("BESTIARY.Index.Kinds", { count: kinds.length }), folioText, folioWords, formPage: isGM && (at?.kind === "import" || at?.kind === "look"),
      runeBand: B.runeBand(B.lookOf(look).title || t("BESTIARY.Title")), lookName: B.lookOf(look).title || t("BESTIARY.Look.S.own"),
      // The Scholar's quarto (0.49.0): a running head over each page, and the portrait captioned as an engraved plate.
      pageHead: { left: B.lookOf(look).title || t("BESTIARY.Title"), right: B.lookOf(look).heading || B.lookOf(look).title || t("BESTIARY.Title") },
      plate: at?.kind === "creature" && entry?.img ? { no: t("BESTIARY.Page.Plate", { n: B.romanOf(at.left) }),
        from: k?.first?.scene ? t("BESTIARY.Page.DrawnAt", { scene: k.first.scene }) : "" } : null,
      drawerBadge: drawer || !isGM ? 0 : at?.kind === "creature" && k ? (k.notes ?? []).filter((n) => n.verdict === null).length : 0,
      tabs: { contents: at?.kind === "contents", creatures: at?.kind === "creature", notes: at?.kind === "notes",
        tally: at?.kind === "tally", import: isGM && at?.kind === "import",
        look: isGM && at?.kind === "look" }, lookView, heading: B.lookOf(look).heading, search, groups, chips, hasKinds: kinds.length > 0, noHit: kinds.length > 0 && hits === 0, freshCount, hasFresh: freshCount > 0, count: t("BESTIARY.Index.Kinds",
        { count: kinds.length }), entry, notes, noteGroups, hasNotes: notes.length > 0, tally, hasTally: tally.hasAny, totals, howFills, importing: imp };
  };

  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  let instance = null;

  /**
   * Every button in the book, one press at a time (0.57.0): a second press while the first is still at work (a dialog open,
   * a write on its way) does nothing, and a press that fails says so in one plain line instead of failing silently.
   */
  B.oneAtATime = (actions) => Object.fromEntries(Object.entries(actions).map(([name, fn]) => [name, function (event, target) {
    const busy = (this._bkBusy ??= new Set());
    if (busy.has(name)) return undefined;
    const failed = (err) => { B.warn(name, err); ui.notifications?.error?.(B.t("BESTIARY.Error.Action")); };
    let out;
    try { out = fn.call(this, event, target); } catch (err) { failed(err); return undefined; }
    if (typeof out?.then !== "function") return out;
    busy.add(name);
    return Promise.resolve(out).catch(failed).finally(() => busy.delete(name));
  }]));

  class BestiaryApp extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "the-bestiary", tag: "div", classes: ["the-bestiary"],
      window: { title: "BESTIARY.Title", icon: "fa-solid fa-book-skull", resizable: true,
        // The welcome, reopened from the book's own menu (GM).
        controls: [{ action: "welcome", icon: "fa-solid fa-circle-question", label: "BESTIARY.Welcome.Reopen", visible: () => !!game.user?.isGM }] },
      position: { width: 1000, height: 700 },
      actions: B.oneAtATime({
        welcome: () => B.welcome(), page: BestiaryApp.onTab, turn: BestiaryApp.onTurn, drawer: BestiaryApp.onDrawer,
          pick: BestiaryApp.onPick, noteSave: BestiaryApp.onNoteSave, judge: BestiaryApp.onJudge, unnote: BestiaryApp.onUnnote,
        tell: BestiaryApp.onTell, takeBack: BestiaryApp.onTakeBack, unread: BestiaryApp.onUnread, chip: BestiaryApp.onChip,
          recall: BestiaryApp.onRecall, autopsy: BestiaryApp.onAutopsy, mystery: BestiaryApp.onMystery, hide: BestiaryApp.onHide, remove: BestiaryApp.onRemove,
          merge: BestiaryApp.onMerge, aliasSave: BestiaryApp.onAliasSave, wantedSave: BestiaryApp.onWantedSave,
          keepWrite: BestiaryApp.onKeepWrite,
        nightPage: BestiaryApp.onNightPage, picture: BestiaryApp.onPicture, pictureClear: BestiaryApp.onPictureClear,
          shadow: BestiaryApp.onShadow, shadowClear: BestiaryApp.onShadowClear, dossier: BestiaryApp.onDossier,
        formulaCopy: BestiaryApp.onFormulaCopy, formulaSave: BestiaryApp.onFormulaSave, importCheck: BestiaryApp.onImportCheck,
          importGo: BestiaryApp.onImportGo, importBack: BestiaryApp.onImportBack, standard: BestiaryApp.onStandard,
        noteEdit: BestiaryApp.onNoteEdit, noteAmend: BestiaryApp.onNoteAmend, noteEditCancel: BestiaryApp.onNoteEditCancel,
          bookBack: BestiaryApp.onBookBack,
        gmNoteSave: BestiaryApp.onGmNoteSave, bookLoad: BestiaryApp.onBookLoad, bookSave: BestiaryApp.onBookSave,
          bookFileLoad: BestiaryApp.onBookFileLoad, entriesSave: BestiaryApp.onEntriesSave,
        lookSave: BestiaryApp.onLookSave, lookReset: BestiaryApp.onLookReset, lookBrowse: BestiaryApp.onLookBrowse,
          lookClear: BestiaryApp.onLookClear, lookFileSave: BestiaryApp.onLookFileSave, lookFileLoad: BestiaryApp.onLookFileLoad,
          lookReady: BestiaryApp.onLookReady, lookBack: BestiaryApp.onLookBack, tallyFilter: BestiaryApp.onTallyFilter,
          peekNotes: BestiaryApp.onPeekNotes, deedEdit: BestiaryApp.onDeedEdit, deedRemove: BestiaryApp.onDeedRemove
      })
    };
    static PARTS = { body: { template: "modules/the-bestiary/templates/book.hbs", scrollable: [".bk-right .bk-scroll", ".bk-d-body"] } };
    /** Where the book lies open: a section (the contents, a creature's spread, notes, Tally, Import, Look) and the leaf in it. */
    tab = "contents"; selected = null; leaf = 0; drawer = false; single = false;
    /** The book lies shut on its cover until the reader presses it (0.53.0, pick A); a creature opened from the table skips it. */
    shut = false; #placeSaved = null; #placeTimer = null;
    /** Each section's page count as measured on screen (the plan's folios read it), and the open contents' leaves while filtered. */
    pages = {}; #plan = null; #at = null; #liveLeaves = null; #redraws = 0; #resize = null; #sized = null; #drawerOpened = false; search = ""; filters = new Set(); importing = { text: "",
      replace: false, plan: null, errors: [], note: "" }; lookNote = ""; editingNote = null; tallyFilter = null;
    /** What this viewer has read: when they last opened the book, and when they last read each page (a client setting). */
    seen = null;
    /** Text typed but not yet saved, kept across redraws so a kill landing mid-sentence loses nothing. Keyed by field and page. */
    #drafts = {}; #focus = null; #scrolledTo = null;
    /** Motion: the page as last drawn, the leaf waiting to turn, the cover waiting to swing. */
    #snap = null; #leaf = null; #lid = false; #firstLook = null; #drawLook = null; #veiledNow = false; #penName = null; #tabWas = null; #tallyRows = null; #rowKeys = null; #lookSig = null; #wash = null; #beat = null; #shutting = null;
    /** The book's title: the GM's where set, else its own. */
    get title() { return B.lookNow?.().title || B.t("BESTIARY.Title"); }

    async _prepareContext() {
      this.#keepDrafts();
      this.seen ??= B.seenNow();
      const book = B.getBook();
      const isGM = !!game.user?.isGM;
      const kinds = B.kindsFor(book, { isGM });
      // A page that went (removed, folded, a book loaded) leaves the book open at the contents.
      if (!this.selected || !kinds.some((k) => k.key === this.selected)) { if (this.tab === "creatures") { this.tab = "contents"; this.leaf = 0; this.drawer = false; } this.selected = kinds[0]?.key ?? null; }
      const ctx = B.bookModel(book, { ...B.viewOptions(this.selected), isGM, viewerId: game.user?.character?.id ?? game.user?.id ?? null,
        selected: this.selected, tab: this.tab, search: this.search, importing: this.importing, pages: this.pages, leaf: this.leaf,
        single: this.single, drawer: this.drawer,
        dossiers: isGM && this.drawer && this.selected ? (B.dossiersFor?.(this.selected) ?? []) : [],
        look: B.lookNow(), fonts: B.fontNames(), lookNote: this.lookNote, ready: this.ready ?? {}, tallyFilter: this.tallyFilter, faceOf: (id) => game.actors?.get?.(id)?.img ?? null, books: this.books ?? [], seen: this.seen, editing: this.editingNote, before: isGM ? B.bookBefore() : null, lookBefore: isGM ? B.lookBefore() : null, told: B.toldNow, filters: [...this.filters], fightKeys: B.fightKeys?.(game.combat,
          isGM) ?? [], recall: B.setting("recall") ?? "approve",
      });
      this.#plan = ctx.plan; this.#at = ctx.at;
      // A page the viewer may not see yet (a mystery, a sound) is read without being seen: it is drawn in once that lifts.
      this.#veiledNow = !!ctx.entry?.unknown;
      if (ctx.at && this.leaf !== "last") this.leaf = ctx.at.leaf;
      return ctx;
    }

    async _onFirstRender(context, options) {
      await super._onFirstRender?.(context, options);
      // Opened to fit this screen (0.50.0, pick A), unless the player turned it off: the whole book scaled into the free space.
      if (B.setting("fitScreen") !== false) { const at = B.fitPosition(B.screenRoom()); if (at) this.setPosition(at); }
      else if ((this.position?.scale ?? 1) !== 1) this.setPosition({ scale: 1 });
      this.#lid = B.motionLevel() === "all" && !this.shut; this.#snap = null; this.#beat = null;
      // The pages are cut to the window: a new size lays them out again (the text may take more or fewer pages).
      if (globalThis.ResizeObserver && this.element) {
        this.#resize = new ResizeObserver(() => {
          const book = this.element?.querySelector?.(".bk-book"); if (!book) return;
          const size = `${Math.round(book.clientWidth / 8)}x${Math.round(book.clientHeight / 8)}`;
          if (size === this.#sized) return; const first = this.#sized === null; this.#sized = size; if (first) return;
          clearTimeout(this._resizeTimer);
          // A redraw would take the cover board away mid-swing: wait until it has landed.
          const later = () => { if (!this.rendered) return; if (this.element?.querySelector?.(".bk-boarding")) this._resizeTimer = setTimeout(later, 300); else this.render(); };
          this._resizeTimer = setTimeout(later, 180);
        });
        this.#resize.observe(this.element);
      }
      // A turn with the arrow keys, wherever the focus is in the book except a field; Escape shuts the drawer.
      this.element?.addEventListener("keydown", (ev) => {
        if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey) return;
        const field = ev.target?.closest?.("input, textarea, select, [contenteditable]");
        if (this.shut && !field && ["Enter", " ", "ArrowLeft", "ArrowRight"].includes(ev.key)) { ev.preventDefault(); this.openCover(); return; }
        if (ev.key === "Escape" && this.drawer && !field) { ev.preventDefault(); this.drawer = false; this.render(); return; }
        if (field || (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight")) return;
        ev.preventDefault(); BestiaryApp.onTurn.call(this, ev, { dataset: { dir: ev.key === "ArrowLeft" ? "-1" : "1" } });
      });
    }

    /** The book shuts: the cover folds over the pages, then the window goes. A calm book (motion off or marks only) just closes. */
    async close(options = {}) {
      if (this.#shutting) return this.#shutting;
      const shell = this.element?.querySelector?.(".bk");
      this.#savePlace(true);
      if (!this.rendered || options?.animate === false || B.motionLevel() !== "all" || !shell || this.shut) return super.close(options);
      this.#shutting = (async () => {
        // The front board swings back over the spine and lands on the pages (the owner's pick A); then the window goes.
        const book = shell.querySelector(".bk-book");
        if (book) { this.drawer = false; shell.querySelector(".bk-drawer")?.remove(); book.append(...B.coverBoard({ title: this.title, look: B.lookNow(), left: book.querySelector(".bk-left"), single: this.single, shutting: true })); book.classList.add("bk-boarding"); }
        B.sound?.("shut");
        await new Promise((done) => setTimeout(done, 760));
        return super.close({ ...options, animate: false });
      })();
      try { return await this.#shutting; } finally { this.#shutting = null; }
    }

    /** Closing the book is when "last opened" moves: next time, anything changed since now is new. */
    _onClose(options) { super._onClose?.(options); this.#resize?.disconnect?.(); this.#resize = null; this.#sized = null; this.drawer = false; if (this.seen) B.saveSeen({ at: new Date().toISOString(), keys: this.seen.keys ?? {}, veiled: this.seen.veiled ?? {} }); this.seen = null; this.#scrolledTo = null; B.markButton(); }

    /** A field's draft key: the Look and Import pages' fields stand alone; a page's note, alias and GM note belong to that page. */
    #draftId(id) { return /^bk-(l-|f-|import)/.test(id) ? id : `${this.selected}|${id}`; }
    #keepDrafts() {
      const root = this.element; if (!root?.querySelectorAll) return;
      for (const el of root.querySelectorAll("textarea[id], input[id]")) {
        if (el.type === "file" || el.id === "bk-search") continue;
        const id = this.#draftId(el.id);
        const changed = el.type === "checkbox" ? el.checked !== el.defaultChecked : el.value !== el.defaultValue;
        if (changed) this.#drafts[id] = el.type === "checkbox" ? { checked: el.checked } : { value: el.value }; else delete this.#drafts[id];
      }
      const a = root.ownerDocument?.activeElement;
      this.#focus = a && root.contains(a) && a.id ? { id: a.id, start: a.selectionStart ?? null, end: a.selectionEnd ?? null } : null;
    }
    #restoreDrafts() {
      const root = this.element; if (!root?.querySelectorAll) return;
      for (const el of root.querySelectorAll("textarea[id], input[id]")) {
        const id = this.#draftId(el.id), d = this.#drafts[id]; if (!d) continue;
        if (el.type === "checkbox") { if (el.defaultChecked === d.checked) delete this.#drafts[id]; else el.checked = d.checked; }
        else if (el.defaultValue === d.value) delete this.#drafts[id]; else el.value = d.value;
      }
      const f = this.#focus; this.#focus = null; if (!f) return;
      const el = root.querySelector(`#${CSS.escape(f.id)}`); if (!el || el.closest?.(".bk-p-flow")) return;
      try { el.focus({ preventScroll: true }); if (f.start !== null && typeof el.setSelectionRange === "function") el.setSelectionRange(f.start, f.end ?? f.start); } catch { /* a field that takes no caret */ }
    }
    /** Forget drafts on purpose: the field was saved or reset, so what it shows now is right. */
    #dropDrafts(test) { for (const id of Object.keys(this.#drafts)) if (test(id)) delete this.#drafts[id]; }

    /** The contents narrowed in place as the viewer types: rows and kinds hide and the pages are laid out again; nothing redraws, the caret stays. */
    #filterIndex() {
      const root = this.element; if (!root?.querySelectorAll) return;
      const q = String(this.search ?? "").trim().toLowerCase(), on = [...this.filters];
      let hits = 0;
      const rows = root.querySelectorAll(".bk-p-row[data-key]");
      for (const row of rows) { const f = (row.dataset.filters ?? "").split(" "); const hit = (!q || (row.dataset.search ?? "").includes(q)) && on.every((x) => f.includes(x)); row.hidden = !hit; if (hit) hits++; }
      for (const label of root.querySelectorAll(".bk-p-group[data-group]")) label.hidden = ![...rows].some((r) => r.dataset.group === label.dataset.group && !r.hidden);
      const none = root.querySelector(".bk-nohit"); if (none) none.hidden = hits > 0 || !rows.length;
      if (this.tab === "contents") this.#paginate({ store: false });
    }
    /** True when the contents show only some kinds (a search or a chip). */
    #filtered() { return !!String(this.search ?? "").trim() || this.filters.size > 0; }
    /**
     * Lay the open section's text out on its pages (B.paginate) and show the leaf the book lies open at. The page count is kept
     * for the plan's folios; a count that changed redraws once, so the page numbers, the turns and the contents agree. The
     * contents are always counted whole, so a search never moves a folio.
     */
    #paginate({ store = true } = {}) {
      const root = this.element?.querySelector?.(".bk"); if (!root || !B.paginate) return null;
      const id = this.#at?.id; if (!id) return null;
      let count = null;
      if (this.tab === "contents" && this.#filtered()) {
        const hidden = [...root.querySelectorAll(".bk-p-flow [hidden], .bk-p-text [hidden]")].filter((el) => el.matches(".bk-p-row, .bk-p-group, .bk-nohit"));
        const nohit = root.querySelector(".bk-nohit"), nohitWas = nohit?.hidden;
        for (const el of hidden) el.hidden = false; if (nohit) nohit.hidden = true;
        count = B.paginate(root, { leaf: 0, single: this.single, place: false })?.pages ?? null;
        for (const el of hidden) el.hidden = true; if (nohit) nohit.hidden = nohitWas;
      }
      const res = B.paginate(root, { leaf: this.leaf, single: this.single });
      if (!res) return null;
      this.leaf = res.leaf; this.#liveLeaves = res.leaves;
      count ??= res.pages;
      if (store && this.pages[id] !== count) { this.pages[id] = count; return { changed: true }; }
      return { changed: false };
    }
    /** Arrow keys walk the index, Enter or Space opens the row under the caret. */
    #indexKeys(ev) {
      const rows = [...(this.element?.querySelectorAll?.(".bk-p-text .bk-p-row:not([hidden])") ?? [])];
      const at = rows.indexOf(ev.target.closest?.(".bk-p-row"));
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        const next = rows[at < 0 ? 0 : Math.min(rows.length - 1, Math.max(0, at + (ev.key === "ArrowDown" ? 1 : -1)))];
        if (next) { ev.preventDefault(); next.focus(); }
      } else if ((ev.key === "Enter" || ev.key === " ") && at >= 0) { ev.preventDefault(); const row = rows[at]; if (row.dataset.key) BestiaryApp.onPick.call(this, ev, row); else BestiaryApp.onTab.call(this, ev, row); }
      else if (ev.key === "Escape" && this.search) { ev.preventDefault(); this.search = ""; const input = this.element?.querySelector?.("#bk-search"); if (input) { input.value = ""; input.focus(); } this.#filterIndex(); }
    }
    /** The page under the viewer's eyes is read: its mark goes, and stays gone. */
    #markRead() {
      if (!this.seen || this.tab !== "creatures" || !this.selected) return;
      if (!this.element?.querySelector?.(".bk-p-plate[data-fresh]")) return;
      this.element.querySelector(".bk-p-plate").removeAttribute("data-fresh");
      const read = B.readPage(this.seen, this.selected, { veiled: this.#veiledNow });
      if (read.first) this.#firstLook = this.selected;
      // The page is drawn in once: the first time this viewer reads it while they may see the creature (0.46.0).
      if (read.draws) this.#drawLook = this.selected;
      this.seen = read.seen;
      B.saveSeen(this.seen);
    }
    /** The Look page shows itself: every change previews on this book at once; Keep makes it everyone's. */
    #previewLook() {
      const look = this.#readLook();
      B.applyLook(this.element, look);
      const bar = this.element?.querySelector?.(".window-title"); if (bar) bar.textContent = look.title || B.t("BESTIARY.Title");
      const h3 = this.element?.querySelector?.('.bk[data-section="contents"] .bk-p-head .bk-p-title'); if (h3) h3.textContent = look.heading || B.t("BESTIARY.Index.Title");
      const note = this.element?.querySelector?.(".bk-preview"); if (note) note.hidden = false;
    }

    /** The right page as it stands, kept to turn over once the next page is drawn. */
    #liftLeaf(back = false) {
      if (B.motionLevel() !== "all" || this.single) return;
      const page = this.element?.querySelector?.(".bk-right"); if (!page) return;
      const leaf = page.cloneNode(true);
      leaf.className = "bk-leaf front"; leaf.inert = true;
      for (const el of leaf.querySelectorAll("[id]")) el.removeAttribute("id");
      for (const svg of leaf.querySelectorAll(".bk-pen-svg")) svg.remove();
      for (const pen of leaf.querySelectorAll(".bk-pen-on")) pen.classList.remove("bk-pen-on");
      for (const el of leaf.querySelectorAll(".bk-press, .bk-ping")) el.classList.remove("bk-press", "bk-ping");
      this.#leaf = { leaf, top: page.querySelector(".bk-scroll")?.scrollTop ?? 0, back };
    }
    /** A row new to the index since the last draw, with the book open: a drop of ink lands at its portrait and spreads to show it. */
    #playNewRows(level) {
      const rows = [...(this.element?.querySelectorAll?.(".bk-p-row[data-key]") ?? [])], was = this.#rowKeys;
      this.#rowKeys = this.tab === "contents" && rows.length ? new Set(rows.map((r) => r.dataset.key)) : null;
      if (!was || !this.#rowKeys || level !== "all") return;
      for (const r of rows) if (!was.has(r.dataset.key)) r.classList.add("bk-inkdrop");
    }
    /** The world's look is about to change under an open book: keep the page as it stands, in its old look, to wash away. */
    prepWash() {
      const sig = JSON.stringify(B.lookNow()), content = this.element?.querySelector?.(".window-content");
      if (!this.#lookSig || sig === this.#lookSig || !content || B.motionLevel() !== "all") return;
      const shell = document.createElement("div");
      shell.className = "the-bestiary bk-washlayer";
      B.applyLook(shell, JSON.parse(this.#lookSig));
      const copy = content.cloneNode(true); copy.inert = true;
      for (const el of copy.querySelectorAll("[id]")) el.removeAttribute("id");
      shell.append(copy);
      for (const [k, v] of [["left", content.offsetLeft], ["top", content.offsetTop], ["width", content.offsetWidth], ["height", content.offsetHeight]]) shell.style[k] = `${v}px`;
      this.#wash = shell;
    }
    /** The Tally counts up as it opens; after that a kill bumps its number and a hero who passes another moves up. */
    #playTally(level) {
      const was = this.#tabWas, before = this.#tallyRows; this.#tabWas = this.tab;
      const root = this.element; if (this.tab !== "tally" || !root?.querySelector) { this.#tallyRows = null; return; }
      const numbers = (el) => [...el.querySelectorAll(".num, .bk-num")].map((td) => td.textContent.trim());
      const rows = [...root.querySelectorAll(".bk-p-rank[data-filter], .bk-hero[data-filter]")], totals = [...root.querySelectorAll(".bk-totals .v")];
      this.#tallyRows = { rows: new Map(rows.map((r) => [r.dataset.filter, { top: r.offsetTop, nums: numbers(r) }])), totals: totals.map((v) => v.textContent.trim()) };
      if (was !== "tally" || !before) {
        if (level !== "all") return;
        const cells = [...totals, ...root.querySelectorAll(".bk-p-rank:not(.bk-p-rankhead) .num, .bk-hero .bk-num")].filter((c) => /^\d+$/.test(c.textContent.trim())).map((c) => ({ c,
          to: Number(c.textContent) }));
        const start = performance.now(), run = (now) => {
          const p = Math.min(1, (now - start) / 900), eased = 1 - (1 - p) ** 3;
          for (const { c, to } of cells) c.textContent = String(Math.round(eased * to));
          if (p < 1) requestAnimationFrame(run);
        };
        for (const { c } of cells) c.textContent = "0";
        requestAnimationFrame(run);
        return;
      }
      const bump = (el) => el.animate?.([{ transform: "scale(1)" }, { transform: "scale(1.45)", offset: .4 }, { transform: "scale(1)" }], { duration: 500, easing: "ease-out" });
      totals.forEach((v, i) => { if (v.textContent.trim() !== before.totals[i]) bump(v); });
      for (const r of rows) {
        const old = before.rows.get(r.dataset.filter); if (!old) continue;
        const now = numbers(r);
        [...r.querySelectorAll(".num, .bk-num")].forEach((td, i) => { if (now[i] !== old.nums[i]) bump(td); });
        const moved = old.top - r.offsetTop;
        if (Math.abs(moved) > 2) r.animate?.([{ transform: `translateY(${moved}px)` }, { transform: "none" }], { duration: 420, delay: 500, easing: "ease-out", fill: "backwards" });
      }
    }
    /**
     * A page new to this viewer is drawn in (the portrait by the pen, the name letter by letter, the band's seal); otherwise the
     * pen writes a name that just changed, or the name of a page still veiled read for the first time, then the line under it.
     */
    #playPen(wait, level) {
      const pen = this.tab === "creatures" ? this.element?.querySelector?.(".bk-p-name .bk-pen") : null;
      const after = pen ? { key: this.selected,
        name: pen.textContent } : null, before = this.#penName, first = !!after && this.#firstLook === after.key, draws = !!after && this.#drawLook === after.key;
      this.#penName = after; this.#firstLook = null; this.#drawLook = null;
      if (level !== "all") return;
      if (draws) { B.drawPage(pen.closest(".bk-p-plate"), { wait }); return; }
      if (!B.penWrites({ first, before, after })) return;
      B.penName(pen, { wait });
      const under = pen.closest(".bk-p-plate")?.querySelector(".bk-p-kind");
      if (under) { under.setAttribute("data-fx", "paint"); under.style.setProperty("--w", `${wait + 1.5}s`); }
    }
    /** The demo call's page-drawn moment, on the creature page lying open. Nothing in the book or in anyone's reading changes. */
    demoDraw() { const plate = this.rendered && this.tab === "creatures" ? this.element?.querySelector?.(".bk-p-plate") : null; return plate ? B.drawPage(plate) : Promise.resolve(false); }
    /** The demo call's ring, on the open page's seals. */
    demoPing() { const seals = this.rendered && this.tab === "creatures" ? [...(this.element?.querySelectorAll?.(".bk-page .bk-p-text .bk-p-rubric:not(.lock) .bk-p-seal") ?? [])] : []; return seals.filter((el) => B.pingDot(el)).length; }
    /**
     * The shut book (0.53.0, the owner's pick A): the front board lies alone on a dark desk, centred over the pages, the
     * title painted on it as on every look's cover. It is a button: a press, Enter, Space or an arrow opens it.
     */
    #layCover() {
      const book = this.element?.querySelector?.(".bk-book");
      if (!book || !this.shut) return;
      book.querySelectorAll(".bk-shut-part").forEach((el) => el.remove());
      const desk = document.createElement("div"); desk.className = "bk-desk bk-shut-part";
      const [voidPart, sweep, board] = this.single ? [null, null, ...B.coverBoard({ title: this.title, look: B.lookNow(), single: true })]
        : B.coverBoard({ title: this.title, look: B.lookNow(), left: book.querySelector(".bk-left"), single: false });
      board.classList.remove("opening"); board.classList.add("shut", "bk-shut-part");
      board.removeAttribute("aria-hidden"); board.setAttribute("role", "button"); board.tabIndex = 0;
      board.setAttribute("aria-label", B.t("BESTIARY.Cover.Label", { title: this.title }));
      board.addEventListener("click", () => this.openCover());
      const hint = document.createElement("div"); hint.className = "bk-cover-hint bk-shut-part"; hint.textContent = B.t("BESTIARY.Cover.Hint");
      for (const part of [voidPart, sweep]) { if (!part) continue; part.classList.remove("opening"); part.classList.add("bk-shut-part", "waiting"); }
      book.classList.add("bk-is-shut");
      book.append(desk, ...[voidPart, sweep].filter(Boolean), board, hint);
      for (const el of book.children) if (!el.classList.contains("bk-shut-part")) el.inert = true;
      // The cover takes the focus only from nothing, the book itself or its own button, never from chat or a sheet.
      const a = document.activeElement;
      if (!a || a === document.body || this.element.contains(a) || a.closest?.(`[data-tool="${B.ID}"]`)) board.focus({ preventScroll: true });
    }
    /** The cover opens: the board slides from the middle of the desk onto the right page, then swings over the spine. */
    openCover({ swing = true } = {}) {
      if (!this.shut) return;
      this.shut = false;
      const book = this.element?.querySelector?.(".bk-book");
      if (!book) return;
      for (const el of book.children) el.inert = false;
      book.classList.remove("bk-is-shut");
      const parts = [...book.querySelectorAll(".bk-shut-part")];
      const board = book.querySelector(".bk-board.shut");
      if (!swing || B.motionLevel() !== "all" || !board) { parts.forEach((el) => el.remove()); this.#playPen(0, B.motionLevel()); return; }
      book.querySelector(".bk-cover-hint")?.remove();
      book.classList.add("bk-boarding");
      board.classList.add("sliding"); book.querySelector(".bk-desk")?.classList.add("going");
      setTimeout(() => {
        board.classList.remove("shut", "sliding"); board.classList.add("opening");
        for (const el of book.querySelectorAll(".bk-board-void.waiting, .bk-board-sweep.waiting")) { el.classList.remove("waiting"); el.classList.add("opening"); }
        book.querySelector(".bk-desk")?.remove();
        B.sound?.("cover");
        this.#playPen(1.3, B.motionLevel());
      }, 380);
      setTimeout(() => { for (const el of parts) el.remove(); book.classList.remove("bk-boarding"); }, 380 + 1300);
    }
    /** Where this reader has the book open, kept on their user a moment after it settles and when it closes. */
    #savePlace(now = false) {
      clearTimeout(this.#placeTimer);
      const save = () => {
        const place = B.placeFrom({ tab: this.tab, selected: this.tab === "creatures" ? this.selected : null, leaf: Number.isInteger(this.leaf) ? this.leaf : 0 }, { isGM: !!game.user?.isGM });
        const sig = JSON.stringify(place); if (!place || sig === this.#placeSaved) return;
        this.#placeSaved = sig;
        game.user?.setFlag?.(B.ID, "place", place)?.catch?.((err) => B.warn("place", err));
      };
      if (now) save(); else this.#placeTimer = setTimeout(save, 1500);
    }
    /** Back to where this reader last had the book open (their user's flag), once a session; the contents otherwise. */
    restorePlace() {
      const place = B.placeFrom(game.user?.getFlag?.(B.ID, "place"), { isGM: !!game.user?.isGM }); if (!place) return;
      this.#placeSaved = JSON.stringify(place);
      this.tab = place.tab; this.leaf = place.leaf; if (place.selected) this.selected = place.selected;
    }
    /** What moves after a draw: the cover, the turning leaf, and whatever just landed on the open page. Each runs once, on its event. */
    #playMotion() {
      const root = this.element; if (!root?.querySelector) return;
      const snap = B.pageSnap(B.getBook(), this.selected, { isGM: !!game.user?.isGM }), before = this.#snap, level = B.motionLevel();
      this.#snap = snap;
      const leaf = this.#leaf, lid = this.#lid; this.#leaf = null; this.#lid = false;
      if (level === "off") { this.#firstLook = null; this.#drawLook = null; return; }
      const book = root.querySelector(".bk-book");
      if (lid && book) {
        // The cover opens (the owner's pick A): the front board lies over the right page, swings over the spine and lands on
        // the left, and its inside is the left page. The left page waits in the dark until the board covers it.
        const parts = B.coverBoard({ title: this.title, look: B.lookNow(), left: root.querySelector(".bk-left"), single: this.single });
        book.classList.add("bk-boarding"); book.append(...parts); B.sound?.("cover");
        setTimeout(() => { for (const p of parts) p.remove(); book.classList.remove("bk-boarding"); }, 1300);
      } else if (leaf && book) {
        const back = document.createElement("div"); back.className = `bk-leaf ${leaf.back ? "rlift" : "back"}`; B.sound?.("page");
        if (leaf.back) leaf.leaf.className = "bk-leaf rold";
        book.append(leaf.leaf, back);
        const scroll = leaf.leaf.querySelector(".bk-scroll"); if (scroll) scroll.scrollTop = leaf.top;
        // Turning back, the left page lifts over the spine and the new right page lands on what it covers.
        const land = leaf.back ? root.querySelector(".bk-right")?.cloneNode(true) : null;
        if (land) {
          land.className = "bk-leaf rland"; land.inert = true;
          for (const el of land.querySelectorAll("[id]")) el.removeAttribute("id");
          if (this.#firstLook === this.selected) land.querySelector(".bk-p-name .bk-pen")?.classList.add("bk-pen-on");
          book.append(land);
          setTimeout(() => leaf.leaf.remove(), 330);
        }
        setTimeout(() => { leaf.leaf.remove(); back.remove(); land?.remove(); }, 760);
      }
      const news = B.pageNews(before, snap);
      this.#playNewRows(level);
      if (!this.shut) this.#playPen(lid ? 1.3 : (leaf ? (leaf.back ? .75 : .4) : 0), level);
      this.#playTally(level);
      // A new deed slides into the top of the log, when the whole log is showing.
      if (this.tab === "tally" && news.deed && !this.tallyFilter) root.querySelector(".bk-p-text .bk-p-log")?.setAttribute("data-fx", "slide");
      // The contents: a kind that learned a band has its seal pressed.
      if (this.tab === "contents") for (const [key, band] of news.dots) root.querySelector(`.bk-p-row[data-key="${CSS.escape(key)}"] .bk-p-seal.${band}`)?.setAttribute("data-fx", "dot");
      if (this.tab !== "creatures") { this.#beat = null; return; }
      // A bounty filled (Grand Bazaar's proof turned in, or one more slain for the GM's own) or a trophy newly kept: the seal lands.
      const beat = { key: this.selected, on: root.querySelectorAll(".bk-want .bk-diamonds i.on").length, trophy: !!root.querySelector(".bk-trophy") }, was = this.#beat;
      this.#beat = beat;
      if (was?.key === beat.key) {
        if (beat.on > was.on) { root.querySelectorAll(".bk-want .bk-diamonds i.on")[beat.on - 1]?.setAttribute("data-fx", "seal"); B.sound?.("stamp", { delay: 0.2 }); }
        if (beat.trophy && !was.trophy) { root.querySelector(".bk-trophy")?.setAttribute("data-fx", "seal"); B.sound?.("stamp", { delay: 0.2 }); }
      }
      // Got away: the mark is drawn with the pen.
      if (news.away) { root.querySelector(".bk-p-away")?.setAttribute("data-fx", "away"); B.sound?.("pen", { delay: 0.1, dur: 0.5 }); }
      if (news.kill || news.stamps.length) B.sound?.("stamp", { delay: 0.35 });
      if (news.bands.length || news.notes.length) B.sound?.("blot", { delay: 0.25 });
      if (news.kill) { root.querySelector(".bk-p-plate")?.setAttribute("data-fx", "kill"); for (const tally of root.querySelectorAll(".bk-p-tally .bk-marks svg:last-of-type, .bk-p-tally .bk-stick svg")) [...tally.querySelectorAll("path")].at(-1)?.classList.add("new"); }
      for (const id of news.stamps) root.querySelector(`.bk-p-text .bk-p-note[data-id="${CSS.escape(id)}"]`)?.setAttribute("data-fx", "stamp");
      for (const band of news.bands) {
        // A band's text is several blocks on the page (its heading, lines, lore, who told it), maybe over the leaf.
        const blocks = [...root.querySelectorAll(`.bk-p-text [data-band="${band}"]`)]; if (!blocks.length) continue;
        for (const b of blocks) b.setAttribute("data-fx", "band");
        const sec = blocks.find((b) => b.classList.contains("bk-p-by")) ?? blocks.at(-1);
        const lines = blocks.filter((b) => b.matches(".bk-p-fact, .bk-p-lore"));
        // The first three lines go on wet with the pen; the rest dry in quicker, so a long band never drags past its moment.
        const wait = (i) => (i < 3 ? .3 + i * .45 : 1.2 + Math.min((i - 2) * .25, 1.2));
        lines.forEach((line, i) => { line.style.setProperty("--w", `${wait(i)}s`); if (i >= 3) line.classList.add("bk-dry-in"); });
        const name = sec.querySelector(".bk-sig .bk-pen"), signed = (lines.length ? wait(lines.length - 1) : 0) + .75;
        if (name) { sec.querySelector(".bk-sig").style.setProperty("--w", `${signed + .9}s`); if (level === "all") B.penName(name, { wait: signed, step: .08 }); }
      }
      for (const id of news.notes) root.querySelector(`.bk-p-text .bk-p-note[data-id="${CSS.escape(id)}"]`)?.setAttribute("data-fx", "write");
      // Known in full: the three dots fill one after another and a line draws under the name, then goes.
      if (news.full) {
        [...root.querySelectorAll(".bk-p-text .bk-p-rubric .bk-p-seal")].forEach((dot, i) => { dot.setAttribute("data-fx", "dot"); dot.style.setProperty("--d", `${i * .25}s`); });
        const line = document.createElement("span"); line.className = "bk-known-line";
        root.querySelector(".bk-p-name")?.after(line); setTimeout(() => line.remove(), 2600);
      }
    }

    _onRender() {
      // The GM's look: its variables on the element, its switched-off props as classes.
      const look = B.lookNow();
      if (this.element) {
        B.applyLook(this.element, look);
        this.element.classList.toggle("bk-still", B.motionLevel() !== "all");
        // A new look washes in over the old one, left to right.
        this.#lookSig = JSON.stringify(look);
        if (this.#wash) { const w = this.#wash; this.#wash = null; this.element.append(w); setTimeout(() => w.remove(), 1000); }
        const bar = this.element.querySelector?.(".window-title"); if (bar && bar.textContent !== this.title) bar.textContent = this.title;
        this.element.querySelector?.("#bk-look-file")?.addEventListener("change", (ev) => BestiaryApp.onLookFileLoad.call(this, ev));
      }
      // A narrow window shows one page at a time; the pages are laid out for whichever it is.
      const shell = this.element?.querySelector?.(".bk");
      const single = !!shell && shell.clientWidth > 0 && shell.clientWidth < 640;
      if (shell && single !== this.single && this.#redraws < 3) { this.single = single; this.#redraws++; this.render(); return; }
      // The section's text on its pages. A page count that moved redraws once so the folios agree (fonts still loading lay it out again).
      const laid = this.#paginate();
      if (laid?.changed && this.#redraws < 3) { this.#redraws++; this.render(); return; }
      this.#redraws = 0;
      if (globalThis.document?.fonts?.status === "loading") document.fonts.ready.then(() => { if (this.rendered && this.#paginate()?.changed) this.render(); });
      this.#restoreDrafts();
      const input = this.element?.querySelector?.("#bk-search");
      input?.addEventListener("input", (ev) => {
        this.search = ev.target.value;
        if (this.shut) this.openCover({ swing: false });
        // Finding a creature opens the contents, narrowed as the viewer types.
        if (this.tab !== "contents") { this.#liftLeaf(true); this.tab = "contents"; this.leaf = 0; this.drawer = false; this.render(); return; }
        this.leaf = 0; this.#filterIndex();
      });
      input?.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter") { const row = this.element?.querySelector?.(".bk-p-text .bk-p-row[data-key]:not([hidden])"); if (row) { ev.preventDefault(); BestiaryApp.onPick.call(this, ev, row); } return; }
        if (ev.key === "ArrowDown" || ev.key === "Escape") this.#indexKeys(ev);
      });
      this.element?.querySelector?.(".bk-left")?.addEventListener("keydown", (ev) => { if (ev.target.closest?.(".bk-p-row")) this.#indexKeys(ev); });
      if (this.tab === "contents" && this.#filtered()) this.#filterIndex();
      this.#markRead();
      this.#playMotion();
      this.#layCover();
      this.#savePlace();
      B.markButton({ open: true });
      for (const row of this.element?.querySelectorAll?.(".bk-p-rank[data-filter], .bk-hero[data-filter]") ?? []) row.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); BestiaryApp.onTallyFilter.call(this, ev, row); } });
      this.element?.querySelector?.("#bk-alias")?.addEventListener("keydown", (ev) => { if (ev.key === "Enter") { ev.preventDefault(); BestiaryApp.onAliasSave.call(this); } });
      this.element?.querySelector?.("#bk-note")?.addEventListener("keydown", (ev) => { if (ev.key === "Enter" && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); BestiaryApp.onNoteSave.call(this); } });
      const lookPage = this.element?.querySelector?.(".bk-look");
      if (lookPage && game.user?.isGM) { lookPage.addEventListener("input", () => this.#previewLook()); lookPage.addEventListener("change", () => this.#previewLook()); }
      // The GM drops an actor from the sidebar onto the contents: in the book by rumour, before the party meets it.
      const idx = this.tab === "contents" ? this.element?.querySelector?.(".bk-book") : null;
      if (idx && game.user?.isGM) {
        idx.addEventListener("dragover", (ev) => { ev.preventDefault(); idx.classList.add("bk-drop"); });
        idx.addEventListener("dragleave", () => idx.classList.remove("bk-drop"));
        idx.addEventListener("drop", (ev) => { idx.classList.remove("bk-drop"); BestiaryApp.onDropActor.call(this, ev); });
      }
      // A picture dropped on the portrait (a web address, a path, or a Foundry image page) becomes the party's picture.
      const shot = this.element?.querySelector?.(".bk-p-shot");
      if (shot && this.selected && (game.user?.isGM || B.setting("playersDraw") !== false)) {
        shot.addEventListener("dragover", (ev) => { ev.preventDefault(); shot.classList.add("bk-drop"); });
        shot.addEventListener("dragleave", () => shot.classList.remove("bk-drop"));
        shot.addEventListener("drop", (ev) => { shot.classList.remove("bk-drop"); BestiaryApp.onDropPicture.call(this, ev); });
      }
      this.element?.querySelector?.("#bk-book-file")?.addEventListener("change", (ev) => BestiaryApp.onBookFileLoad.call(this, ev));
      if (this.tab === "look" && game.user?.isGM && !this.ready) B.readyLooks().then((ready) => { this.ready = ready; if (Object.keys(ready).length) this.render(); });
      if (this.tab === "import" && game.user?.isGM && !this.books) B.monsterBooks().then((books) => { this.books = books; if (books.length) this.render(); });
      // A picture that will not load becomes the pencil sketch, not an empty frame.
      for (const img of this.element?.querySelectorAll?.(".bk-p-shot img, .bk-p-mini img") ?? []) {
        const sketch = () => { img.parentElement?.classList.add("sketch"); img.remove(); };
        if (img.complete && img.naturalWidth === 0) sketch(); else img.addEventListener("error", sketch, { once: true });
      }
      // The drawer opens with its first field ready, the way a dialog would.
      if (this.drawer && this.#drawerOpened) { this.#drawerOpened = false; this.element?.querySelector?.(".bk-d-body button, .bk-d-body textarea")?.focus?.({ preventScroll: true }); }
    }

    /** Who a note is from: the user's character where they have one. */
    static #me() { return { by: game.user?.character?.id ?? game.user?.id ?? null, byName: game.user?.character?.name ?? game.user?.name ?? "" }; }

    /** Go to a section from the strip or the contents: the pages turn the way a book would, back or on. */
    static onTab(ev, el) { BestiaryApp.goTo.call(this, el.dataset.tab, 0); }
    /** Open the book at a section ("contents", a creature's key, "notes", ...) and leaf, turning the pages there. */
    static goTo(id, leaf = 0) {
      if (this.shut) { this.shut = false; this.#lid = B.motionLevel() === "all"; }
      const toTab = B.sectionOf(this.#plan, id)?.kind === "creature" ? "creatures" : id, here = this.#at;
      if (here && (here.id !== id || here.leaf !== leaf)) this.#liftLeaf(B.turnsBackTo(this.#plan, here.id, here.leaf, id, leaf === "last" ? 1e9 : leaf));
      if (toTab === "creatures") this.selected = id;
      if (toTab !== this.tab || (toTab === "creatures" && here?.id !== id)) this.drawer = false;
      this.tab = toTab; this.leaf = leaf;
      if (this.tab !== "import") this.importing.plan = null; if (this.tab !== "look") this.lookNote = "";
      this.render();
    }
    /** One turn back or on, from the strip, a page's corner, its foot or the arrow keys. */
    static onTurn(ev, el) {
      if (this.shut) { this.openCover(); return; }
      const dir = Number(el?.dataset?.dir) < 0 ? -1 : 1, at = this.#at; if (!at) return;
      // The contents narrowed by a search end at their last leaf on screen, wherever the whole contents would.
      if (dir > 0 && at.kind === "contents" && this.#filtered() && this.#liveLeaves && this.leaf >= this.#liveLeaves - 1) { const next = B.sectionOf(this.#plan, "contents") && this.#plan.sections[1]; if (next) BestiaryApp.goTo.call(this, next.id, 0); return; }
      const to = B.turnFrom(this.#plan, at.id, at.leaf, dir, { single: this.single }); if (!to) return;
      BestiaryApp.goTo.call(this, to.id, to.leaf === B.leavesOf(B.sectionOf(this.#plan, to.id), { single: this.single }) - 1 && dir < 0 && to.id !== at.id ? "last" : to.leaf);
    }
    /** The open page's tools: a paper drawer over the right page, never on the paper itself. */
    static onDrawer() { this.drawer = !this.drawer; this.#drawerOpened = this.drawer; this.render(); }
    /** The look as the page's form holds it. */
    #readLook() {
      const f = this.element; const v = (id) => f?.querySelector?.(`#bk-l-${id}`)?.value ?? "";
      const out = { ...B.lookNow() };
      for (const k of ["title", "heading", "style", "motion", ...B.LOOK_FIELDS.pictures, ...B.LOOK_FIELDS.fonts, ...B.LOOK_FIELDS.colours]) out[k] = v(k);
      for (const k of B.LOOK_FIELDS.switches) out[k] = !!f?.querySelector?.(`#bk-l-${k}`)?.checked;
      for (const k of ["paperScale", "coverScale"]) out[k] = Number(v(k)) || B.LOOK_DEFAULTS[k];
      return B.lookOf(out);
    }
    static async onLookSave() {
      if (!game.user?.isGM) return;
      await game.settings.set(B.ID, "look", B.lookFile(this.#readLook()));
      this.lookNote = B.t("BESTIARY.Look.Saved"); this.render();
    }
    static async onLookReset() {
      if (!game.user?.isGM) return;
      this.#dropDrafts((id) => id.startsWith("bk-l-"));
      const kept = await B.keepLook(this.ready ?? {});
      await game.settings.set(B.ID, "look", {});
      this.lookNote = B.t(kept ? "BESTIARY.Look.ResetKept" : "BESTIARY.Look.ResetDone"); this.render();
    }
    /** Put my look back: the GM's own look, kept from before the last press that replaced it. */
    static async onLookBack() {
      if (!game.user?.isGM) return;
      this.#dropDrafts((id) => id.startsWith("bk-l-"));
      if (await B.lookBack(this.ready ?? {})) this.lookNote = B.t("BESTIARY.Look.BackDone");
      this.render();
    }
    static onLookBrowse(ev, el) {
      const field = el.dataset.field; const input = this.element?.querySelector?.(`#bk-l-${field}`); if (!input) return;
      const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
      try { new FP({ type: "image", current: input.value, callback: (path) => { input.value = path; input.dispatchEvent(new Event("input", { bubbles: true })); } }).render(true); }
      catch (err) { B.warn("look browse", err); }
    }
    static onLookClear(ev, el) { const input = this.element?.querySelector?.(`#bk-l-${el.dataset.field}`); if (input) { input.value = ""; input.dispatchEvent(new Event("input", { bubbles: true })); } }
    static onLookFileSave() {
      foundry.utils.saveDataToFile(JSON.stringify(B.lookFile(this.#readLook()), null, 2), "application/json", "bestiary-look.json");
      this.lookNote = B.t("BESTIARY.Look.FileSaved"); this.render();
    }
    static async onLookFileLoad(ev) {
      const file = ev?.target?.files?.[0]; if (!file) { this.element?.querySelector?.("#bk-look-file")?.click(); return; }
      const text = await file.text();
      const { look, error } = B.parseLook(text);
      if (!look) { this.lookNote = B.t("BESTIARY.Look.FileBad", { error }); this.render(); return; }
      this.#dropDrafts((id) => id.startsWith("bk-l-"));
      const kept = await B.keepLook(this.ready ?? {});
      await game.settings.set(B.ID, "look", B.lookFile(look));
      this.lookNote = B.t("BESTIARY.Look.FileLoaded", { name: file.name }) + (kept ? ` ${B.t("BESTIARY.Look.Kept")}` : ""); this.render();
    }
    /** The link under the newest note goes down to all of them. */
    static onPeekNotes() {
      // The notes are on the page now; this only remains for old chat links.
    }
    /** A name on the Tally's left page narrows the log on the right; the same name again lets go. */
    static async onTallyFilter(ev, el) {
      const next = this.tallyFilter === el.dataset.filter ? null : el.dataset.filter;
      // Narrowing to one name, the entries that are not theirs fold shut first, one after another.
      if (next && B.motionLevel() === "all") {
        const at = next.indexOf(":"), type = next.slice(0, at), id = next.slice(at + 1);
        const items = [...(this.element?.querySelectorAll?.(".bk-p-text .bk-p-log") ?? [])];
        const gone = items.filter((li) => (type === "hero" ? li.dataset.hero : li.dataset.kind) !== id);
        gone.forEach((li, i) => { li.style.setProperty("--d", `${Math.min(i, 10) * .05}s`); li.classList.add("bk-fold"); });
        for (const when of this.element?.querySelectorAll?.(".bk-p-text .bk-tally-when") ?? []) { const mine = []; let el = when.nextElementSibling; while (el?.classList.contains("bk-p-log")) { mine.push(el); el = el.nextElementSibling; } if (mine.length && mine.every((li) => gone.includes(li))) when.classList.add("bk-fold"); }
        if (gone.length && gone.length < items.length) await new Promise((done) => setTimeout(done, 450 + Math.min(gone.length, 10) * 50));
      }
      this.tallyFilter = next; this.render();
    }
    /** The GM puts another name on a kill or a fall: any hero in the record, or any character a player owns, or no one. */
    static async onDeedEdit(ev, el) {
      if (!game.user?.isGM) return;
      const { key, list } = el.dataset, i = Number(el.dataset.i);
      const row = B.getBook().kinds[key]?.[list === "fell" ? "fell" : "slain"]?.[i]; if (!row) return;
      const now = list === "fell" ? row.whoName : row.byName, esc = foundry.utils.escapeHTML;
      const names = new Map([...(game.actors?.filter?.((a) => a.type === "character" && a.hasPlayerOwner && Number(a.system?.details?.level) > 0) ?? [])].map((a) => [a.name, a.id]));
      for (const h of B.tallyView(B.getBook(), { isGM: true }).heroes) if (!names.has(h.name)) names.set(h.name, h.id.startsWith("name:") ? "" : h.id);
      const options = [...names.keys()].sort().map((n) => `<option value="${esc(n)}" ${n === now ? "selected" : ""}>${esc(n)}</option>`).join("");
      const noOne = list === "fell" ? "" : `<option value="" ${now ? "" : "selected"}>${esc(B.t("BESTIARY.Deeds.Nobody"))}</option>`;
      const name = await B.dialog("prompt", { word: B.t("BESTIARY.Word.Tally"),
        content: `<h3 class="bk-paper-head">${esc(B.t(list === "fell" ? "BESTIARY.Tally.WhoFell" : "BESTIARY.Tally.WhoSlew"))}</h3><div class="form-group"><select name="who" aria-label="${esc(B.t(list === "fell" ? "BESTIARY.Tally.WhoFell" : "BESTIARY.Tally.WhoSlew"))}">${noOne}${options}</select></div>`,
        ok: { label: B.t("BESTIARY.Notes.Save"), callback: (e, button) => button.form.elements.who.value }, rejectClose: false });
      if (name === null || name === undefined || name === now) return;
      B.op({ kind: "deed", key, list, i, id: names.get(name) || null, name });
    }
    /** The GM strikes a kill or a fall from the record, after asking. */
    static async onDeedRemove(ev, el) {
      if (!game.user?.isGM) return;
      const { key, list } = el.dataset, what = el.closest("li")?.querySelector("b")?.textContent ?? "";
      const yes = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Strike"), content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.Tally.StrikeConfirm", { what }))}</p>`, rejectClose: false });
      if (yes) await B.takeBack({ key, list, i: Number(el.dataset.i) });
    }
    /** One press on a ready-made look: the book wears it for everyone, as a loaded file would. */
    static async onLookReady(ev, el) {
      const look = this.ready?.[el.dataset.id]; if (!look || !game.user?.isGM) return;
      this.#dropDrafts((id) => id.startsWith("bk-l-"));
      const kept = await B.keepLook(this.ready ?? {});
      await game.settings.set(B.ID, "look", B.lookFile(look));
      this.lookNote = B.t("BESTIARY.Look.ReadyOn", { name: `${el.closest(".bk-ready-row")?.dataset.name ?? ""}, ${el.querySelector(".bk-mini-name")?.textContent.trim() ?? ""}` }) + (kept ? ` ${B.t("BESTIARY.Look.Kept")}` : ""); this.render();
    }
    #readImport() {
      const el = this.element?.querySelector?.("#bk-import");
      if (el) this.importing.text = el.value;
      this.importing.replace = !!this.element?.querySelector?.("#bk-import-replace")?.checked;
    }
    #ticks() { return { example: this.element?.querySelector?.("#bk-f-example")?.checked !== false, voice: this.element?.querySelector?.("#bk-f-voice")?.checked !== false, owed: !!this.element?.querySelector?.("#bk-f-owed")?.checked, more: this.element?.querySelector?.("#bk-f-more")?.value ?? "" }; }
    static async onFormulaCopy() {
      const file = await B.formulaFor(this.#ticks()); if (!file) return;
      const text = B.formulaText(file);
      try { await navigator.clipboard.writeText(text); this.importing.note = B.t("BESTIARY.Import.Copied"); }
      catch { this.importing.note = B.t("BESTIARY.Import.CopyFailed"); }
      this.render();
    }
    static async onFormulaSave() {
      const file = await B.formulaFor(this.#ticks()); if (!file) return;
      foundry.utils.saveDataToFile(JSON.stringify(file, null, 2), "application/json", "bestiary-entry-formula.json");
      this.importing.note = B.t("BESTIARY.Import.Saved"); this.render();
    }
    static onImportCheck() {
      this.#readImport();
      const { entries, errors } = B.parseEntries(this.importing.text);
      this.importing.errors = errors; this.importing.plan = entries.length ? B.planImport(B.getBook(), entries) : null; this.importing.note = entries.length ? "" : B.t("BESTIARY.Import.None");
      this.render();
    }
    static async onImportGo() {
      if (!game.user?.isGM) return;
      this.#readImport();
      const { entries, errors } = B.parseEntries(this.importing.text);
      if (!entries.length) { this.importing.errors = errors; this.importing.note = B.t("BESTIARY.Import.None"); this.render(); return; }
      const plan = B.planImport(B.getBook(), entries);
      this.#dropDrafts((id) => id.startsWith("bk-import"));
      const paste = this.element?.querySelector?.("#bk-import"); if (paste) paste.value = "";
      if ((await B.op({ kind: "import", entries, replace: this.importing.replace })) === false) return;
      this.importing = { text: "", replace: false, plan: null, errors: [], note: B.t("BESTIARY.Import.Done", { total: plan.total, join: plan.join, make: plan.make, lines: plan.lines }) };
      this.render();
    }
    static onImportBack() { this.#readImport(); this.importing.plan = null; this.importing.errors = []; this.render(); }
    static async onStandard() {
      let text = ""; try { const res = await fetch(`modules/${B.ID}/docs/entry-standard.md`, { cache: "no-store" }); text = res.ok ? await res.text() : ""; } catch { text = ""; }
      if (!text) { ui.notifications?.warn?.(B.t("BESTIARY.Import.NoStandard")); return; }
      const html = B.markdown(text);
      await B.dialog("wait", { word: B.t("BESTIARY.Word.Standard"), position: { width: 720 }, classes: ["bk-standard"],
        content: `<div class="bk-standard-body">${html}</div>`,
        buttons: [{ action: "ok", label: B.t("BESTIARY.Import.Close"), class: "bk-main", default: true }], rejectClose: false });
    }
    static onPick(ev, el) { BestiaryApp.goTo.call(this, el.dataset.key, 0); }
    static async onNoteSave() {
      const field = this.element?.querySelector?.("#bk-note"), text = field?.value ?? "";
      if (!text.trim() || !this.selected) return;
      // With no GM online the note goes nowhere: it stays in the box (B.op says why) to send later.
      const sent = await B.op({ kind: "note", key: this.selected, text, id: B.uid(), ...BestiaryApp.#me() });
      if (sent === false) return;
      if (field && field.value === text) field.value = "";
      this.#dropDrafts((id) => id.endsWith("|bk-note"));
      if (!game.user?.isGM) ui.notifications?.info?.(B.t("BESTIARY.Notes.Sent"));
    }
    /** A player rewords their own unstamped note in place; the GM uses the judge tools instead. */
    static onNoteEdit(ev, el) { this.editingNote = el.dataset.id; this.render(); }
    static onNoteEditCancel() { this.editingNote = null; this.#dropDrafts((id) => id.endsWith("|bk-amend")); this.render(); }
    static async onNoteAmend(ev, el) {
      const field = this.element?.querySelector?.("#bk-amend"), text = field?.value ?? "";
      if (!text.trim() || !this.selected) return;
      const sent = await B.op({ kind: "amend", key: this.selected, id: el.dataset.id, text, ...BestiaryApp.#me() });
      if (sent === false) return;
      this.editingNote = null; this.#dropDrafts((id) => id.endsWith("|bk-amend"));
      if (!game.user?.isGM) ui.notifications?.info?.(B.t("BESTIARY.Notes.Sent"));
      this.render();
    }
    /** The safety copy swapped in: the book as it was before the last replacing press. */
    static async onBookBack() {
      if (!game.user?.isGM) return;
      const before = B.bookBefore(); if (!before) return;
      const n = Object.keys(before.book.kinds).length, had = Object.keys(B.getBook().kinds).length;
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.BookBack"),
        content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.Import.BookBackConfirm", { n, had }))}</p>`, rejectClose: false });
      if (!ok) return;
      await B.swapBefore();
      this.importing.note = B.t("BESTIARY.Import.BookBackDone", { n }); this.selected = null; this.render();
    }
    static onJudge(ev, el) { if (game.user?.isGM) B.op({ kind: "judge", key: el.dataset.key ?? this.selected, id: el.dataset.id, verdict: el.dataset.verdict === "true" ? true : el.dataset.verdict === "false" ? false : null }); }
    static onUnnote(ev, el) {
      const key = el.dataset.key ?? this.selected;
      if (game.user?.isGM) { B.op({ kind: "unnote", key, id: el.dataset.id }); return; }
      // A player withdraws their own: signed with who they are, and the writer checks the note is theirs and unstamped.
      const me = BestiaryApp.#me(); const n = B.getBook().kinds[B.resolveKey(B.getBook(), key)]?.notes?.find((x) => x.id === el.dataset.id);
      if (n && n.by === me.by && n.verdict === null) B.op({ kind: "unnote", key, id: el.dataset.id, ...me });
    }
    static async onTell(ev, el) { if (game.user?.isGM && this.selected) await B.tellBand(this.selected, el.dataset.band); }
    /** An index chip on or off (E6): the index narrows in place, the chips' state redraws. */
    static onChip(ev, el) { const id = el.dataset.chip; if (!B.INDEX_CHIPS.includes(id)) return; if (this.filters.has(id)) this.filters.delete(id); else this.filters.add(id); this.render(); }
    /** A player tries to recall a locked band (E7). */
    static async onRecall(ev, el) { if (this.selected) await B.tryRecall(this.selected, el.dataset.band); }
    /** A player opens up a fallen creature (0.59.3). */
    static async onAutopsy() { if (this.selected) await B.tryAutopsy(this.selected); }
    /** Take back a band told by mistake this session (D-BE1, 0.40.0). */
    static async onTakeBack(ev, el) { if (game.user?.isGM && this.selected) await B.takeBackBand(this.selected, el.dataset.band); }
    static async onUnread(ev, el) { if (game.user?.isGM && this.selected && el.dataset.read) await B.unreadNow(this.selected, el.dataset.read); }
    /** Keep it a mystery, or lift it. Lifting shows every player the page and plays the reveal for all of them, so it asks first. */
    static async onMystery(ev, el) {
      if (!game.user?.isGM || !this.selected) return;
      const key = this.selected, on = el.dataset.on === "true";
      if (!on) {
        const name = B.getBook().kinds[key]?.name ?? "";
        const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Mystery"),
          content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.GM.MysteryLiftConfirm", { name }))}</p>`, rejectClose: false });
        if (!ok) return;
      }
      B.op({ kind: "mystery", key, on });
    }
    static onHide(ev, el) { if (game.user?.isGM && this.selected) B.op({ kind: "hide", key: this.selected, on: el.dataset.on === "true" }); }
    static async onRemove() {
      if (!game.user?.isGM || !this.selected) return;
      const k = B.getBook().kinds[this.selected]; const name = k?.name ?? "", notes = k?.notes?.length ?? 0;
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Remove"),
        content: `<p>${foundry.utils.escapeHTML(B.t(notes ? "BESTIARY.GM.RemoveConfirmNotes" : "BESTIARY.GM.RemoveConfirm", { name, notes }))}</p>`,
        rejectClose: false });
      if (!ok) return;
      if ((await B.op({ kind: "remove", key: this.selected })) === false) return;
      this.selected = null;
      ui.notifications?.info?.(B.t("BESTIARY.GM.Removed", { name }));
    }
    /** Fold this page into another kind's, after asking: the page folded in is gone for good. */
    static async onMerge() {
      const into = this.element?.querySelector?.("#bk-merge")?.value, key = this.selected;
      if (!game.user?.isGM || !key || !into) return;
      const kinds = B.getBook().kinds, name = kinds[key]?.name ?? "", intoName = kinds[B.resolveKey(B.getBook(), into)]?.name ?? "";
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Merge"),
        content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.GM.MergeConfirm", { name, into: intoName }))}</p>`, rejectClose: false });
      if (!ok) return;
      B.op({ kind: "merge", key, into }); this.selected = into;
    }
    /** The party's own picture for a kind: picked from the files the viewer may browse. */
    static onPicture() {
      if (!this.selected) return;
      const key = this.selected, current = B.getBook().kinds[key]?.picture ?? "";
      const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
      try { new FP({ type: "image", current, callback: (path) => { if (path) B.op({ kind: "picture", key, img: path }); } }).render(true); }
      catch (err) { B.warn("picture", err); ui.notifications?.warn?.(B.t("BESTIARY.Entry.NoPicker")); }
    }
    /** The GM's own picture for a creature's shadow, for art the book cannot cut. It shows at the first meeting, so it suits a page in by rumour. */
    static onShadow() {
      if (!game.user?.isGM || !this.selected) return;
      const key = this.selected, current = B.getBook().kinds[key]?.shadow ?? "";
      const FP = foundry.applications?.apps?.FilePicker?.implementation ?? globalThis.FilePicker;
      try { new FP({ type: "image", current, callback: (path) => { if (path) B.op({ kind: "shadow", key, img: path }); } }).render(true); }
      catch (err) { B.warn("shadow", err); ui.notifications?.warn?.(B.t("BESTIARY.Entry.NoPicker")); }
    }
    static onNightPage() { if (game.user?.isGM) B.writeNight({ asked: true }); }
    static onShadowClear() { if (game.user?.isGM && this.selected) B.op({ kind: "shadow", key: this.selected, img: null }); }
    static onDossier(event, target) { const key = target?.dataset?.key; if (key && game.user?.isGM) globalThis.Lorekeeper?.openDossier?.({ key }); }
    static onPictureClear() { if (this.selected) B.op({ kind: "picture", key: this.selected, img: null }); }
    static async onDropPicture(ev) {
      ev.preventDefault(); ev.stopPropagation();
      const key = this.selected; if (!key) return;
      const img = await B.droppedImage(ev.dataTransfer);
      if (!img) { ui.notifications?.warn?.(B.t("BESTIARY.Entry.NotAPicture")); return; }
      await B.op({ kind: "picture", key, img });
    }
    static async onDropActor(ev) {
      ev.preventDefault();
      let data = null; try { data = JSON.parse(ev.dataTransfer?.getData("text/plain") || "null"); } catch { data = null; }
      if (data?.type !== "Actor" || !data.uuid || !game.user?.isGM) return;
      const actor = await fromUuid(data.uuid);
      if (!B.isCreature(actor, { tokenDoc: null, includeFriendly: true })) { ui.notifications?.warn?.(B.t("BESTIARY.Entry.NotACreature")); return; }
      const key = B.kindKeyOf(actor); if (!key) return;
      const had = !!B.getBook().kinds[B.resolveKey(B.getBook(), key)];
      await B.op({ kind: "add", key, sheet: B.sheetOf(actor), rumour: !had });
      this.selected = B.resolveKey(B.getBook(), key); this.tab = "creatures"; this.render();
      ui.notifications?.info?.(B.t(had ? "BESTIARY.GM.Added" : "BESTIARY.GM.AddedRumour", { name: B.baseName(actor.name) }));
    }
    static onGmNoteSave() { if (game.user?.isGM && this.selected) B.op({ kind: "gmnote", key: this.selected, text: this.element?.querySelector?.("#bk-gmnote")?.value ?? "" }); }
    /** A monster book that ships with Lorekeeper's Example Campaigns, into the paste and checked. */
    static async onBookLoad(ev, el) {
      const url = el.dataset.url; if (!url) return;
      // 0.36.0: every half of the book (Lorekeeper's standard creatures, then the campaign's own over them).
      try { let book = {}; for (const one of url.split("|")) { const res = await fetch(one, { cache: "no-store" }); if (!res.ok) throw new Error(res.status); book = { ...book, ...(await res.json()) }; } this.importing.text = JSON.stringify(book, null, 1); }
      catch (err) { B.warn("book", err); this.importing.note = B.t("BESTIARY.Import.BookFailed"); this.render(); return; }
      const { entries, errors } = B.parseEntries(this.importing.text);
      this.importing.errors = errors; this.importing.plan = entries.length ? B.planImport(B.getBook(), entries) : null; this.importing.note = "";
      this.render();
    }
    static onEntriesSave() { foundry.utils.saveDataToFile(JSON.stringify(B.entriesFile(B.getBook()), null, 2), "application/json", "bestiary-entries.json"); this.importing.note = B.t("BESTIARY.Import.EntriesSaved"); this.render(); }
    static onBookSave() { foundry.utils.saveDataToFile(JSON.stringify(B.bookFile(B.withFacts(B.getBook())), null, 2), "application/json", `bestiary-book-${new Date().toISOString().slice(0, 10)}.json`); this.importing.note = B.t("BESTIARY.Import.BookSaved"); this.render(); }
    static async onBookFileLoad(ev) {
      const file = ev?.target?.files?.[0]; if (!file) { this.element?.querySelector?.("#bk-book-file")?.click(); return; }
      const { book, error } = B.parseBook(await file.text());
      if (!book) { this.importing.note = B.t("BESTIARY.Import.BookBad", { error }); this.render(); return; }
      const n = Object.keys(book.kinds).length, had = Object.keys(B.getBook().kinds).length;
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.BookLoad"),
        content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.Import.BookConfirm", { n, had, name: file.name }))}</p>`,
        rejectClose: false });
      if (!ok) return;
      await B.loadBook(book);
      this.importing.note = B.t("BESTIARY.Import.BookLoaded", { n }); this.selected = null; this.render();
    }
    static onWantedSave() { if (this.selected) B.bountyForm?.({ key: this.selected }); }
    static async onKeepWrite() { await B.writeKeep?.(); }
    static onAliasSave() {
      const alias = this.element?.querySelector?.("#bk-alias")?.value ?? "";
      if (this.selected) B.op({ kind: "alias", key: this.selected, alias });
    }
  }
  B.App = BestiaryApp;
  /**
   * The front board of the book, for the cover opening and shutting: its face in the look's cover leather, tooled in gilt with
   * iron corners and the book's title (the Hunters' Log's in runes under it too), and its inside a copy of the left page, so the
   * board lands as that page. Returns the board, the dark over the left page and the shadow over the right, to append to .bk-book.
   */
  B.coverBoard = ({ title = "", look = null, left = null, single = false, shutting = false } = {}) => {
    const doc = globalThis.document, l = B.lookOf(look), esc = (x) => String(x ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
    const board = doc.createElement("div"); board.className = `bk-board ${shutting ? "shutting" : "opening"} ${single ? "single" : ""}`; board.setAttribute("aria-hidden", "true");
    // Tooled leather (the owner's pick A for the cover art): two frames pressed blind into the leather, a gilt line between
    // them with a fleuron in each corner, raised bands down the spine, and the title gilt on a sunk leather label. The gilt
    // is the look's trim colour, so the Ledger's is silver. The Hunters' Log adds its title in runes under the name.
    const carved = l.style === "carved";
    const fleuron = (c) => `<svg class="bk-bf-fleuron ${c}" viewBox="0 0 60 60"><path d="M4 4 C20 4 30 8 34 18 C30 14 22 12 16 14 C22 16 26 22 24 30 C20 22 12 18 4 18 Z M4 4 C4 20 8 30 18 34 C14 30 12 22 14 16 C16 22 22 26 30 24 C22 20 18 12 18 4 Z"/><circle cx="36" cy="36" r="3"/></svg>`;
    const orn = (flip) => `<svg class="bk-bf-orn${flip ? " flip" : ""}" viewBox="0 0 120 16"><path d="M0 8 C20 8 30 2 44 6 C52 8 54 2 60 2 C66 2 68 8 76 6 C90 2 100 8 120 8 C100 9 90 14 76 10 C68 8 66 14 60 14 C54 14 52 8 44 10 C30 14 20 9 0 8 Z"/></svg>`;
    const art = B.boardArt(l), [bl, bt, bw, bh] = art?.box ?? [];
    const place = art ? `left:${bl}%;top:${bt}%;width:${bw}%;height:${bh}%` : "";
    // A look with a painted board wears the painting; its title is a layer of it, or lettered here when the GM renamed the book.
    if (art) board.innerHTML = `<div class="bk-bf painted ${art.cls}"><img class="bk-bf-art" src="${art.board}" alt="" />${art.title ? `<img class="bk-bf-art-title" style="${place}" src="${art.title}" alt="" />` : `<b class="bk-bf-name" style="${place}">${esc(title)}</b>`}</div><div class="bk-bf-inside"></div>`;
    else board.innerHTML = `<div class="bk-bf"><i class="bk-bf-hinge"><i></i><i></i><i></i><i></i></i><i class="bk-bf-tool o"></i><i class="bk-bf-tool i"></i><i class="bk-bf-fillet"></i>${["tl", "tr", "bl", "br"].map(fleuron).join("")}<div class="bk-bf-label">${orn(false)}<b class="bk-bf-title">${esc(title)}</b>${carved ? `<span class="bk-bf-runes">${esc(B.runes(title))}</span>` : ""}${orn(true)}</div></div><div class="bk-bf-inside"></div>`;
    if (left && !single) {
      const page = left.cloneNode(true); page.inert = true;
      for (const el of page.querySelectorAll("[id]")) el.removeAttribute("id");
      for (const el of page.querySelectorAll(".bk-pen-svg")) el.remove();
      page.classList.remove("bk-left"); page.classList.add("bk-bf-page");
      board.querySelector(".bk-bf-inside").append(page);
    }
    const dark = doc.createElement("div"); dark.className = `bk-board-void ${shutting ? "shutting" : "opening"}`;
    const shade = doc.createElement("div"); shade.className = `bk-board-sweep ${shutting ? "shutting" : "opening"}`;
    return single ? [board] : [dark, shade, board];
  };
  /** What every view of the book reads from the world: the sheets' lines, Lorekeeper's lore, words, dates, Grand Bazaar. */
  B.viewOptions = (selected = null) => {
    const labels = B.labels(), numbers = B.setting("numbers") === true;
    const book = B.getBook(), factsFor = (key) => B.factsFor(book.kinds?.[key], { labels, t: B.t, numbers });
    const clues = B.cluesCounted?.() ?? false;
    return { t: B.t, factsFor, loreFor: B.loreOf, bookLinesFor: clues ? B.bookLinesOf : () => [], labels, words: B.bandWords(selected), dateOf: B.dateOf,
      playersName: B.setting("playersName") !== false, playersDraw: B.setting("playersDraw") !== false,
      bountiesFor: (k) => B.bountiesFor?.(k) ?? [], trophiesFor: (k) => B.trophiesFor?.(k) ?? [] };
  };
  /** The book to keep, page by page, as the party sees it: pages they cannot read yet (a mystery, a sound) stay out. */
  B.keepPages = () => {
    const book = B.getBook();
    return B.kindsFor(book, { isGM: false }).filter((k) => !k.mystery && (k.first || k.shapes?.length)).map((k) => {
      const view = B.bookModel(book, { ...B.viewOptions(k.key), loreFor: (key, b) => B.loreOf(key, b, { party: true }), isGM: false, selected: k.key });
      return view.entry ? { key: k.key, name: view.entry.name, html: B.keepHtml(view.entry, { t: B.t }) } : null;
    }).filter(Boolean);
  };
  /**
   * 0.63.0, the owner: the book's journal opens the book itself, as the Bestiary button does (shut on its cover); a link
   * to one of its pages opens the book at that creature. Its pages stay in the journal for links and search.
   */
  B.BOOK_SHEET = `${B.ID}.BookSheet`;
  B.registerBookSheet = () => {
    const Base = foundry.applications?.api?.DocumentSheetV2;
    const DSC = foundry.applications?.apps?.DocumentSheetConfig ?? globalThis.DocumentSheetConfig;
    if (!Base || !DSC?.registerSheet) return;
    class BookSheet extends Base {
      render(options = {}, _options = {}) {
        if (typeof options === "boolean") options = { ..._options, force: options };
        if (!options.force) return Promise.resolve(this);
        const page = options.pageId ? this.document.pages?.get?.(options.pageId) : null;
        const key = page?.flags?.[B.ID]?.key ?? null;
        B.open(key && B.getBook().kinds?.[key] ? { key } : {});
        return Promise.resolve(this);
      }
    }
    DSC.registerSheet(JournalEntry, B.ID, BookSheet, { label: "BESTIARY.Keep.Sheet", makeDefault: false });
  };
  B.open = ({ key = null } = {}) => {
    B.offerLook?.().catch?.((err) => B.warn("look offer", err));
    if (!instance) { instance = new BestiaryApp(); instance.restorePlace(); }
    // A creature opened from the table goes straight to its page; the book itself opens shut on its cover (0.53.0, pick A).
    if (key) { if (instance.selected !== key || instance.tab !== "creatures") { instance.leaf = 0; instance.drawer = false; } instance.selected = key; instance.tab = "creatures"; instance.shut = false; }
    else if (!instance.rendered) instance.shut = true;
    instance.render({ force: true }); return instance;
  };
  /** 0.63.0: the book open on its Look page, for the GM (Book covers' Make your own). */
  B.openLook = () => { const app = B.open(); app.tab = "look"; app.shut = false; app.leaf = 0; app.drawer = false; app.render({ force: true }); return app; };
  /** The key's press: open the book, or shut it when it is open. */
  B.toggle = () => { if (instance?.rendered) instance.close(); else B.open(); };
  /** A token's page from the B key: shut when that page is already open, else open on it (D-BE2). */
  B.openOn = (key) => { if (instance?.rendered && instance.selected === key && instance.tab === "creatures") instance.close(); else B.open({ key }); };
  /**
   * Replay a moment on demand, for the GM alone: `game.modules.get("the-bestiary").api.motion.demo("page")` draws the open
   * creature page in again (the portrait, the name, the seals); `demo("ping")` sends the ring out from the open page's seals
   * and from the lit dots in the encounter tracker. Nothing is written: not the book, not what anyone has read.
   */
  B.demoMotion = async (name = "page") => {
    if (!game.user?.isGM) return false;
    if (B.motionLevel() !== "all" && (name === "page" || B.motionLevel() === "off")) { ui.notifications?.info?.(B.t("BESTIARY.Demo.Still")); return false; }
    if (name === "page") {
      if (!instance?.rendered || instance.tab !== "creatures") { ui.notifications?.info?.(B.t("BESTIARY.Demo.OpenPage")); return false; }
      return instance.demoDraw();
    }
    if (name === "ping") {
      const dots = [...(globalThis.document?.querySelectorAll?.(".bk-trk-dots") ?? [])].map((row) => [...row.querySelectorAll("i.on")].at(-1)).filter(Boolean);
      return (instance?.demoPing?.() ?? 0) + dots.filter((el) => B.pingDot(el)).length > 0;
    }
    return false;
  };
  B.refresh = () => { if (instance?.rendered) { instance.prepWash(); instance.render(); } B.markButton(); };
  /** The dot on the book's button: something changed since this viewer last looked, and the book is shut. */
  B.markButton = ({ open = false } = {}) => {
    const button = globalThis.document?.querySelector?.(`[data-tool="${B.ID}"]`); if (!button) return;
    button.classList.toggle("bk-news", !open && !instance?.rendered && B.hasNews(B.getBook(), { seen: B.seenNow(), isGM: !!game.user?.isGM }));
  };
})();
