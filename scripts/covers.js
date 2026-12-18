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
