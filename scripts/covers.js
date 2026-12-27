globalThis.Bestiary ??= {};

// 0.63.0, the owner's pick B: Game Settings, Bestiary, Book covers. Every book that ships with Bestiary as a card (its cover,
// what it is for, Wear and its Plain and Night versions), and a Make your own tab: how a GM binds a book of their own on the
// Look page, with Start a new book and Load a look file. (Not data-action="tab": ApplicationV2 takes that one for itself.)
(() => {
  const B = globalThis.Bestiary;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  /** Each ready book's folder for its shelf picture (assets/looks/<dir>/shelf.webp). */
  B.COVER_DIRS = Object.freeze({ norse: "norse-log", gothic: "gothic-ledger", vecna: "vecna-bone", scholar: "scholar-notes", clean: "clean-folio" });
  /** The cards as the window draws them: one per ready book, its looks as buttons, the one worn marked. Pure. */
  B.coverCards = (ready = {}, worn = {}, t = (k) => k) => B.READY_LOOKS.map((r) => {
    const looks = r.looks.filter(([id]) => ready[id]).map(([id, kind], i) => ({ id, label: i === 0 ? t("BESTIARY.Covers.Wear") : t(`BESTIARY.Look.K.${kind}`),
      on: B.sameLook(ready[id], worn) }));
    return { book: r.book, name: t(`BESTIARY.Look.R.${r.book}`), about: t(`BESTIARY.Covers.About.${r.book}`), img: `modules/${B.ID}/assets/looks/${B.COVER_DIRS[r.book]}/shelf.webp`,
      looks, on: looks.some((l) => l.on) };
  }).filter((c) => c.looks.length);

  const Base = foundry.applications?.api?.ApplicationV2;
  if (!Base) return;
  class BookCovers extends Base {
    static DEFAULT_OPTIONS = {
      id: "bestiary-covers", tag: "div", classes: ["bk-covers-app"], position: { width: 900, height: 640 },
      window: { title: "BESTIARY.Covers.Title", icon: "fa-solid fa-book", resizable: true },
      actions: { show: BookCovers.#tab, wear: BookCovers.#wear, start: BookCovers.#start, load: BookCovers.#load }
    };
    tab = "books"; note = ""; ready = null;
    async _prepareContext() {
      this.ready ??= await B.readyLooks();
      return { cards: B.coverCards(this.ready, B.lookNow(), B.t) };
    }
    async _renderHTML(c) {
      const t = B.t;
      const tabs = ["books", "own"].map((id) => `<button type="button" data-action="show" data-tab="${id}" class="${this.tab === id ? "on" : ""}">${esc(t(`BESTIARY.Covers.Tab.${id}`, { n: c.cards.length }))}</button>`).join("");
      const cards = c.cards.map((k) => `<div class="bk-cv-card${k.on ? " on" : ""}"><img src="${esc(k.img)}" alt="">
        <div class="bk-cv-text"><b>${esc(k.name)}</b><span>${esc(k.about)}</span>
        <div class="bk-cv-looks">${k.looks.map((l) => `<button type="button" data-action="wear" data-id="${esc(l.id)}" class="${l.on ? "on" : ""}"${l.on ? ' aria-pressed="true"' : ""}>${esc(l.on ? t("BESTIARY.Covers.Worn", { look: l.label }) : l.label)}</button>`).join("")}</div></div></div>`).join("");
      const steps = [1, 2, 3, 4, 5].map((n) => `<li><b>${esc(t(`BESTIARY.Covers.Step${n}`))}</b> ${esc(t(`BESTIARY.Covers.Step${n}Text`))}</li>`).join("");
      const own = `<div class="bk-cv-own"><p>${esc(t("BESTIARY.Covers.OwnIntro"))}</p><ol>${steps}</ol>
        <div class="bk-cv-buttons"><button type="button" data-action="start"><i class="fa-solid fa-pen-nib"></i> ${esc(t("BESTIARY.Covers.Start"))}</button>
        <button type="button" data-action="load"><i class="fa-solid fa-file-import"></i> ${esc(t("BESTIARY.Covers.Load"))}</button>
        <input type="file" accept=".json,application/json" class="bk-cv-file" hidden></div></div>`;
      return `<nav class="bk-cv-tabs">${tabs}</nav>${this.note ? `<p class="bk-cv-note" role="status">${esc(this.note)}</p>` : ""}
        <div class="bk-cv-body">${this.tab === "books" ? `<p class="bk-cv-intro">${esc(t("BESTIARY.Covers.Intro"))}</p><div class="bk-cv-grid">${cards}</div>` : own}</div>`;
    }
    _replaceHTML(result, content) { content.innerHTML = result; }
    _onRender() {
      this.element.querySelector(".bk-cv-file")?.addEventListener("change", async (ev) => {
        const file = ev.target.files?.[0]; if (!file) return;
        const { look, error } = B.parseLook(await file.text());
        if (!look) { this.note = B.t("BESTIARY.Look.FileBad", { error }); return this.render(); }
        await this.#put(look, file.name.replace(/\.json$/i, ""));
      });
    }
    async #put(look, name) {
      if (!game.user?.isGM) return;
      const kept = await B.keepLook(this.ready ?? {});
      await game.settings.set(B.ID, "look", B.lookFile(look));
      this.note = B.t("BESTIARY.Look.ReadyOn", { name }) + (kept ? ` ${B.t("BESTIARY.Look.Kept")}` : "");
      this.render();
    }
    static #tab(ev, el) { this.tab = el.dataset.tab; this.note = ""; this.render(); }
    static async #wear(ev, el) {
      const look = this.ready?.[el.dataset.id]; if (!look) return;
      const card = B.coverCards(this.ready, {}, B.t).find((c) => c.looks.some((l) => l.id === el.dataset.id));
      await this.#put(look, card?.name ?? el.dataset.id);
    }
    static #start() { this.close(); B.openLook?.(); }
    static #load() { this.element.querySelector(".bk-cv-file")?.click(); }
  }
  B.BookCovers = BookCovers;
  B.registerCovers = () => game.settings.registerMenu(B.ID, "covers", { name: "BESTIARY.Covers.Title", label: "BESTIARY.Covers.Open",
    hint: "BESTIARY.Covers.Hint", icon: "fa-solid fa-book", type: BookCovers, restricted: true });
})();

// 0.65.0, the owner's pick A: a player who targets a creature in a fight gets a slip of the book's paper beside it, with what
// the party already knows. On that player's screen only; it goes with the target, and its cross puts it away.
(() => {
  const B = globalThis.Bestiary;
  let slip = null, token = null;
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  B.dropSlip = () => { slip?.remove(); slip = null; token = null; };
  B.slipHtml = (v, t = (k) => k) => `<header><button type="button" class="bk-slip-name" data-slip="open" title="${esc(t("BESTIARY.Slip.Open"))}">${esc(v.name)}</button>`
    + `<button type="button" class="bk-slip-x" data-slip="shut" aria-label="${esc(t("BESTIARY.Slip.Shut"))}">\u00d7</button></header>`
    + `<div class="bk-slip-seals">${v.seals.map((s) => `<i class="${s.held ? s.id : "off"}">${esc(s.numeral)}</i>`).join("")}${v.wound ? `<em>${esc(v.wound)}</em>` : ""}</div>`
    + v.lines.map((l) => `<p>${esc(l)}</p>`).join("") + v.told.map((r) => `<p><b>${esc(r.word)}</b> ${esc(r.text)}</p>`).join("")
    + (v.locked ? `<p class="dim">${esc(v.locked)}</p>` : "");
  /** Beside the token, on the side with room, kept on the screen. */
  B.placeSlip = () => {
    if (!slip) return;
    if (!token || token.destroyed || !token.isVisible) { B.dropSlip(); return; }
    // The stage's own numbers: Foundry says it panned before the map is drawn there, so its drawn place is one step old.
    const S = canvas.stage, at = (x, y) => ({ x: (x - S.pivot.x) * S.scale.x + S.position.x, y: (y - S.pivot.y) * S.scale.y + S.position.y }), a = at(token.x, token.y), b = at(token.x + token.w, token.y + token.h);
    const w = slip.offsetWidth, h = slip.offsetHeight, gap = 18, right = b.x + gap + w <= innerWidth - 8 - (globalThis.ui?.sidebar?.element?.offsetWidth ?? 0);
    const left = right ? b.x + gap : a.x - gap - w, top = Math.max(8, Math.min(innerHeight - h - 8, (a.y + b.y) / 2 - h / 2));
    slip.classList.toggle("left", !right);
    slip.style.left = `${Math.max(8, left)}px`; slip.style.top = `${top}px`;
    slip.style.setProperty("--bk-slip-tail", `${Math.max(14, Math.min(h - 14, (a.y + b.y) / 2 - top))}px`);
  };
  const draw = () => {
    if (!token) return;
    const book = B.getBook(), key = B.tokenKey(token.document), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
    if (!k?.first || !B.partySees(k) || k.mystery) { B.dropSlip(); return; }
    const view = B.slipView(B.bookModel(book, { ...B.viewOptions(k.key), isGM: false, viewerId: game.user?.id ?? null, selected: k.key }).entry, B.t);
    if (!view) { B.dropSlip(); return; }
    if (!slip) {
      slip = document.createElement("aside"); slip.className = "the-bestiary bk-slip";
      slip.addEventListener("click", (ev) => { const what = ev.target.closest("[data-slip]")?.dataset.slip; if (what === "shut") B.dropSlip(); else if (what === "open") B.open({ key: slip.dataset.key }); });
      document.body.append(slip);
    }
    slip.dataset.key = k.key; slip.innerHTML = B.slipHtml(view, B.t);
    B.applyLook(slip, B.setting("look") ?? {}); B.placeSlip();
  };
  /** Only the player's own target, and only one: a spell over a crowd is not a question about one creature. */
  B.slipFor = (user) => {
    if (user !== game.user || game.user?.isGM) return;
    const targets = [...(game.user.targets ?? [])], one = targets.length === 1 ? targets[0] : null;
    if (!one || B.setting("slip") === false || !B.fightOf(one.actor).combat?.started) { B.dropSlip(); return; }
    if (one === token) return;
    B.dropSlip(); token = one; draw();
  };
  let soon = null;
  if (globalThis.document) {
    Hooks.on("targetToken", (user) => { clearTimeout(soon); soon = setTimeout(() => { try { B.slipFor(user); } catch (err) { B.warn("slip", err); } }, 60); });
    Hooks.on("canvasPan", () => B.placeSlip());
    Hooks.on("refreshToken", (t) => { if (t === token) B.placeSlip(); });
    Hooks.on("updateSetting", (doc) => { if (token && (doc?.key === `${B.ID}.book` || doc?.key === `${B.ID}.look`)) { try { draw(); } catch (err) { B.warn("slip", err); } } });
    for (const hook of ["canvasTearDown", "deleteCombat"]) Hooks.on(hook, () => B.dropSlip());
    Hooks.on("deleteToken", (doc) => { if (doc === token?.document) B.dropSlip(); });
  }
})();
