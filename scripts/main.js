globalThis.Bestiary ??= {};

// Wiring. Every hook hands off to one function elsewhere; nothing is decided here.
(() => {
  const B = globalThis.Bestiary;

  /** The GM's token HUD button: put a creature in the book by hand, where it is not there yet. */
  B.hudButton = (app, html) => {
    if (!game.user?.isGM) return;
    const tokenDoc = app?.object?.document ?? app?.document ?? null;
    const actor = tokenDoc?.actor;
    if (!B.isCreature(actor, { tokenDoc, includeFriendly: true })) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const col = el?.querySelector?.(".col.right") ?? el?.querySelector?.(".col.left");
    if (!col || col.querySelector(".bk-hud")) return;
    const button = globalThis.document.createElement("button");
    button.type = "button"; button.className = "control-icon bk-hud"; button.title = B.t("BESTIARY.Hud.Add");
    button.innerHTML = '<i class="fa-solid fa-book-skull"></i>';
    // Each HUD button works one press at a time (0.57.0): a double click puts the creature in once, flips the disguise once.
    const once = (fn) => async (ev) => { ev.preventDefault(); const el = ev.currentTarget; if (el.dataset.bkBusy) return; el.dataset.bkBusy = "1"; try { await fn(ev); } catch (err) { B.warn("hud", err); ui.notifications?.error?.(B.t("BESTIARY.Error.Action")); } finally { delete el.dataset.bkBusy; } };
    button.addEventListener("click", once(async () => {
      const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)];
      const had = !!k && B.metInPerson(k) && !k.unmet;
      if (!had && (await B.op({ kind: "meet", key, sheet: B.sheetOf(actor), scene: tokenDoc?.parent?.name ?? "", count: 1,
        teaches: B.setting("meetTeaches") !== false, ...(B.metWhere?.(tokenDoc?.parent?.id, actor) ?? {}) })) === false) return;
      ui.notifications?.info?.(B.t(had ? "BESTIARY.GM.AlreadyIn" : "BESTIARY.GM.Added", { name: B.baseName(actor.name) }));
      B.open({ key: B.resolveKey(B.getBook(), key) });
    }));
    col.appendChild(button);
    // A creature in disguise: the book looks the other way until the GM says otherwise.
    const veil = globalThis.document.createElement("button");
    const veiled = () => B.keptOut(tokenDoc);
    // Kept out on the actor's sheet: every token of it is, and this button says where to change that (D-BE3).
    const dress = () => { veil.classList.toggle("active", veiled()); veil.title = B.t(B.actorKeptOut(tokenDoc) ? "BESTIARY.Hud.KeptOutActor" : veiled() ? "BESTIARY.Hud.KeptOut" : "BESTIARY.Hud.KeepOut"); };
    veil.type = "button"; veil.className = "control-icon bk-hud bk-veil";
    veil.innerHTML = '<i class="fa-solid fa-user-secret"></i>';
    dress();
    veil.addEventListener("click", once(async () => {
      if (B.actorKeptOut(tokenDoc)) { ui.notifications?.info?.(B.t("BESTIARY.Hud.KeptOutActor")); return; }
      if (veiled()) await tokenDoc.unsetFlag(B.ID, "keepOut"); else await tokenDoc.setFlag(B.ID, "keepOut", true);
      dress();
      ui.notifications?.info?.(B.t(veiled() ? "BESTIARY.GM.KeptOut" : "BESTIARY.GM.KeptIn", { name: tokenDoc.name ?? B.baseName(actor.name) }));
    }));
    col.appendChild(veil);
    // A bounty on the creature this token is made from (pick A form), lit while one is up.
    const poster = globalThis.document.createElement("button");
    const posted = () => { const book = B.getBook(); return !!book.kinds?.[B.resolveKey(book, key)]?.wanted; };
    poster.type = "button"; poster.className = "control-icon bk-hud bk-bounty-btn";
    poster.innerHTML = '<i class="fa-solid fa-scroll"></i>';
    poster.classList.toggle("active", posted()); poster.title = B.t(posted() ? "BESTIARY.Hud.BountyUp" : "BESTIARY.Hud.Bounty");
    poster.addEventListener("click", once(async () => { await B.bountyForm({ tokenDoc }); poster.classList.toggle("active", posted()); }));
    col.appendChild(poster);
  };

  /** The tracker's right-click: open a combatant's page, for anyone who may see it. */
  B.combatantKey = (li) => {
    const c = ui.combat?.viewed?.combatants?.get?.(li?.dataset?.combatantId);
    if (!c) return null;
    if (!game.user?.isGM && B.unseen(c)) return null;
    return B.tokenKey(c.token, c.actor);
  };
  Hooks.once("init", () => {
    B.registerSettings();
    B.registerBookSheet?.();
    B.registerCovers?.();
    // What other modules may call (E4): Lorekeeper's Size Up card opens a page through it.
    const mod = game.modules?.get?.(B.ID);
    if (mod) mod.api = Object.freeze({ version: 3, open: (opts) => B.openForApi(opts), pageFor: (doc) => B.pageForApi(doc), motion: Object.freeze({ demo: (name) => B.demoMotion(name) }) });
    game.keybindings?.register?.(B.ID, "open", { name: "BESTIARY.Key.Open", hint: "BESTIARY.Key.OpenHint", editable: [{ key: "KeyB" }],
      onDown: () => B.keyPress() });
    // The bounty form for the selected (or hovered) token, GM only.
    game.keybindings?.register?.(B.ID, "bounty", { name: "BESTIARY.Key.Bounty", hint: "BESTIARY.Key.BountyHint", editable: [{ key: "KeyB", modifiers: ["Shift"] }], restricted: true,
      onDown: () => { const t = canvas?.tokens?.controlled?.[0] ?? B.liveHover(); if (!t?.document) { ui.notifications?.info?.(B.t("BESTIARY.Bounty.PickToken")); return true; } B.bountyForm({ tokenDoc: t.document }); return true; } });
  });
  Hooks.on("getCombatTrackerContextOptions", (app, options) => {
    options.push({ name: "BESTIARY.Combat.Open", icon: '<i class="fa-solid fa-book-skull"></i>', condition: (li) => !!B.combatantKey(li),
      callback: (li) => { const key = B.combatantKey(li); if (key) B.open({ key }); } });
    // Tell a band from the same menu (E5, pick C with B): the GM's, for bands not yet told.
    for (const band of B.BANDS) {
      const untold = (li) => { if (!game.user?.isGM) return null; const key = B.combatantKey(li); const k = key ? B.getBook().kinds?.[key] : null; return k && !k.bands?.[band] ? key : null; };
      options.push({ name: `BESTIARY.Combat.Tell.${band}`, icon: '<i class="fa-solid fa-feather"></i>', condition: (li) => !!untold(li),
        callback: (li) => { const key = untold(li); if (key) B.tellBand(key, band); } });
    }
  });
  // A player's eyes: whenever what this client can see may have changed, it looks again.
  for (const hook of ["sightRefresh", "canvasReady", "updateCombat", "createCombatant", "updateCombatant", "updateToken", "refreshToken"]) Hooks.on(hook, () => B.lookSoon());
  // Where this player's eyes are: told to the writer when the map is drawn, so only players looking at a fight decide it by sight.
  Hooks.on("canvasReady", () => B.sayEyes());
  Hooks.on("userConnected", (user, connected) => { try { B.onUserConnected(user, connected); } catch (err) { B.warn("user", err); } });
  // Grand Bazaar's bounties and trophies are read on each draw: an open book draws again when one of them changes.
  let bazaarSoon = null;
  const bazaarChanged = (doc, changes) => { if (!foundry.utils.hasProperty(changes ?? {}, "flags.grand-bazaar") && !doc?.flags?.["grand-bazaar"]) return; clearTimeout(bazaarSoon); bazaarSoon = setTimeout(() => B.refresh(), 300); };
  for (const hook of ["createItem", "updateItem", "deleteItem", "updateJournalEntry"]) Hooks.on(hook, (doc, changes) => { try { bazaarChanged(doc, hook === "updateItem" || hook === "updateJournalEntry" ? changes : doc?.flags); } catch (err) { B.warn("bazaar", err); } });
  // A trader's bounties live on the shop (Angel's Emporium): a kill counted or a bounty posted draws the page and the coins again.
  Hooks.on("updateActor", (actor, changes) => { try { if (foundry.utils.hasProperty(changes ?? {}, "flags.grand-bazaar.bounties")) { clearTimeout(bazaarSoon); bazaarSoon = setTimeout(() => { B.refresh(); B.dressTokens(); }, 300); } } catch (err) { B.warn("bazaar", err); } });
  // A picture that cannot be found leaves the paper bare, never a broken-image mark. A failed image does not bubble, so this listens on the way down.
  document.addEventListener("error", (ev) => { if (ev.target?.tagName === "IMG" && ev.target.closest?.(".the-bestiary")) ev.target.classList.add("bk-gone"); }, true);
  Hooks.once("ready", () => {
    // Foundry hands a module's socket handler the sender's user id after the data: that, not the packet, says who sent it.
    game.socket.on(B.SOCKET, (data, sender) => B.onSocket(data, sender));
    B.bookMemo = true; B.forgetBook();
    B.preloadPictures(); B.hitWait = 400; B.markButton();
    // The windows' table colour, and the welcome the first time the module is on in this world.
    B.applyTable();
    // Angel's Emporium draws the coin on a trader's bounty; it is told which creatures' bounties the players may not see.
    try { B.setBountyVeil(); } catch (err) { B.warn("bounty veil", err); }
    // The writer asks every player's client to say where it looks and to tell again what it sees: sightings sent while no GM listened are not lost.
    B.askToLook(); B.sayEyes();
    // 0.51.1: the book wears the campaign's look by itself (after Lorekeeper has its theme), unless the GM chose otherwise.
    setTimeout(() => B.followCampaignNow().catch((err) => B.warn("campaign look", err)), 2000);
    setTimeout(() => { B.keepSoon?.(6000); B.checkNight(); B.keepFacts().catch((err) => B.warn("facts", err)); B.dropHuntersTear().catch((err) => B.warn("tear", err)); B.renameCover().catch((err) => B.warn("cover", err)); B.upgradeVecna().catch((err) => B.warn("vecna", err)); B.refreshBookLore().catch((err) => B.warn("book notes", err)); B.bookEntriesNow().then((m) => m && B.refresh?.()).catch(() => null); B.syncLorekeeper().catch((err) => B.warn("lorekeeper sync", err)); }, 3000);
    // Its own beat, so nothing above can stand in its way.
    setTimeout(() => B.maybeWelcome().catch((err) => B.warn("welcome", err)), 2500);
  });
  Hooks.on("renderSceneControls", () => B.markButton());
  Hooks.on("targetToken", (user, token, on) => { try { B.onTargeted(user, token, on); } catch (err) { B.warn("target", err); } });
  Hooks.on("updateSetting", (doc) => { if (doc?.key === "the-lorekeeper.mysteries") B.followMysteries(); });
  // 0.50.1: the GM switched Lorekeeper's theme (or its campaign, which an "auto" theme follows): the book changes with it.
  Hooks.on("updateSetting", (doc) => { if (doc?.key === "the-lorekeeper.theme" || doc?.key === "the-lorekeeper.campaign") setTimeout(() => B.followLorekeeperTheme().catch((err) => B.warn("follow theme", err)), 0); });
  Hooks.on("updateActor", (actor, changes) => { if (foundry.utils.hasProperty(changes, "flags.the-lorekeeper.mystery") || foundry.utils.hasProperty(changes, "flags.the-lorekeeper.-=mystery")) B.followMysteries(); });
  Hooks.on("combatStart", (combat) => { try { B.onCombatStart(combat); } catch (err) { B.warn("combat start", err); } });
  Hooks.on("createCombatant", (combatant) => { try { B.onCombatantAdded(combatant); } catch (err) { B.warn("combatant", err); } });
  Hooks.on("updateCombatant", (combatant, changes) => { try { if (changes?.hidden === false) B.onRevealed(combatant); } catch (err) { B.warn("combatant shown", err); } });
  Hooks.on("updateToken", (tokenDoc, changes) => { try { B.onTokenShown(tokenDoc, changes); } catch (err) { B.warn("token shown", err); } });
  Hooks.on("preUpdateActor", (actor, changes, options) => { try { B.onPreUpdateActor(actor, changes, options); } catch (err) { B.warn("pre-update", err); } });
  Hooks.on("updateActor", (actor, changes, options) => { try { B.onUpdateActor(actor, changes, options); } catch (err) { B.warn("update", err); } });
  // 0.57.4: the damage the GM's screen saw land, the proof a player's struck or kill report needs (watch.js B.blowSeen).
  Hooks.on("dnd5e.preCalculateDamage", (actor, damages) => { try { B.onPreCalculateDamage(actor, damages); } catch (err) { B.warn("damage seen", err); } });
  Hooks.on("dnd5e.applyDamage", (actor) => { try { B.onApplyDamage(actor); } catch (err) { B.warn("damage seen", err); } });
  Hooks.on("updateActor", (actor, changes, options, userId) => { try { B.onDamageUpdate(actor, changes, options, userId); } catch (err) { B.warn("damage seen", err); } });
  Hooks.on("deleteActor", (actor) => { try { B.onSheetDeleted(actor); } catch (err) { B.warn("sheet gone", err); } });
  Hooks.on("deleteCombatant", (combatant) => { try { B.onCombatantRemoved(combatant); } catch (err) { B.warn("combatant gone", err); } });
  // The coin over a wanted creature's tokens: drawn as each token draws, and again when the book or a board changes.
  Hooks.on("refreshToken", (token) => B.dressToken(token));
  Hooks.on("canvasReady", () => B.dressTokens());
  // A new map lets go of a token from the old one still kept as the hover (E7, found live 0.43.0).
  Hooks.on("canvasReady", () => { try { B.liveHover(); } catch (err) { B.warn("hover", err); } });
  let coinsSoon = null;
  const coinsAgain = () => { clearTimeout(coinsSoon); coinsSoon = setTimeout(() => B.dressTokens(), 250); };
  Hooks.on("updateSetting", (doc) => { if (doc?.key === `${B.ID}.book`) { coinsAgain(); try { B.bountyDoor()?.redraw?.(); } catch (err) { B.warn("bounty veil", err); } } });
  // A creature put in disguise or marked a mystery on its sheet or its token, or let out again: the Emporium's coin follows.
  for (const hook of ["updateToken", "updateActor"]) Hooks.on(hook, (doc, changes) => { try { if (foundry.utils.hasProperty(changes ?? {}, `flags.${B.ID}`)) B.bountyDoor()?.redraw?.(); } catch (err) { B.warn("bounty veil", err); } });
  // A notice board put up, changed or taken down: the kept list of posters is read again, and the coins with it.
  for (const hook of ["createJournalEntry", "updateJournalEntry", "deleteJournalEntry"]) Hooks.on(hook, (doc, changes) => {
    try { if (!doc?.flags?.["grand-bazaar"] && !foundry.utils.hasProperty(changes ?? {}, "flags.grand-bazaar")) return; B.forgetPosters(); coinsAgain(); } catch (err) { B.warn("bounty board", err); }
  });
  Hooks.on("renderSettingsConfig", (app, html) => { try { B.dressSettings(app, html); } catch (err) { B.warn("settings", err); } });
  Hooks.on("renderCombatTracker", (app, html) => { try { B.dressTracker(app, html); } catch (err) { B.warn("tracker", err); } });
  let trackerSoon = null;
  Hooks.on("updateSetting", (doc) => { if (doc?.key === "the-lorekeeper.record" || doc?.key === `${B.ID}.book`) { clearTimeout(trackerSoon); trackerSoon = setTimeout(() => ui.combat?.render?.(), 400); } });
  Hooks.on("deleteCombat", (combat) => { try { B.onCombatEnd(combat); } catch (err) { B.warn("combat end", err); } });
  Hooks.on("midi-qol.preTargetDamageApplication", (token, data) => { try { B.onDamageApplied(token, data); } catch (err) { B.warn("blow", err); } });
  Hooks.on("midi-qol.RollComplete", (workflow) => { try { B.onWorkflow(workflow); } catch (err) { B.warn("workflow", err); } });
  Hooks.on("dnd5e.transformActor", (host, source) => { try { B.onShape(host, source); } catch (err) { B.warn("shape", err); } });
  Hooks.on("lorekeeper.sizeUp", (data) => { try { B.onSizeUp(data); } catch (err) { B.warn("size up", err); } });
  // 0.62.0: a band Lorekeeper tells any other way (research, a ruling, a Tell) opens on the page too, a moment after.
  let lkSoon = null;
  // 0.63.0: the book's journal follows the book, Lorekeeper's lore and the look, a few seconds after the last change.
  Hooks.on("updateSetting", (doc) => { if (["the-bestiary.book", "the-bestiary.look", "the-lorekeeper.record"].includes(doc?.key)) B.keepSoon?.(); });
  Hooks.on("updateSetting", (doc) => { if (doc?.key === "the-lorekeeper.record") { clearTimeout(lkSoon); lkSoon = setTimeout(() => B.syncLorekeeper().catch((err) => B.warn("lorekeeper sync", err)), 1500); } });
  Hooks.on("renderTokenHUD", (app, html) => { try { B.hudButton(app, html); } catch (err) { B.warn("hud", err); } });
  Hooks.on("getHeaderControlsActorSheetV2", (app, controls) => { try { B.sheetControls(app, controls); } catch (err) { B.warn("sheet", err); } });
  // The card's "Open the page" link.
  B.dressChatMessage = (message, html) => {
    const el = typeof html?.querySelector === "function" ? html : html?.[0];
    const card = el?.querySelector?.(".bk-chat");
    if (card) { B.applyLook(card, B.lookNow()); B.cardArrives(card, message); }
    el?.querySelector?.(".bk-card-open")?.addEventListener("click", (ev) => { ev.preventDefault(); B.open({ key: ev.currentTarget.dataset.key }); });
    B.recallCardButtons(message, el);
    B.dressSizeUpRows(message, el);
  };
  Hooks.on("renderChatMessageHTML", (message, html) => { try { B.dressChatMessage(message, html); } catch (err) { B.warn("card", err); } });
  /** What was typed in chat, as plain text. Foundry 14 hands the line over as HTML ("<p>/items</p>"), Foundry 13 as typed. */
  const plainChat = (text) => {
    const s = String(text ?? "");
    if (!/^\s*<p[\s>]/i.test(s)) return s.trim();
    return s.replace(/<br\b[^>]*>|<\/p>\s*<p\b[^>]*>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;|\u00a0/g, " ")
      .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, "&").trim();
  };
  Hooks.on("chatMessage", (log, text) => { const said = plainChat(text); if (/^\/bestiary\b/i.test(said)) { if (/^\/bestiary\s+welcome\b/i.test(said) && game.user?.isGM) B.welcome(); else B.open(); return false; } return true; });
  // A sibling module's table colour is followed while Bestiary's own is unset: its change (or first save) dresses the windows again.
  for (const hook of ["createSetting", "updateSetting"]) Hooks.on(hook, (doc) => { if (B.TABLE_SIBLINGS.some((ns) => String(doc?.key ?? "").startsWith(`${ns}.table`)) || String(doc?.key ?? "").startsWith(`${B.ID}.tableColour`)) B.applyTable(); });
  // v13: `controls` is a record and the token layer's group is `tokens`. Everyone gets the book.
  Hooks.on("getSceneControlButtons", (controls) => {
    const group = controls?.tokens; if (!group) return;
    group.tools[B.ID] = { name: B.ID, title: "BESTIARY.Open", icon: "fa-solid fa-book-skull", order: Object.keys(group.tools).length + 1, button: true, visible: true, onChange: () => B.open() };
  });
})();
