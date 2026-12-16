globalThis.Bestiary ??= {};

// What each band tells of a creature, read from its stat block in plain words, never numbers unless the GM allows them.
// The same reading as Lorekeeper's Size Up, so a party that learns a band in either place reads the same facts here.
(() => {
  const B = globalThis.Bestiary;
  const itemsOf = (actor) => (actor?.items?.contents ?? actor?.items ?? []);
  const NOT_GIFTS = /^(multiattack|spellcasting|innate spellcasting|legendary actions?|lair actions?|reactions?)$/i;
  const UNIVERSAL = new Set(["readyAction", "readySpell", "underwater", "fall", "search", "checkCover", "disengage", "grapple", "stabilize", "hide", "help", "dash", "dodge", "shove", "squeeze", "influence", "study", "utilize", "magic"]);
  // CPR 2 (Foundry 14) adds the same actions from its Miscellaneous pack, through CAT, named by the item's own kebab-case identifier.
  const kebab = (key) => key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const UNIVERSAL_CAT = new Set([...[...UNIVERSAL].map(kebab), "generic-actions", "jump", "knock-out", "hold-breath", "healing-surge", "ready"]);
  const fromCprTwo = (item) => !!item?.flags?.cat || String(item?._stats?.compendiumSource ?? "").startsWith("Compendium.chris-premades.CPRMisc");
  const isUniversal = (item) => UNIVERSAL.has(item?.flags?.["chris-premades"]?.info?.identifier)
    || (fromCprTwo(item) && UNIVERSAL_CAT.has(String(item?.system?.identifier ?? "")));
  const listOf = (trait) => {
    const v = trait?.value;
    const base = v instanceof Set ? [...v] : Array.isArray(v) ? v : [];
    const custom = String(trait?.custom ?? "").split(";").map((x) => x.trim()).filter(Boolean);
    return { base, custom };
  };
  const named = (keys, labels) => keys.map((k) => labels?.[k] ?? k);
  const saveOf = (ability) => { const s = ability?.save; const n = Number(typeof s === "object" && s !== null ? s.value : s); return Number.isFinite(n) ? n : null; };
  const uniq = (xs, cap) => [...new Set(xs.filter(Boolean))].slice(0, cap);

  /**
   * The lines of every band for a creature, from its sheet: `{ folk: [], hunters: [], few: [] }`.
   * `labels` are the system's words for damage types, conditions, abilities, sizes and creature types; `numbers` adds
   * the armour class and the hit points as numbers at Hunters.
   */
  /** "on the wing and on foot", "through water, up walls and on foot" (0.57.2: the ways read as one phrase). Pure. */
  B.wayList = (ways, t = (k) => k) => (ways.length < 2 ? ways.join("") : `${ways.slice(0, -1).join(", ")} ${t("BESTIARY.Way.And")} ${ways.at(-1)}`);
  B.factsOf = (actor, { labels = {}, t = (k) => k, numbers = false } = {}) => {
    const out = { folk: [], hunters: [], few: [] };
    const attrs = actor?.system?.attributes;
    if (!attrs) return out;
    // ---- Folk: what anyone sees ----
    const sheet = B.sheetOf(actor);
    const size = labels.sizes?.[sheet.size] ?? sheet.size, type = labels.types?.[sheet.group] ?? sheet.group;
    if (size || (type && type !== "unknown")) out.folk.push(t("BESTIARY.Fact.Kind", { size: size ?? "", type: type === "unknown" ? "" : type }).trim());
    const move = attrs.movement ?? {};
    const ways = [["fly", "Fly"], ["swim", "Swim"], ["burrow", "Burrow"], ["climb", "Climb"]].filter(([k]) => Number(move[k]) > 0).map(([, w]) => t(`BESTIARY.Way.${w}`));
    if (Number(move.walk) > 0) ways.push(t("BESTIARY.Way.Walk"));
    const fastest = Math.max(0, ...["walk", "fly", "swim", "burrow", "climb"].map((k) => Number(move[k]) || 0));
    // On foot alone, only speed is worth a word; with wings, water or earth, say the ways.
    const onlyFoot = ways.length === 1 && Number(move.walk) > 0;
    if (onlyFoot && fastest >= 40) out.folk.push(t("BESTIARY.Fact.FastFoot"));
    else if (!onlyFoot && ways.length) out.folk.push(t(fastest >= 40 ? "BESTIARY.Fact.MovesFast" : "BESTIARY.Fact.Moves", { ways: B.wayList(ways, t) }));
    const ac = Number(attrs.ac?.value);
    if (Number.isFinite(ac) && ac > 0) out.folk.push(t(`BESTIARY.Fact.Armour.${ac <= 12 ? "light" : ac <= 16 ? "medium" : "heavy"}`));
    const weapons = uniq(itemsOf(actor).filter((i) => i?.type === "weapon").map((i) => i.name), 4);
    if (weapons.length) out.folk.push(t("BESTIARY.Fact.Fights", { list: weapons.join(", ") }));
    // dnd5e 5.3 moved the ranges under senses.ranges and warns on every read of the old keys: the new place first, the old
    // keys only on a sheet that has no ranges (0.43.0).
    const s = attrs.senses?.ranges ?? attrs.senses ?? {};
    if (Number(s.truesight) > 0) out.folk.push(t("BESTIARY.Fact.Truesight"));
    if (Number(s.blindsight) > 0 || Number(s.tremorsense) > 0) out.folk.push(t("BESTIARY.Fact.Blindsight"));
    if (Number(s.darkvision) > 0) out.folk.push(t("BESTIARY.Fact.Darkvision"));
    // ---- Hunters: what hurts it, what it shrugs off, where it is soft ----
    const traits = actor?.system?.traits ?? {};
    const join = (trait, map) => { const x = listOf(trait); return [...named(x.base, map), ...x.custom].join(", "); };
    const weak = join(traits.dv, labels.damage); if (weak) out.hunters.push(t("BESTIARY.Fact.Weak", { list: weak }));
    const resists = join(traits.dr, labels.damage); if (resists) out.hunters.push(t("BESTIARY.Fact.Resists", { list: resists }));
    const ignores = [join(traits.di, labels.damage), join(traits.ci, labels.conditions)].filter(Boolean).join(", "); if (ignores) out.hunters.push(t("BESTIARY.Fact.Ignores", { list: ignores }));
    const abilities = Object.entries(actor?.system?.abilities ?? {});
    const saves = abilities.map(([k, a]) => [k, saveOf(a)]).filter(([, n]) => n !== null).sort((a, b) => a[1] - b[1]);
    if (saves.length) out.hunters.push(t("BESTIARY.Fact.WeakSave", { ability: labels.abilities?.[saves[0][0]] ?? saves[0][0] }));
    const otherWays = ["fly", "swim", "burrow", "climb"].some((k) => Number(move[k]) > 0);
    if (Number(move.walk) > 0 && Number(move.walk) < 30 && !otherWays) out.hunters.push(t("BESTIARY.Fact.Slow"));
    const senseKeys = ["darkvision", "blindsight", "tremorsense", "truesight"];
    if (senseKeys.some((k) => s[k] !== undefined) && !senseKeys.some((k) => Number(s[k]) > 0)) out.hunters.push(t("BESTIARY.Fact.NoSenses"));
    if (Number.isFinite(ac) && ac > 0 && ac <= 12) out.hunters.push(t("BESTIARY.Fact.ThinGuard"));
    const feeble = abilities.filter(([, a]) => Number.isFinite(Number(a?.value)) && Number(a.value) <= 6).map(([k]) => labels.abilities?.[k] ?? k);
    if (feeble.length) out.hunters.push(t("BESTIARY.Fact.Feeble", { list: feeble.join(", ") }));
    const legres = actor?.system?.resources?.legres ?? {};
    if (Number(legres.max) > 0) out.hunters.push(t("BESTIARY.Fact.LegRes", { count: Number(legres.max) }));
    if (numbers) {
      if (Number.isFinite(ac) && ac > 0) out.hunters.push(t("BESTIARY.Fact.Ac", { ac }));
      const max = Number(attrs.hp?.max); if (Number.isFinite(max) && max > 0) out.hunters.push(t("BESTIARY.Fact.Hp", { hp: max }));
    }
    // ---- Few: its gifts and its spells ----
    const gifts = uniq(itemsOf(actor).filter((i) => i?.type === "feat" && !NOT_GIFTS.test(String(i.name ?? "").trim()) && !isUniversal(i)).map((i) => i.name), 6);
    if (gifts.length) out.few.push(t("BESTIARY.Fact.Gifts", { list: gifts.join(", ") }));
    const spells = uniq(itemsOf(actor).filter((i) => i?.type === "spell").map((i) => i.name), 6);
    if (spells.length) out.few.push(t("BESTIARY.Fact.Spells", { list: spells.join(", ") }));
    return out;
  };
})();
