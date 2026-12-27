globalThis.Bestiary ??= {};

// 0.58.0, the GM vault. Foundry sends every world setting to every player's browser, so the book's GM-only parts move to
// the kit vault (kit-vault.js): a GM's screen holds the whole book and saves it there; the "book" setting keeps only
// B.safeBook, what players may see, stamped `vaultAt`. Without a usable vault the book works as before 0.58.0.
(() => {
  const B = globalThis.Bestiary;
  const clone = (o) => structuredClone(o);
  const isObj = (o) => !!o && typeof o === "object" && !Array.isArray(o);
  const KEY = "the-bestiary.book", BEFORE_KEY = "the-bestiary.book-before";

  // ---- Pure: the player-safe copy, and putting an edited safe copy back together with the whole book ----
  /** Fields a veiled page (a mystery, or a sound) holds back, with the blank each takes in the safe copy. */
  const VEIL = { name: "", img: null, picture: null, shadow: null, tale: "", group: "unknown", size: null, wound: null };
  const VEIL_OBJECTS = ["bands", "lore", "struck", "did", "tried", "facts"];
  const rowId = (r) => `${r?.at ?? ""}|${r?.ref ?? ""}|${r?.by ?? r?.who ?? ""}|${r?.byName ?? r?.whoName ?? ""}`;

  /** One page as players may hold it. */
  const safeKind = (k) => {
    const out = clone(k), held = [];
    // A page the party does not have (hidden by the GM, or known only from a kill nobody saw): a bare stub, so a player's
    // screen still knows to keep its bounty and its tokens back, and nothing else.
    if (!B.partySees(k)) {
      const stub = { key: k.key, keys: clone(k.keys ?? [k.key]), name: "", img: null, picture: null, group: "unknown", size: null, alias: "",
        first: null, meetings: [], bands: {}, slain: [], fell: [], notes: [], lore: {}, tale: "", mystery: !!k.mystery, hidden: !!k.hidden,
        rumour: !!k.rumour, added: k.added ?? null, gmOnly: true };
      if (k.unmet) stub.unmet = true;
      if (k.wanted && !k.wanted.hidden) { stub.wanted = clone(k.wanted); delete stub.wanted.cover; }
      return stub;
    }
    if (k.mystery || B.heardOnly(k)) {
      for (const [f, blank] of Object.entries(VEIL)) if (f in out && out[f] !== blank) { out[f] = blank; held.push(f); }
      for (const f of VEIL_OBJECTS) if (isObj(out[f]) && Object.keys(out[f]).length) { out[f] = {}; held.push(f); }
    } else {
      // Lore, and the kept facts (0.63.4), of a band the party has not earned are the GM's until they do. The numbers go with Hunters,
      // and only while the GM lets the book give numbers.
      const given = (b) => (b === "nums" ? out.bands?.hunters && B.setting?.("numbers") === true : out.bands?.[b]);
      for (const f of ["lore", "facts"]) {
        if (!isObj(out[f])) continue;
        const earned = Object.fromEntries(Object.entries(out[f]).filter(([b]) => given(b)));
        if (Object.keys(earned).length !== Object.keys(out[f]).length) { out[f] = earned; held.push(f); }
      }
    }
    if (out.gmNote) { delete out.gmNote; held.push("gmNote"); }
    if (out.wanted?.hidden) { delete out.wanted; held.push("wanted"); }
    else if (out.wanted?.cover) { delete out.wanted.cover; held.push("cover"); }
    for (const list of ["slain", "fell"]) {
      if (!Array.isArray(out[list]) || !out[list].some((r) => r?.unseen)) continue;
      out[list] = out[list].filter((r) => !r?.unseen); held.push(list);
    }
    if (held.length) out.vaulted = held;
    return out;
  };

  /** The book as players may hold it: no GM notes, no hidden pages or bounties, no kills nobody saw, no real name or face of a mystery. Pure. */
  B.safeBook = (full) => {
    const book = isObj(full) && isObj(full.kinds) ? full : B.emptyBook();
    const out = { ...clone({ ...book, kinds: {} }), kinds: {} };
    delete out.vaultAt; delete out.safe;
    for (const [key, k] of Object.entries(book.kinds)) out.kinds[key] = isObj(k) ? safeKind(k) : k;
    out.safe = true;
    return out;
  };

  /**
   * A book edited from the safe copy (ops applied before the vault was read, or while it could not be), put back together
   * with the whole book: what the safe copy held back comes back from `full`; whatever was edited stays as edited. Pure.
   */
  B.mergeSafeBook = (full, edited) => {
    const f = isObj(full) && isObj(full.kinds) ? full : B.emptyBook();
    const out = clone(isObj(edited) && isObj(edited.kinds) ? edited : B.emptyBook());
    delete out.safe; delete out.vaultAt;
    for (const [key, now] of Object.entries(out.kinds)) {
      const was = f.kinds[key];
      if (!isObj(now)) continue;
      if (now.gmOnly) {
        // A stub: the whole page comes back, with what the GM changed on the stub (shown, hidden, a mystery, a bounty, rows added).
        delete now.gmOnly;
        if (!isObj(was)) continue;
        const back = clone(was);
        for (const x of ["hidden", "mystery", "rumour"]) back[x] = !!now[x];
        if (now.mysteryAuto !== undefined) back.mysteryAuto = now.mysteryAuto;
        if (now.unmet) back.unmet = true; else delete back.unmet;
        if (now.alias) back.alias = now.alias;
        if (now.first) back.first = now.first;
        if (now.wanted !== undefined && !(was.wanted?.hidden)) back.wanted = now.wanted;
        for (const list of ["slain", "fell", "meetings", "notes"]) {
          const have = new Set((back[list] ?? []).map((r) => (list === "notes" ? r?.id : rowId(r))));
          for (const r of now[list] ?? []) if (!have.has(list === "notes" ? r?.id : rowId(r))) (back[list] ??= []).push(r);
        }
        for (const b of Object.keys(now.bands ?? {})) (back.bands ??= {})[b] ??= now.bands[b];
        out.kinds[key] = back;
        continue;
      }
      const held = Array.isArray(now.vaulted) ? now.vaulted : [];
      delete now.vaulted;
      if (!isObj(was)) continue;
      for (const x of held) {
        if (x in VEIL) { if (now[x] === undefined || now[x] === VEIL[x]) { if (was[x] === undefined) delete now[x]; else now[x] = clone(was[x]); } }
        else if (VEIL_OBJECTS.includes(x)) now[x] = { ...clone(was[x] ?? {}), ...(now[x] ?? {}) };
        else if (x === "gmNote") { if (!now.gmNote && was.gmNote) now.gmNote = was.gmNote; }
        else if (x === "wanted") { if (now.wanted === undefined && was.wanted) now.wanted = clone(was.wanted); }
        else if (x === "cover") { if (now.wanted && !now.wanted.cover && was.wanted?.cover && now.wanted.text === was.wanted.text) now.wanted.cover = was.wanted.cover; }
        else if (x === "slain" || x === "fell") {
          const have = new Set((now[x] ?? []).map(rowId));
          const back = (was[x] ?? []).filter((r) => r?.unseen && !have.has(rowId(r)));
          if (back.length) now[x] = [...(now[x] ?? []), ...clone(back)].sort((a, b) => String(a?.at ?? "").localeCompare(String(b?.at ?? "")));
        }
      }
    }
    return out;
  };

  // ---- On a GM's screen ----
  const warn = (what, err) => B.warn?.(`vault: ${what}`, err);
  let full = null;          // the whole book, once the vault was read (getBook prefers it)
  let before;               // the safety copy from the vault ({ at, why, book } or null); undefined until read
  let state = "off";        // "loading" | "on" | "off"
  let lastAt = 0;
  let failedOnce = false;
  let finish = () => {};
  B.vaultReady = Promise.resolve();
  B.vaultState = () => state;
  B.vaultBook = () => (state === "on" ? full : null);

  const vault = () => (globalThis.KitVault?.usable?.() ? globalThis.KitVault : null);
  const stamp = () => Math.max(Date.now(), lastAt + 1);
  const bare = (b) => { const x = clone(b); delete x.vaultAt; delete x.safe; return x; };
  const raw = (key) => { try { return game.settings.get(B.ID, key); } catch { return null; } };

  const tellFailure = (err) => {
    warn("failed", err);
    if (failedOnce || !game.user?.isGM) return;
    failedOnce = true;
    // 0.63.1: when the book was already moved, the setting holds only the safe copy, so nothing leaks; say that instead.
    const safe = !!raw("book")?.safe;
    ui.notifications?.warn?.(B.t(safe ? "BESTIARY.Vault.Unreached" : "BESTIARY.Vault.Failed"), { permanent: true });
  };

  /** Saves the book. On a GM's screen with the vault: the whole book to the vault, the safe copy to the setting. */
  B.vaultSave = async (book) => {
    const v = vault();
    if (!game.user?.isGM || state !== "on" || !v) {
      // No vault: a book edited from the safe copy stays safe (stamped newer, so the vault's copy is merged with it later).
      if (book?.safe) return game.settings.set(B.ID, "book", { ...book, vaultAt: stamp() });
      return game.settings.set(B.ID, "book", book);
    }
    const whole = book?.safe ? B.mergeSafeBook(full ?? B.emptyBook(), book) : bare(book);
    const at = stamp();
    whole.vaultAt = at;
    full = whole; lastAt = at;
    v.write(KEY, whole).catch(tellFailure);
    return game.settings.set(B.ID, "book", { ...B.safeBook(bare(whole)), vaultAt: at });
  };

  /** The safety copy: from the vault on a GM's screen that has it, else the setting (as before 0.58.0). */
  B.vaultBefore = () => (state === "on" && before !== undefined ? before : undefined);
  B.vaultKeepBefore = async (entry) => {
    const v = vault();
    if (!game.user?.isGM || state !== "on" || !v) return game.settings.set(B.ID, "bookBefore", entry);
    await v.write(BEFORE_KEY, entry);
    before = entry;
    const at = stamp(); lastAt = at;
    return game.settings.set(B.ID, "bookBefore", entry ? { at: entry.at, why: entry.why, vault: true, vaultAt: at } : null);
  };

  /** The whole book from the vault, made current with the safe copy in the setting when that is newer. */
  const fromVault = async (now, { tries = 1 } = {}) => {
    const v = vault();
    for (let i = 0; i < tries; i++) {
      const stored = await v.read(KEY);
      if (stored?.kinds && (!now?.vaultAt || (stored.vaultAt ?? 0) >= now.vaultAt)) return { whole: stored, at: stored.vaultAt ?? 0 };
      if (i < tries - 1) await new Promise((r) => setTimeout(r, 1000));
      else if (stored?.kinds) return { whole: { ...B.mergeSafeBook(stored, now), vaultAt: now.vaultAt ?? 0 }, at: now.vaultAt ?? 0 };
    }
    return null;
  };

  /** A GM's screen reads the vault; the first time, the active GM moves the book (and the safety copy) into it. */
  B.vaultBoot = async () => {
    const v = vault();
    if (!v) {
      state = "off";
      if (B.isWriter?.() && raw("book")?.kinds && !raw("book")?.safe) tellFailure(new Error("no vault: needs a GM with upload and browse rights"));
      finish(); return;
    }
    state = "loading";
    try {
      const now = raw("book");
      const lead = game.users?.activeGM?.isSelf ?? true;
      if (!now?.safe) {
        // Before 0.58.0: the setting is the whole book. Only the active GM moves it: the vault first, then the setting.
        const whole = now?.kinds ? bare(now) : B.emptyBook();
        if (lead) {
          const at = stamp();
          await v.write(KEY, { ...whole, vaultAt: at });
          v.forget();
          const check = await v.read(KEY);
          if (!check?.kinds || check.vaultAt !== at) throw new Error("the vault did not keep the book");
          full = { ...whole, vaultAt: at }; lastAt = at; state = "on";
          await game.settings.set(B.ID, "book", { ...B.safeBook(whole), vaultAt: at });
          if (Object.keys(whole.kinds).length) ui.notifications?.info?.(B.t("BESTIARY.Vault.Moved"));
        } else { full = whole; state = "on"; }
      } else {
        const got = await fromVault(now, { tries: 3 });
        if (got) { full = got.whole; lastAt = got.at; }
        else { full = B.mergeSafeBook(B.emptyBook(), now); lastAt = now.vaultAt ?? 0; ui.notifications?.warn?.(B.t("BESTIARY.Vault.Missing"), { permanent: true }); }
        state = "on";
      }
      // The safety copy (a whole book) moves the same way.
      const kept = raw("bookBefore");
      if (kept?.book?.kinds && lead) {
        await v.write(BEFORE_KEY, kept);
        before = kept;
        const at = stamp(); lastAt = at;
        await game.settings.set(B.ID, "bookBefore", { at: kept.at, why: kept.why, vault: true, vaultAt: at });
      } else if (kept?.book?.kinds) before = kept;
      else if (kept?.vault) before = await v.read(BEFORE_KEY);
      else before = null;
    } catch (err) {
      full = null; state = "off"; tellFailure(err);
    } finally { finish(); B.forgetBook?.(); B.refresh?.(); B.keepFacts?.().catch((err) => warn("facts", err)); }
  };

  /** Another GM saved: this screen reads the vault again. */
  const otherSaved = async (key) => {
    if (!game.user?.isGM || state !== "on") return;
    const now = raw(key);
    if (!now?.vaultAt || now.vaultAt <= lastAt) return;
    globalThis.KitVault?.forget?.();
    if (key === "bookBefore") { before = now.vault ? await vault()?.read(BEFORE_KEY) : (now.book?.kinds ? now : null); lastAt = Math.max(lastAt, now.vaultAt); return; }
    if (!now.safe) return;
    const got = await fromVault(now, { tries: 5 });
    if (got && got.at > lastAt) { full = got.whole; lastAt = got.at; B.forgetBook?.(); B.refresh?.(); }
  };

  Hooks.once("setup", () => {
    if (!game.user?.isGM) return;
    B.vaultReady = new Promise((resolve) => { finish = resolve; });
  });
  // After the world is ready (game.users.activeGM is known), so the right GM moves the book. The 30 seconds start here,
  // not at setup: a heavy world can take longer than that to get from setup to ready (seen in the live check, 2026-12-12).
  Hooks.once("ready", () => {
    if (!game.user?.isGM) return;
    // Never hold the book for ever: after 30 seconds the book opens from the safe copy and the vault is read when it answers.
    // 0.63.1: a heavy world on a hosted server can take longer than that, so the GM is warned only if the vault has still
    // not answered after three minutes, or really fails; a late answer fills the book in as before.
    const soft = setTimeout(() => { if (state === "loading") warn("slow", new Error("the vault has not answered in 30 seconds")); finish(); }, B.VAULT_SOFT_MS ?? 30000);
    const hard = setTimeout(() => { if (state === "loading") { state = "off"; tellFailure(new Error("the vault did not answer in three minutes")); } }, B.VAULT_HARD_MS ?? 180000);
    B.vaultBoot().catch(tellFailure).finally(() => { clearTimeout(soft); clearTimeout(hard); });
  });
  Hooks.on("updateSetting", (setting) => {
    if (setting?.key === `${B.ID}.book`) otherSaved("book").catch(tellFailure);
    else if (setting?.key === `${B.ID}.bookBefore`) otherSaved("bookBefore").catch(tellFailure);
  });
})();
