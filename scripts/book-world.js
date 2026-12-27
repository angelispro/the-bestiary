globalThis.Bestiary ??= {};

// The book in the world: one world setting the GM's client writes, every change an op, players' asks over the socket.
(() => {
  const B = globalThis.Bestiary;
  let queue = Promise.resolve();

  /**
   * The world's book. Once the world is ready (B.bookMemo, set in main.js) it is read once per change of the setting and
   * kept: every redraw, sighting and hook reads the same copy. Nothing may change the copy it is handed; ops make new books.
   */
  let bookMemo = null;
  B.forgetBook = () => { bookMemo = null; };
  B.getBook = () => {
    // 0.58.0: a GM's screen that has read the vault holds the whole book; the setting is the players' safe copy.
    const whole = B.vaultBook?.(); if (whole) return whole;
    if (B.bookMemo && bookMemo) return bookMemo;
    let out;
    try { const b = game.settings.get(B.ID, "book"); out = b && typeof b === "object" && b.kinds ? b : B.emptyBook(); } catch { out = B.emptyBook(); }
    if (B.bookMemo) bookMemo = out;
    return out;
  };
  B.saveBook = async (book) => { bookMemo = null; try { return await (B.vaultSave ? B.vaultSave(book) : game.settings.set(B.ID, "book", book)); } finally { bookMemo = null; } };

  /** The one GM who writes: the active GM, so two GM clients never race. */
  B.isWriter = () => !!game.user?.isGM && (game.users?.activeGM?.id ?? game.user.id) === game.user.id;

  /** Apply one op to the world's book. Writes queue on the GM's client; a player's op goes to the GM over the socket. */
  const actorOf = (key) => game.actors?.get?.(String(key).split(".")[1]) ?? null;
  const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
  /** Whether Lorekeeper keeps this creature a mystery, on its list or by a flag on the sheet. */
  B.lorekeeperMystery = (key) => {
    const L = globalThis.Lorekeeper, actor = actorOf(key);
    if (!actor || !L?.isMystery || !game.modules?.get?.("the-lorekeeper")?.active || B.setting("followMysteries") === false) return false;
    try { return !!L.isMystery({ actor }, L.setting?.("mysteries") ?? []); } catch (err) { B.warn("mystery", err); return false; }
  };
  /** The GM marked this creature a mystery on its sheet, before anyone met it (D-BE3, 0.40.0). */
  B.actorMystery = (key) => !!actorOf(key)?.flags?.[B.ID]?.mystery;
  /** Lorekeeper's mystery list changed: pages the book is keeping for that reason follow it; one the GM marked by hand stays as the GM left it. */
  B.followMysteries = () => {
    if (!B.isWriter() || B.setting("followMysteries") === false) return;
    for (const k of Object.values(B.getBook().kinds ?? {})) {
      const held = B.lorekeeperMystery(k.key) || B.actorMystery(k.key);
      if (held && !k.mystery) B.op({ kind: "mystery", key: k.key, on: true, auto: true });
      if (!held && k.mystery && k.mysteryAuto && actorOf(k.key)) B.op({ kind: "mystery", key: k.key, on: false });
    }
  };
  /** The campaign's monster book, Lorekeeper's own creatures and Example Campaigns' over them (0.34.0), read once a book. */
  let loreMemo = null;
  B.bookEntriesNow = async () => {
    const lk = game.modules?.get?.("the-lorekeeper")?.active ? globalThis.Lorekeeper : null;
    const want = B.loreBookId({ lorekeeper: lk, campaign: B.campaignOf(game.world?.id ?? "", game.world?.title ?? "") });
    if (!want) return null;
    // 0.63.1: the memo is made before the read starts; with neither module installed the read finishes at once, before
    // an assignment around it would have landed (it threw "Cannot set properties of null").
    if (loreMemo?.id !== want) { const memo = loreMemo = { id: want }; memo.map = (async () => {
      const read = async (url) => { try { const res = await fetch(url, { cache: "no-store" }); return res.ok ? B.parseEntries(await res.text()).entries : []; } catch { return []; } };
      const own = game.modules?.get?.("the-lorekeeper") ? await read(`modules/the-lorekeeper/data/monsters-${want}.json`) : [];
      const ex = game.modules?.get?.("the-lorekeeper-examples") ? await read(`modules/the-lorekeeper-examples/data/monsters-${want}.json`) : [];
      // In Lorekeeper's order: the campaign's creatures first, then the module's own; the campaign's telling stands.
      const map = B.mergeBookEntries(ex, own, ex);
      memo.done = map;
      return map;
    })(); }
    return loreMemo.map;
  };
  /**
   * 0.62.0: the monster book's own lines for a page's band, once the book is read (else none). Where Lorekeeper counts
   * clues, these are told a clue at a time on its card, so the page shows what was told, not the whole note.
   */
  B.bookLinesOf = (key, band) => {
    const map = loreMemo?.done, k = B.getBook().kinds?.[key];
    if (!map || !k) return [];
    const entry = B.bookEntryFor(map, k.name) ?? (k.alias ? B.bookEntryFor(map, k.alias) : null);
    return B.autoEntry(entry, k.name)?.lore?.[band] ?? [];
  };
  /**
   * 0.62.0: the book keeps up with Lorekeeper. Whatever Lorekeeper has told the party, however it was told, opens the same
   * band on the creature's page, so the words it told show there as it told them (B.loreOf). The writer GM only, quietly.
   */
  B.syncLorekeeper = async () => {
    if (!B.isWriter() || B.setting("lore") === false || !game.modules?.get?.("the-lorekeeper")?.active) return 0;
    let record = null; try { record = game.settings.get("the-lorekeeper", "record"); } catch { return 0; }
    const gaps = B.lorekeeperGaps(B.getBook(), record);
    for (const g of gaps) await B.op({ kind: "learn", key: g.key, band: g.band, by: null, byName: "", how: "lorekeeper", quiet: true });
    if (gaps.length) console.info(`${B.ID} | opened ${gaps.length} page band(s) Lorekeeper had told`);
    return gaps.length;
  };
  /** Lorekeeper tells its lore a clue at a time (its Learn by setting), so its told lines are the page's word on the book. */
  B.cluesCounted = () => {
    const lk = game.modules?.get?.("the-lorekeeper")?.active ? globalThis.Lorekeeper : null;
    return !!lk && B.setting("lore") !== false && (lk.clueModeOn?.() ?? false);
  };
  /** A new creature's lore comes from the campaign's monster book, when that book is installed and has it. */
  B.fillLore = async (key) => {
    if (!B.isWriter() || B.setting("autoLore") === false) return;
    const kind = B.getBook().kinds?.[key];
    if (!kind || Object.keys(kind.lore ?? {}).length) return;
    try {
      // 0.62.0: found under any of its names, as Lorekeeper finds it ("Brask Holloway, 1st Form", "Gorm the Fishman").
      const map = await B.bookEntriesNow(); if (!map) return;
      const entry = B.autoEntry(B.bookEntryFor(map, kind.name) ?? (kind.alias ? B.bookEntryFor(map, kind.alias) : null), kind.name);
      if (entry) await B.op({ kind: "import", entries: [entry] });
    } catch (err) { B.warn("lore", err); }
  };
  /**
   * 0.62.0, once a world for each new list of retired notes: every met page whose notes came from an older monster book is
   * given the book's newest notes (a hunter's corrected notes, say), and a met page with no notes that the book now finds
   * gets them. The GM's own lines stay. Nothing is opened: a page shows only the bands the party had already earned.
   */
  B.refreshBookLore = async () => {
    if (!B.isWriter() || B.setting("autoLore") === false) return 0;
    let list; try { const res = await fetch(`modules/${B.ID}/data/retired-book-lines.json`, { cache: "no-store" }); list = res.ok ? await res.json() : null; } catch { list = null; }
    const map = await B.bookEntriesNow();
    const mark = `${loreMemo?.id ?? ""}|${list?.version ?? ""}`;
    if (!map || !list || B.setting("bookLoreMark") === mark) return 0;
    const retired = new Set(list.marks ?? []);
    const pages = [];
    for (const k of Object.values(B.getBook().kinds ?? {})) {
      const entry = B.bookEntryFor(map, k.name) ?? (k.alias ? B.bookEntryFor(map, k.alias) : null);
      const lore = entry ? B.bookLoreNow(k, entry, retired) : null;
      if (lore) pages.push({ key: k.key, lore });
    }
    if (pages.length) await B.op({ kind: "relore", key: pages[0].key, pages });
    await game.settings.set(B.ID, "bookLoreMark", mark);
    if (pages.length) console.info(`${B.ID} | ${pages.length} pages given the monster book's newest notes`);
    return pages.length;
  };
  const sessionNow = B.sessionNow = () => { try { return game.modules?.get?.("the-lorekeeper")?.active ? (globalThis.Lorekeeper?.sessionNumberNow?.() ?? null) : null; } catch { return null; } };
  /** Lorekeeper has counted a new session since the last page: the one before it is over, so its page is written. */
  B.checkNight = async () => {
    if (!B.isWriter() || B.setting("nightPage") === false) return;
    const n = sessionNow(), mark = B.setting("night") ?? {};
    if (n === null) return;
    if (mark.number === undefined) { await game.settings.set(B.ID, "night", { at: new Date().toISOString(), number: n }); return; }
    if (n > mark.number) await B.writeNight({ number: mark.number });
  };
  /**
   * The journal folder the night pages and the kept book go in. 0.38.1: the module is now called Bestiary, so a world
   * that already has the old "The Bestiary" folder keeps it (renamed) instead of getting a second one.
   */
  B.journalFolder = async () => {
    const want = B.t("BESTIARY.Night.Folder"), isJ = (f) => f.type === "JournalEntry";
    let folder = game.folders?.find?.((f) => isJ(f) && f.name === want);
    if (!folder) {
      folder = game.folders?.find?.((f) => isJ(f) && f.name === "The Bestiary");
      if (folder) { try { await folder.update({ name: want }); } catch (err) { B.warn("folder name", err); } }
    }
    return folder ?? Folder.create({ type: "JournalEntry", name: want });
  };

  let writingNight = false;
  /** One journal page of what the session added, for the whole table, and a line in chat that links to it. */
  B.writeNight = async ({ number = null, asked = false } = {}) => {
    if (!B.isWriter() || writingNight) return null;
    writingNight = true;
    try {
      const mark = B.setting("night") ?? {}, until = new Date().toISOString(), since = mark.at ?? new Date(Date.now() - 16 * 3600 * 1000).toISOString();
      const words = B.bandWords(), parts = B.nightPage(B.getBook(), { since, until, t: B.t, bandName: (b) => words[b]?.name ?? b });
      await game.settings.set(B.ID, "night", { at: until, number: sessionNow() });
      if (!parts) { if (asked) ui.notifications?.info?.(B.t("BESTIARY.Night.Nothing")); return null; }
      const session = number ?? (asked ? sessionNow() : null), name = session ? B.t("BESTIARY.Night.Title", { n: session }) : B.t("BESTIARY.Night.TitleBare", { date: new Date(since).toLocaleDateString() });
      const folder = await B.journalFolder();
      const entry = await JournalEntry.create({ name, folder: folder?.id ?? null,
        ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
        pages: [{ name, type: "text", text: { content: B.nightHtml(parts, { t: B.t }), format: CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML } }] });
      await ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Night.Folder") }, content: `<p>@UUID[${entry.uuid}]{${foundry.utils.escapeHTML(name)}}</p>` });
      if (asked) entry.sheet?.render(true);
      return entry;
    } catch (err) { B.warn("night", err); return null; } finally { writingNight = false; }
  };
  /** The party's characters: player-owned sheets of type character. */
  const partyActors = () => (game.actors?.contents ?? []).filter((a) => a.type === "character" && a.hasPlayerOwner);
  const bazaarOn = () => !!game.modules?.get?.("grand-bazaar")?.active;
  /**
   * Every bounty poster on Grand Bazaar's posted notice boards, read once and kept until a journal changes (main.js forgets it).
   * A token's coin is drawn on every frame it moves, so the coin reads this list, never the journals themselves.
   */
  let posterMemo = null;
  B.forgetPosters = () => { posterMemo = null; };
  B.boardPosters = () => {
    if (!bazaarOn()) return [];
    if (posterMemo) return posterMemo;
    const out = [];
    for (const j of game.journal?.contents ?? []) {
      const f = j.flags?.["grand-bazaar"]; if (!f?.noticeBoard || !Array.isArray(f.posters)) continue;
      // A trader's own bounty pinned to a board is read through the door below, once.
      for (const p of f.posters) if (p?.kind === "bounty" && !p.trader && p.creature) out.push({ p, board: j.name });
    }
    if (B.bookMemo) posterMemo = out;
    return out;
  };
  /** The board posters on a creature, by name, with their reward only: what the coin needs, with no count of proofs. */
  B.postersOn = (k) => (k?.name ? B.boardPosters().filter(({ p }) => B.nameHas(k.name, p.creature)).map(({ p }) => ({ id: p.id, gp: Number(p.perGp) || 0 })) : []);
  /**
   * Grand Bazaar's bounty posters for a creature, read and never written: each poster on a posted notice board whose
   * creature is this one by name, with how many proofs the party has turned in for it.
   */
  B.bountiesFor = (k) => {
    if (!bazaarOn() || !k?.name) return [];
    const out = [];
    for (const { p, board } of B.boardPosters()) {
      if (!B.nameHas(k.name, p.creature)) continue;
      const count = partyActors().reduce((n, a) => n + (a.items?.contents ?? []).reduce((m, i) => m + (Number(i.flags?.["grand-bazaar"]?.bountyClaims?.[p.id]) || 0), 0), 0);
      out.push({ id: p.id, count, gp: Number(p.perGp) || 0,
        text: B.t("BESTIARY.Wanted.Bounty", { gp: p.perGp, a: /^[aeiou]/i.test(String(p.part ?? "")) ? "an" : "a", part: String(p.part ?? "").toLowerCase(), by: p.by || board }) });
    }
    for (const row of B.traderBountiesFor(k)) out.push({ id: row.id, trader: true, count: row.slain, of: row.limit || 0, gp: row.perGp,
      text: B.traderBountyText(row, B.t), since: B.traderBountySince(row, B.t) });
    return out;
  };
  /**
   * Angel's Emporium's door for trader bounties (its bounties api, version 2): a bounty a shop posts and pays, read by
   * token or by creature. Null with the Emporium off or older, and the book then reads as it did before.
   */
  B.bountyDoor = () => { const api = bazaarOn() ? globalThis.GrandBazaar?.api?.bounties : null; return api?.version >= 2 && typeof api.forToken === "function" && typeof api.forCreature === "function" ? api : null; };
  /** The sheets a page stands for: its own, and any folded into it. */
  const sheetsOf = (k) => [...new Set([k?.key, ...(k?.keys ?? [])].filter(Boolean))].map((key) => game.actors?.get?.(String(key).replace(/^Actor\./, ""))).filter(Boolean);
  /** The traders' bounties on a page's creature, each once: who pays, how much, what proves it, how many are waiting. */
  B.traderBountiesFor = (k) => {
    const door = B.bountyDoor(); if (!door || !k) return [];
    const seen = new Map();
    try {
      const sheets = sheetsOf(k);
      for (const row of sheets.length ? sheets.flatMap((a) => door.forCreature(a) ?? []) : (door.forCreature({ name: k.name }) ?? [])) {
        if (row?.source === "trader" && !seen.has(`${row.shop?.uuid}:${row.id}`)) seen.set(`${row.shop?.uuid}:${row.id}`, row);
      }
    } catch (err) { B.warn("bounty door", err); }
    return [...seen.values()];
  };
  /**
   * The bounty to stamp on a Size Up: the best price among the open ones on the token sized up (or, with no token, on the
   * creature), with the trader who pays it. Null with none, or with the Emporium off.
   */
  B.wantedOn = ({ tokenDoc = null, actor = null } = {}) => {
    const door = B.bountyDoor(); if (!door) return null;
    let rows = [];
    try { rows = (tokenDoc ? door.forToken(tokenDoc) : door.forCreature(actor)) ?? []; } catch (err) { B.warn("bounty door", err); }
    return B.bestBounty(rows);
  };
  /** Whether a token's bounty is kept from the players: a creature in disguise, a hidden page or a mystery, in the book or still on Lorekeeper's list. */
  B.bountyVeil = (tokenDoc) => {
    try {
      const actor = tokenDoc?.actor ?? null; if (!actor) return false;
      if (B.keptOut(tokenDoc)) return true;
      const key = B.kindKeyOf(actor), book = B.getBook(), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
      return B.bountyHeldBack(k, { mystery: !k && !!key && (B.lorekeeperMystery(key) || B.actorMystery(key)) });
    } catch (err) { B.warn("bounty veil", err); return false; }
  };
  /** Tell the Emporium which bounties the players may not see, once, and have its coins drawn again when the book changes. */
  let veilSet = false;
  B.setBountyVeil = () => { const door = B.bountyDoor(); if (!door?.veil) return false; if (!veilSet) { door.veil((tokenDoc) => B.bountyVeil(tokenDoc)); veilSet = true; } return true; };
  /** Grand Bazaar's door for bounties (0.157.0), when it is on and new enough. */
  B.bazaarBounties = () => (bazaarOn() && globalThis.GrandBazaar?.api?.bounties?.version >= 1 ? globalThis.GrandBazaar.api.bounties : null);
  /** The sheet behind a token: its base actor, so "Lady Fiona" on a Vampire Spawn sheet is a Vampire Spawn. */
  B.baseActorOf = (tokenDoc) => tokenDoc?.baseActor ?? (tokenDoc?.actorId ? game.actors?.get?.(tokenDoc.actorId) : null) ?? tokenDoc?.actor ?? null;

  /**
   * The bounty form (pick A): opened from a token's button, Shift+B or the page. It reads the base stat block, so the
   * bounty is on the creature, every token of it. Posting puts a poster on a Grand Bazaar board (unless it is hidden
   * with no cover name), writes the line on the page, and the coin goes over its tokens.
   */
  B.bountyForm = async ({ tokenDoc = null, key = null } = {}) => {
    if (!game.user?.isGM) return null;
    const esc = foundry.utils.escapeHTML, G = B.bazaarBounties();
    const actor = tokenDoc ? B.baseActorOf(tokenDoc) : (key ? game.actors?.get?.(String(key).replace(/^Actor\./, "")) : null);
    key ??= actor ? B.kindKeyOf(actor) : null;
    if (!key) return null;
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)] ?? null, w = k?.wanted ?? {};
    const name = actor ? B.baseName(actor.name) : (k?.name ?? ""), cr = Number(actor?.system?.details?.cr) || 0;
    const type = String(actor?.system?.details?.type?.value ?? k?.group ?? "");
    const parts = G ? (actor ? G.parts(actor) : []) : [];
    const allParts = G ? G.allParts() : [];
    const boards = G ? G.boards() : [], payers = G ? G.payers() : [];
    const opt = (v, label, on) => `<option value="${esc(v)}"${on ? " selected" : ""}>${esc(label)}</option>`;
    const partOpts = [...new Set([...parts, ...(w.part && !parts.includes(w.part) ? [w.part] : [])])];
    const content = `<div class="bk-bounty-form">
      <p class="bk-bounty-who"><b>${esc(name)}</b> <span>${esc(B.t("BESTIARY.Bounty.Sheet", { cr: cr || "?", type: type || "?" }))}</span></p>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Reward"))}</label><div class="form-fields"><input type="number" name="gp" min="0" step="1" value="${esc(w.gp ?? B.bountyReward(cr))}"> <span>${esc(B.t("BESTIARY.Bounty.PerProof"))}</span></div><p class="hint">${esc(B.t("BESTIARY.Bounty.RewardHint", { cr: cr || "?" }))}</p></div>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Proof"))}</label><div class="form-fields">${G ? `<select name="part">${partOpts.map((p) => opt(p, p, p === (w.part ?? parts[0]))).join("")}<optgroup label="${esc(B.t("BESTIARY.Bounty.OtherParts"))}">${allParts.filter((p) => !partOpts.includes(p)).map((p) => opt(p, p, p === w.part)).join("")}</optgroup></select>` : `<input type="text" name="part" value="${esc(w.part ?? "")}" placeholder="${esc(B.t("BESTIARY.Wanted.Head"))}">`}</div>${parts.length ? `<p class="hint">${esc(B.t("BESTIARY.Bounty.PartsHint", { parts: parts.join(", ") }))}</p>` : ""}</div>
      ${G ? `<div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Board"))}</label><div class="form-fields"><select name="board">${opt("", B.t("BESTIARY.Bounty.NoBoard"), !w.board && !boards.length)}${boards.map((b) => opt(b.key, b.name, b.key === (w.board ?? boards[0]?.key))).join("")}</select></div></div>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Payer"))}</label><div class="form-fields"><select name="payer">${opt("", B.t("BESTIARY.Bounty.NoPayer"), !w.payerUuid)}${payers.map((p) => opt(p.uuid, p.town ? `${p.name} (${p.town})` : p.name, p.uuid === w.payerUuid)).join("")}</select></div></div>` : `<div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Payer"))}</label><div class="form-fields"><input type="text" name="payerName" value="${esc(w.payer ?? "")}"></div><p class="hint">${esc(B.t("BESTIARY.Bounty.NoBazaar"))}</p></div>`}
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.HowMany"))}</label><div class="form-fields"><input type="number" name="want" min="0" max="50" value="${esc(w.want || "")}" placeholder="${esc(B.t("BESTIARY.Bounty.NoLimit"))}"></div></div>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Note"))}</label><div class="form-fields"><input type="text" name="note" maxlength="160" value="${esc(w.note ?? "")}"></div></div>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Hidden"))}</label><div class="form-fields"><input type="checkbox" name="hidden"${w.hidden ? " checked" : ""}></div><p class="hint">${esc(B.t("BESTIARY.Bounty.HiddenHint"))}</p></div>
      <div class="form-group"><label>${esc(B.t("BESTIARY.Bounty.Cover"))}</label><div class="form-fields"><input type="text" name="cover" maxlength="60" value="${esc(w.cover ?? "")}" placeholder="${esc(B.t("BESTIARY.Bounty.CoverPh"))}"></div><p class="hint">${esc(B.t("BESTIARY.Bounty.CoverHint"))}</p></div>
    </div>`;
    const buttons = [{ action: "post", label: B.t(k?.wanted ? "BESTIARY.Bounty.Update" : "BESTIARY.Bounty.PostIt"), icon: "fa-solid fa-scroll", class: "bk-main", default: true,
      callback: (ev, button) => new foundry.applications.ux.FormDataExtended(button.form).object },
      ...(k?.wanted ? [{ action: "down", label: B.t("BESTIARY.Bounty.TakeDown"), icon: "fa-solid fa-xmark", callback: () => "down" }] : []),
      { action: "cancel", label: B.t("BESTIARY.Bounty.Cancel"), callback: () => null }];
    const answer = await B.dialog("wait", { word: B.t("BESTIARY.Word.Bounty"), position: { width: 520 }, content, buttons, rejectClose: false });
    if (!answer) return null;
    if (answer === "down") return B.setBounty({ key, sheet: actor ? B.sheetOf(actor) : null, name, down: true });
    const payer = payers.find((p) => p.uuid === answer.payer);
    return B.setBounty({ key, sheet: actor ? B.sheetOf(actor) : null, name, gp: Number(answer.gp) || 0, part: String(answer.part ?? "").trim(), board: String(answer.board ?? ""),
      payerUuid: payer?.uuid ?? "", payer: payer?.name ?? String(answer.payerName ?? "").trim(), want: Number(answer.want) || 0, note: String(answer.note ?? "").trim(),
      hidden: !!answer.hidden, cover: String(answer.cover ?? "").trim() });
  };

  /** Put a bounty up, change it or take it down: the Grand Bazaar poster first, then the page. GM only. */
  B.setBounty = async ({ key, sheet = null, name = "", gp = 0, part = "", board = "", payerUuid = "", payer = "", want = 0, note = "", hidden = false, cover = "", down = false } = {}) => {
    if (!game.user?.isGM || !key) return null;
    const G = B.bazaarBounties(), book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)] ?? null, old = k?.wanted ?? null;
    if (old?.posterId && old.board && G) { try { await G.remove(old.board, old.posterId); } catch (err) { B.warn("bounty down", err); } }
    if (down) { if (k && (await B.op({ kind: "wanted", key, text: "" })) === false) return null; ui.notifications?.info?.(B.t("BESTIARY.Bounty.Down", { name })); return null; }
    let posterId = "";
    // A hidden bounty goes on a board only under its cover name, so the poster never names the creature in disguise.
    if (G && board && (!hidden || cover)) {
      const made = await G.post(board, { creature: hidden ? cover : name, part: part || B.t("BESTIARY.Wanted.Head"), perGp: gp, payer: payerUuid, why: note });
      if (made?.error) ui.notifications?.warn?.(made.error); else posterId = made?.id ?? "";
    }
    if (!k) await B.op({ kind: "add", key, sheet, rumour: !hidden });
    if (!k && hidden) await B.op({ kind: "hide", key, on: true });
    if ((await B.op({ kind: "wanted", key, text: B.bountyText({ gp, part, payer }, B.t), want, gp, part, payer, payerUuid, note,
      board: posterId ? board : "", posterId, hidden, cover })) === false) return null;
    ui.notifications?.info?.(B.t(hidden ? "BESTIARY.Bounty.PostedHidden" : "BESTIARY.Bounty.Posted", { name }));
    return posterId || true;
  };

  /** The gold coin over a token whose creature has a bounty, drawn on this client for what this viewer may see. */
  B.dressToken = (token) => {
    try {
      if (!token?.document || !globalThis.PIXI) return;
      const actor = token.actor, key = actor ? B.kindKeyOf(actor) : null;
      const book = B.getBook(), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
      const hide = !k || token.document.hidden && !game.user?.isGM || B.keptOut(token.document) && !game.user?.isGM;
      // Angel's Emporium draws its own coin and seal on a token with a trader's bounty: this one stands down, so a token never
      // carries two. A trader's bounty is the Emporium's to show (and to keep from players), so it is left out of this coin.
      const theirs = !!B.bountyDoor()?.coinOn?.(token);
      // The board posters only, from the kept list: a trader's bounty is the Emporium's coin, and no party item is counted here.
      const coin = hide || theirs ? null : B.coinFor(k, { isGM: !!game.user?.isGM, bounties: B.postersOn(k) });
      const sig = coin ? `${coin.gp}|${coin.hidden}|${token.w}` : "";
      if (token._bkCoinSig === sig) return;
      token._bkCoinSig = sig;
      token._bkCoin?.destroy?.({ children: true }); token._bkCoin = null;
      if (!coin) return;
      const words = coin.gp > 0 ? B.t("BESTIARY.Bounty.Coin", { gp: coin.gp }) : B.t("BESTIARY.Wanted.Word");
      const box = new PIXI.Container(), size = Math.max(11, Math.round(token.h / 8));
      const Text = foundry.canvas?.containers?.PreciseText ?? PIXI.Text;
      const label = new Text(words, new PIXI.TextStyle({ fontFamily: "Signika, sans-serif", fontSize: size, fontWeight: "600", fill: 0x3b2a1a }));
      const w = label.width + size, h = label.height + size * 0.35;
      const back = new PIXI.Graphics();
      back.lineStyle(Math.max(1.5, size / 7), 0x0b0a13, 1).beginFill(coin.hidden ? 0x9a8f7a : 0xd4af37).drawRoundedRect(0, 0, w, h, h / 2).endFill();
      label.position.set((w - label.width) / 2, (h - label.height) / 2);
      box.addChild(back, label); box.alpha = coin.hidden ? 0.8 : 1;
      box.position.set((token.w - w) / 2, -h * 0.75);
      box.eventMode = "none";
      token.addChild(box); token._bkCoin = box;
    } catch (err) { B.warn("coin", err); }
  };
  B.dressTokens = () => { for (const t of globalThis.canvas?.tokens?.placeables ?? []) { t._bkCoinSig = null; B.dressToken(t); } };

  /** Trophies the party keeps from a creature: Grand Bazaar's harvested treasures that came off one of this kind. */
  B.trophiesFor = (k) => {
    if (!bazaarOn() || !k?.name) return [];
    const same = (a, b) => B.nameHas(a, b) && B.nameHas(b, a);
    const out = [];
    for (const a of partyActors()) for (const i of a.items?.contents ?? []) {
      const h = i.flags?.["grand-bazaar"]?.harvest;
      if (h && i.system?.type?.value === "treasure" && same(h.creature, k.name)) out.push({ name: i.name, keeper: a.name });
    }
    return out;
  };

  /**
   * 0.63.0: the book as a journal. Every page the party may read, in the same words as the book's page, in one journal the
   * players can read, named like the book. Opening it opens the book itself (B.registerBookSheet), shut on its cover; a link
   * to a page opens the book at that creature. Kept in step by the writer GM a few seconds after the book, Lorekeeper's
   * lore or the look changes; pages are updated in place, so links to them hold.
   */
  B.keptJournal = () => game.journal?.find?.((j) => j.flags?.[B.ID]?.kept) ?? null;
  let keeping = false, keepAgain = false;
  B.writeKeep = async ({ quiet = false } = {}) => {
    if (quiet ? !B.isWriter() : !game.user?.isGM) return null;
    if (keeping) { keepAgain = true; return null; }
    keeping = true;
    try {
      const pages = B.keepPages?.() ?? [];
      let entry = B.keptJournal();
      if (!pages.length && !entry) { if (!quiet) ui.notifications?.info?.(B.t("BESTIARY.Keep.Nothing")); return null; }
      const name = B.lookOf(B.lookNow()).title || B.t("BESTIARY.Keep.Title");
      const HTML = CONST.JOURNAL_ENTRY_PAGE_FORMATS.HTML;
      const plan = B.keepPlan(entry ? entry.pages.contents.map((p) => ({ id: p.id, key: p.flags?.[B.ID]?.key ?? null, name: p.name, html: p.text?.content ?? "", sort: p.sort })) : [], pages);
      const data = (p) => ({ name: p.name, type: "text", sort: p.sort, text: { content: p.html, format: HTML }, flags: { [B.ID]: { key: p.key } } });
      if (!entry) {
        const folder = await B.journalFolder();
        entry = await JournalEntry.create({ name, folder: folder?.id ?? null, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
          flags: { [B.ID]: { kept: true }, core: { sheetClass: B.BOOK_SHEET } }, pages: plan.add.map(data) });
      } else {
        if (entry.name !== name || entry.flags?.core?.sheetClass !== B.BOOK_SHEET || entry.flags?.scriptorium?.cover) {
          await entry.update({ name, "flags.core.sheetClass": B.BOOK_SHEET, "flags.scriptorium.-=cover": null });
        }
        if (plan.drop.length) await entry.deleteEmbeddedDocuments("JournalEntryPage", plan.drop);
        if (plan.change.length) await entry.updateEmbeddedDocuments("JournalEntryPage", plan.change.map((p) => ({ _id: p.id, name: p.name, sort: p.sort, "text.content": p.html, [`flags.${B.ID}.key`]: p.key })));
        if (plan.add.length) await entry.createEmbeddedDocuments("JournalEntryPage", plan.add.map(data));
      }
      if (!quiet) {
        await ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Night.Folder") },
          content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.Keep.Written", { n: pages.length }))} @UUID[${entry.uuid}]{${foundry.utils.escapeHTML(name)}}</p>` });
        entry.sheet?.render(true);
      }
      return entry;
    } catch (err) { B.warn("keep", err); return null; }
    finally { keeping = false; if (keepAgain) { keepAgain = false; B.keepSoon(); } }
  };
  /** The journal written again a moment after the last change, when the GM keeps it (setting bookJournal). */
  let keepTimer = null;
  B.keepSoon = (ms = 3000) => {
    if (!B.isWriter() || B.setting("bookJournal") === false) return;
    clearTimeout(keepTimer); keepTimer = setTimeout(() => B.writeKeep({ quiet: true }), ms);
  };

  /**
   * The encounter tracker: the book's three dots beside every creature the viewer may see in the book, and, when
   * Lorekeeper limits how many people may size up in a fight, how many may still.
   */
  // What each kind held when a fight's tracker was last dressed, and when a dot lit, so its ring plays once (0.46.0).
  const trkHeld = new Map(), trkLit = new Map();
  B.dressTracker = (app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0]; if (!root) return;
    const combat = app?.viewed ?? game.combat; if (!combat) return;
    const book = B.getBook(), isGM = !!game.user?.isGM, words = B.bandWords?.() ?? {};
    const dots = B.setting("trackerDots") !== false;
    for (const li of root.querySelectorAll("li.combatant[data-combatant-id]")) {
      li.querySelector(".bk-trk-dots")?.remove();
      if (!dots) continue;
      const c = combat.combatants?.get?.(li.dataset.combatantId), actor = c?.actor;
      if (!actor || !B.isCreature(actor, { tokenDoc: c.token, includeFriendly: true })) continue;
      if (!isGM && (B.unseen(c) || B.keptOut(c.token))) continue;
      const key = B.kindKeyOf(actor), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
      if (!k || (!isGM && (k.hidden || (!k.first && !k.shapes?.length)))) continue;
      const span = globalThis.document.createElement("span");
      span.className = "bk-trk-dots";
      span.title = B.BANDS.map((b) => B.t(k.bands[b] ? "BESTIARY.Index.DotOn" : "BESTIARY.Index.DotOff", { band: words[b]?.name ?? B.t(`BESTIARY.Band.${b}`) })).join(", ");
      span.innerHTML = B.BANDS.map((b) => `<i class="${b}${k.bands[b] ? " on" : ""}"></i>`).join("");
      // A band told while the tracker is up: its dot lights with one soft ring. A second redraw inside the ring's time carries it on.
      const held = B.BANDS.filter((b) => k.bands[b]), id = `${combat.id}|${k.key}`, now = Date.now();
      if (trkHeld.size > 400) { trkHeld.clear(); trkLit.clear(); }
      for (const b of B.litBands(trkHeld.get(id), held)) trkLit.set(`${id}|${b}`, now);
      trkHeld.set(id, held);
      for (const b of held) { const age = now - (trkLit.get(`${id}|${b}`) ?? -Infinity); if (age < 650) B.pingDot(span.querySelector(`i.${b}`), { age }); }
      const name = li.querySelector(".token-name .name");
      if (name) name.append(span); else (li.querySelector(".token-name") ?? li).append(span);
      // The GM's strip under the row (E5, pick B with C): the bands still to tell, and the page.
      li.querySelector(".bk-trk-tell")?.remove();
      if (isGM) li.append(B.tellStrip(k, words));
    }
    root.querySelector(".bk-trk-all")?.remove();
    if (isGM && dots) {
      const keys = B.foldKeysOf(combat);
      if (keys.length) {
        const all = globalThis.document.createElement("button");
        all.type = "button"; all.className = "bk-trk-all";
        all.textContent = B.t("BESTIARY.Tracker.FolkAll", { count: keys.length });
        all.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); B.tellFolkAll(combat); });
        (root.querySelector("ol.combat-tracker") ?? root.querySelector(".combat-tracker"))?.before(all);
      }
    }
    root.querySelector(".bk-trk-bar")?.remove();
    const L = globalThis.Lorekeeper;
    if (!combat.started || !game.modules?.get?.("the-lorekeeper")?.active || typeof L?.fightPeopleCap !== "function") return;
    const cap = L.fightPeopleCap(); if (!cap) return;
    const used = Math.min(cap, (L.fightReadersOf?.(L.getRecord?.(), combat.id) ?? []).length), left = cap - used;
    const bar = globalThis.document.createElement("div");
    bar.className = "bk-trk-bar";
    bar.innerHTML = `<span>${foundry.utils.escapeHTML(B.t("BESTIARY.Tracker.Left", { left,
      cap }))}</span><span class="bk-trk-track">${Array.from({ length: cap }, (_, i) => `<i class="${i < used ? "used" : ""}"></i>`).join("")}</span>`;
    (root.querySelector("ol.combat-tracker") ?? root.querySelector(".combat-tracker"))?.before(bar);
  };

  /**
   * The book's sounds (pick B, pen and ink): short paper and ink sounds made in the browser, never a voice, played on this
   * computer alone at this player's volume (setting "sound", 0 is none) and under Foundry's interface volume.
   */
  let audio = null; const lastPlayed = new Map();
  const ear = () => {
    // 0.63.2: Foundry's own interface sound engine when it is up; starting a second one froze the screen for a fifth of a second.
    if (!audio && globalThis.game?.audio?.interface?.createGain) audio = game.audio.interface;
    if (!audio) { const A = globalThis.AudioContext ?? globalThis.webkitAudioContext; if (!A) return null; audio = new A(); }
    if (audio.state === "suspended") audio.resume?.().catch?.(() => {});
    return audio;
  };
  const loudness = () => {
    const mine = Number(B.setting("sound") ?? 40) / 100;
    let ui = 1; try { ui = Number(game.settings.get("core", "globalInterfaceVolume")); } catch { ui = 1; }
    return Math.max(0, Math.min(1, mine)) * (Number.isFinite(ui) ? ui : 1);
  };
  // The soft set (the owner's pick 2, 2026-11-20): paper and leather, quiet and dull, a hint more than a sound. Every voice
  // goes through one low-pass at this player's loudness; nothing creaks and there is no room around it.
  let noiseBuf = null, grainBuf = null;
  const buffers = (a) => {
    if (noiseBuf?.sampleRate === a.sampleRate) return;
    const n = a.sampleRate * 2; noiseBuf = a.createBuffer(1, n, a.sampleRate); grainBuf = a.createBuffer(1, n, a.sampleRate);
    const d = noiseBuf.getChannelData(0), g = grainBuf.getChannelData(0); let on = 0;
    for (let i = 0; i < n; i++) { d[i] = Math.random() * 2 - 1; if (Math.random() < 0.004) on = Math.random() < 0.6 ? 1 : 0.2; g[i] = (Math.random() * 2 - 1) * on; on *= 0.9993; }
  };
  /** Where a sound goes: quieter by the soft set's share and this player's loudness, then dulled. */
  const out = (a) => { const g = a.createGain(),
    lp = a.createBiquadFilter(); g.gain.value = 0.42 * loudness(); lp.type = "lowpass"; lp.frequency.value = 1900; g.connect(lp).connect(a.destination); return g; };
  /** Filtered noise: a page's swish (with `flutter`, the leaf's ripple), a breath of air, a nib's grain. */
  const noise = (a, t, dur, dest, { type = "bandpass", f = 1200, to = 0, q = 0.7, attack = 0.005, gain = 0.3, flutter = 0, grain = false } = {}) => {
    buffers(a);
    const src = a.createBufferSource(); src.buffer = grain ? grainBuf : noiseBuf; src.loop = true;
    const flt = a.createBiquadFilter(); flt.type = type; flt.Q.value = q; flt.frequency.setValueAtTime(f, t); if (to) flt.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = a.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(flt).connect(g);
    if (flutter) {
      const lfo = a.createOscillator(), depth = a.createGain(), ripple = a.createGain();
      lfo.type = "triangle"; lfo.frequency.setValueAtTime(flutter, t); lfo.frequency.linearRampToValueAtTime(flutter * 0.55, t + dur); depth.gain.value = 0.45; ripple.gain.value = 0.6;
      lfo.connect(depth).connect(ripple.gain); g.connect(ripple).connect(dest); lfo.start(t); lfo.stop(t + dur + 0.05);
    } else g.connect(dest);
    src.start(t, Math.random() * 1.5); src.stop(t + dur + 0.05);
  };
  /** A low body under a landing: a sine falling in pitch. */
  const tone = (a, t, f0, f1, dur, gain, dest) => {
    const o = a.createOscillator(), g = a.createGain();
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(gain, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest); o.start(t); o.stop(t + dur + 0.02);
  };
  const SOUNDS = {
    // The board swings over the spine (air), then lands on the left (a soft thump at 1.22 s, as the board does).
    cover: (a, t) => { const d = out(a); noise(a, t + 0.25, 0.8, d, { f: 900, to: 260, attack: 0.25, gain: 0.22 }); tone(a, t + 1.22, 120, 62, 0.3, 0.55, d); noise(a, t + 1.22, 0.22, d, { type: "lowpass", f: 320, gain: 0.3 }); },
    shut: (a, t) => { const d = out(a); noise(a, t, 0.55, d, { f: 380, to: 900, q: 0.6, attack: 0.3, gain: 0.2 }); tone(a, t + 0.66, 130, 58, 0.34, 0.7, d); noise(a, t + 0.66, 0.25, d, { type: "lowpass", f: 280, gain: 0.38 }); },
    page: (a, t) => { const d = out(a); noise(a, t, 0.42, d, { f: 1500, to: 3600, q: 0.55, attack: 0.08, gain: 0.22, flutter: 34 }); noise(a, t + 0.4, 0.12, d, { type: "lowpass", f: 380, gain: 0.12 }); },
    pen: (a, t, { dur = 1.4 } = {}) => { const d = out(a); let x = t; while (x < t + dur) { const len = 0.05 + Math.random() * 0.09; noise(a, x, len, d, { grain: true, f: 3600 + Math.random() * 1800, q: 2.2, attack: 0.01, gain: 0.22 }); x += len + 0.02 + Math.random() * 0.06; } },
    blot: (a, t) => { const d = out(a); noise(a, t, 0.2, d, { type: "lowpass", f: 520, gain: 0.3, attack: 0.012 }); tone(a, t, 150, 90, 0.1, 0.12, d); },
    stamp: (a, t) => { const d = out(a); tone(a, t, 150, 85, 0.14, 0.7, d); noise(a, t, 0.07, d, { f: 800, q: 0.9, gain: 0.3 }); }
  };
  B.SOUND_NAMES = Object.freeze(Object.keys(SOUNDS));
  /** One of the book's sounds, after `delay` seconds; the same sound twice within a moment plays once. */
  B.sound = (name, { delay = 0, dur } = {}) => {
    try {
      const play = SOUNDS[name]; if (!play || !(loudness() > 0)) return false;
      const now = Date.now(); if (now - (lastPlayed.get(name) ?? 0) < 150) return false; lastPlayed.set(name, now);
      const a = ear(); if (!a) return false;
      play(a, a.currentTime + Math.max(0, Number(delay) || 0), { dur });
      return true;
    } catch (err) { B.warn("sound", err); return false; }
  };

  /**
   * Foundry's Configure Settings, Bestiary's tab: a heading over each group and, for the GM, the three quick setups.
   * A quick setup only ticks the boxes; Save Changes keeps them, as with any setting.
   */
  /**
   * 0.54.0 (the owner's pick A, "it reads with a bunch of stuff"): each Bestiary setting in Foundry's list shows one short line
   * (BESTIARY.Short.<name>) and keeps its whole explanation behind a ? that opens under it. A setting with no short line is left.
   */
  B.helpHtml = (short, full) => `${foundry.utils.escapeHTML(short)} <details class="bk-help"><summary title="${foundry.utils.escapeHTML(B.t("BESTIARY.Short.Help"))}" aria-label="${foundry.utils.escapeHTML(B.t("BESTIARY.Short.Help"))}">?</summary><span class="bk-help-full">${foundry.utils.escapeHTML(full)}</span></details>`;
  B.shortenHints = (tab) => {
    for (const [id, cfg] of game.settings.settings) {
      if (cfg.namespace !== B.ID || !cfg.config || typeof cfg.hint !== "string") continue;
      const name = cfg.hint.replace(/^BESTIARY\.Setting\./, "").replace(/Hint$/, "");
      const shortKey = `BESTIARY.Short.${name}`;
      if (!game.i18n.has(shortKey)) continue;
      const hint = tab.querySelector(`[name="${id}"]`)?.closest(".form-group")?.querySelector(".hint");
      if (!hint || hint.dataset.bkShort) continue;
      hint.dataset.bkShort = "1";
      hint.innerHTML = B.helpHtml(B.t(shortKey), B.t(cfg.hint));
    }
  };
  B.dressSettings = (app, html) => {
    const root = typeof html?.querySelector === "function" ? html : html?.[0]; if (!root) return;
    const tab = root.querySelector(`section.tab[data-tab="${B.ID}"]`) ?? root.querySelector(`[data-tab="${B.ID}"]`); if (!tab || tab.querySelector(".bk-set-head")) return;
    const rowOf = (key) => tab.querySelector(`[name="${B.ID}.${key}"]`)?.closest(".form-group");
    const head = (label, note) => { const h = globalThis.document.createElement("h3"); h.className = "bk-set-head"; h.innerHTML = `${foundry.utils.escapeHTML(label)}<small>${foundry.utils.escapeHTML(note)}</small>`; return h; };
    for (const g of B.SETTING_GROUPS) rowOf(g.keys.find((k) => rowOf(k)))?.before(head(B.t(`BESTIARY.SetGroup.${g.id}`), B.t(`BESTIARY.SetGroup.${g.id}Hint`)));
    rowOf("tableColour")?.before(head(B.t("BESTIARY.SetGroup.Windows"), B.t("BESTIARY.SetGroup.WindowsHint")));
    B.dressTableSettings?.(tab);
    rowOf("motion")?.before(head(B.t("BESTIARY.SetGroup.You"), B.t("BESTIARY.SetGroup.YouHint")));
    B.shortenHints(tab);
    if (!game.user?.isGM) return;
    const bar = globalThis.document.createElement("div");
    bar.className = "bk-quick";
    bar.innerHTML = `<span>${foundry.utils.escapeHTML(B.t("BESTIARY.Quick.Label"))}</span>` + ["all", "lighter", "before"].map((q) => `<button type="button" data-bk-quick="${q}" title="${foundry.utils.escapeHTML(B.t(`BESTIARY.Quick.${q}Hint`))}">${foundry.utils.escapeHTML(B.t(`BESTIARY.Quick.${q}`))}</button>`).join("") + `<small class="bk-quick-note" hidden>${foundry.utils.escapeHTML(B.t("BESTIARY.Quick.Note"))}</small>`;
    bar.addEventListener("click", (ev) => {
      const btn = ev.target.closest("[data-bk-quick]"); if (!btn) return;
      ev.preventDefault();
      for (const [key, on] of Object.entries(B.quickSetup(btn.dataset.bkQuick))) {
        const input = tab.querySelector(`[name="${B.ID}.${key}"]`); if (!input || input.checked === on) continue;
        input.checked = on; input.dispatchEvent(new Event("change", { bubbles: true }));
      }
      bar.querySelectorAll("[data-bk-quick]").forEach((b) => b.classList.toggle("on", b === btn));
      bar.querySelector(".bk-quick-note").hidden = false;
    });
    (tab.querySelector(".bk-set-head") ?? tab.firstElementChild)?.before(bar);
  };

  /**
   * The Hunters' Log lost its torn corner in 0.25.0. A world that chose that look before kept the corner (the default),
   * so it comes off once; a GM who turns it back on afterwards keeps it.
   */
  B.dropHuntersTear = async () => {
    if (!B.isWriter() || B.setting("tearFixed")) return;
    const saved = B.setting("look") ?? {};
    if (saved.title === "The Hunters' Log" && !("tear" in saved)) await game.settings.set(B.ID, "look", { ...saved, tear: false });
    await game.settings.set(B.ID, "tearFixed", true);
  };
  /**
   * 0.38.3: the Clean Folio look's cover says Bestiary now, like the module. A world that saved that look while its
   * cover still said "The Bestiary" gets the new word, so the look picker still knows it; any other title is left alone.
   */
  B.renameCover = async () => {
    if (!B.isWriter()) return false;
    const saved = B.setting("look") ?? {};
    if (saved.title !== "The Bestiary") return false;
    await game.settings.set(B.ID, "look", { ...saved, title: "Bestiary" });
    return true;
  };
  /** The screen's free space for the book (0.50.0): right of Foundry's left tools, left of its sidebar, the window's full height. */
  B.screenRoom = () => {
    const doc = globalThis.document, edge = (id, side) => { const r = doc?.getElementById?.(id)?.getBoundingClientRect?.(); return r && r.width ? r[side] : null; };
    const width = globalThis.innerWidth ?? 1000;
    // v13: the tools are the scene controls' column (#ui-left itself spans half the screen); the sidebar is #sidebar.
    return { left: edge("scene-controls", "right") ?? edge("ui-left-column-1", "right") ?? 0, right: edge("sidebar", "left") ?? width, height: globalThis.innerHeight ?? 700 };
  };
  /** 0.49.0: a world still wearing the old Lich's Pages gets the new ones, cover and pages together (B.vecnaUpgrade). */
  B.upgradeVecna = async () => {
    if (!B.isWriter()) return false;
    const next = B.vecnaUpgrade(B.setting("look") ?? {}, await B.readyLooks());
    if (!next) return false;
    await game.settings.set(B.ID, "look", next);
    return true;
  };
  /** 0.50.1: the writer dresses the book in the look that goes with Lorekeeper's theme now (B.followTheme says when). */
  B.followLorekeeperTheme = async () => {
    if (!B.isWriter() || !game.modules?.get?.("the-lorekeeper")?.active) return false;
    let theme = null; try { theme = game.modules.get("the-lorekeeper")?.api?.theme?.() ?? null; } catch { theme = null; }
    const next = B.followTheme(B.setting("look") ?? {}, theme, await B.readyLooks());
    if (!next) return false;
    await game.settings.set(B.ID, "look", next);
    if (!B.setting("lookOffered")) await game.settings.set(B.ID, "lookOffered", true);
    return true;
  };
  /**
   * 0.51.1 (found on the owner's table: the book still looked like the old version): the book takes the campaign's look by
   * itself when the world opens, not only when the GM switches Lorekeeper's theme. Lorekeeper's theme says which (an "auto"
   * theme as it resolves), else the campaign or the world's name, as the offer below reads it. B.followTheme decides: the
   * book's own look or another campaign's ready-made book changes; a look the GM built and the Clean Folio stay. A GM who
   * said No to the offer is never dressed again.
   */
  B.followCampaignNow = async () => {
    if (!B.isWriter() || B.setting("lookDeclined")) return false;
    const lk = game.modules?.get?.("the-lorekeeper")?.active ? globalThis.Lorekeeper : null;
    let theme = null; try { theme = lk ? game.modules.get("the-lorekeeper")?.api?.theme?.() ?? null : null; } catch { theme = null; }
    if (!B.THEME_LOOK[theme]) theme = B.themeOfLook(B.campaignLook({ lorekeeper: lk, theme: null, names: [game.world?.id ?? "", game.world?.title ?? ""] }));
    const next = B.followTheme(B.setting("look") ?? {}, theme, await B.readyLooks());
    if (!next) return false;
    await game.settings.set(B.ID, "look", next);
    if (!B.setting("lookOffered")) await game.settings.set(B.ID, "lookOffered", true);
    return true;
  };
  /** The first time the GM opens the book in a world still wearing the book's own look, it offers the campaign's. Asked once. */
  B.offerLook = async () => {
    const lk = game.modules?.get?.("the-lorekeeper")?.active ? globalThis.Lorekeeper : null;
    let theme = null; try { theme = lk ? game.modules.get("the-lorekeeper")?.api?.theme?.() ?? null : null; } catch { theme = null; }
    const id = B.campaignLook({ lorekeeper: lk, theme, names: [game.world?.id ?? "", game.world?.title ?? ""] });
    if (!B.isWriter() || !id || B.setting("lookOffered") || Object.keys(B.setting("look") ?? {}).length) return;
    await game.settings.set(B.ID, "lookOffered", true);
    const look = (await B.readyLooks())[id]; if (!look) return;
    const yes = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Look"), content: `<p>${foundry.utils.escapeHTML(B.t("BESTIARY.Look.Offer", { name: look.title || id }))}</p>` });
    if (yes) await game.settings.set(B.ID, "look", B.lookFile(look));
    else await game.settings.set(B.ID, "lookDeclined", true);
  };
  /** 0.63.4: the book with each page's kept facts filled in from its sheet (`all`: brought up to date too). The book itself when nothing is due. */
  B.withFacts = (book, { all = true } = {}) => { const pages = B.factsDue(book, { all }); return pages.length ? B.applyOp(book, { kind: "facts", pages }) : book; };
  /** Once a load, the writer GM: every page's kept facts brought up to its sheet as it is now. One write, or none. */
  B.keepFacts = async () => {
    if (!B.isWriter()) return 0;
    await B.vaultReady;
    if (B.vaultState?.() === "loading") return 0;
    const pages = B.factsDue(B.getBook(), { all: true });
    if (pages.length) await B.op({ kind: "facts", key: pages[0].key, pages, quiet: true });
    return pages.length;
  };
  /** A sheet is deleted: the writer GM keeps what it said, unless another sheet of the same page is still here. */
  B.onSheetDeleted = (actor) => {
    if (!B.isWriter() || !actor?.id || actor.pack) return;
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, `Actor.${actor.id}`)];
    if (!k || !(k.keys ?? [k.key]).includes(`Actor.${actor.id}`) || B.sheetActorOf(k)) return;
    const facts = book.safe ? null : B.keptFacts(actor, { labels: B.labels(), t: B.t });
    if (facts && JSON.stringify(facts) !== JSON.stringify(k.facts)) return B.op({ kind: "facts", key: k.key, pages: [{ key: k.key, facts, sheet: B.sheetOf(actor) }], quiet: true });
  };
  /** Ops a player may never send, but another GM may: anything. Whole-book swaps carry the book itself. */
  const NOT_PURE = new Set(["load", "swap"]);
  /** The writer, one op: apply it, save once if the book changed, then the card and the moment. A batch saves once for all of it. */
  const writeOp = async (op) => {
    if (op.kind === "load") { await B.keepBefore("load"); await B.saveBook(B.withFacts(op.book, { all: false })); return; }
    if (op.kind === "swap") {
      const before = B.bookBefore(); if (!before) return;
      const now = B.getBook();
      await B.setBefore({ at: new Date().toISOString(), why: "swap", book: now });
      await B.saveBook(before.book);
      return;
    }
    if (op.kind === "import" && op.replace) await B.keepBefore("replace");
    const start = B.getBook();
    let book = start;
    const told = [];
    for (let one of op.kind === "batch" ? (op.ops ?? []) : [op]) {
      if (!one?.kind || one.kind === "batch" || NOT_PURE.has(one.kind)) continue;
      if (one.kind === "meet" && !book.kinds?.[B.resolveKey(book, one.key)]?.first && (B.lorekeeperMystery(one.key) || B.actorMystery(one.key))) one = { ...one, mystery: true };
      const after = B.applyOp(book, one);
      told.push({ op: one, before: book, after });
      book = after;
    }
    // Nothing new (a blow showing what the book already knew, a sighting already counted): no write, no news.
    if (!told.length || (!op.again && JSON.stringify(book) === JSON.stringify(start))) return;
    // 0.63.4: a new page keeps what its sheet says in the same write.
    await B.saveBook(op.kind === "facts" ? book : B.withFacts(book, { all: false }));
    for (const { op: one, before, after } of told) {
      // A Size Up told on Lorekeeper's own card (E4) posts no second card of ours.
      if (B.setting("chatCards") !== false && !one.quiet) await B.announce(one, before, after);
      const moment = B.opMoment(one, before, after);
      if (moment) B.moment(moment);
      // 0.59.0: a first meeting or a kill the party saw plays on the map too, on every screen that shows the token (ids only).
      B.mapSend?.(B.mapMomentOf?.(one, before, after));
      if (moment?.type === "first") B.fillLore(moment.key);
      // Other modules hear of a meeting, an escape or a fall once it is in the book (Angel's Emporium drafts shop bounties).
      try { const news = B.metNews(one, before, after); if (news) Hooks.callAll("bestiary.met", news); } catch (err) { B.warn("met hook", err); }
    }
  };
  /**
   * Apply one op to the world's book. Writes queue on the writing GM's client; anyone else (a player, or a second GM)
   * sends theirs to the writer over the socket. Resolves true when the op was applied or sent, false when no GM is online.
   */
  B.op = (op) => {
    if (B.isWriter()) {
      // A write that fails says so in one plain line and resolves false; the queue goes on with the next.
      // 0.58.0: nothing is written until the GM's screen has read the vault (or found it missing).
      const run = queue.then(() => B.vaultReady).then(() => writeOp(op));
      queue = run.catch(() => {});
      return run.then(() => true, (err) => { B.warn("book", err); ui.notifications?.error?.(B.t("BESTIARY.Error.Write")); return false; });
    }
    if (!game.users?.activeGM) { ui.notifications?.warn?.(B.t("BESTIARY.Notes.NoGM")); return Promise.resolve(false); }
    // 0.58.1: a second GM's op may carry GM notes, real names or a whole book, and every screen hears the socket.
    if (game.user?.isGM && relayVault()) return B.relayOp(op);
    if (game.user?.isGM && !relayWarned) { relayWarned = true; ui.notifications?.warn?.(B.t("BESTIARY.Vault.RelayOff"), { permanent: true }); }
    return sendOp(op);
  };
  const sendOp = (op) => {
    try { game.socket.emit(B.SOCKET, { type: "op", op, userId: game.user?.id ?? null }); } catch (err) { B.warn("socket", err); return Promise.resolve(false); }
    return Promise.resolve(true);
  };

  /**
   * The relay (0.58.1). A GM who is not the writer puts the op in the kit vault under a one-time key and sends only the
   * key; the writer reads the op from the vault, applies it, clears the key and says so. A key is used again only once
   * the writer has cleared it. Without a usable vault the op goes over the socket as before, and the GM is told once.
   */
  const RELAY = `${B.ID}.relay`;
  let relayWarned = false;
  const relayVault = () => (globalThis.KitVault?.usable?.() ? globalThis.KitVault : null);
  const slotsUsed = new Set(), slotOf = new Map();
  B.relayKey = (userId, slot) => `${RELAY}-${userId}-${slot}`;
  B.relayTries = [0, 250, 500, 1000, 2000];
  B.relayOp = async (op) => {
    const v = relayVault();
    let slot = 0; while (slotsUsed.has(slot)) slot++;
    slotsUsed.add(slot);
    const key = B.relayKey(game.user.id, slot), nonce = B.uid();
    try { await v.write(key, { nonce, op }); }
    catch (err) {
      slotsUsed.delete(slot); B.warn("relay", err);
      if (!relayWarned) { relayWarned = true; ui.notifications?.warn?.(B.t("BESTIARY.Vault.RelayOff"), { permanent: true }); }
      return sendOp(op);
    }
    slotOf.set(nonce, slot);
    try { game.socket.emit(B.SOCKET, { type: "relay", key, nonce }); } catch (err) { B.warn("socket", err); return false; }
    return true;
  };
  /** The writer cleared a key this screen sent: its slot may be used again. A slot never answered stays out of use. */
  B.onRelayed = (data, user) => {
    if (!user?.isGM || !slotOf.has(data?.nonce)) return;
    slotsUsed.delete(slotOf.get(data.nonce)); slotOf.delete(data.nonce);
  };
  let relayLostSaid = false;
  /** The writer: read the op a GM put in the vault, apply it, clear the key, and tell the sender. */
  B.onRelay = async (data, user) => {
    if (!B.isWriter() || !user?.isGM) return;
    const key = String(data?.key ?? ""), nonce = String(data?.nonce ?? "");
    // Only a key of the sender's own, so one GM's screen never reads another's.
    const own = `${RELAY}-${user.id}-`;
    if (!key.startsWith(own) || !/^\d{1,3}$/.test(key.slice(own.length)) || !nonce) return;
    const v = relayVault();
    let got = null;
    for (const wait of v ? B.relayTries : []) {
      if (wait) await new Promise((r) => setTimeout(r, wait));
      try { const x = await v.read(key); if (x?.nonce === nonce) { got = x; break; } } catch (err) { B.warn("relay", err); }
      // A file made since this screen last looked is found by looking again.
      v.forget?.();
    }
    if (!got?.op || typeof got.op !== "object") {
      if (!relayLostSaid) { relayLostSaid = true; ui.notifications?.warn?.(B.t("BESTIARY.Vault.RelayLost")); }
      return;
    }
    await B.op(got.op);
    try { await v.write(key, null); } catch (err) { B.warn("relay", err); }
    try { game.socket.emit(B.SOCKET, { type: "relayed", nonce }); } catch (err) { B.warn("socket", err); }
  };

  /**
   * Who sent a packet: only the id Foundry's server hands the handler (it cannot be forged). A packet without one, or from
   * a user this world does not know, is not believed at all; nothing a packet says about its own sender is read.
   */
  B.senderOf = (data, sender) => (typeof sender === "string" && sender && game.users?.get?.(sender) ? { id: sender, trusted: true } : null);
  /** Packets only the writing GM sends: what plays on every screen, and the ask to look again. */
  const FROM_GM = new Set(["rise", "moment", "recap", "look", "map"]);
  B.onSocket = (data, sender) => {
    const from = B.senderOf(data, sender);
    if (!from || !data || typeof data !== "object") return;
    // Every name a packet carries for its sender is the sender's real one.
    data = { ...data, userId: from.id };
    const user = game.users.get(from.id);
    if (FROM_GM.has(data.type) && !user?.isGM) return;
    if (data.type === "hit") { if (B.isWriter()) B.onHit(data, user); return; }
    if (data.type === "recall") { if (B.isWriter()) B.onRecall(data, from); return; }
    if (data.type === "autopsy") { if (B.isWriter()) B.onAutopsy(data, from); return; } // 0.59.3
    if (data.type === "relay") { B.onRelay(data, user).catch((err) => B.warn("relay", err)); return; }
    if (data.type === "relayed") { B.onRelayed(data, user); return; }
    if (data.type === "rise") { B.playRise(data); return; }
    if (data.type === "moment") { B.playMoment(data.moment); return; }
    if (data.type === "map") { B.playMap?.(data.list); return; }
    if (data.type === "recap") { B.playRecap(data); return; }
    // Seen and heard (0.57.1): only the scene the sender looks at, and only tokens their own could find.
    if (data.type === "seen" || data.type === "heard") {
      if (!B.isWriter()) return;
      const fair = B.mayPerceive?.(user, data, data.type); if (!fair) return;
      if (data.type === "seen") B.onSeen?.(fair); else B.onHeard?.(fair);
      return;
    }
    if (data.type === "did" || data.type === "tried") { B.onFightNote?.(data, user); return; } // 0.65.0
    if (data.type === "struck") { B.onStruck?.(data, user); return; }
    if (data.type === "eyes") { B.onEyes?.(data); return; }
    if (data.type === "look") { B.lookAgain?.(); return; }
    if (data?.type !== "op" || !B.isWriter()) return;
    const op = data.op ?? {};
    // Another GM's op is the GM's own, whatever its kind: Foundry vouches for who sent it.
    if (user?.isGM) { B.op(op); return; }
    if (NOT_PURE.has(op.kind) || op.kind === "batch") return;
    if (!B.playerMayOp(op, { playersName: B.setting("playersName") !== false, playersDraw: B.setting("playersDraw") !== false })) return;
    // A player's note is theirs: the sender's name and id, never what the packet claims.
    const by = user.character?.id ?? user.id ?? null, byName = user.character?.name ?? user.name ?? "";
    // A page the GM hides is not the party's to write on (0.57.1); a picture is a file path or a web address, never a
    // pasted image that every client would load with the world; and one player keeps at most PLAYER_NOTES notes a page.
    if (op.kind !== "shape") {
      const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, op.key)];
      if (!k || k.hidden) return;
      if (op.kind === "picture" && op.img != null && !B.fairPicture(op.img)) return;
      if (op.kind === "note" && (k.notes ?? []).filter((n) => n.by === by).length >= B.PLAYER_NOTES) return;
    }
    // A shape is signed by the character who took it, and only its owner may say so.
    if (op.kind === "shape") {
      const host = game.actors?.get?.(op.by);
      if (!host || !host.testUserPermission?.(user, "OWNER")) return;
      B.op({ ...op, byName: host.name });
      return;
    }
    // Rewording or withdrawing: only a note this sender wrote, still unstamped. The model checks again on apply.
    if (op.kind === "amend" || op.kind === "unnote") {
      const book = B.getBook(), n = book.kinds?.[B.resolveKey(book, op.key)]?.notes?.find((x) => x.id === op.id);
      if (!n || n.by !== by || n.verdict !== null) return;
    }
    // Notes, amendments and withdrawals carry the sender, so a player touches only their own.
    // A new note keeps the id its writer's screen gave it (so they can reword it), unless that id is taken or odd (0.57.2).
    if (op.kind === "note") {
      const k = B.getBook().kinds?.[B.resolveKey(B.getBook(), op.key)];
      const fresh = typeof op.id === "string" && /^[\w-]{1,40}$/.test(op.id) && !(k?.notes ?? []).some((n) => n.id === op.id);
      B.op({ ...op, id: fresh ? op.id : B.uid(), by, byName });
      return;
    }
    B.op(["amend", "unnote"].includes(op.kind) ? { ...op, by, byName } : op);
  };

  /** When the book's queued writes are done. */
  B.settled = () => queue;

  /**
   * The bands as the table names them: Lorekeeper's words for beasts (or people) where it is on and the GM set any, with
   * what each band means and the DC a roll needs; else the book's own words. Read once per render.
   */
  B.bandWords = (key = null) => {
    const own = (b) => ({ name: B.t(`BESTIARY.Band.${b}`), meaning: B.t(`BESTIARY.Band.${b}Hint`), dc: null });
    const out = Object.fromEntries(B.BANDS.map((b) => [b, own(b)]));
    const L = globalThis.Lorekeeper;
    if (!game.modules?.get?.("the-lorekeeper")?.active || !L) return out;
    try {
      const words = L.bandWordsNow?.() ?? null;
      const lk = (s) => game.i18n?.localize?.(s) ?? s;
      const dcs = L.faceDcs && L.dcsSetting ? L.faceDcs((L.readRecord ?? L.getRecord)?.() ?? null, key, L.dcsSetting()) : (L.dcsSetting?.() ?? null);
      for (const b of B.BANDS) {
        const lb = B.TO_LOREKEEPER[b];
        const name = L.bandName ? L.bandName(lb, { kind: "Beasts", words, t: lk }) : (words?.beasts?.[lb] || words?.people?.[lb] || lk(`LOREKEEPER.Tier.${lb}`));
        const meaning = L.bandMeaning ? L.bandMeaning(lb, { words, t: lk }) : "";
        out[b] = { name: name || out[b].name, meaning: meaning || out[b].meaning, dc: Number(dcs?.[lb]) || null };
      }
    } catch (err) { B.warn("band words", err); }
    return out;
  };

  /** The campaign's voice for an AI: Lorekeeper's where it is on and set, else the book's own setting as the "setting" line. */
  B.voiceNow = () => {
    const L = globalThis.Lorekeeper;
    try { if (game.modules?.get?.("the-lorekeeper")?.active && L?.campaignVoiceNow) { const v = L.campaignVoiceNow(); if (v && (v.setting || v.use?.length || v.never?.length || v.secrets?.length)) return v; } } catch { /* the book's own */ }
    const own = String(B.setting("voice") ?? "").trim();
    return own ? { setting: own, use: [], never: [], secrets: [] } : null;
  };
  /** The campaign's name for the formula: Lorekeeper's pack where it has one, else the world's title. */
  B.campaignName = () => {
    const L = globalThis.Lorekeeper;
    try { const pack = L?.packById?.(L.campaignNow?.()); if (pack) return pack.titleKey ? game.i18n.localize(pack.titleKey) : pack.title; } catch { /* the world's */ }
    return game.world?.title ?? "";
  };
  /**
   * The formula file for an AI (Import page, Copy for your AI): the shipped formula, the voice, the bands' words at this table,
   * and the creatures to write: every kind still owing lore (ticked) with what its sheet says, plus any names typed in.
   */
  B.formulaFor = async ({ example = true, voice = true, owed = true, more = "" } = {}) => {
    let formula = null;
    try { const res = await fetch(`modules/${B.ID}/data/entry-formula.json`, { cache: "no-store" }); formula = res.ok ? await res.json() : null; } catch (err) { B.warn("formula", err); }
    if (!formula?.output_shape) { ui.notifications?.warn?.(B.t("BESTIARY.Import.NoFormula")); return null; }
    const labels = B.labels(), words = B.bandWords();
    const creatures = [];
    if (owed) for (const k of Object.values(B.getBook().kinds)) {
      if (B.BANDS.some((b) => k.lore?.[b]?.length)) continue;
      const facts = B.factsFor(k, { labels, t: B.t });
      creatures.push({ name: k.name,
        kind: [labels.sizes?.[k.size] ?? k.size, labels.types?.[B.groupWord(k.group)] ?? (B.groupWord(k.group) === "unknown" ? "" : B.groupWord(k.group))].filter(Boolean).join(" "),
        facts: [...(facts.folk ?? []), ...(facts.hunters ?? [])], alias: k.alias });
    }
    for (const n of String(more ?? "").split(/[,\n]/).map((x) => x.trim()).filter(Boolean)) if (!creatures.some((c) => c.name.toLowerCase() === n.toLowerCase())) creatures.push({ name: n });
    return B.formulaFile(formula, { example, voice: voice ? B.voiceNow() : null, campaign: voice ? B.campaignName() : "", creatures, words });
  };
  /** The standard's markdown as HTML, enough for the doc it ships: headings, lists, a table, code, bold, inline code. */
  B.markdown = (md) => {
    const esc = (x) => String(x).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const inline = (x) => esc(x).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>");
    const out = []; const lines = String(md ?? "").split("\n"); let i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre>${esc(buf.join("\n"))}</pre>`); continue; }
      if (/^\|/.test(l)) { const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]); const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => inline(c.trim())); const body = rows.filter((r) => !/^\|\s*-+/.test(r)); out.push(`<table><thead><tr>${cells(body[0]).map((c) => `<th>${c}</th>`).join("")}</tr></thead><tbody>${body.slice(1).map((r) => `<tr>${cells(r).map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`); continue; }
      if (/^- /.test(l)) { const items = []; while (i < lines.length && /^- /.test(lines[i])) items.push(lines[i++].slice(2)); out.push(`<ul>${items.map((x) => `<li>${inline(x)}</li>`).join("")}</ul>`); continue; }
      const h = /^(#{1,3}) (.*)/.exec(l); if (h) { out.push(`<h${h[1].length + 1}>${inline(h[2])}</h${h[1].length + 1}>`); i++; continue; }
      if (!l.trim()) { i++; continue; }
      const buf = [l]; i++; while (i < lines.length && lines[i].trim() && !/^(#|- |\||```)/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<p>${inline(buf.join(" "))}</p>`);
    }
    return out.join("");
  };

  /** The look the GM set, over the book's own. */
  B.lookNow = () => B.lookOf(B.setting("look") ?? {});
  /** The GM's own look as it stood before the last press that replaced it (back to the book's own, a ready-made look, a file), or null. */
  B.lookBefore = () => { const b = B.setting("lookBefore"); return b?.look && typeof b.look === "object" ? b : null; };
  /** Before a press replaces the look: a hand-built look is kept as the one copy. The book's own and ready-made looks are not (they can be picked again). */
  B.keepLook = async (ready = {}) => {
    const keep = B.lookToKeep(B.setting("look") ?? {}, ready); if (!keep) return false;
    await game.settings.set(B.ID, "lookBefore", { at: new Date().toISOString(), look: keep }); return true;
  };
  /** Put my look back: the kept look is worn again. If the look it replaces was hand-built too, that one is kept in its place, so nothing is lost. */
  B.lookBack = async (ready = {}) => {
    const before = B.lookBefore(); if (!before) return false;
    const keep = B.lookToKeep(B.setting("look") ?? {}, ready);
    await game.settings.set(B.ID, "lookBefore", keep ? { at: new Date().toISOString(), look: keep } : null);
    await game.settings.set(B.ID, "look", B.lookFile(before.look)); return true;
  };
  /** The safety copy: the book as it stood before the last replacing press, or null. */
  B.bookBefore = () => { const v = B.vaultBefore?.(); const b = v === undefined ? B.setting("bookBefore") : v; return b?.book?.kinds ? b : null; };
  /** 0.58.0: the safety copy is a whole book, so on a GM's screen with the vault it lives there; the setting says only when. */
  B.setBefore = (entry) => (B.vaultKeepBefore ? B.vaultKeepBefore(entry) : game.settings.set(B.ID, "bookBefore", entry));
  /** Keep the current book as the safety copy before something replaces it. */
  B.keepBefore = (why) => B.setBefore({ at: new Date().toISOString(), why: String(why ?? ""), book: B.getBook() });
  /** Swap the safety copy in: the book it replaces becomes the new safety copy, so the press undoes itself. */
  B.swapBefore = async () => { if (!B.bookBefore()) return false; return B.op({ kind: "swap" }); };
  /** A whole book from a file, in the write queue: the book it replaces is kept as the safety copy first. */
  B.loadBook = (book) => B.op({ kind: "load", book });
  /** This viewer's reading: `at` is when they last opened the book (null the first time), `keys` when they last read each page. */
  B.seenNow = () => { const s = B.setting("seen"),
    map = (o) => (o && typeof o === "object" ? { ...o } : {}); return { at: typeof s?.at === "string" ? s.at : null, keys: map(s?.keys), veiled: map(s?.veiled) }; };
  /** `veiled` (0.46.0): pages read only while they were a mystery or a sound, so they are still drawn in once that lifts. */
  B.saveSeen = (seen) => { try { const veiled = seen?.veiled ?? {}; return game.settings.set(B.ID, "seen", { at: seen?.at ?? null, keys: seen?.keys ?? {}, ...(Object.keys(veiled).length ? { veiled } : {}) }); } catch (err) { B.warn("seen", err); return null; } };
  /** The pictures the book draws with, fetched early so the pages never open dark while the deckle masks load. */
  B.preloadPictures = () => {
    const own = ["deckle.png", "deckle-l.png", "paper.jpg", "leather.jpg", "foxing2.png", "rule.png", "label.png", "tape.png", "stamp-slain.png", "stamp-true.png", "stamp-false.png"].map((f) => `modules/${B.ID}/assets/tex/${f}`);
    const look = B.lookNow();
    const art = B.boardArt(look), theirs = [...B.LOOK_FIELDS.pictures.map((k) => look[k]), art?.board, art?.title, ...Object.values(B.sealPictures(look) ?? {})].filter(Boolean);
    for (const src of [...own, ...theirs]) { try { const img = new Image(); img.src = src; } catch { /* no DOM */ } }
  };
  /** The fonts Foundry knows, for the Look page's lists: its own and any the GM added in Font Configuration. */
  B.fontNames = () => { try { return Object.keys(globalThis.CONFIG?.fontDefinitions ?? {}).sort(); } catch { return []; } };

  /** The ready-made looks that ship in looks/, fetched once: { id: look }. A file that will not load is left out. */
  let readyMemo = null;
  B.readyLooks = async () => {
    if (readyMemo) return readyMemo;
    const out = {};
    await Promise.all(B.READY_LOOKS.flatMap((r) => r.looks).map(async ([id]) => {
      try { const res = await fetch(`modules/${B.ID}/looks/${id}.json`); if (!res.ok) return; const { look } = B.parseLook(await res.text()); if (look) out[id] = look; }
      catch (err) { B.warn("ready look", id, err); }
    }));
    return (readyMemo = out);
  };
  /**
   * The monster books Lorekeeper ships, for the Import page: [{ id, label, url }]. 0.36.0: a book's standard creatures live in
   * Lorekeeper's own data and its campaign's own in Example Campaigns, so `url` names every half that is there, joined by "|",
   * and the button reads them all (before, it read the Example Campaigns half alone, and no Troll or Goblin came in). Vecna's
   * book lives in Lorekeeper alone.
   */
  let booksMemo = null;
  B.monsterBooks = async () => {
    if (booksMemo) return booksMemo;
    const want = [{ id: "skald", label: "BESTIARY.Import.BookSkald" }, { id: "vanrichten", label: "BESTIARY.Import.BookVanRichten" }, { id: "vecna", label: "BESTIARY.Import.BookVecna" }];
    const homes = [["the-lorekeeper", "modules/the-lorekeeper/data"], ["the-lorekeeper-examples", "modules/the-lorekeeper-examples/data"]].filter(([id]) => game.modules?.get?.(id));
    const out = [];
    for (const w of want) {
      const urls = [];
      for (const [, base] of homes) { const url = `${base}/monsters-${w.id}.json`; try { const res = await fetch(url, { method: "HEAD", cache: "no-store" }); if (res.ok) urls.push(url); } catch { /* not there */ } }
      if (urls.length) out.push({ id: w.id, label: B.t(w.label), url: urls.join("|") });
    }
    booksMemo = out;
    return out;
  };
  /** The picture in a drop: a web address or a path to an image, or a Foundry document with one (a journal image page, an actor). */
  B.droppedImage = async (dt) => {
    const isImg = (s) => /^(https?:\/\/|[\w-]+\/).*\.(png|jpe?g|webp|gif|svg|avif)(\?.*)?$/i.test(s) || /^https?:\/\/.+/i.test(s);
    const text = (dt?.getData?.("text/uri-list") || dt?.getData?.("text/plain") || "").trim();
    if (!text) return null;
    try {
      const data = JSON.parse(text);
      if (data?.uuid) { const doc = await fromUuid(data.uuid); const src = doc?.src ?? doc?.img ?? doc?.texture?.src ?? doc?.prototypeToken?.texture?.src ?? null; return src || null; }
    } catch { /* plain text */ }
    return isImg(text) ? text.split("\n")[0].trim() : null;
  };

  /** A date as the table reads it: Lorekeeper's session words where it keeps them, else the day. */
  B.dateOf = (iso) => {
    const L = globalThis.Lorekeeper;
    try {
      if (iso && game.modules?.get?.("the-lorekeeper")?.active && L?.dateWords && L?.currentDates) return L.dateWords({ at: iso }, L.currentDates((k, d) => game.i18n.format(k, d)));
    } catch { /* fall through to the day */ }
    try { return iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : ""; } catch { return ""; }
  };

  /**
   * Whose blow a creature's was: a summoned or conjured thing's goes to the character who called it (dnd5e marks a
   * summon's origin), a player's companion's to that player's character; a character's own stays its own.
   */
  B.ownerOf = (actor) => {
    if (!actor) return null;
    // In another shape, a character is still that character: the bear's blow is Erling's.
    const was = B.inShape(actor) ? game.actors?.get?.(actor.flags?.dnd5e?.originalActor ?? actor.getFlag?.("dnd5e", "originalActor")) : null;
    if (was && was !== actor) return B.ownerOf(was);
    if (actor.type === "character") return actor;
    const origin = String(actor.flags?.dnd5e?.summon?.origin ?? actor.getFlag?.("dnd5e", "summon")?.origin ?? "");
    const m = /^Actor\.([^.]+)/.exec(origin);
    const summoner = m ? game.actors?.get?.(m[1]) : null;
    if (summoner) return summoner.type === "character" ? summoner : B.ownerOf(summoner);
    if (actor.hasPlayerOwner) {
      const owner = (game.users?.contents ?? game.users ?? []).find?.((u) => !u.isGM && u.character && actor.testUserPermission?.(u, "OWNER"));
      if (owner?.character) return owner.character;
    }
    return actor;
  };

  /** The system's words for what the facts name, read once per render. */
  B.labels = () => {
    const table = (cfg) => Object.fromEntries(Object.entries(cfg ?? {}).map(([k, v]) => [k, typeof v === "string" ? v : v?.label ?? k]));
    const D = globalThis.CONFIG?.DND5E ?? {};
    return { damage: table(D.damageTypes), conditions: table(D.conditionTypes), abilities: table(D.abilities), sizes: table(D.actorSizes), types: table(D.creatureTypes) };
  };

  /** Lorekeeper's lore lines for a kind at a band, when the GM shows them and Lorekeeper keeps any. */
  B.loreOf = (key, band, { party = false } = {}) => {
    if (B.setting("lore") === false || !game.modules?.get?.("the-lorekeeper")?.active) return [];
    try {
      const record = game.settings.get("the-lorekeeper", "record");
      // A page folded from several sheets reads the lore of any of them.
      const keys = B.getBook().kinds[key]?.keys ?? [key];
      const out = [];
      for (const kk of keys) {
        const held = record?.subjects?.[kk]?.bands?.[B.TO_LOREKEEPER[band]];
        // 0.63.0: the party's journal (party) holds only what the whole party was told, whoever writes it
        if (!held || (held.privateTo && (party || (!game.user?.isGM && !held.privateTo.includes(game.user?.id))))) continue;
        for (const x of held.text ?? []) { const line = String(x); if (line && !out.includes(line)) out.push(line); }
      }
      return out;
    } catch { return []; }
  };

  B.registerSettings = () => {
    game.settings.register(B.ID, "book", { scope: "world", config: false, type: Object, default: B.emptyBook(), onChange: () => { bookMemo = null; B.refresh?.(); } });
    const bool = (key, name, def) => game.settings.register(B.ID, key, { name: `BESTIARY.Setting.${name}`,
      hint: `BESTIARY.Setting.${name}Hint`, scope: "world", config: true, type: Boolean, default: def,
      // Numbers on or off: the players' copy is saved again, so it holds them only while they are on (0.63.4).
      onChange: () => { if (key === "numbers" && B.isWriter()) B.op({ kind: "facts", pages: [], again: true })?.catch?.((err) => B.warn("numbers", err)); B.refresh?.(); } });
    // In the order Foundry lists them, group by group (B.SETTING_GROUPS); the headings go in when the window draws.
    for (const g of B.SETTING_GROUPS) for (const key of g.keys) { const [name, def] = B.SETTING_BOOLS[key]; bool(key, name, def); }
    // E7: what a player's Try to recall does on a pass.
    game.settings.register(B.ID, "recall", { name: "BESTIARY.Setting.Recall", hint: "BESTIARY.Setting.RecallHint", scope: "world", config: true, type: String, default: "approve",
      choices: { approve: "BESTIARY.Setting.RecallApprove", auto: "BESTIARY.Setting.RecallAuto", off: "BESTIARY.Setting.RecallOff" }, onChange: () => B.refresh?.() });
    game.settings.register(B.ID, "voice", { name: "BESTIARY.Setting.Voice", hint: "BESTIARY.Setting.VoiceHint", scope: "world", config: true, type: String, default: "" });
    // The colour of Bestiary's own windows (the welcome and the dialogs), after the book's world settings.
    B.registerTableSettings?.();
    game.settings.register(B.ID, "look", { scope: "world", config: false, type: Object, default: {}, onChange: () => B.refresh?.() });
    // The book as it was before the last Load a whole book or Replace import, so one press puts it back.
    game.settings.register(B.ID, "bookBefore", { scope: "world", config: false, type: Object, default: null, onChange: () => B.refresh?.() });
    // The GM's own look before the last press that replaced it, so Put my look back can wear it again.
    game.settings.register(B.ID, "lookBefore", { scope: "world", config: false, type: Object, default: null, onChange: () => B.refresh?.() });
    // What each viewer has read, on their own client: when they last opened the book and last read each page.
    game.settings.register(B.ID, "motion", { name: "BESTIARY.Setting.Motion", hint: "BESTIARY.Setting.MotionHint", scope: "client", config: true, type: String, default: "all",
      choices: { all: "BESTIARY.Setting.MotionAll", marks: "BESTIARY.Setting.MotionMarks", off: "BESTIARY.Setting.MotionOff" } });
    game.settings.register(B.ID, "sound", { name: "BESTIARY.Setting.Sound", hint: "BESTIARY.Setting.SoundHint", scope: "client",
      config: true, type: Number, range: { min: 0, max: 100, step: 5 }, default: 40 });
    // 0.59.0: the book's moments on the map (a lantern finds a new creature; a kill is drawn into the book), for each viewer.
    game.settings.register(B.ID, "mapMoments", { name: "BESTIARY.Setting.MapMoments", hint: "BESTIARY.Setting.MapMomentsHint", scope: "client", config: true, type: Boolean, default: true });
    game.settings.register(B.ID, "slip", { name: "BESTIARY.Setting.Slip", hint: "BESTIARY.Setting.SlipHint", scope: "client", config: true, type: Boolean, default: true });
    game.settings.register(B.ID, "fitScreen", { name: "BESTIARY.Setting.FitScreen", hint: "BESTIARY.Setting.FitScreenHint", scope: "client", config: true, type: Boolean, default: true });
    game.settings.register(B.ID, "tearFixed", { scope: "world", config: false, type: Boolean, default: false });
    game.settings.register(B.ID, "lookOffered", { scope: "world", config: false, type: Boolean, default: false });
    // 0.51.1: the GM said No to the campaign's look; the book never dresses itself again (a look picked by hand still can).
    game.settings.register(B.ID, "lookDeclined", { scope: "world", config: false, type: Boolean, default: false });
    game.settings.register(B.ID, "night", { scope: "world", config: false, type: Object, default: {} });
    // 0.62.0: which monster book and list of retired notes this world's pages were last brought up to.
    game.settings.register(B.ID, "bookLoreMark", { scope: "world", config: false, type: String, default: "" });
    // 0.63.4: who has already tried to recall or open up what this session (tells.js B.keepTry).
    game.settings.register(B.ID, "tries", { scope: "world", config: false, type: Object, default: {} });
    game.settings.register(B.ID, "seen", { scope: "client", config: false, type: Object, default: {} });
  };
})();
