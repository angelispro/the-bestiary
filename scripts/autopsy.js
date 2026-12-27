globalThis.Bestiary ??= {};

// 0.59.3, the owner's ask: a hero opens up a fallen creature. The first band is given; the other two come from one roll of the
// same skill a recall uses, each against its own DC made harder. The GM's answer to a pass follows "Players try to recall".
(() => {
  const B = globalThis.Bestiary;
  /** How much harder than a recall the two deeper bands are, and how long a kill in the book still has a body to open up. */
  B.AUTOPSY_HARDER = 5;
  B.AUTOPSY_HOURS = 12;
  B.autopsyDc = (band, words = null) => B.recallDc(band, words) + B.AUTOPSY_HARDER;
  /** What one look inside teaches: the deepest band the total reaches among those not held, or null. Pure. */
  B.autopsyBand = (k, total, words = null) => ["few", "hunters"].find((b) => !k?.bands?.[b] && Number(total) >= B.autopsyDc(b, words)) ?? null;
  /** The line under the player's button: what is given, and what the roll must reach for the rest. */
  B.autopsyLine = (k, words, t, word) => {
    const deep = ["hunters", "few"].filter((b) => !k.bands?.[b]).map((b) => t("BESTIARY.Autopsy.Deep", { band: word(b), dc: B.autopsyDc(b, words) })).join(", ");
    return [k.bands?.folk ? "" : t("BESTIARY.Autopsy.Given", { band: word("folk") }),
      deep ? t("BESTIARY.Autopsy.Line", { skill: t(`BESTIARY.Recall.Skill.${B.recallSkillOf(k)}`), deep }) : ""].filter(Boolean).join(" ");
  };
  /** Whether the book saw one fall lately: its body is still there to open. Pure. */
  B.freshKill = (k, { isGM = false, now = Date.now() } = {}) => B.deedsOf(k, "slain", { isGM }).some((r) => { const age = now - Date.parse(r.at); return age >= -60000 && age < B.AUTOPSY_HOURS * 3600000; });
  /** Whether there is a body: one that fell lately, or one lying in plain sight on this scene. */
  B.bodyOf = (k, scene = globalThis.canvas?.scene) => {
    if (!k) return false;
    if (B.freshKill(k, { isGM: !!game.user?.isGM })) return true;
    for (const t of scene?.tokens?.contents ?? []) {
      const a = t.hidden ? null : t.actor;
      const down = a && (a.statuses?.has?.("dead") || Number(a.system?.attributes?.hp?.value) <= 0 && Number(a.system?.attributes?.hp?.max) > 0);
      if (down && B.tokenKey?.(t) === k.key) return true;
    }
    return false;
  };

  const heard = new Set();
  B.autopsyHeard = heard;
  /** The player's button: one roll, sent to the GM with its card, as a recall's is. */
  B.tryAutopsy = async (key) => {
    if (game.user?.isGM || (B.setting("recall") ?? "approve") === "off") return false;
    const k = B.getBook().kinds?.[key]; if (!k || !B.bodyOf(k) || B.BANDS.every((b) => k.bands?.[b])) return false;
    const actor = game.user?.character;
    if (!actor) { ui.notifications?.warn?.(B.t("BESTIARY.Autopsy.NoCharacter")); return false; }
    const once = B.autopsyId(key, actor.id);
    if (B.askPending(once) || B.triedNow(once)) { ui.notifications?.info?.(B.t("BESTIARY.Autopsy.Tried", { name: actor.name })); return false; }
    if (!game.users?.activeGM) { ui.notifications?.warn?.(B.t("BESTIARY.Notes.NoGM")); return false; }
    let message = null;
    if (!k.bands?.hunters || !k.bands?.few) {
      const skill = B.recallSkillOf(k);
      let rolls = null;
      try { rolls = await actor.rollSkill?.({ skill }, { configure: false }); } catch (err) { B.warn("autopsy", err); }
      if (!(Array.isArray(rolls) ? rolls[0] : rolls)) return false;
      message = B.recallMessage(game.user?.id, skill)?.id ?? null;
    }
    B.markAsked(once);
    game.socket.emit(B.SOCKET, { type: "autopsy", key, message, userId: game.user?.id ?? null });
    return true;
  };

  /** The writing GM hears it: the first band opens at once, and the roll's own card decides the rest. */
  B.onAutopsy = async (data, from = {}) => {
    const mode = B.setting("recall") ?? "approve"; if (mode === "off") return;
    const user = from?.id ? game.users?.get?.(from.id) : null, actor = user?.character;
    if (!user || user.isGM || !actor) return;
    const key = B.resolveKey(B.getBook(), data.key), k = B.getBook().kinds?.[key];
    if (!k || k.rumour || !B.partySees(k) || B.BANDS.every((b) => k.bands?.[b])) return;
    if (!B.bodyOf(k, game.scenes?.get?.(user.viewedScene))) return;
    const once = B.autopsyId(key, actor.id);
    if (heard.has(once) || B.triedNow(once)) return;
    heard.add(once);
    const learn = (band) => B.op({ kind: "learn", key, band, by: actor.id, byName: actor.name, how: "roll", read: B.uid() });
    if (!k.bands?.folk) await learn("folk");
    if (k.bands?.hunters && k.bands?.few) return;
    const esc = foundry.utils.escapeHTML, words = B.bandWords(key), name = B.publicName(k, { t: B.t }), word = (b) => words[b]?.name ?? b;
    const say = (whisper, body, flags = {}) => ChatMessage.create({ speaker: { alias: B.t("BESTIARY.Title") }, whisper, flags, content: `<div class="bk-recall-card">${body}</div>` });
    const total = await B.awaitRecallTotal(data, user, actor, B.recallSkillOf(k));
    if (total === null) { heard.delete(once); await say([user.id], `<p>${esc(B.t("BESTIARY.Recall.NoCard", { who: actor.name }))}</p>`); return; }
    if (await B.keepTry(once)) heard.delete(once);
    const gms = (game.users?.filter?.((u) => u.isGM) ?? []).map((u) => u.id), band = B.autopsyBand(k, total, words);
    if (!band) {
      const next = B.BANDS.find((b) => b !== "folk" && !k.bands?.[b]);
      await say([...new Set([...gms, user.id])], `<p>${esc(B.t("BESTIARY.Autopsy.Miss", { who: actor.name, name, band: word(next), total, dc: B.autopsyDc(next, words) }))}</p>`);
      return;
    }
    if (mode === "auto") { await learn(band); return; }
    await say(gms, `<p>${esc(B.t("BESTIARY.Autopsy.Ask", { who: actor.name, name, band: word(band), total, dc: B.autopsyDc(band, words) }))}</p><p class="bk-recall-buttons"><button type="button" data-bk-recall="yes">${esc(B.t("BESTIARY.Recall.Open"))}</button><button type="button" data-bk-recall="no">${esc(B.t("BESTIARY.Recall.No"))}</button></p>`,
      { [B.ID]: { recall: { key, band, by: actor.id, byName: actor.name } } });
  };
})();
