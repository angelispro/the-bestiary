globalThis.Bestiary ??= {};

// Foundry loads every module script as a classic script in one shared global scope, so nothing here is declared at the
// top level. The IIFE keeps every name local; what other scripts need is put on `Bestiary`.
(() => {
  const B = globalThis.Bestiary;
  B.ID = "the-bestiary";
  B.SOCKET = "module.the-bestiary";
  /** The book's three bands, in the order they are earned, and Lorekeeper's names for the same three. */
  B.BANDS = Object.freeze(["folk", "hunters", "few"]);
  B.FROM_LOREKEEPER = Object.freeze({ common: "folk", learned: "hunters", secret: "few" });
  B.TO_LOREKEEPER = Object.freeze({ folk: "common", hunters: "learned", few: "secret" });
  B.escape = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  B.uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  /** A language key through Foundry, with `{name}` fills; the key itself outside Foundry. */
  B.t = (key, data) => {
    const i18n = globalThis.game?.i18n;
    if (!i18n) return key;
    return data ? i18n.format(key, data) : i18n.localize(key);
  };
  B.setting = (key) => { try { return game.settings.get(B.ID, key); } catch { return undefined; } };
  B.warn = (what, err) => console.warn(`${B.ID} | ${what}`, err);
  /**
   * Where a reader last had the book open (0.53.0, the owner's pick A): kept on their own user, read back when the book
   * opens shut on its cover. Anything odd, or a GM's page a player cannot open, gives null: the book opens at the contents.
   */
  B.PLACE_TABS = Object.freeze({ player: ["contents", "creatures", "notes", "tally"], gm: ["contents", "creatures", "notes", "tally", "import", "look"] });
  B.placeFrom = (raw, { isGM = false } = {}) => {
    if (!raw || typeof raw !== "object") return null;
    const tab = String(raw.tab ?? ""); if (!B.PLACE_TABS[isGM ? "gm" : "player"].includes(tab)) return null;
    const selected = typeof raw.selected === "string" && raw.selected ? raw.selected : null;
    if (tab === "creatures" && !selected) return null;
    const leaf = Number.isInteger(raw.leaf) && raw.leaf >= 0 && raw.leaf < 500 ? raw.leaf : 0;
    return { tab, selected, leaf };
  };
  /** The name of a kind as a stat block gives it, without the token's numbering ("Wolf 3" is a Wolf). */
  B.baseName = (name) => String(name ?? "").replace(/\s+\(?\d+\)?$/, "").trim();

  /**
   * 0.63.4: a page made from a file has no picture, type or size; the first sheet that joins it gives them. Only blanks are
   * filled, and never on a player-safe page that holds something back (its blanks are secrets). Pure on the page.
   */
  B.fillBlanks = (k, sheet) => {
    if (!sheet || k.gmOnly || k.vaulted) return k;
    if (!k.img && sheet.img) k.img = sheet.img;
    if (!k.size && sheet.size) k.size = sheet.size;
    if ((!k.group || k.group === "unknown") && sheet.group) k.group = sheet.group;
    return k;
  };
  /** 0.63.4, the "facts" op: what the pages' sheets say, kept in the book for when a sheet is gone. No news for the party. */
  B.putFacts = (pages, pageOf) => { for (const r of pages ?? []) { const k = pageOf(r?.key); if (k && r.facts && typeof r.facts === "object") { k.facts = r.facts; B.fillBlanks(k, r.sheet); } } };

  /** Every on/off setting: its language name and its default. */
  B.SETTING_BOOLS = Object.freeze({
    metBySight: ["MetBySight", true], metOnSight: ["MetOnSight", false], metByTarget: ["MetByTarget", true], heard: ["Heard", true], friendly: ["Friendly", false], meetTeaches: ["MeetTeaches", true],
    killTeaches: ["KillTeaches", true], struck: ["Struck", true], practice: ["Practice", false], numbers: ["Numbers", false], lore: ["Lore", true], autoLore: ["AutoLore", true], followMysteries: ["FollowMysteries", true],
    chatCards: ["ChatCards", true], fightRecap: ["FightRecap", true], escapes: ["Escapes", true], wounds: ["Wounds", true], trackerDots: ["TrackerDots", true],
    playersName: ["PlayersName", true], playersDraw: ["PlayersDraw", true], nightPage: ["NightPage", true], bookJournal: ["BookJournal", true]
  });
  /** The settings in Foundry's list, under four headings (the owner's pick A). */
  B.SETTING_GROUPS = Object.freeze([
    { id: "Meeting", keys: ["metBySight", "metOnSight", "metByTarget", "heard", "friendly", "meetTeaches"] },
    { id: "Learning", keys: ["killTeaches", "struck", "practice", "numbers", "lore", "autoLore", "followMysteries"] },
    { id: "Fights", keys: ["chatCards", "fightRecap", "escapes", "wounds", "trackerDots"] },
    { id: "Table", keys: ["playersName", "playersDraw", "nightPage", "bookJournal"] }
  ]);
  /** The settings a 0.9.0 book had; everything since came later and is off in "Like before". */
  const BEFORE = new Set(["meetTeaches", "killTeaches", "playersName", "friendly", "numbers", "lore", "playersDraw", "chatCards"]);
  /** A quick setup's switches: "all" every feature on, "lighter" less on the table's screens, "before" the book as 0.9.0 had it. */
  B.quickSetup = (which) => Object.fromEntries(Object.entries(B.SETTING_BOOLS).map(([key, [, def]]) => {
    if (which === "all") return [key, key !== "friendly"];
    if (which === "lighter") return [key, ["chatCards", "fightRecap", "trackerDots", "heard", "metOnSight", "practice", "numbers"].includes(key) ? false : def];
    if (which === "before") return [key, BEFORE.has(key) ? def : false];
    return [key, def];
  }));
})();
