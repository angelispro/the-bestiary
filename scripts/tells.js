globalThis.Bestiary ??= {};

// What the party learns by asking: a player's recall roll, the GM's Tell buttons and their take-backs, what is still unread, and a deed struck from the record. Split from book-world.js in 0.57.1; every name it shares goes through the Bestiary namespace.
(() => {
  const B = globalThis.Bestiary;
  const actorOf = (key) => game.actors?.get?.(String(key).split(".")[1]) ?? null;
  const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
  /**
   * A player tries to recall a locked band (E7). With Lorekeeper on and the creature on the map, its Size Up does the
   * reading; otherwise the character rolls the creature's knowledge skill against the band's DC, once a session.
   */
  // 0.63.4: a try is kept in the world (setting "tries"), so a reload does not give it back. It counts for the session: 12 hours,
  // or until Lorekeeper counts a new one. A try whose roll the GM never saw is not kept.
  B.TRY_HOURS = 12;
  /** Whether a kept try still stands. Pure. */
  B.tryStands = (row, { session = null, now = Date.now() } = {}) => {
    const age = now - Number(row?.at); if (!(age > -60000 && age < B.TRY_HOURS * 3600000)) return false;
    return row.n == null || session == null || row.n === session;
  };
  const triesKept = () => { const v = B.setting("tries"); return v && typeof v === "object" ? v : {}; };
  B.triedNow = (id) => B.tryStands(triesKept()[id], { session: B.sessionNow?.() ?? null });
  let tryQueue = Promise.resolve();
  const writeTries = (change) => {
    const run = tryQueue.then(() => {
      const session = B.sessionNow?.() ?? null, was = triesKept();
      const next = change(Object.fromEntries(Object.entries(was).filter(([, r]) => B.tryStands(r, { session }))), session);
      return JSON.stringify(next) === JSON.stringify(was) ? null : game.settings.set(B.ID, "tries", next);
    });
    tryQueue = run.catch(() => {});
    return run.then(() => true, (err) => { B.warn("tries", err); return false; });
  };
  /** The writing GM keeps a spent try. False when it could not be written. */
  B.keepTry = (id) => writeTries((rows, n) => ({ ...rows, [id]: { at: Date.now(), n } }));
  /** The GM took a read back: the characters who made it may try that page again. */
  B.freeTries = (key, actorIds = []) => writeTries((rows) => Object.fromEntries(Object.entries(rows).filter(([id]) => { const p = id.split("|"); return !(p[1] === key && actorIds.includes(p.at(-1))); })));
  B.recallId = (key, band, actorId) => `recall|${key}|${band}|${actorId}`;
  B.autopsyId = (key, actorId) => `autopsy|${key}|${actorId}`;
  /** This player's asks still on their way to the GM: a second press waits for the answer. */
  const asked = new Map();
  B.askPending = (id) => Date.now() - (asked.get(id) ?? -Infinity) < 10000;
  B.markAsked = (id) => asked.set(id, Date.now());
  /** The skill a recall of this page rolls, read from its creature's sheet while the actor is in the world (0.43.0). */
  B.recallSkillOf = (k) => B.recallSkill(B.recallType(k, (k?.keys ?? [k?.key]).map((kk) => (kk ? actorOf(kk) : null)).find(Boolean) ?? null));
  B.tryRecall = async (key, band) => {
    if (game.user?.isGM || !B.BANDS.includes(band) || (B.setting("recall") ?? "approve") === "off") return false;
    const k = B.getBook().kinds?.[key]; if (!k || k.bands?.[band]) return false;
    const L = globalThis.Lorekeeper;
    if (game.modules?.get?.("the-lorekeeper")?.active && typeof L?.sizeUp === "function") {
      const token = (canvas?.tokens?.placeables ?? []).find((t) => !t.destroyed && !t.document?.hidden && B.tokenKey(t.document) === key);
      if (token) { await B.sizeUpOn(token, L); return true; }
    }
    const actor = game.user?.character;
    if (!actor) { ui.notifications?.warn?.(B.t("BESTIARY.Recall.NoCharacter")); return false; }
    const tried = B.recallId(key, band, actor.id);
    if (B.askPending(tried) || B.triedNow(tried)) { ui.notifications?.info?.(B.t("BESTIARY.Recall.Tried", { name: actor.name })); return false; }
    if (!game.users?.activeGM) { ui.notifications?.warn?.(B.t("BESTIARY.Notes.NoGM")); return false; }
    const skill = B.recallSkillOf(k), dc = B.recallDc(band, B.bandWords(key));
    let rolls = null;
    try { rolls = await actor.rollSkill?.({ skill }, { configure: false }); } catch (err) { B.warn("recall", err); }
    const roll = Array.isArray(rolls) ? rolls[0] : rolls; if (!roll) return false;
    B.markAsked(tried);
    // The roll's chat card goes with it (0.57.0), so the GM reads the total from the card Foundry made, not from this packet.
    const message = B.recallMessage(game.user?.id, skill)?.id ?? null;
    game.socket.emit(B.SOCKET, { type: "recall", key, band, total: Number(roll.total) || 0, dc, skill, message, userId: game.user?.id ?? null });
    return true;
  };
  /** The skill a roll card is for ("" when 5.x did not say), or null when it is not a skill roll. D&D 5e 6 makes it a "check" card with system.skill; 5.x marks flags.dnd5e.roll. Pure. */
  B.skillOfMessage = (m) => {
    const old = m?.flags?.dnd5e?.roll;
    if (old?.type === "skill") return old.skillId ?? "";
    if (m?.type === "check" && m.system?.skill) return m.system.skill;
    return null;
  };
  /** The newest skill roll card this user made for this skill in the last two minutes, or null. dnd5e marks its roll cards. */
  B.recallMessage = (userId, skill, id = null) => {
    const fits = (m) => { const rolled = B.skillOfMessage(m); return !!m && (m.author?.id ?? m.user?.id ?? m.author) === userId && rolled !== null
      && (!skill || rolled === skill) && Date.now() - (Number(m.timestamp) || 0) < 120000; };
    const byId = id ? game.messages?.get?.(id) : null;
    if (fits(byId)) return byId;
    const list = game.messages?.contents ?? [];
    for (let i = list.length - 1, n = 0; i >= 0 && n < 40; i--, n++) if (fits(list[i])) return list[i];
    return null;
  };
  const recallCardsUsed = new Set();
  /**
   * The GM's own reading of a player's recall roll (0.57.0): the total on the roll card Foundry made for that player, used
   * once; with no card to read, the packet's total, never above a natural 20 plus the character's own skill bonus.
   */
  B.recallTotal = ({ message } = {}, user, actor, skill) => {
    // 0.57.1: only the card counts. A packet's own total is never believed, so a console gains nothing by sending one.
    const card = B.recallMessage(user?.id, skill, message);
    const rolled = Number(card?.rolls?.[0]?.total);
    if (!card || !Number.isFinite(rolled) || recallCardsUsed.has(card.id)) return null;
    recallCardsUsed.add(card.id);
    return rolled;
  };
  /** The card may reach the GM a moment after the packet: look for it a few times before giving up. */
  B.recallCardWait = 250;
  B.awaitRecallTotal = async (data, user, actor, skill, tries = 8) => {
    for (let i = 0; i < tries; i++) {
      if (B.recallMessage(user?.id, skill, data?.message)) return B.recallTotal(data, user, actor, skill);
      await new Promise((r) => setTimeout(r, B.recallCardWait));
    }
    return null;
  };
  /** Recalls the writing GM is reading now; one already spent this session is in the world's "tries" (0.63.4). */
  const recallHeard = new Set();
  B.recallHeard = recallHeard;
  /** The writer hears a recall: a miss is said to the player, a pass opens the band or asks the GM (E7). */
  B.onRecall = async (data, from = {}) => {
    const mode = B.setting("recall") ?? "approve"; if (mode === "off") return;
    const user = from?.id ? game.users?.get?.(from.id) : null, actor = user?.character;
    if (!user || user.isGM || !actor || !B.BANDS.includes(data.band)) return;
    const book = B.getBook(), key = B.resolveKey(book, data.key), k = book.kinds?.[key];
    // 0.58.1: a page the party does not have (hidden, or known only from a kill nobody saw) is never asked about: its
    // real name would have gone into a whisper, and a whisper reaches every screen.
    if (!k || k.bands?.[data.band] || !B.partySees(k)) return;
    const esc = foundry.utils.escapeHTML, words = B.bandWords(key), band = words[data.band]?.name ?? data.band;
    const tried = B.recallId(key, data.band, actor.id);
    if (recallHeard.has(tried) || B.triedNow(tried)) return;
    // Held before the wait (0.57.2), so two packets at once cannot both be heard; let go again if no card turns up.
    recallHeard.add(tried);
    const total = await B.awaitRecallTotal(data, user, actor, B.recallSkillOf(k));
    if (total === null) {
      recallHeard.delete(tried);
      // No roll card the GM can see (a roll kept to the player, or none at all): the player is told, and may try again.
      await ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Title") }, whisper: [user.id],
        content: `<div class="bk-recall-card"><p>${esc(B.t("BESTIARY.Recall.NoCard", { who: actor.name }))}</p></div>` });
      return;
    }
    // The try is spent: kept in the world, then let go here (or held here, if it could not be kept).
    if (await B.keepTry(tried)) recallHeard.delete(tried);
    const dc = B.recallDc(data.band, words), name = B.publicName(k, { t: B.t });
    const verdict = B.recallVerdict({ total, dc, mode });
    if (verdict === "open") { await B.op({ kind: "learn", key, band: data.band, by: actor.id, byName: actor.name, how: "roll", read: B.uid() }); return; }
    const gms = (game.users?.filter?.((u) => u.isGM) ?? []).map((u) => u.id);
    if (verdict === "fail") {
      await ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Title") }, whisper: [...new Set([...gms, user.id])],
        content: `<div class="bk-recall-card"><p>${esc(B.t("BESTIARY.Recall.Miss", { who: actor.name, name, band, total, dc }))}</p></div>` });
      return;
    }
    await ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Title") }, whisper: gms, flags: { [B.ID]: { recall: { key, band: data.band, by: actor.id, byName: actor.name } } },
      content: `<div class="bk-recall-card"><p>${esc(B.t("BESTIARY.Recall.Ask", { who: actor.name, name, band, total,
        dc }))}</p><p class="bk-recall-buttons"><button type="button" data-bk-recall="yes">${esc(B.t("BESTIARY.Recall.Open"))}</button><button type="button" data-bk-recall="no">${esc(B.t("BESTIARY.Recall.No"))}</button></p></div>` });
  };
  /** The GM's buttons on a recall card: Open it teaches the band, Not this time says so; either way the card is spent. */
  B.recallCardButtons = (message, el) => {
    const ask = message?.flags?.[B.ID]?.recall; if (!ask || !game.user?.isGM) return;
    let pressed = false;
    for (const btn of el?.querySelectorAll?.("[data-bk-recall]") ?? []) btn.addEventListener("click", async (ev) => {
      ev.preventDefault();
      // One answer per card (0.57.0): a double click, or Open then Not this time, answers once.
      if (pressed) return; pressed = true;
      const yes = btn.dataset.bkRecall === "yes";
      // The card is spent only once the band is really open: a write that failed leaves both buttons to press again.
      if (yes && (await B.op({ kind: "learn", key: ask.key, band: ask.band, by: ask.by, byName: ask.byName, how: "roll", read: B.uid() })) === false) { pressed = false; return; }
      const line = foundry.utils.escapeHTML(B.t(yes ? "BESTIARY.Recall.Opened" : "BESTIARY.Recall.Kept", { who: ask.byName }));
      try { await message.update({ content: `${message.content.replace(/<p class="bk-recall-buttons">[\s\S]*?<\/p>/, "")}<p><i>${line}</i></p>`, [`flags.${B.ID}.recall`]: null }); }
      catch (err) { pressed = false; B.warn("recall card", err); ui.notifications?.error?.(B.t("BESTIARY.Error.Action")); }
    });
  };
  /** The strip under a creature's tracker row: a seal for each band not yet told, and Open page (E5). */
  B.tellStrip = (k, words = B.bandWords?.() ?? {}) => {
    const strip = globalThis.document.createElement("div");
    strip.className = "bk-trk-tell";
    const esc = foundry.utils.escapeHTML, roman = { folk: "I", hunters: "II", few: "III" };
    const left = B.BANDS.filter((b) => !k.bands?.[b]);
    strip.innerHTML = (left.length ? `<span class="bk-trk-word">${esc(B.t("BESTIARY.Tracker.Tell"))}</span>` : "") +
      left.map((b) => `<button type="button" data-band="${b}"><i class="bk-trk-seal ${b}">${roman[b]}</i>${esc(words[b]?.name ?? B.t(`BESTIARY.Band.${b}`))}</button>`).join("") +
      `<button type="button" class="bk-trk-open" data-open="1">${esc(B.t("BESTIARY.Tracker.OpenPage"))}</button>`;
    strip.addEventListener("click", (ev) => {
      const btn = ev.target.closest?.("button"); if (!btn) return;
      ev.preventDefault(); ev.stopPropagation();
      if (btn.dataset.open) B.open({ key: k.key }); else B.tellBand(k.key, btn.dataset.band);
    });
    // The row's own click pans to the token; a press on the strip is not one.
    strip.addEventListener("dblclick", (ev) => ev.stopPropagation());
    return strip;
  };
  /** The kinds in a fight the party can see that do not hold Folk yet, each once (E5). */
  B.foldKeysOf = (combat) => {
    const book = B.getBook(), out = [];
    for (const c of combat?.combatants?.contents ?? []) {
      const actor = c?.actor;
      if (!actor || B.unseen(c) || B.keptOut(c.token) || !B.isCreature(actor, { tokenDoc: c.token, includeFriendly: true })) continue;
      const key0 = B.kindKeyOf(actor); if (!key0) continue;
      const key = B.resolveKey(book, key0), k = book.kinds?.[key];
      if (!k || k.hidden || k.bands?.folk || out.includes(key)) continue;
      out.push(key);
    }
    return out;
  };
  /** Tell Folk for every creature in the fight the party can see (E5). Folk does not ask. */
  B.tellFolkAll = async (combat) => {
    if (!game.user?.isGM) return 0;
    let told = 0;
    for (const key of B.foldKeysOf(combat)) if (await B.tellBand(key, "folk")) told++;
    if (told) ui.notifications?.info?.(B.t("BESTIARY.Tracker.FolkAllDone", { count: told }));
    return told;
  };
  /** Bands the GM told on this client this session, as "key|band" (D-BE1, 0.40.0). Forgotten on reload. */
  const toldThisSession = new Set();
  B.toldNow = (key, band) => toldThisSession.has(`${key}|${band}`);
  /**
   * The GM tells a band, asking first for Hunters and Few: a misclick there is a secret given to the whole table (D-BE1).
   * @returns {Promise<boolean>} whether it was told
   */
  B.tellBand = async (key, band) => {
    if (!game.user?.isGM || !B.BANDS.includes(band)) return false;
    const k = B.getBook().kinds[key]; if (!k) return false;
    const adds = B.bandsTold(k, band); if (!adds.length) return false;
    if (B.ASK_BEFORE.includes(band)) {
      const esc = foundry.utils.escapeHTML, words = B.bandWords(key);
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.Word.Tell"),
        content: `<p>${esc(B.t("BESTIARY.GM.TellConfirm", { band: words[band]?.name ?? band,
          name: k.alias || k.name || "" }))}</p><p class="hint">${esc(B.t("BESTIARY.GM.TellConfirmHint"))}</p>`, rejectClose: false });
      if (!ok) return false;
    }
    const done = await B.op({ kind: "learn", key, band, how: "gm", byName: game.user?.name ?? "" });
    if (done !== false) for (const b of adds) toldThisSession.add(`${key}|${b}`);
    return done !== false;
  };
  /** Take back a band told this session, and any deeper one told with it (D-BE1). */
  B.takeBackBand = async (key, band) => {
    if (!game.user?.isGM) return false;
    const k = B.getBook().kinds[key];
    if (!k || !B.canTakeBack(k, band, B.toldNow)) return false;
    const bands = B.bandsTakenBack(k, band);
    const done = await B.op({ kind: "unlearn", key, bands });
    if (done !== false) for (const b of bands) toldThisSession.delete(`${key}|${b}`);
    return done !== false;
  };

  /**
   * What taking back a read removes, in the GM's words: its bands, its sighting, the page (0.55.0). Pure given the page.
   * @returns {string[]}
   */
  B.unreadWhat = (k, read, { t = B.t, bandName = (b) => b } = {}) => {
    const parts = B.readParts(k, read), out = [];
    let deeper = false;
    const gone = [];
    for (const b of [...B.BANDS].reverse()) { if (parts.bands.includes(b) && !deeper) gone.unshift(b); else if (k?.bands?.[b]) deeper = true; }
    if (gone.length) out.push(t("BESTIARY.Unread.Bands", { bands: gone.map(bandName).join(", ") }));
    if (parts.meeting >= 0) out.push(t(parts.made ? "BESTIARY.Unread.Page" : "BESTIARY.Unread.Sighting"));
    return out;
  };
  /**
   * The GM takes back a Size Up made by mistake (0.55.0), asked first with what goes: the read's bands, its sighting and,
   * if it made the page, the page. Any card carrying the read's row is marked taken back.
   * @returns {Promise<boolean>} whether it was taken back
   */
  B.unreadNow = async (key, read, { ask = true } = {}) => {
    if (!game.user?.isGM || !read) return false;
    const book = B.getBook(), resolved = B.resolveKey(book, key), k = book.kinds?.[resolved];
    const what = k ? B.unreadWhat(k, read, { bandName: (b) => B.bandWords(resolved)[b]?.name ?? B.t(`BESTIARY.Band.${b}`) }) : [];
    if (!what.length) { ui.notifications?.info?.(B.t("BESTIARY.Unread.Nothing")); await B.markReadTaken(read); return false; }
    if (ask) {
      const esc = foundry.utils.escapeHTML, by = B.readParts(k, read).by;
      const ok = await B.dialog("confirm", { word: B.t("BESTIARY.GM.TakeBack"), rejectClose: false,
        content: `<p>${esc(B.t(by ? "BESTIARY.Unread.Ask" : "BESTIARY.Unread.AskNoOne", { who: by,
          name: k.alias || k.name || "" }))}</p><ul>${what.map((w) => `<li>${esc(w)}</li>`).join("")}</ul><p class="hint">${esc(B.t("BESTIARY.Unread.Stays"))}</p>` });
      if (!ok) return false;
    }
    const readers = B.BANDS.filter((b) => k.bands?.[b]?.read === read).map((b) => k.bands[b].by).filter(Boolean);
    const done = await B.op({ kind: "unread", key: resolved, read });
    if (done === false) return false;
    if (readers.length) await B.freeTries(resolved, readers);
    await B.markReadTaken(read);
    return true;
  };
  /** Every chat card carrying this read's row is marked taken back, so each client strikes the row (0.55.0). GM only. */
  B.markReadTaken = async (read) => {
    if (!game.user?.isGM || !read || String(read).startsWith("legacy:")) return;
    for (const m of game.messages?.contents ?? []) {
      if (!String(m.content ?? "").includes(read)) continue;
      const taken = m.flags?.[B.ID]?.taken ?? [];
      if (taken.includes(read)) continue;
      try { await m.update({ [`flags.${B.ID}.taken`]: [...taken, read] }); } catch (err) { B.warn("card", err); }
    }
  };
  /**
   * Our row on Lorekeeper's Size Up card (0.55.0): struck for everyone once the GM took the read back; until then the GM
   * alone gets a Take back beside Open.
   */
  B.dressSizeUpRows = (message, el) => {
    for (const btn of el?.querySelectorAll?.(`[data-lk-sib="${B.ID}"]`) ?? []) {
      let open = null; try { open = JSON.parse(btn.dataset.lkSibOpen ?? "null"); } catch { open = null; }
      if (!open?.read || !open.key) continue;
      const row = btn.closest?.(".lk-sib-row") ?? btn.parentElement; if (!row || row.querySelector?.(".bk-sib-back, .bk-sib-taken")) continue;
      if ((message?.flags?.[B.ID]?.taken ?? []).includes(open.read)) {
        row.classList.add("bk-sib-struck");
        btn.remove();
        const note = globalThis.document.createElement("span");
        note.className = "bk-sib-taken"; note.textContent = B.t("BESTIARY.Unread.Taken");
        row.append(note);
        continue;
      }
      if (!game.user?.isGM) continue;
      const back = globalThis.document.createElement("button");
      back.type = "button"; back.className = "lk-sib-open bk-sib-back"; back.textContent = B.t("BESTIARY.GM.TakeBack");
      back.dataset.tooltip = B.t("BESTIARY.Unread.Hint");
      back.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); B.unreadNow(open.key, open.read); });
      btn.after(back);
    }
  };

  /**
   * The GM takes a deed back: the entry struck from the record (the Tally's "strike it" since 0.15.1), and its card in chat
   * with it, when it posted one.
   */
  B.takeBack = async ({ key, list = "slain", ref = null, i = null } = {}) => {
    if (!game.user?.isGM) return false;
    const book = B.getBook(), rows = book.kinds?.[B.resolveKey(book, key)]?.[list === "fell" ? "fell" : "slain"] ?? [];
    const at = ref ? rows.findIndex((r) => r.ref === ref) : Number(i);
    const row = rows[at]; if (!row) return false;
    await B.op({ kind: "deed", key, list, i: at, remove: true });
    try { await B.cardOf(row.ref)?.delete?.(); } catch (err) { B.warn("card", err); }
    return true;
  };
})();
