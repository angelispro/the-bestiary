globalThis.Bestiary ??= {};

// The book's look, the GM's to change: the cover, the paper, the stamps and tape, the fonts, the inks, the props. Pure:
// a saved look is merged over the book's own, turned into CSS variables and classes, and read from or written to a file.
(() => {
  const B = globalThis.Bestiary;

  /** The book's own look. An empty picture or font means the book's own; the colours are the Expedition log's inks. */
  B.LOOK_DEFAULTS = Object.freeze({
    title: "", heading: "", style: "", motion: "",
    cover: "", paper: "", stampSlain: "", stampTrue: "", stampFalse: "", tape: "", label: "", rule: "",
    fontPrint: "", fontDisplay: "", fontHand: "",
    ink: "#1f1a12", dim: "#5a4a34", handInk: "#2c2340", folk: "#3f5a2a", hunters: "#7a5a1a", few: "#8a2a1a", accent: "#8a3b2a",
    muted: "#6a5a40", faint: "#6e624e", dash: "#9a8a6a", ruleInk: "#5a3c14", titleInk: "#1f1a12",
    plate: "#55201b", plateInk: "#f3ecd8", plateTrim: "#d3ae5e",
    tear: true, tapeOn: true, deckle: true, age: true, sepia: true, tilt: true, mono: false, night: false,
    paperScale: 1024, coverScale: 900
  });
  const PICTURES = ["cover", "paper", "stampSlain", "stampTrue", "stampFalse", "tape", "label", "rule"];
  const FONTS = ["fontPrint", "fontDisplay", "fontHand"];
  const COLOURS = ["ink", "dim", "handInk", "folk", "hunters", "few", "accent", "muted", "faint", "dash", "ruleInk", "titleInk", "plate", "plateInk", "plateTrim"];
  // Props are on by default and switched off; mono and night are off by default and switched on.
  const SWITCHES = ["tear", "tapeOn", "deckle", "age", "sepia", "tilt", "mono", "night"];
  const ON = new Set(["mono", "night"]);
  /** The book's furniture: how the props sit, each style a set of rules in the stylesheet. "" is the book's own. */
  const STYLES = ["", "carved", "ledger", "folio", "bone", "quarto"];
  /** How the marks land: "" is the book's own, wax drips a seal and writes in wet red ink that dries. */
  const MOTIONS = ["", "wax"];
  const SCALES = ["paperScale", "coverScale"];
  B.LOOK_FIELDS = Object.freeze({ pictures: PICTURES, fonts: FONTS, colours: COLOURS, switches: SWITCHES, styles: STYLES, motions: MOTIONS });

  const colour = (v, d) => (/^#[0-9a-f]{6}$/i.test(String(v ?? "")) ? String(v).toLowerCase() : d);
  const text = (v, max = 120) => String(v ?? "").trim().slice(0, max);
  /** A saved look over the book's own: only known fields, each of the right kind. Anything odd falls back. */
  B.lookOf = (saved = {}) => {
    const s = saved && typeof saved === "object" ? saved : {};
    const out = { ...B.LOOK_DEFAULTS };
    out.title = text(s.title, 80); out.heading = text(s.heading, 80);
    out.style = STYLES.includes(s.style) ? s.style : "";
    out.motion = MOTIONS.includes(s.motion) ? s.motion : "";
    for (const k of PICTURES) out[k] = text(s[k], 400);
    for (const k of FONTS) out[k] = text(s[k], 80);
    // The blackletter was hard to read and left the module in 0.22.0: a look saved with it gets the Ledger's small capitals.
    for (const k of FONTS) if (/^unifrakturcook$/i.test(out[k])) out[k] = "IM Fell English SC";
    for (const k of COLOURS) out[k] = colour(s[k], B.LOOK_DEFAULTS[k]);
    for (const k of SWITCHES) out[k] = typeof s[k] === "boolean" ? s[k] : B.LOOK_DEFAULTS[k];
    for (const k of SCALES) { const n = Number(s[k]); out[k] = n >= 200 && n <= 4000 ? Math.round(n) : B.LOOK_DEFAULTS[k]; }
    return out;
  };
  /**
   * A painted front board for a look, known by its cover picture rather than by a field of its own: a world that chose the
   * look before it had one gets it with nothing to press, and a GM who puts another cover on gets the tooled leather
   * instead. `title` is lettered into the painting as a layer over `box` (left, top, width, height, in hundredths of the
   * board); under any other title the board is bare and the name is lettered by the stylesheet (`name`: the same box).
   */
  const LEDGER = { dir: "gothic-ledger", title: "The Ledger of the Mists", box: [23.7, 15.43, 58.56, 19.41], cls: "ledger" };
  const HUNTERS = { dir: "norse-log", title: "The Hunters' Log", box: [26.93, 27.75, 53.76, 39.72], cls: "hunters" };
  // Where each new painting carries its title (left, top, width, height in hundredths), as tools cut it from the bare board.
  const BOX = { lich: [19.31, 6.56, 70.04, 9.4], field: [29.85, 18.53, 53.34, 13.56] };
  // 0.49.0, the owner's picks: Vecna's orrery of ruin (also on a world that wore the Lich's Pages before), the Scholar's field notes.
  const LICH = { dir: "vecna-bone", title: "The Lich's Pages", box: BOX.lich, cls: "lich" };
  const FIELD = { dir: "scholar-notes", title: "Field Notes", box: BOX.field, cls: "field" };
  B.BOARD_ART = Object.freeze({ "gothic-ledger": LEDGER, "gothic-night": LEDGER, "norse-log": HUNTERS, "norse-night": HUNTERS, "vecna-bone": LICH, "scholar-notes": FIELD });
  /** The Lich's Pages as they shipped before 0.49.0 (ledger style on violet pages), to know a world still wearing them. */
  B.OLD_VECNA = Object.freeze({"vecna-pages": {"bestiaryLook": 1, "title": "The Lich's Pages", "heading": "What you have survived, so far", "style": "ledger", "motion": "wax", "cover": "modules/the-bestiary/assets/looks/vecna-night/cover.jpg", "paper": "modules/the-bestiary/assets/looks/vecna-night/paper.jpg", "stampSlain": "modules/the-bestiary/assets/looks/vecna-night/slain.png", "stampTrue": "modules/the-bestiary/assets/looks/vecna-night/true.png", "stampFalse": "modules/the-bestiary/assets/looks/vecna-night/false.png", "label": "modules/the-bestiary/assets/looks/vecna-night/label.png", "rule": "modules/the-bestiary/assets/looks/vecna-night/rule.png", "fontDisplay": "IM Fell English SC", "ink": "#e8e2ee", "dim": "#c6bed0", "handInk": "#d6cbea", "folk": "#8cc49a", "hunters": "#e0b25e", "few": "#e87882", "accent": "#b496e0", "muted": "#aea4ba", "faint": "#968ca2", "dash": "#6a6276", "ruleInk": "#c8bcdc", "tear": false, "tapeOn": false, "age": false, "sepia": false, "tilt": false, "night": true, "plate": "#140f1c", "plateInk": "#ece6f2", "plateTrim": "#b4a0d8"}, "vecna-pages-plain": {"bestiaryLook": 1, "title": "The Lich's Pages", "heading": "What you have survived, so far", "motion": "wax", "cover": "modules/the-bestiary/assets/looks/vecna-night/cover.jpg", "paper": "modules/the-bestiary/assets/looks/vecna-night/paper.jpg", "stampSlain": "modules/the-bestiary/assets/looks/vecna-night/slain.png", "stampTrue": "modules/the-bestiary/assets/looks/vecna-night/true.png", "stampFalse": "modules/the-bestiary/assets/looks/vecna-night/false.png", "label": "modules/the-bestiary/assets/looks/vecna-night/label.png", "rule": "modules/the-bestiary/assets/looks/vecna-night/rule.png", "fontDisplay": "IM Fell English SC", "ink": "#e8e2ee", "dim": "#c6bed0", "handInk": "#d6cbea", "folk": "#8cc49a", "hunters": "#e0b25e", "few": "#e87882", "accent": "#b496e0", "muted": "#aea4ba", "faint": "#968ca2", "dash": "#6a6276", "ruleInk": "#c8bcdc", "tear": false, "tapeOn": false, "age": false, "sepia": false, "tilt": false, "night": true, "plate": "#140f1c", "plateInk": "#ece6f2", "plateTrim": "#b4a0d8"}});
  /**
   * The new look for a world still wearing an old Lich's Pages unchanged (its own title and heading aside), else null: the
   * same ready-made look in its 0.49.0 dress, with the GM's title and heading kept. A look the GM changed in any other way
   * is left alone. `ready` holds the ready-made looks by id.
   */
  B.vecnaUpgrade = (saved, ready = {}) => {
    if (!saved || typeof saved !== "object") return null;
    for (const [id, was] of Object.entries(B.OLD_VECNA)) {
      if (!ready[id] || !B.sameLook({ ...saved, title: was.title, heading: was.heading }, was)) continue;
      return B.lookFile({ ...B.lookOf(ready[id]), title: B.lookOf(saved).title, heading: B.lookOf(saved).heading });
    }
    return null;
  };
  B.boardArt = (look) => {
    const l = B.lookOf(look), id = /^modules\/the-bestiary\/assets\/looks\/([\w-]+)\/cover\.jpg$/.exec(l.cover)?.[1], art = B.BOARD_ART[id];
    if (!art) return null;
    const at = `modules/the-bestiary/assets/looks/${art.dir}`;
    return { board: `${at}/board.webp`, title: l.title === art.title ? `${at}/board-title.webp` : null, box: art.box, cls: art.cls, seals: `${at}/seals` };
  };
  /**
   * 0.52.0, the owner's picks: each painted book has painted band seals (runestones, wax seals, finger bones, watercolour),
   * in its folder's seals/ as <band>-<on|off>-<s|b>.webp (s for a contents row, b for a heading). A look with a painted board
   * wears them; any other keeps the drawn arches.
   */
  B.SEAL_BANDS = Object.freeze(["folk", "hunters", "few"]);
  B.sealPictures = (look) => {
    const at = B.boardArt(look)?.seals; if (!at) return null;
    const out = {};
    for (const band of B.SEAL_BANDS) for (const state of ["on", "off"]) for (const size of ["s", "b"]) out[`${band}-${state}-${size}`] = `${at}/${band}-${state}-${size}.webp`;
    return out;
  };
  /** True when a look is the book's own, field for field. */
  B.lookIsDefault = (look) => Object.keys(B.LOOK_DEFAULTS).every((k) => B.lookOf(look)[k] === B.LOOK_DEFAULTS[k]);

  /**
   * A picture's full address. The variable is read inside the module's stylesheet, and the browser resolves a relative
   * path there against styles/, not the game page: "modules/the-bestiary/assets/x.jpg" became
   * "modules/the-bestiary/styles/modules/the-bestiary/assets/x.jpg", a 404, and the plain fill colour showed instead.
   */
  const full = (path, base) => { if (!base) return path; try { return new URL(path, base).href; } catch { return path; } };
  const url = (path, base) => `url("${full(String(path).replace(/["\\]/g, ""), base)}")`;
  const family = (name) => `"${String(name).replace(/["\\]/g, "")}"`;
  /**
   * The look as CSS variables for the book's element. `base` is the game page's address, which the GM's picture paths are
   * relative to; only what the GM set is written, so the stylesheet's own values stand for the rest.
   */
  B.lookVars = (look, { base = globalThis.document?.baseURI } = {}) => {
    const l = B.lookOf(look);
    const vars = [];
    const IMG = { cover: "--bk-img-cover", paper: "--bk-img-paper", stampSlain: "--bk-img-slain", stampTrue: "--bk-img-true",
      stampFalse: "--bk-img-false", tape: "--bk-img-tape", label: "--bk-img-label", rule: "--bk-img-rule" };
    for (const k of PICTURES) if (l[k]) vars.push(`${IMG[k]}: ${url(l[k], base)}`);
    if (l.fontPrint) vars.push(`--bk-print: ${family(l.fontPrint)}, "EB Garamond", Georgia, serif`);
    if (l.fontDisplay) vars.push(`--bk-display: ${family(l.fontDisplay)}, "Cormorant Garamond", Georgia, serif`);
    if (l.fontHand) vars.push(`--bk-hand: ${family(l.fontHand)}, "Caveat", cursive`);
    const COL = { ink: "--bk-ink", dim: "--bk-dim", handInk: "--bk-hand-ink", folk: "--bk-folk", hunters: "--bk-hunters", few: "--bk-few",
      accent: "--bk-accent", muted: "--bk-muted", faint: "--bk-faint", dash: "--bk-dash", titleInk: "--bk-title", plate: "--bk-plate",
      plateInk: "--bk-plate-ink", plateTrim: "--bk-plate-trim" };
    for (const k of COLOURS) {
      if (l[k] === B.LOOK_DEFAULTS[k]) continue;
      // The rule ink is drawn half-strength, as the book's own is; a band's ink also colours its dot in the index.
      if (k === "ruleInk") vars.push(`--bk-rule: color-mix(in srgb, ${l.ruleInk} 55%, transparent)`);
      else vars.push(`${COL[k]}: ${l[k]}`);
      if (k === "folk" || k === "hunters" || k === "few") vars.push(`--bk-${k}-ink: ${l[k]}`);
    }
    if (l.paperScale !== B.LOOK_DEFAULTS.paperScale) vars.push(`--bk-paper-scale: ${l.paperScale}px`);
    if (l.coverScale !== B.LOOK_DEFAULTS.coverScale) vars.push(`--bk-cover-scale: ${l.coverScale}px`);
    for (const [k, path] of Object.entries(B.sealPictures(l) ?? {})) vars.push(`--bk-seal-${k}: ${url(path, base)}`);
    return vars.map((v) => { const i = v.indexOf(":"); return [v.slice(0, i), v.slice(i + 1).trim()]; });
  };
  /** The same as one style string. */
  B.lookStyle = (look) => B.lookVars(look).map(([k, v]) => `${k}: ${v}`).join("; ");
  /**
   * Put the look on the book's element: its variables set one by one and stale ones removed, never the whole style
   * attribute, which is where the window keeps its width, height and place (0.5.1: writing it collapsed the window).
   */
  B.applyLook = (el, look) => {
    if (!el?.style) return;
    const vars = B.lookVars(look), keep = new Set(vars.map(([k]) => k));
    for (const name of [...el.style]) if (name.startsWith("--bk-") && !keep.has(name)) el.style.removeProperty(name);
    for (const [k, v] of vars) el.style.setProperty(k, v);
    for (const c of [...el.classList]) if (/^bk-(no-|style-|motion-|mono$|night$|seals$)/.test(c)) el.classList.remove(c);
    const classes = B.lookClasses(look); if (classes.length) el.classList.add(...classes);
  };
  /** The classes for the look: props switched off, mono or night switched on, the style. */
  B.lookClasses = (look) => {
    const l = B.lookOf(look);
    const out = SWITCHES.filter((k) => (ON.has(k) ? l[k] : !l[k])).map((k) => (ON.has(k) ? `bk-${k}` : `bk-no-${k === "tapeOn" ? "tape" : k}`));
    if (l.style) out.push(`bk-style-${l.style}`);
    if (l.motion) out.push(`bk-motion-${l.motion}`);
    if (B.boardArt(l)?.seals) out.push("bk-seals");
    return out;
  };

  /** The looks that ship in looks/, one row per book: its own style first, then plain, then night where there is one. */
  B.READY_LOOKS = Object.freeze([
    { book: "norse", looks: [["norse-log", "carved"], ["norse-log-plain", "plain"], ["norse-log-night", "night"]] },
    { book: "gothic", looks: [["gothic-ledger", "ledger"], ["gothic-ledger-plain", "plain"], ["gothic-ledger-night", "night"]] },
    { book: "vecna", looks: [["vecna-pages", "bone"], ["vecna-pages-plain", "plain"]] },
    { book: "scholar", looks: [["scholar-notes", "quarto"], ["scholar-notes-plain", "plain"]] },
    { book: "clean", looks: [["clean-folio", "folio"], ["clean-folio-plain", "plain"]] }
  ]);
  /** True when two looks are the same look, field for field. */
  B.sameLook = (a, b) => JSON.stringify(B.lookFile(a)) === JSON.stringify(B.lookFile(b));
  /**
   * 0.50.1: the look to wear when the GM switches Lorekeeper's theme (norse, gothic, lich, scholar), else null. The book
   * follows while it wears its own look or one of the four campaigns' ready-made looks, in the same kind (plain stays plain,
   * night stays night where the new book has one) and keeping a title or heading the GM wrote. A hand-built look and the Clean
   * Folio are the GM's own choice and stay. `ready` holds the ready-made looks by id.
   */
  B.followTheme = (saved, theme, ready = {}) => {
    const want = B.READY_LOOKS.find((r) => r.looks[0][0] === B.THEME_LOOK?.[theme]);
    if (!want || !ready[want.looks[0][0]]) return null;
    const l = B.lookOf(saved);
    let kind = null, was = null;
    if (B.lookIsDefault(l)) kind = want.looks[0][1];
    else for (const r of B.READY_LOOKS) {
      if (r.book === "clean") continue;
      for (const [id, k] of r.looks) if (ready[id] && B.sameLook({ ...l, title: B.lookOf(ready[id]).title, heading: B.lookOf(ready[id]).heading }, ready[id])) { kind = k; was = B.lookOf(ready[id]); }
    }
    if (!kind) return null;
    // Plain to plain, night to night; anything else (a book's own style) to the new book's own style.
    const pick = (["plain", "night"].includes(kind) && want.looks.find(([id, k]) => k === kind && ready[id])) || want.looks[0];
    const next = B.lookOf(ready[pick[0]]);
    if (was && l.title !== was.title) next.title = l.title;
    if (was && l.heading !== was.heading) next.heading = l.heading;
    return B.sameLook(next, l) ? null : B.lookFile(next);
  };
  /** A look the GM built by hand: neither the book's own nor one of the ready-made looks (as `ready` holds them). */
  B.lookIsHandBuilt = (look, ready = {}) => !B.lookIsDefault(look) && !Object.values(ready ?? {}).some((r) => B.sameLook(r, look));
  /** What to keep before a press replaces the look: a hand-built look as its file, else null (the others can be picked again). */
  B.lookToKeep = (look, ready = {}) => (B.lookIsHandBuilt(look, ready) ? B.lookFile(look) : null);

  /** A look as a tiny open book: its paper, cover and heading font as the variables `.bk-mini` reads, and a word for the page. */
  const OWN_PAPER = "modules/the-bestiary/assets/tex/paper.jpg", OWN_COVER = "modules/the-bestiary/assets/tex/leather.jpg";
  B.miniStyle = (look, { base = globalThis.document?.baseURI } = {}) => {
    const l = B.lookOf(look), font = l.fontDisplay || "Cormorant Garamond";
    return `--p: ${url(l.paper || OWN_PAPER, base)}; --c: ${url(l.cover || OWN_COVER, base)}; --d: ${family(font)}; --t: ${l.titleInk !== B.LOOK_DEFAULTS.titleInk ? l.titleInk : l.ink}`;
  };
  B.miniWord = (look, fallback = "") => String(B.lookOf(look).title || fallback).trim().split(/\s+/).at(-1);

  /**
   * The Look page as the template reads it: every field with its label and value, the fonts to pick from, and the
   * ready-made looks (`ready`: { id: look } as fetched) as little books, with the one the book wears marked.
   */
  B.lookView = (look, { fonts = [], t = (k) => k, note = "", ready = {}, before = null } = {}) => {
    const l = B.lookOf(look);
    const book = t("BESTIARY.Title");
    const rows = B.READY_LOOKS.map((r) => ({ name: t(`BESTIARY.Look.R.${r.book}`),
      looks: r.looks.filter(([id]) => ready[id]).map(([id, kind]) => ({ id, label: t(`BESTIARY.Look.K.${kind}`),
        on: B.sameLook(ready[id], l), mini: B.miniStyle(ready[id]), word: B.miniWord(ready[id], book) })) })).filter((r) => r.looks.length);
    const row = (k) => ({ id: k, label: t(`BESTIARY.Look.F.${k}`), value: l[k] });
    return { words: ["title", "heading"].map(row), pictures: B.LOOK_FIELDS.pictures.map(row), fonts: B.LOOK_FIELDS.fonts.map(row), colours: B.LOOK_FIELDS.colours.map(row),
      switches: B.LOOK_FIELDS.switches.map((k) => ({ ...row(k), on: !!l[k] })),
      styles: STYLES.map((k) => ({ id: k, label: t(`BESTIARY.Look.S.${k || "own"}`), on: l.style === k })),
      motions: MOTIONS.map((k) => ({ id: k, label: t(`BESTIARY.Look.M.${k || "own"}`),
        on: l.motion === k })), scales: ["paperScale", "coverScale"].map(row), fontNames: fonts, isDefault: B.lookIsDefault(l), note, ready: rows, hasReady: rows.length > 0,
      own: { label: t("BESTIARY.Look.S.own"), on: B.lookIsDefault(l), mini: B.miniStyle({}), word: B.miniWord({}, book) },
      // The GM's own look, kept from before the last press that replaced it: offered back while the book wears something else.
      canPutBack: !!before?.look && !B.sameLook(before.look, l) };
  };

  /** The look as a file to share: the book's own left out, so a file says only what the GM changed. */
  B.lookFile = (look) => {
    const l = B.lookOf(look);
    const out = { bestiaryLook: 1 };
    for (const k of Object.keys(B.LOOK_DEFAULTS)) if (l[k] !== B.LOOK_DEFAULTS[k]) out[k] = l[k];
    return out;
  };
  /** A look read from text: the file above, or any object with the same fields. { look, error }. */
  B.parseLook = (textIn) => {
    let s = String(textIn ?? "").trim();
    const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(s); if (fence) s = fence[1].trim();
    const a = s.indexOf("{"), z = s.lastIndexOf("}"); if (a > 0 || (z >= 0 && z < s.length - 1)) s = s.slice(a, z + 1);
    try { const raw = JSON.parse(s); if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { look: null, error: "not a look" }; return { look: B.lookOf(raw), error: null }; }
    catch (err) { return { look: null, error: String(err?.message ?? err) }; }
  };
})();
