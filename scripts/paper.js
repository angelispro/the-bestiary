globalThis.Bestiary ??= {};

// The windows around the book in the shared look "Paper under the plate" (docs/window-look.md in the workspace): a dark title
// plate with a trim line, everything under it on paper. Its dialogs and the welcome wear it; the book's own pages keep their looks.
(() => {
  const B = globalThis.Bestiary;

  /** The four table colours. One choice the GM makes once, never a rule about which campaign is loaded. */
  B.TABLES = Object.freeze({
    sea: Object.freeze({ cover: "#121b2c", plate: "#1c2a45", trim: "#d3ae5e", rubric: "#8f2f24" }),
    blood: Object.freeze({ cover: "#1c0e15", plate: "#4a0f13", trim: "#d8d2c8", rubric: "#8f1a1f" }),
    forest: Object.freeze({ cover: "#101a14", plate: "#1d3326", trim: "#c9b56a", rubric: "#7a3b1a" }),
    slate: Object.freeze({ cover: "#17191d", plate: "#2a2e36", trim: "#c3c9d3", rubric: "#434d5e" })
  });
  B.TABLE_PARTS = Object.freeze(["cover", "plate", "trim", "rubric"]);
  /** The setting that holds each part of the GM's own four colours. */
  B.TABLE_OWN_KEYS = Object.freeze({ cover: "tableCover", plate: "tablePlate", trim: "tableTrim", rubric: "tableRubric" });
  const HEX = /^#[0-9a-f]{6}$/i;

  /** A table's four colours: one of the four, or the GM's own (a part that is not a #rrggbb colour falls back to Sea's). */
  B.tableColours = (choice, own = {}) => {
    if (choice === "own") return Object.fromEntries(B.TABLE_PARTS.map((p) => [p, HEX.test(String(own?.[p] ?? "")) ? String(own[p]).toLowerCase() : B.TABLES.sea[p]]));
    return { ...(B.TABLES[choice] ?? B.TABLES.sea) };
  };

  /**
   * Whose table colour the windows wear: this module's own once the GM has set it, else the first sibling module's that has one
   * (Lorekeeper, then Angel's Emporium), else Sea. How the three share one choice is not decided yet (window-look.md).
   */
  B.pickTable = ({ own = null, siblings = [] } = {}) => {
    const fits = (t) => !!t && (t.choice === "own" || Object.hasOwn(B.TABLES, t.choice ?? ""));
    return fits(own) ? own : siblings.find(fits) ?? { choice: "sea", own: {} };
  };

  /** Who reads the welcome, and when: the writing GM, once a world. A world whose book already has pages only marks it read. */
  B.welcomeDue = ({ isWriter = false, welcomed = false, pages = 0, dressed = false } = {}) => {
    if (!isWriter || welcomed) return null;
    return pages > 0 || dressed ? "mark" : "open";
  };

  /** "a", "a, or b", "a, b, or c". */
  B.orList = (items, or = "or") => items.length < 2 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")}, ${or} ${items.at(-1)}`;

  /**
   * The welcome's title page: the three seals and one line each, true to what this table has switched on. A knowledge roll is
   * Lorekeeper's Size Up; without Lorekeeper, Hunters and Few open when the GM tells the party, or by practice if that is on.
   */
  B.welcomeView = ({ lorekeeper = false, practice = false, meetTeaches = true, killTeaches = true, names = {}, t = B.t } = {}) => {
    const n = B.PRACTICE ?? { hunters: 3, few: 10 };
    const told = t("BESTIARY.Welcome.Way.Told");
    const ways = {
      folk: meetTeaches ? [t("BESTIARY.Welcome.Way.Meet")] : [...(killTeaches ? [t("BESTIARY.Welcome.Way.Kill")] : []), ...(lorekeeper ? [t("BESTIARY.Welcome.Way.RollAny")] : []), told],
      hunters: [...(lorekeeper ? [t("BESTIARY.Welcome.Way.RollGood")] : []), ...(practice ? [t("BESTIARY.Welcome.Way.Practice", { n: n.hunters })] : []), told],
      few: [...(lorekeeper ? [t("BESTIARY.Welcome.Way.RollGreat")] : []), ...(practice ? [t("BESTIARY.Welcome.Way.Practice", { n: n.few })] : []), told]
    };
    const or = t("BESTIARY.Welcome.Or");
    const bands = B.BANDS.map((b, i) => ({ id: b, n: ["I", "II", "III"][i], name: names[b] || t(`BESTIARY.Band.${b}`),
      line: `${t(`BESTIARY.Welcome.What.${b}`)} ${t("BESTIARY.Welcome.Opens", { ways: B.orList(ways[b], or) })}` }));
    return { lead: t("BESTIARY.Welcome.Lead"), bands, note: t(lorekeeper ? "BESTIARY.Welcome.NoteLorekeeper" : "BESTIARY.Welcome.NoteAlone") };
  };

  // ---- In Foundry ----

  /** The modules whose table colour Bestiary follows while its own is not chosen, in this order. */
  B.TABLE_SIBLINGS = Object.freeze(["the-lorekeeper", "grand-bazaar"]);
  /**
   * A module's table choice, or null while it has none. Shared shape with Angel's Emporium (notes 2026-11-17): world settings
   * `tableColour` ("" not chosen, sea, blood, forest, slate, own) and `tableColourOwn` {cover, plate, trim, rubric}.
   */
  B.tableOf = (ns) => {
    if (ns !== B.ID && !game.modules?.get?.(ns)?.active) return null;
    const get = (k) => { try { return game.settings.get(ns, k); } catch { return undefined; } };
    const choice = get("tableColour");
    if (!choice || typeof choice !== "string") return null;
    return { choice, own: choice === "own" ? (get("tableColourOwn") ?? {}) : {} };
  };
  /** The four colours the windows wear now. */
  B.tableNow = () => { const pick = B.pickTable({ own: B.tableOf(B.ID), siblings: B.TABLE_SIBLINGS.map(B.tableOf) }); return B.tableColours(pick.choice, pick.own); };
  /** Put the table colour where every Bestiary window reads it. */
  B.applyTable = () => {
    const style = globalThis.document?.documentElement?.style; if (!style) return;
    for (const [p, v] of Object.entries(B.tableNow())) style.setProperty(`--bk-table-${p}`, v);
  };

  /** The short word at the right of the plate (Welcome, Bounty, Remove). */
  B.plateWord = (el, word) => {
    const head = el?.querySelector?.(".window-header"); if (!head || !word) return;
    let span = head.querySelector(".bk-plate-word");
    if (!span) { span = globalThis.document.createElement("span"); span.className = "bk-plate-word"; head.querySelector(".window-title")?.after(span); }
    span.textContent = word;
  };

  /**
   * A Bestiary dialog under the plate: the module's name on it, a short word at its right, the rest on paper. `kind` is DialogV2's
   * confirm, prompt or wait. Yes and OK are the main action; a `wait` marks its own with class "bk-main".
   */
  B.dialog = (kind, { word = "", ...config } = {}) => {
    const D = foundry.applications.api.DialogV2;
    config.window = { ...(config.window ?? {}), title: B.t("BESTIARY.Title") };
    delete config.window.icon;
    config.classes = [...(config.classes ?? []), "bk-paper"];
    if (kind === "confirm") config.yes = { class: "bk-main", ...(config.yes ?? {}) };
    if (kind === "prompt") config.ok = { class: "bk-main", ...(config.ok ?? {}) };
    const render = config.render;
    config.render = (ev, dialog) => { B.plateWord(dialog.element, word); render?.(ev, dialog); };
    return D[kind](config);
  };

  /**
   * The settings for the windows' colour, in Foundry's list after the book's own. The GM's own four colours are picked with
   * Foundry's colour fields; the writing GM copies them into `tableColourOwn`, the one object the sibling modules read.
   */
  B.registerTableSettings = () => {
    game.settings.register(B.ID, "tableColour", { name: "BESTIARY.Setting.Table", hint: "BESTIARY.Setting.TableHint", scope: "world", config: true, type: String, default: "",
      choices: { "": "BESTIARY.Setting.TableUnset", sea: "BESTIARY.Setting.TableSea", blood: "BESTIARY.Setting.TableBlood",
        forest: "BESTIARY.Setting.TableForest", slate: "BESTIARY.Setting.TableSlate", own: "BESTIARY.Setting.TableOwn" },
      onChange: () => B.applyTable() });
    game.settings.register(B.ID, "tableColourOwn", { scope: "world", config: false, type: Object, default: { ...B.TABLES.sea }, onChange: () => B.applyTable() });
    const Color = foundry.data?.fields?.ColorField;
    for (const p of B.TABLE_PARTS) {
      const key = B.TABLE_OWN_KEYS[p], initial = B.TABLES.sea[p];
      game.settings.register(B.ID, key, { name: `BESTIARY.Setting.${key}`, hint: `BESTIARY.Setting.${key}Hint`, scope: "world", config: true,
        type: Color ? new Color({ required: true, blank: false, initial }) : String, default: initial, onChange: () => B.keepOwnColours() });
    }
    game.settings.register(B.ID, "welcomed", { scope: "world", config: false, type: Boolean, default: false });
  };
  /** The four colour fields as one object, in the shape the sibling modules read. */
  B.ownColoursOf = (get) => Object.fromEntries(B.TABLE_PARTS.map((p) => [p, B.tableColours("own", { [p]: String(get(B.TABLE_OWN_KEYS[p]) ?? "") })[p]]));
  /** The writing GM copies the colour fields into `tableColourOwn` when one changes. */
  B.keepOwnColours = async () => {
    if (B.isWriter?.()) {
      const next = B.ownColoursOf((k) => B.setting(k)), now = B.setting("tableColourOwn") ?? {};
      if (B.TABLE_PARTS.some((p) => now[p] !== next[p])) await game.settings.set(B.ID, "tableColourOwn", next);
    }
    B.applyTable();
  };

  /** In Foundry's settings list: the own colours show only while "Your own four colours" is picked. */
  B.dressTableSettings = (tab) => {
    const select = tab?.querySelector?.(`[name="${B.ID}.tableColour"]`); if (!select) return;
    const rows = B.TABLE_PARTS.map((p) => tab.querySelector(`[name="${B.ID}.${B.TABLE_OWN_KEYS[p]}"]`)?.closest(".form-group")).filter(Boolean);
    // A class, not `hidden`: Foundry's settings search sets `hidden` on every row when it filters.
    const show = () => { for (const r of rows) r.classList.toggle("bk-set-off", select.value !== "own"); };
    select.addEventListener("change", show); show();
  };

  // ---- The welcome window ----

  const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
  class WelcomeApp extends HandlebarsApplicationMixin(ApplicationV2) {
    static DEFAULT_OPTIONS = {
      id: "bestiary-welcome", tag: "div", classes: ["bk-paper", "bk-welcome"],
      window: { title: "BESTIARY.Title" },
      position: { width: 440, height: "auto" },
      actions: { openBook: WelcomeApp.onOpenBook, openSettings: WelcomeApp.onOpenSettings }
    };
    static PARTS = { body: { template: "modules/the-bestiary/templates/welcome.hbs" } };
    async _prepareContext() {
      const names = Object.fromEntries(B.BANDS.map((b) => [b, B.bandWords?.(b)?.name ?? ""]));
      return { ...B.welcomeView({ lorekeeper: !!game.modules?.get?.("the-lorekeeper")?.active, practice: B.setting("practice") === true,
        meetTeaches: B.setting("meetTeaches") !== false, killTeaches: B.setting("killTeaches") !== false, names }), isGM: !!game.user?.isGM };
    }
    _onRender(context, options) { super._onRender?.(context, options); B.plateWord(this.element, B.t("BESTIARY.Word.Welcome")); }
    static onOpenBook() { this.close(); B.open(); }
    static onOpenSettings() {
      const Config = foundry.applications.settings?.SettingsConfig;
      if (Config) new Config({ initialCategory: B.ID }).render({ force: true }); else game.settings.sheet?.render?.(true);
    }
  }
  B.WelcomeApp = WelcomeApp;
  let welcome = null;
  /** Open the welcome (the book's menu and /bestiary welcome do this any time). */
  B.welcome = () => { welcome ??= new WelcomeApp(); welcome.render({ force: true }); return welcome; };
  /** The first time the module is on in a world, the writing GM gets the welcome once. */
  B.maybeWelcome = async () => {
    const due = B.welcomeDue({ isWriter: B.isWriter(), welcomed: B.setting("welcomed") === true, pages: Object.keys(B.getBook()?.kinds ?? {}).length,
      dressed: Object.keys(B.setting("look") ?? {}).length > 0 });
    if (!due) return null;
    await game.settings.set(B.ID, "welcomed", true);
    if (due === "open") B.welcome();
    return due;
  };
})();
