globalThis.Bestiary ??= {};

// What the table does, caught as it happens: a fight begins (met), a creature or a character drops (slain, fell), and
// Lorekeeper's Size Up teaches a band. Only the writing GM's client acts; every client may see the hook.
(() => {
  const B = globalThis.Bestiary;
  /** Who last hit each token, by token uuid: the attacker's actor id and name. Fed by midi-qol; the current turn stands in. */
  const lastHit = new Map();
  B.lastHit = lastHit;
  // 0.57.5: the kill goes to the blow whose damage took the creature to 0, not to whoever hit it last.
  // A blow is told before its damage lands (midi-qol's preTargetDamageApplication, then the damage), so on each token the
  // blows and the hp drops the GM saw pair up in order: the first blow waiting takes the next drop in hp.
  /** Blows told before their damage landed, by token uuid, oldest first. */
  const blowLog = new Map();
  B.blowLog = blowLog;
  /** Times the GM saw a token's hp go down, by token uuid, oldest first. */
  const landings = new Map();
  B.landings = landings;
  /** A player's blows still being checked, by token uuid: { at, done }. */
  const pendingHits = new Map();
  B.pendingHits = pendingHits;
  /** How long a told blow may wait for its damage to land. */
  B.BLOW_LAND_MS = 10 * 1000;
  /** How long a kill waits for a player's blow told before it to be checked. */
  B.KILL_WAIT_MS = 6 * 1000;
  const keepRecent = (list, at) => list.filter((x) => at - (x.at ?? x) < 60 * 1000).slice(-20);
  B.logBlow = (uuid, blow) => {
    if (!uuid || !blow) return;
    blowLog.set(uuid, keepRecent([...(blowLog.get(uuid) ?? []), blow], blow.at).sort((a, b) => a.at - b.at));
  };
  B.noteLanding = (uuid, at = Date.now()) => {
    if (!uuid) return;
    landings.set(uuid, keepRecent([...(landings.get(uuid) ?? []), at], at).sort((a, b) => a - b));
  };
  /** The blow whose damage was the hp drop at `dropAt`: blows and drops paired in order. Null when none was told for it. */
  B.killingBlow = (uuid, dropAt) => {
    const blows = (blowLog.get(uuid) ?? []).filter((b) => b.at <= dropAt);
    const lands = (landings.get(uuid) ?? []).filter((at) => at <= dropAt);
    if (!lands.includes(dropAt)) lands.push(dropAt);
    let i = 0, got = null;
    for (const at of lands) {
      while (i < blows.length && at - blows[i].at > B.BLOW_LAND_MS) i++;
      if (i < blows.length && blows[i].at <= at) { got = blows[i]; i++; } else got = null;
    }
    return got;
  };
  /** Run `fn` once every player's blow on this token told by `dropAt` has been checked (or after KILL_WAIT_MS). */
  B.afterHits = (uuid, dropAt, fn) => {
    const waits = [...(pendingHits.get(uuid) ?? [])].filter((p) => p.at <= dropAt).map((p) => p.done);
    if (!waits.length) { fn(); return; }
    let timer = null;
    const late = new Promise((r) => { timer = setTimeout(r, B.KILL_WAIT_MS); });
    Promise.race([Promise.all(waits), late]).finally(() => clearTimeout(timer)).then(fn, fn);
  };

  const creatureOpts = (tokenDoc) => ({ tokenDoc, includeFriendly: B.setting("friendly") === true });
  const sceneName = (tokenDoc) => tokenDoc?.parent?.name ?? globalThis.canvas?.scene?.name ?? "";
  /** Where and which sheet, for the "bestiary.met" hook only: the book keeps the scene's name and nothing of this. */
  B.metWhere = (sceneId, actor) => ({ sceneId: sceneId ?? globalThis.canvas?.scene?.id ?? null, actorUuid: actor?.uuid ?? null, actorId: actor?.id ?? null });

  /** Every creature kind in a combat, with how many tokens of each: { key, sheet, count }[]. */
  B.kindsInCombat = (combat, { sighted = null } = {}) => {
    const seen = new Map();
    for (const c of combat?.combatants?.contents ?? combat?.combatants ?? []) {
      const actor = c?.actor; const tokenDoc = c?.token ?? null;
      // A creature the GM keeps hidden has not been seen: it is met when it is shown.
      if (B.unseen(c) || B.keptOut(tokenDoc)) continue;
      // By sight, only the tokens a player has laid eyes on count.
      if (sighted && !sighted.has(c.tokenId ?? tokenDoc?.id)) continue;
      if (!B.isCreature(actor, creatureOpts(tokenDoc))) continue;
      const key = B.kindKeyOf(actor); if (!key) continue;
      const row = seen.get(key) ?? { key, sheet: B.sheetOf(actor), count: 0, actor, tokenDoc };
      row.count++; seen.set(key, row);
    }
    return [...seen.values()];
  };

  B.onCombatStart = (combat) => {
    if (!B.isWriter()) return;
    B.checkNight?.();
    // With players at the table, their own eyes decide: each client says what it can see.
    if (B.bySight(combat)) return;
    const scene = combat?.scene?.name ?? "";
    const teaches = B.setting("meetTeaches") !== false;
    for (const row of B.kindsInCombat(combat)) B.op({ kind: "meet", key: row.key, sheet: row.sheet, combat: combat.id, scene, count: row.count, teaches, ...B.metWhere(combat?.scene?.id, row.actor), ...B.mapAt(row.tokenDoc) });
  };

  /**
   * 0.59.0: where a moment plays on the map, ids only: the scene, the creature's token, and a hero's token there (the
   * character who saw it or struck it: actorId, else the user's character, else a character token the user owns), or null
   * for the hero, as { map } to spread into an op; {} without a token on a scene. Names never go in: every screen hears it.
   */
  B.mapAt = (tokenDoc, { user = null, actorId = null } = {}) => {
    const sc = tokenDoc?.parent;
    if (!sc?.id || !tokenDoc?.id) return {};
    const list = sc.tokens?.contents ?? [], want = actorId ?? user?.character?.id ?? null;
    let hero = want ? list.find((t) => t !== tokenDoc && (t.actorId === want || t.actor?.id === want)) : null;
    if (!hero && user && !user.isGM) hero = list.find((t) => t !== tokenDoc && t.actor?.type === "character" && t.actor?.testUserPermission?.(user, "OWNER")) ?? null;
    return { map: { scene: sc.id, token: tokenDoc.id, hero: hero?.id ?? null } };
  };
  /** A combatant the players cannot see yet: hidden in the tracker or a hidden token. */
  B.unseen = (combatant) => !!(combatant?.hidden || combatant?.token?.hidden);
  /** A token the GM keeps out of the book, a creature in disguise: never met, glimpsed, slain or blamed. */
  B.keptOut = (tokenDoc) => !!(tokenDoc?.flags?.[B.ID]?.keepOut) || B.actorKeptOut(tokenDoc);
  /**
   * The actor's own word, for every token of it (D-BE3, 0.40.0): the base actor, so an unlinked token reads it too. A
   * token's own keepOut of false does not undo it; the actor's switch does.
   */
  B.actorKeptOut = (tokenDoc) => !!(B.baseActor(tokenDoc)?.flags?.[B.ID]?.keepOut);
  /** The world actor behind a token, linked or not. */
  B.baseActor = (tokenDoc) => (tokenDoc?.actorId ? game.actors?.get?.(tokenDoc.actorId) : null) ?? tokenDoc?.actor ?? null;
  /** A token the party cannot see: hidden on the map, or hidden in any fight's tracker. */
  B.tokenUnseen = (tokenDoc) => {
    if (!tokenDoc) return false;
    if (tokenDoc.hidden) return true;
    for (const f of game.combats?.contents ?? []) for (const c of f?.combatants?.contents ?? []) {
      if (c.tokenId === tokenDoc.id && (!c.sceneId || !tokenDoc.parent?.id || c.sceneId === tokenDoc.parent.id) && B.unseen(c)) return true;
    }
    return false;
  };
  /**
   * The fight an actor is in, found through the fight's own combatants (so a token on a scene the GM is not looking at is
   * still found), with the combatant and its token. A running fight first. With no fights to search, the GM's own.
   */
  B.fightOf = (actor) => {
    const own = actor?.isToken ? actor.token : null;
    const list = game.combats?.contents;
    if (!list) return { combat: game.combat ?? null, combatant: null, tokenDoc: own ?? actor?.getActiveTokens?.(true, true)?.[0] ?? null };
    const fights = [...list].sort((a, b) => Number(!!b?.started) - Number(!!a?.started));
    for (const combat of fights) {
      for (const c of combat?.combatants?.contents ?? []) {
        const hit = own ? c.tokenId === own.id && (!c.sceneId || !own.parent?.id || c.sceneId === own.parent.id) : c.token?.actorLink !== false && (c.actorId ?? c.actor?.id) === actor?.id;
        if (hit) return { combat, combatant: c, tokenDoc: own ?? c.token ?? null };
      }
    }
    return { combat: null, combatant: null, tokenDoc: own ?? actor?.getActiveTokens?.(true, true)?.[0] ?? null };
  };
  /**
   * Which scene each player's own eyes are on, as their clients tell the writer: a scene id with the map drawn, or null
   * with no map. Unknown until they say.
   */
  const eyes = new Map();
  B.eyes = eyes;
  B.onEyes = ({ userId, scene } = {}) => { if (B.isWriter() && userId) eyes.set(userId, scene ?? null); };
  /** This player's client tells the writer where it is looking, and whether it draws the map at all. */
  B.sayEyes = () => {
    if (game.user?.isGM) return;
    const scene = globalThis.canvas?.ready ? (canvas.scene?.id ?? null) : null;
    try { game.socket.emit(B.SOCKET, { type: "eyes", scene, userId: game.user?.id ?? null }); } catch (err) { B.warn("socket", err); }
  };
  /** A player's eyes on a scene: what their client said, else the scene Foundry says they view. */
  const looksAt = (u, sceneIds) => { const said = eyes.has(u.id) ? eyes.get(u.id) : (u.viewedScene ?? null); return !!said && sceneIds.has(said); };
  /**
   * Whether a fight's creatures are met when a player can see them: the setting, and a player at the table looking at that
   * fight's scene with the map drawn. Otherwise the tracker decides, as it always did.
   */
  B.bySight = (combat = null) => {
    if (B.setting("metBySight") === false) return false;
    const players = (game.users?.filter?.((u) => u.active && !u.isGM)) ?? [];
    if (!players.length) return false;
    const ids = new Set([combat?.scene?.id ?? combat?.sceneId, ...((combat?.combatants?.contents ?? (Array.isArray(combat?.combatants) ? combat.combatants : [])).map((c) => c?.sceneId))].filter(Boolean));
    if (!combat) { for (const u of players) { const said = eyes.has(u.id) ? eyes.get(u.id) : (u.viewedScene ?? null); if (said) return true; } return false; }
    return players.some((u) => looksAt(u, ids));
  };

  B.onCombatantAdded = (combatant) => {
    const combat = combatant?.parent ?? combatant?.combat;
    if (!B.isWriter() || !combat?.started || B.unseen(combatant) || B.keptOut(combatant?.token) || B.bySight(combat)) return;
    const actor = combatant?.actor;
    if (!B.isCreature(actor, creatureOpts(combatant.token))) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    const count = B.kindsInCombat(combat).find((r) => r.key === key)?.count ?? 1;
    B.op({ kind: "meet", key, sheet: B.sheetOf(actor), combat: combat.id, scene: combat.scene?.name ?? "", count,
      teaches: B.setting("meetTeaches") !== false, ...B.metWhere(combat.scene?.id, actor), ...B.mapAt(combatant.token) });
  };

  /** A player put a target on something the book has not met: it is met, in or out of a fight. */
  B.onTargeted = (user, token, on) => {
    if (!on || user?.isGM || !B.isWriter() || B.setting("metByTarget") === false) return;
    const tokenDoc = token?.document, actor = token?.actor;
    if (!tokenDoc || B.tokenUnseen(tokenDoc) || B.keptOut(tokenDoc) || !B.isCreature(actor, creatureOpts(tokenDoc))) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    const book = B.getBook();
    if (book.kinds?.[B.resolveKey(book, key)]?.first) return;
    B.op({ kind: "meet", key, sheet: B.sheetOf(actor), scene: sceneName(tokenDoc), count: 1, glimpse: true,
      teaches: B.setting("meetTeaches") !== false, seenBy: B.playerName(user) || undefined, ...B.metWhere(tokenDoc?.parent?.id, actor), ...B.mapAt(tokenDoc, { user }) });
  };

  /** The GM shows a hidden creature in a running fight, by its token or in the tracker: now the party has met it. */
  B.onRevealed = (combatant) => { if (combatant && !B.unseen(combatant)) B.onCombatantAdded(combatant); };
  B.onTokenShown = (tokenDoc, changes) => {
    if (changes?.hidden !== false) return;
    for (const combat of game.combats?.contents ?? []) {
      if (!combat?.started) continue;
      for (const c of combat.combatants?.contents ?? []) if (c.tokenId === tokenDoc?.id && c.sceneId === tokenDoc?.parent?.id) B.onRevealed(c);
    }
  };

  /**
   * A player's client: every creature token it can see that the book has not heard of from it yet. Foundry's own sight
   * decides, so a hidden token, an invisible creature, one behind a wall or out in the dark is not seen.
   */
  const told = new Set(), heardTold = new Set();
  B.told = told;
  /** The name a player goes by at the table: their assigned character, else a character they own, else their own name. */
  B.playerName = (user) => user?.character?.name ?? (game.actors?.contents ?? []).find((a) => a.type === "character" && a.testUserPermission?.(user, "OWNER"))?.name ?? user?.name ?? "";
  /** The test points round a token's centre, in the shape Foundry's detection modes read. Built here from public data. */
  const sightConfig = (token) => {
    const { width, height } = token.document.getSize?.() ?? { width: token.w ?? 100, height: token.h ?? 100 };
    const t = Math.min(width, height) / 4, c = token.center, elevation = Number(token.document?.elevation) || 0;
    const points = [[0, 0], [-t, -t], [-t, t], [t, t], [t, -t], [-t, 0], [t, 0], [0, -t], [0, t]];
    // Foundry 14 scenes have levels and its sight tests read the target's level off the config and each test; 13 has none.
    const level = canvas.scene?.levels?.get?.(token.document?.level) ?? canvas.level ?? undefined;
    return { object: token, level, tests: points.map(([x, y]) => ({ point: { x: c.x + x, y: c.y + y, elevation }, elevation, level, los: new Map() })) };
  };
  /**
   * Whether this client's own eyes find a token: Foundry's sight test, by sight senses only. Foundry also shows a token that
   * is only heard or felt (an invisible creature next to a hero who hears it); that is not seeing it. When anything is in
   * doubt (a test that throws, a canvas not drawn) the answer is no: a creature is never met by mistake.
   */
  /**
   * A token's detection modes as [id, mode] pairs. Foundry 13 keeps them as an array of { id, enabled, range }; 14 as a
   * record keyed by id of { enabled, range }, which a for...of over the field would throw on.
   */
  B.detectionModesOf = (doc) => {
    const dm = doc?.detectionModes;
    if (Array.isArray(dm)) return dm.filter((m) => m?.id).map((m) => [m.id, m]);
    return dm && typeof dm === "object" ? Object.entries(dm) : [];
  };
  B.sees = (token) => {
    try {
      if (!token?.isVisible) return false;
      const vis = canvas.visibility;
      if (!vis) return false;
      if (!vis.tokenVision) return true;
      const { width, height } = token.document.getSize?.() ?? { width: 100, height: 100 };
      // Foundry's own public test first: a token no source of sight or sense finds is not seen.
      if (typeof vis.testVisibility === "function" && vis.testVisibility(token.center, { tolerance: Math.min(width, height) / 4, object: token }) !== true) return false;
      const config = sightConfig(token);
      for (const light of canvas.effects?.lightSources ?? []) if (light.data?.vision && light.active && light.testVisibility?.(config) === true) return true;
      const modes = CONFIG.Canvas.detectionModes;
      for (const source of canvas.effects?.visionSources ?? []) {
        if (!source.active || source.isBlinded) continue;
        for (const [id, mode] of B.detectionModesOf(source.object?.document)) {
          const dm = modes[id];
          if (!dm || mode.enabled === false || dm.type !== (dm.constructor?.DETECTION_TYPES?.SIGHT ?? 0)) continue;
          if (dm.testVisibility(source, mode, config) === true) return true;
        }
      }
      return false;
    } catch (err) { B.warn("sight", err); return false; }
  };
  /** Tell the writer, or keep quiet and keep nothing marked when no GM is there to hear it. */
  const tell = (data, marks, set) => {
    if (!data.list.length) return;
    for (const m of marks) set.add(m);
    try { game.socket.emit(B.SOCKET, data); } catch (err) { B.warn("socket", err); for (const m of marks) set.delete(m); }
  };
  B.lookAround = () => {
    if (game.user?.isGM || !globalThis.canvas?.ready || !canvas.tokens || B.setting("metBySight") === false) return;
    // No GM to hear it: say nothing, mark nothing, so the next look after a GM arrives still tells.
    if (!game.users?.activeGM) return;
    const scene = canvas.scene; if (!scene) return;
    const outside = B.setting("metOnSight") === true, hearing = B.setting("heard") !== false;
    // Every running fight's combatants on this scene, once per look.
    const byToken = new Map();
    for (const f of game.combats?.contents ?? []) if (f?.started) for (const c of f.combatants?.contents ?? []) if (!c.sceneId || c.sceneId === scene.id) byToken.set(c.tokenId, c);
    const book = B.getBook(), known = (key) => !!key && !!book.kinds?.[B.resolveKey(book, key)]?.first;
    const seen = [], heard = [], seenMarks = [], heardMarks = [];
    for (const token of canvas.tokens.placeables ?? []) {
      const doc = token.document; if (!doc || doc.hidden || B.keptOut(doc)) continue;
      const combatant = byToken.get(doc.id) ?? null;
      if (combatant ? B.unseen(combatant) : !outside) continue;
      const combat = combatant?.parent?.id ?? combatant?.combat?.id ?? null;
      const mark = `${combat ?? "out"}|${scene.id}|${doc.id}`;
      if (told.has(mark) || !B.isCreature(token.actor, creatureOpts(doc))) continue;
      const key = B.kindKeyOf(token.actor);
      // Outside a fight, only something new is worth a word.
      if (!combatant && (!key || known(key))) continue;
      if (!B.sees(token)) {
        // Shown but not seen: heard (or felt). Only something the book has not met is worth a word.
        if (token.isVisible && hearing && !heardTold.has(mark) && !known(key)) { heard.push({ token: doc.id, combat }); heardMarks.push(mark); }
        continue;
      }
      seen.push({ token: doc.id, combat }); seenMarks.push(mark);
    }
    const userId = game.user?.id ?? null;
    tell({ type: "seen", scene: scene.id, list: seen, userId }, seenMarks, told);
    tell({ type: "heard", scene: scene.id, list: heard, userId }, heardMarks, heardTold);
  };
  let lookTimer = null;
  B.lookSoon = () => { clearTimeout(lookTimer); lookTimer = setTimeout(() => { try { B.lookAround(); } catch (err) { B.warn("sight", err); } }, 300); };
  /** A GM has (re)joined: what this client told before may have gone nowhere, so it says where it looks and looks again. */
  B.lookAgain = () => { if (game.user?.isGM) return; told.clear(); heardTold.clear(); B.sayEyes(); B.lookSoon(); };
  /** The writer is ready: every player's client says where it looks and tells again what it sees. */
  B.askToLook = () => { if (!B.isWriter()) return; try { game.socket.emit(B.SOCKET, { type: "look" }); } catch (err) { B.warn("socket", err); } };
  /** Someone came or went. A GM coming: look again once their client has had time to listen. A player going: forget their eyes. */
  B.onUserConnected = (user, connected) => {
    if (!connected) {
      eyes.delete(user?.id);
      // The writing GM left: whoever writes now asks the players where they look, once Foundry has picked them.
      if (user?.isGM) setTimeout(() => B.askToLook(), 1500);
      return;
    }
    if (user?.isGM && !game.user?.isGM) { told.clear(); heardTold.clear(); setTimeout(() => B.lookAgain(), 6000); }
  };

  /**
   * The writing GM, on a player's "seen" or "heard" packet (0.57.1): what that player could really have found. The scene
   * must be the one they are looking at (Foundry's word, and their client's own), and on a scene with token vision one of
   * the tokens they see through must stand on it. A "heard" token must be in reach of that token's senses; a "seen" one,
   * when the GM's map shows that scene, must not be walled off from every one of them. What fails is cut from the list;
   * when nothing is left, or the packet is wrong, the answer is null and nothing is met.
   */
  const unlimited = (r) => r == null || !Number.isFinite(Number(r));
  B.mayPerceive = (user, data = {}, how = "seen") => {
    if (!user || user.isGM || !data || typeof data !== "object") return null;
    const sc = game.scenes?.get?.(data.scene); if (!sc) return null;
    const viewing = user.viewedScene ?? null, said = eyes.has(user.id) ? eyes.get(user.id) : viewing;
    if (said !== sc.id || (viewing && viewing !== sc.id)) return null;
    const list = listOf(data); if (!list.length) return null;
    if (sc.tokenVision === false) return { ...data, list };
    const docs = sc.tokens?.contents ?? (Array.isArray(sc.tokens) ? sc.tokens : []);
    const mine = docs.filter((d) => !!d && (d.testUserPermission?.(user, "OBSERVER") ?? d.actor?.testUserPermission?.(user, "OBSERVER")));
    if (!mine.length) return null;
    const size = Number(sc.grid?.size ?? sc.dimensions?.size) || 100, per = (Number(sc.grid?.distance) || 5) / size;
    const centre = (d) => ({ x: (Number(d.x) || 0) + ((Number(d.width) || 1) * size) / 2, y: (Number(d.y) || 0) + ((Number(d.height) || 1) * size) / 2 });
    // How far a token's senses reach, in the scene's units; null for no limit. "heard" counts only the senses that are not sight.
    const bySight = (id) => { const dm = CONFIG.Canvas?.detectionModes?.[id]; return id === "basicSight" || id === "lightPerception" || (!!dm && dm.type === (dm.constructor?.DETECTION_TYPES?.SIGHT ?? 0)); };
    const reach = (d) => {
      const ranges = [];
      // Foundry 14 keeps a token's senses as a record keyed by id (13: a list); detectionModesOf reads both.
      for (const [id, m] of B.detectionModesOf(d)) {
        if (m?.enabled === false || (how === "heard" && bySight(id ?? m?.id))) continue;
        if (unlimited(m?.range)) return null;
        ranges.push(Number(m.range));
      }
      if (how !== "heard" && d.sight?.enabled !== false) { if (unlimited(d.sight?.range) || Number(d.sight?.range) === 0) return null; ranges.push(Number(d.sight.range)); }
      return ranges.length ? Math.max(...ranges) : 0;
    };
    const near = (eye, doc) => {
      const r = reach(eye); if (r === null) return true;
      const a = centre(eye), b = centre(doc);
      const slack = ((Math.max(Number(eye.width) || 1, Number(eye.height) || 1) + Math.max(Number(doc.width) || 1, Number(doc.height) || 1)) / 2) * size;
      return Math.hypot(a.x - b.x, a.y - b.y) <= r / per + slack;
    };
    // Walls: only when the GM's own map is that scene. Any of five points on the target in clear line from any eye will do.
    const walls = how === "seen" && globalThis.canvas?.scene?.id === sc.id ? CONFIG.Canvas?.polygonBackends?.sight : null;
    const inView = (eye, doc) => {
      if (!walls?.testCollision) return true;
      try {
        const a = centre(eye), b = centre(doc), q = (Math.min(Number(doc.width) || 1, Number(doc.height) || 1) * size) / 4;
        return [[0, 0], [-q, -q], [q, -q], [-q, q], [q, q]].some(([dx, dy]) => !walls.testCollision(a, { x: b.x + dx, y: b.y + dy }, { type: "sight", mode: "any" }));
      } catch (err) { B.warn("sight", err); return true; }
    };
    const kept = list.filter(({ token }) => { const doc = sc.tokens?.get?.(token); return !!doc && mine.some((eye) => eye !== doc && near(eye, doc) && inView(eye, doc)); });
    return kept.length ? { ...data, list: kept } : null;
  };

  /** The writing GM: a player saw tokens. In a running fight each is met there; outside one, glimpsed when the table says so. One write for the lot. */
  const sightedIn = new Map();
  B.sightedIn = sightedIn;
  const listOf = (data) => (Array.isArray(data?.list) ? data.list : data?.token ? [{ token: data.token, combat: data.combat ?? null }] : []);
  B.onSeen = (data = {}) => {
    if (!B.isWriter() || B.setting("metBySight") === false) return;
    const sc = game.scenes?.get?.(data.scene); if (!sc) return;
    const teaches = B.setting("meetTeaches") !== false;
    const viewer = game.users?.get?.(data.userId) ?? null, seenBy = B.playerName(viewer) || undefined;
    const book = B.getBook(), ops = [], glimpsed = new Set();
    for (const { token, combat } of listOf(data)) {
      const doc = sc.tokens?.get?.(token);
      if (!doc || doc.hidden || B.keptOut(doc)) continue;
      const actor = doc.actor; if (!B.isCreature(actor, creatureOpts(doc))) continue;
      const key = B.kindKeyOf(actor); if (!key) continue;
      if (combat) {
        const fight = game.combats?.get?.(combat); if (!fight?.started) continue;
        const c = fight.combatants?.find?.((x) => x.tokenId === doc.id && (!x.sceneId || x.sceneId === sc.id)); if (!c || B.unseen(c)) continue;
        let sighted = sightedIn.get(fight.id); if (!sighted) sightedIn.set(fight.id, sighted = new Set());
        if (sighted.has(doc.id)) continue;
        sighted.add(doc.id);
        const count = B.kindsInCombat(fight, { sighted }).find((r) => r.key === key)?.count ?? 1;
        ops.push({ kind: "meet", key, sheet: B.sheetOf(actor), combat: fight.id, scene: sc.name ?? "", count, teaches, seenBy, ...B.metWhere(sc.id, actor), ...B.mapAt(doc, { user: viewer }) });
        continue;
      }
      if (B.setting("metOnSight") !== true || glimpsed.has(key) || book.kinds?.[B.resolveKey(book, key)]?.first) continue;
      glimpsed.add(key);
      ops.push({ kind: "meet", key, sheet: B.sheetOf(actor), scene: sc.name ?? "", count: 1, glimpse: true, teaches, seenBy, ...B.metWhere(sc.id, actor), ...B.mapAt(doc, { user: viewer }) });
    }
    if (ops.length === 1) B.op(ops[0]); else if (ops.length) B.op({ kind: "batch", ops });
  };
  /** The writing GM: a player heard something it cannot see. A page with no name or face, until someone sees it. */
  B.onHeard = (data = {}) => {
    if (!B.isWriter() || B.setting("metBySight") === false || B.setting("heard") === false) return;
    const sc = game.scenes?.get?.(data.scene); if (!sc) return;
    const byName = B.playerName(game.users?.get?.(data.userId)), book = B.getBook(), ops = [], keys = new Set();
    for (const { token, combat } of listOf(data)) {
      const doc = sc.tokens?.get?.(token);
      if (!doc || doc.hidden || B.keptOut(doc)) continue;
      const actor = doc.actor; if (!B.isCreature(actor, creatureOpts(doc))) continue;
      if (combat) { const c = game.combats?.get?.(combat)?.combatants?.find?.((x) => x.tokenId === doc.id); if (!c || B.unseen(c)) continue; }
      else if (B.setting("metOnSight") !== true) continue;
      const key = B.kindKeyOf(actor); if (!key || keys.has(key)) continue;
      const k = book.kinds?.[B.resolveKey(book, key)]; if (k?.first || k?.heard) continue;
      keys.add(key);
      ops.push({ kind: "heard", key, sheet: B.sheetOf(actor), scene: sc.name ?? "", byName });
    }
    if (ops.length === 1) B.op(ops[0]); else if (ops.length) B.op({ kind: "batch", ops });
  };

  /**
   * dnd5e, on the client that transforms: a character takes a creature's shape (wild shape, Polymorph, a True
   * Polymorph). Whoever wears a creature knows it, so its page goes in the book in full, signed by the character.
   */
  B.onShape = (host, source, { every = 500, tries = 12 } = {}) => {
    const who = B.inShape(host) ? (game.actors?.get?.(host.flags?.dnd5e?.originalActor) ?? host) : host;
    if (!who || who.type !== "character" || !source || source.type === "character") return Promise.resolve(false);
    if (!B.kindKeyOf(source)) return Promise.resolve(false);
    // A sheet from a compendium: the world's own sheet of that name, when there is one, keeps one page per creature.
    const world = source.pack ? game.actors?.find?.((a) => a.type !== "character" && a.name === source.name) : null;
    const from = world ?? source;
    // dnd5e names the shape before it makes it, and the making can fail (a player may not be allowed to make actors):
    // the page waits until the shape is really worn, as a new actor or as the token's own.
    const forms = () => new Set((game.actors?.contents ?? []).filter((a) => B.inShape(a) && a.flags?.dnd5e?.originalActor === who.id).map((a) => a.id));
    const before = forms(), tokenName = host.isToken ? host.token?.name : null;
    const worn = () => [...forms()].some((id) => !before.has(id)) || (host.isToken && B.inShape(host) && host.token?.name !== tokenName);
    return new Promise((resolve) => {
      let n = 0;
      const look = () => {
        if (worn()) { B.op({ kind: "shape", key: B.kindKeyOf(from), sheet: B.sheetOf(from), by: who.id, byName: who.name }); resolve(true); return; }
        if (++n >= tries) { resolve(false); return; }
        setTimeout(look, every);
      };
      setTimeout(look, every);
    });
  };

  /** How long the writing GM waits on a drop for a player's blow to arrive over the socket; set on ready. */
  B.hitWait = 0;
  /**
   * midi-qol, just before damage lands on a target: the killing blow, with what and how hard. The workflow runs on the
   * client that rolled, so a player's blow goes to the GM, who is the one writing. RollComplete comes after the damage, too
   * late to name the blow that dropped a creature.
   */
  B.onDamageApplied = (token, { item, workflow, damageItem } = {}) => {
    const uuid = token?.document?.uuid ?? token?.uuid; if (!uuid || !workflow?.actor) return;
    const attacker = B.ownerOf?.(workflow.actor) ?? workflow.actor;
    // What the blow showed of the creature: every damage type in it, and how the creature took each.
    if (B.setting("struck") !== false) {
      // Only what the book does not know yet travels: a blow that shows nothing new writes nothing and sends nothing.
      const struck = B.struckNew(token?.actor ?? token?.document?.actor, B.struckOf(token, damageItem, item));
      if (struck.length) {
        const data = { uuid, struck, byName: attacker?.name ?? "" };
        if (B.isWriter()) B.onStruck(data);
        else { try { game.socket.emit(B.SOCKET, { type: "struck", ...data }); } catch (err) { B.warn("socket", err); } }
      }
    }
    if (!(Number(damageItem?.hpDamage) > 0)) return;
    // hpDamage stops at the hp that was left; the blow is the whole of it.
    const via = attacker !== workflow.actor ? workflow.actor.name : null;
    const fight = B.fightOf(token?.actor ?? token?.document?.actor).combat ?? game.combat;
    const blow = { actorId: attacker.id, name: attacker.name, at: Date.now(),
      how: { item: item?.name ?? "", type: item?.type ?? "", dmg: Number(damageItem.totalDamage) || Number(damageItem.hpDamage) || 0, crit: !!workflow.isCritical, round: fight?.round ?? 0, ...(via ? { via } : {}) } };
    lastHit.set(uuid, blow);
    if (B.isWriter()) B.logBlow(uuid, blow);
    // Any client but the writer's sends the blow on: a player's, or a second GM's.
    if (!B.isWriter()) { try { game.socket.emit(B.SOCKET, { type: "hit", uuid, blow }); } catch (err) { B.warn("socket", err); } }
  };
  /** Of a blow's damage types, the ones that tell the book something new about a creature it has (and the party may see). */
  B.struckNew = (actor, hits = []) => {
    if (!hits.length || !actor) return [];
    const key = B.kindKeyOf(actor); if (!key) return [];
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)];
    if (!k || k.unmet) return [];
    return hits.filter((h) => k.struck?.[String(h.type)]?.how !== B.struckHow(h.mult));
  };
  /**
   * The damage types in a blow and how the target takes each: midi's own reckoning of resistance, immunity and
   * vulnerability (magic and silvered weapons included), else the sheet's traits. A save for half is not a resistance.
   */
  B.struckOf = (token, damageItem, item) => {
    const actor = token?.actor ?? token?.document?.actor; if (!actor) return [];
    const known = globalThis.CONFIG?.DND5E?.damageTypes ?? {};
    // midi 14.7 names the applied damage calculatedDamages (damageDetail is an alias it drops in 14.9); midi 13 has only damageDetail.
    const types = new Set((damageItem?.calculatedDamages ?? damageItem?.damageDetail ?? []).map((d) => d?.type).filter((ty) => ty && ty in known));
    const has = (trait, ty) => { const v = actor.system?.traits?.[trait]?.value; return v?.has ? v.has(ty) : Array.isArray(v) ? v.includes(ty) : false; };
    const mult = (ty) => {
      try { const m = globalThis.MidiQOL?.getTraitMult?.(actor, ty, item); if (Number.isFinite(Number(m))) return Number(m); } catch { /* the sheet's traits will do */ }
      return has("di", ty) ? 0 : has("dr", ty) ? 0.5 : has("dv", ty) ? 2 : 1;
    };
    return [...types].map((type) => ({ type, mult: mult(type) }));
  };
  // ── 0.57.2: the blow behind a player's report (0.57.3: the card itself must name the creature) ──────────────
  /** How long a player's attack card counts. */
  B.BLOW_AGE_MS = 30 * 1000;
  /** Card and token pairs a struck report has already used. */
  const blowsUsed = new Set();
  B.blowsUsed = blowsUsed;
  /** The damage types a chat card's damage rolls deal. Pure on documents. */
  B.damageTypesOf = (message) => {
    const known = globalThis.CONFIG?.DND5E?.damageTypes ?? {}, out = new Set();
    const add = (ty) => { if (typeof ty === "string" && ty in known) out.add(ty); };
    for (const roll of message?.rolls ?? []) {
      const o = roll?.options ?? {};
      const isDamage = (globalThis.CONFIG?.Dice?.DamageRoll && roll instanceof CONFIG.Dice.DamageRoll) || roll?.constructor?.name === "DamageRoll" || "type" in o || Array.isArray(o.types);
      if (!isDamage) continue;
      add(o.type); for (const ty of o.types ?? []) add(ty);
      for (const term of roll.terms ?? []) add(String(term?.options?.flavor ?? term?.flavor ?? "").toLowerCase().trim());
    }
    return out;
  };
  /**
   * The creatures a card itself names as struck, as uuids. An attack card that midi has judged names only the tokens it hit
   * (flags.midi-qol.hitTargetUuids); any other card names its targets as midi or dnd5e wrote them (dnd5e writes the actor's
   * uuid, midi the token's). Pure on documents. The player's targets now count for nothing: they can change them at will.
   */
  B.cardTargets = (message) => {
    const midi = message?.flags?.["midi-qol"] ?? {}, out = new Set();
    const add = (u) => { if (typeof u === "string" && u) out.add(u); };
    if (Array.isArray(midi.hitTargetUuids) && "isHit" in midi) { midi.hitTargetUuids.forEach(add); return out; }
    for (const t of Array.isArray(midi.targets) ? midi.targets : []) add(t?.uuid);
    for (const u of Array.isArray(midi.targetUuids) ? midi.targetUuids : []) add(u);
    const d = message?.flags?.dnd5e?.targets;
    for (const t of Array.isArray(d) ? d : []) add(t?.uuid);
    return out;
  };
  /** The uuids a card may name a token by: its own, and its actor's. */
  B.namesOf = (uuid) => {
    let doc = null; try { doc = fromUuidSync(uuid); } catch { doc = null; }
    const actor = doc?.actor ?? doc?.document?.actor;
    return [uuid, actor?.uuid].filter(Boolean);
  };
  /** The sender's own cards of the last half minute that name this token, newest first: by them, spoken by a creature they own. */
  B.cardsBy = (user, uuid) => {
    const list = game.messages?.contents ?? [], out = [], names = B.namesOf(uuid);
    for (let i = list.length - 1, n = 0; i >= 0 && n < 60; i--, n++) {
      const m = list[i], author = m?.author?.id ?? m?.user?.id ?? m?.author ?? m?.user;
      if (!m?.id || author !== user?.id || Date.now() - (Number(m.timestamp) || 0) > B.BLOW_AGE_MS) continue;
      const speaker = game.actors?.get?.(m.speaker?.actor);
      if (!speaker?.testUserPermission?.(user, "OWNER")) continue;
      const named = B.cardTargets(m);
      if (!names.some((u) => named.has(u))) continue;
      out.push(m);
    }
    return out;
  };
  /**
   * A player's report of a blow is believed only with a blow behind it the GM can see: that player's own card from the last
   * half minute, with a damage roll, that names this very creature as hit (or as a target, for a card with no attack). midi
   * may write the damage onto its card, and apply it, a moment after the player's screen sends: look a few times. `once`
   * keeps each card and token pair to one report. Returns { card, types } or null.
   */
  B.blowWait = 200;
  B.blowBehind = async (user, uuid, { once = null, tries = 15 } = {}) => {
    for (let i = 0; i < tries; i++) {
      for (const card of B.cardsBy(user, uuid)) {
        const types = B.damageTypesOf(card);
        if (!types.size) continue;
        const used = once ? `${card.id}|${uuid}|${once}` : null;
        if (used && blowsUsed.has(used)) continue;
        if (used) blowsUsed.add(used);
        return { card, types };
      }
      if (i < tries - 1) await new Promise((r) => setTimeout(r, B.blowWait));
    }
    return null;
  };

  /**
   * 0.57.4: the damage the GM's own screen saw land. A player can post a chat card with any flags and dice, so a card alone
   * is not enough: Foundry lets only a GM change a creature the player does not own, so the damage itself was applied by a
   * GM's screen. dnd5e.applyDamage fires on the screen that applied it (midi-qol hands that to a GM), with the damage types
   * just read by dnd5e.preCalculateDamage, and a hit that changes hit points reaches every screen as a GM's update. A report
   * is believed only with such damage on that very creature after its card (B.blowSeen). Kept short and in memory.
   */
  B.WITNESS_KEEP_MS = 60 * 1000;
  B.witnessWait = 250;
  B.WITNESS_WAIT_MS = 20 * 1000;
  const witnessed = new Map(), calcTypes = new Map();
  B.witnessed = witnessed;
  /** Note damage this screen saw land on an actor. `types` null: the hit points changed, the types are not known here. */
  B.witness = (actor, types = null, { at = Date.now() } = {}) => {
    const uuid = actor?.uuid ?? actor?.token?.uuid; if (!uuid) return;
    const list = (witnessed.get(uuid) ?? []).filter((w) => at - w.at < B.WITNESS_KEEP_MS);
    list.push({ at, types: types ? new Set(types) : null, used: new Set() });
    witnessed.set(uuid, list.slice(-20));
  };
  B.onPreCalculateDamage = (actor, damages) => {
    if (!actor?.uuid || !Array.isArray(damages)) return;
    calcTypes.set(actor.uuid, new Set(damages.map((d) => String(d?.type ?? "")).filter(Boolean)));
  };
  B.onApplyDamage = (actor) => {
    if (!actor?.uuid) return;
    B.witness(actor, calcTypes.get(actor.uuid) ?? null); calcTypes.delete(actor.uuid);
  };
  /** Another GM's screen applied it: its hit point change still reaches here, by a GM's hand. */
  B.onDamageUpdate = (actor, changes, options, userId) => {
    if (!game.user?.isGM || userId === game.user?.id || !game.users?.get?.(userId)?.isGM) return;
    const hp = changes?.system?.attributes?.hp; if (!hp || !("value" in hp || "temp" in hp)) return;
    B.witness(actor, null);
  };
  /**
   * Damage the GM saw land on this token after the card, not yet used for this purpose. midi applies it a moment after its
   * card, and a table that applies damage by hand later still: wait up to WITNESS_WAIT_MS. Returns the witness, or null.
   */
  B.blowSeen = async (uuid, card, purpose) => {
    const names = B.namesOf(uuid), since = (Number(card?.timestamp) || 0) - 2000;
    const tries = Math.max(1, Math.ceil(B.WITNESS_WAIT_MS / Math.max(1, B.witnessWait)));
    for (let i = 0; i < tries; i++) {
      for (const name of names) {
        const w = (witnessed.get(name) ?? []).find((x) => x.at >= since && !x.used.has(purpose));
        if (w) { w.used.add(purpose); return w; }
      }
      if (i < tries - 1) await new Promise((r) => setTimeout(r, B.witnessWait));
    }
    return null;
  };

  /** The writing GM: a blow showed how a creature in the book takes a damage type. */
  B.onStruck = async ({ uuid, struck, byName } = {}, from = null) => {
    if (!B.isWriter() || !uuid || typeof uuid !== "string" || !Array.isArray(struck) || !struck.length) return;
    // 0.57.2: a player's report needs that player's own blow behind it, and tells only the damage types the blow dealt.
    let dealt = null;
    if (from && !from.isGM) {
      const blow = await B.blowBehind(from, uuid, { once: "struck" });
      if (!blow) return;
      dealt = blow.types;
      // 0.57.4: and the damage the GM's screen saw land on it; only the types that damage carried, where it says.
      const seen = await B.blowSeen(uuid, blow.card, "struck");
      if (!seen) return;
      if (seen.types) dealt = new Set([...dealt].filter((ty) => seen.types.has(ty)));
    }
    let doc = null; try { doc = fromUuidSync(uuid); } catch { doc = null; }
    doc = doc?.documentName === "Token" ? doc : (doc?.document ?? doc);
    const actor = doc?.actor; if (!actor || B.tokenUnseen(doc) || B.keptOut(doc) || !B.isCreature(actor, creatureOpts(doc))) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    // A player's report is checked against the creature's own sheet here (0.57.0): only real damage types, and how it takes each
    // as the sheet says, unless the sheet's resistance can be got past (a magic weapon) and the player's blow got past it.
    const player = !!from && !from.isGM;
    const known = globalThis.CONFIG?.DND5E?.damageTypes ?? {};
    const claims = struck.filter((h) => h && typeof h.type === "string" && (!player || (h.type in known && dealt?.has(h.type)))).slice(0, 20)
      .map((h) => ({ type: String(h.type), mult: player ? B.struckCheck(actor, h.type, Number(h.mult)) : Number(h.mult) }));
    const hits = B.struckNew(actor, claims);
    if (!hits.length) return;
    // Signed by the player's own character, never by a name the packet carries.
    const who = player ? (from.character?.name ?? from.name ?? "") : String(byName ?? "");
    B.op({ kind: "struck", key, hits, byName: String(who).slice(0, 100) });
  };
  /** How a creature takes a damage type by its sheet (midi's reckoning where it is on); a claimed 1 stands where a resistance or immunity can be got past. */
  B.struckCheck = (actor, type, claimed) => {
    const trait = (t) => actor?.system?.traits?.[t];
    const has = (t) => { const v = trait(t)?.value; return v?.has ? v.has(type) : Array.isArray(v) ? v.includes(type) : false; };
    let mult = has("di") ? 0 : has("dr") ? 0.5 : has("dv") ? 2 : 1;
    try { const m = globalThis.MidiQOL?.getTraitMult?.(actor, type); if (Number.isFinite(Number(m))) mult = Number(m); } catch { /* the sheet's traits will do */ }
    if (claimed === mult) return mult;
    const passable = (t) => has(t) && (trait(t)?.bypasses?.size ?? trait(t)?.bypasses?.length ?? 0) > 0;
    if (claimed === 1 && (passable("di") || passable("dr"))) return 1;
    return mult;
  };

  /**
   * The GM's side of another client's blow. A player's is believed only for a character they own (a summon's blow is already
   * its master's), signed with that sheet's name, its words cut short; a second GM's as sent.
   */
  B.onHit = async ({ uuid, blow } = {}, from = null) => {
    if (typeof uuid !== "string" || !uuid || !blow || typeof blow !== "object") return;
    const at = Date.now();
    // 0.57.5: a kill told after this packet waits for the checks below, so this blow can still be the one that dropped it.
    let done = () => {};
    const wait = { at, done: new Promise((r) => { done = r; }) };
    pendingHits.set(uuid, [...(pendingHits.get(uuid) ?? []), wait]);
    try { await checkHit(uuid, blow, from, at); } finally {
      const left = (pendingHits.get(uuid) ?? []).filter((p) => p !== wait);
      if (left.length) pendingHits.set(uuid, left); else pendingHits.delete(uuid);
      done();
    }
  };
  const checkHit = async (uuid, blow, from, at) => {
    if (from && !from.isGM) {
      const actor = game.actors?.get?.(blow.actorId);
      if (!actor?.testUserPermission?.(from, "OWNER")) return;
      // 0.57.3: kill credit needs the same blow as a struck report: the player's own damage card that names this token.
      const behind = await B.blowBehind(from, uuid, { tries: 8 });
      if (!behind) return;
      // 0.57.4: and the GM's screen saw damage land on it after that card.
      if (!(await B.blowSeen(uuid, behind.card, "hit"))) return;
      const how = blow.how && typeof blow.how === "object" ? blow.how : null;
      blow = { actorId: actor.id, name: actor.name, ...(how ? { how: { item: String(how.item ?? "").slice(0, 100), type: String(how.type ?? "").slice(0, 40),
        dmg: Math.max(0, Math.min(9999, Number(how.dmg) || 0)), crit: !!how.crit, round: Math.max(0, Number(how.round) || 0), ...(how.via ? { via: String(how.via).slice(0, 100) } : {}) } } : {}) };
    }
    lastHit.set(uuid, { ...blow, at });
    // Timed by when the packet came, which is before its damage landed here.
    B.logBlow(uuid, { ...blow, at });
  };

  // ── 0.65.0: what it did to us, and what we tried on it (kept with "Learn from blows") ───────────────────────
  /** Counts wait here on the writing GM's screen, so a round of blows is one write of the book. */
  B.FIGHT_FLUSH_MS = 8000;
  const waiting = new Map(); let flushTimer = null;
  B.flushFights = () => {
    clearTimeout(flushTimer); flushTimer = null;
    if (!waiting.size) return Promise.resolve(false);
    const pages = [...waiting.values()]; waiting.clear();
    return B.op({ kind: "fight", pages });
  };
  const keepFight = (key, side, row) => {
    const page = waiting.get(key) ?? { key, did: [], tried: [] }; waiting.set(key, page);
    const same = page[side].find((r) => r.name === row.name && r.by === row.by && r.how === row.how);
    if (same) same.n += 1; else page[side].push({ ...row, n: 1 });
    flushTimer ??= setTimeout(() => B.flushFights(), B.FIGHT_FLUSH_MS);
  };
  const uuidsOf = (set) => [...(set ?? [])].map((x) => x?.document?.uuid ?? x?.uuid).filter(Boolean).slice(0, 40);
  /** The hero behind an actor, in their own shape or another's; a pet or a summon is nobody's skin but its own. */
  const heroOf = (actor) => (actor?.type === "character" ? actor : B.inShape(actor) ? B.ownerOf(actor) : null);
  /** The page of a creature the party can see and has met, by its token; null for anything else. */
  const pageOfToken = (uuid) => {
    let doc = null; try { doc = fromUuidSync(uuid); } catch { doc = null; }
    doc = doc?.document ?? doc; const actor = doc?.actor;
    if (!actor || B.tokenUnseen(doc) || B.keptOut(doc) || !B.isCreature(actor, creatureOpts(doc))) return null;
    const key = B.kindKeyOf(actor), book = B.getBook(), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
    return k?.first && !k.unmet ? { key: k.key, actor } : null;
  };
  /** The conditions an item puts on whoever fails its save. Pure on documents. */
  const conditionsOf = (item) => {
    const known = globalThis.CONFIG?.DND5E?.conditionTypes ?? {}, out = new Set();
    for (const e of item?.effects?.contents ?? item?.effects ?? []) if (!e?.transfer) for (const s of e?.statuses ?? []) if (s in known) out.add(s);
    return [...out];
  };
  /** A finished workflow, on the screen that rolled it. A miss, and a save the party made, say nothing about the creature. */
  B.noteFight = (workflow) => {
    if (B.setting("struck") === false || !workflow?.actor || !workflow.item) return;
    const activity = workflow.activity, attack = activity?.hasAttack ?? !!workflow.attackRoll, save = !!(activity?.hasSave || workflow.hasSave);
    const owner = B.ownerOf(workflow.actor), hero = owner?.type === "character" ? owner : null;
    if (hero) {
      if (!save) return;
      const data = { type: "tried", card: workflow.itemCardUuid ?? null, held: uuidsOf(workflow.failedSaves), shook: uuidsOf(workflow.saves) };
      if (!data.held.length && !data.shook.length) return;
      if (B.isWriter()) B.putTried(data, workflow.item, hero.name);
      else try { game.socket.emit(B.SOCKET, data); } catch (err) { B.warn("socket", err); }
      return;
    }
    if (!game.user?.isGM || workflow.actor.hasPlayerOwner || (!attack && !save)) return;
    const who = [...((attack ? workflow.hitTargets : workflow.failedSaves) ?? [])].map((x) => heroOf(x?.actor ?? x?.document?.actor)?.name).filter(Boolean);
    const uuid = workflow.token?.document?.uuid ?? workflow.token?.uuid ?? workflow.tokenUuid; if (!who.length || !uuid) return;
    const item = workflow.item, name = B.deedName(item.system?.identified === false ? item.system?.unidentified?.name || item.name : item.name);
    const data = { type: "did", uuid, name, who, pic: B.deedPicture(name, { type: item.type, attack, ranged: /^r/.test(String(activity?.actionType ?? "")) }) };
    if (B.isWriter()) B.onFightNote(data); else try { game.socket.emit(B.SOCKET, data); } catch (err) { B.warn("socket", err); }
  };
  B.putTried = ({ held = [], shook = [] }, item, by) => {
    const name = B.deedName(item?.name); if (!name) return;
    const known = globalThis.CONFIG?.DND5E?.conditionTypes ?? {}, puts = conditionsOf(item);
    for (const [how, list] of [["held", held], ["shook", shook]]) for (const uuid of list) {
      const page = pageOfToken(uuid); if (!page) continue;
      // It failed, and still nothing took: that is how a table finds out a creature cannot be frightened.
      const ci = page.actor.system?.traits?.ci?.value, safe = (c) => (ci?.has ? ci.has(c) : Array.isArray(ci) && ci.includes(c));
      if (how === "held" && puts.length && puts.every(safe)) {
        for (const c of puts) keepFight(page.key, "tried", { name: game.i18n.localize(known[c]?.name ?? known[c]?.label ?? c), how: "never", by: "" });
      } else keepFight(page.key, "tried", { name, how, by });
    }
  };
  const cardsTold = new Set();
  /**
   * The writing GM, on another screen's word. A creature's blow only from another GM. A player's spell only with their own
   * fresh midi card behind it, spoken by a character they own, that names the same creatures as saved or not; the spell's
   * name and the hero's are read here, never from the packet. midi may write its card a moment later: look a few times.
   */
  B.onFightNote = async (data, from = null) => {
    if (!B.isWriter() || B.setting("struck") === false) return;
    if (data.type === "did") {
      if (from && !from.isGM) return;
      const page = pageOfToken(data.uuid); if (!page || !Array.isArray(data.who)) return;
      for (const by of data.who.slice(0, 40)) keepFight(page.key, "did", { name: B.deedName(data.name), pic: String(data.pic ?? "blade"), by: String(by).slice(0, 100) });
      return;
    }
    const held = (Array.isArray(data.held) ? data.held : []).slice(0, 40), shook = (Array.isArray(data.shook) ? data.shook : []).slice(0, 40);
    if (!from || typeof data.card !== "string" || cardsTold.has(data.card)) return;
    cardsTold.add(data.card);
    for (let i = 0; i < 15; i++) {
      let card = null; try { card = fromUuidSync(data.card); } catch { card = null; }
      const actor = card ? game.actors?.get?.(card.speaker?.actor) : null, midi = card?.flags?.["midi-qol"] ?? {};
      if (card && ((card.author?.id ?? card.author) !== from.id || !actor?.testUserPermission?.(from, "OWNER") || Date.now() - (Number(card.timestamp) || 0) > 5 * 60 * 1000)) return;
      if (card && held.every((u) => midi.failedSaveUuids?.includes(u)) && shook.every((u) => midi.saveUuids?.includes(u))) {
        const item = card.getAssociatedItem?.(), hero = B.ownerOf(actor);
        if (item && hero) B.putTried({ held, shook }, item, hero.name);
        return;
      }
      await new Promise((r) => setTimeout(r, B.blowWait));
    }
    cardsTold.delete(data.card);
  };

  /** midi-qol: remember the attacker for every token the workflow hit (or targeted, when nothing says hit). */
  B.onWorkflow = (workflow) => {
    try { B.noteFight(workflow); } catch (err) { B.warn("fight note", err); }
    // A summon's or companion's blow is its master's.
    const attacker = B.ownerOf?.(workflow?.actor) ?? workflow?.actor; if (!attacker) return;
    const hit = workflow.hitTargets?.size ? workflow.hitTargets : workflow.targets;
    for (const tk of hit ?? []) {
      const uuid = tk?.document?.uuid ?? tk?.uuid; if (!uuid) continue;
      // The blow itself, seen as it landed, says more than this.
      const seen = lastHit.get(uuid);
      if (seen?.how && seen.actorId === attacker.id && Date.now() - seen.at < 10 * 1000) continue;
      lastHit.set(uuid, { actorId: attacker.id, name: attacker.name, at: Date.now(), workflow: true });
    }
  };

  /** Who gets the blow on a token: its last hitter, else whoever's turn it is. */
  B.striker = (tokenDoc, combat = game.combat) => {
    const hit = tokenDoc?.uuid ? lastHit.get(tokenDoc.uuid) : null;
    const round = combat?.round ?? 0;
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) return { id: hit.actorId, name: hit.name, how: hit.how ?? (round ? { round } : null) };
    const turn = B.ownerOf?.(combat?.combatant?.actor) ?? combat?.combatant?.actor;
    return { id: turn?.id ?? null, name: turn?.name ?? "", how: round ? { round } : null };
  };

  /**
   * 0.57.5: who gets a kill: the blow whose damage was this drop to 0 (B.killingBlow). With none told for it (damage put on
   * by hand), a midi workflow that finished just after the drop, else whoever's turn it is. Never an older blow.
   */
  B.killer = (tokenDoc, combat = game.combat, dropAt = Date.now()) => {
    const round = combat?.round ?? 0;
    const blow = tokenDoc?.uuid ? B.killingBlow(tokenDoc.uuid, dropAt) : null;
    if (blow) return { id: blow.actorId, name: blow.name, how: blow.how ?? (round ? { round } : null) };
    const hit = tokenDoc?.uuid ? lastHit.get(tokenDoc.uuid) : null;
    if (hit?.workflow && hit.at >= dropAt) return { id: hit.actorId, name: hit.name, how: hit.how ?? (round ? { round } : null) };
    const turn = B.ownerOf?.(combat?.combatant?.actor) ?? combat?.combatant?.actor;
    return { id: turn?.id ?? null, name: turn?.name ?? "", how: round ? { round } : null };
  };

  B.onPreUpdateActor = (actor, changes, options) => {
    const to = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (to === undefined) return;
    foundry.utils.setProperty(options, `${B.ID}.hpWas`, Number(actor?.system?.attributes?.hp?.value));
  };

  /** The writing GM: a creature in the book was hurt where the party could see it; its page keeps the worst they saw. */
  B.noteWound = (actor, hp) => {
    if (B.setting("wounds") === false || B.inShape(actor)) return;
    const stage = B.woundOf(hp, actor?.system?.attributes?.hp?.max); if (!stage) return;
    const { combat, tokenDoc } = B.fightOf(actor);
    if (!tokenDoc || B.tokenUnseen(tokenDoc) || B.keptOut(tokenDoc) || !B.isCreature(actor, creatureOpts(tokenDoc))) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)];
    if (!k?.first || !B.partySees(k) || B.WOUNDS.indexOf(stage) <= B.WOUNDS.indexOf(k.wound?.stage)) return;
    B.op({ kind: "wound", key, stage, scene: sceneName(tokenDoc), round: combat?.round ?? 0 });
  };

  /**
   * What a deed carries for the party's eyes: "hidden" when its token or its place in the tracker is hidden, and always the
   * ask to check, in the write queue, that the party has met the creature at all. A deed nobody saw is the GM's alone.
   */
  B.unseenWhy = (tokenDoc) => (B.tokenUnseen(tokenDoc) ? { unseen: "hidden", unlessMet: true } : { unlessMet: true });
  /** One drop to 0 has one name, however often the hooks fire: the token, the fight, the round and the hp it fell from. */
  B.dropRef = (actor, combat, was) => `${actor?.uuid ?? actor?.id ?? "?"}|${combat?.id ?? "-"}|${Number(combat?.round) || 0}|${Number(was) || 0}`;

  B.onUpdateActor = (actor, changes, options) => {
    const to = foundry.utils.getProperty(changes, "system.attributes.hp.value");
    if (to === undefined || !B.isWriter()) return;
    const was = Number(foundry.utils.getProperty(options, `${B.ID}.hpWas`) ?? foundry.utils.getProperty(options, "dnd5e.hp.value"));
    // 0.57.5: every drop in hp the GM sees is a landing, so blows and landings pair up (B.killingBlow).
    const landAt = Date.now();
    if (Number(to) < was) B.noteLanding(actor?.isToken ? actor.token?.uuid : B.fightOf(actor).tokenDoc?.uuid, landAt);
    if (Number(to) > 0) { B.noteWound(actor, to); if (was <= 0) B.onRevived(actor); return; }
    if (!(Number(to) <= 0) || !(was > 0)) return;
    const { combat, tokenDoc } = B.fightOf(actor);
    const ref = B.dropRef(actor, combat, was), combatId = combat?.id ?? null;
    // A blow with nothing told for this landing yet: wait a moment for one.
    const settle = (fn) => { if (B.hitWait > 0 && !B.killingBlow(tokenDoc?.uuid, landAt)) setTimeout(fn, B.hitWait); else fn(); };
    // Dropping to 0 in another shape is falling back into one's own, not a kill or a fall.
    if (B.keptOut(tokenDoc) || B.inShape(actor)) return;
    if (B.isCreature(actor, creatureOpts(tokenDoc))) {
      const key = B.kindKeyOf(actor); if (!key) return;
      B.afterHits(tokenDoc?.uuid, landAt, () => settle(() => {
        const s = B.killer(tokenDoc, combat, landAt);
        const by = s.id && game.actors?.get?.(s.id)?.type === "character" ? s : { id: null, name: s.name };
        B.op({ kind: "kill", key, sheet: B.sheetOf(actor), by: by.id, byName: by.name, ref, scene: sceneName(tokenDoc), how: s.how,
          combat: combatId, teaches: B.setting("killTeaches") !== false, practice: B.setting("practice") === true,
          big: B.isBig(actor) || undefined, ...B.unseenWhy(tokenDoc), ...B.mapAt(tokenDoc, { actorId: by.id }) });
      }));
      return;
    }
    if (actor.type !== "character") return;
    // One of ours fell: to its last hitter when that is a creature in the book's sense, else to whoever's turn it is.
    settle(() => {
      const s = B.striker(tokenDoc, combat);
      const inFight = (id) => combat?.combatants?.find?.((c) => c.actor?.id === id);
      const foe = s.id ? (game.actors?.get?.(s.id) ?? inFight(s.id)?.actor) : null;
      const foeActor = foe ?? combat?.combatant?.actor ?? null;
      const foeToken = foeActor?.isToken ? foeActor.token : (inFight(foeActor?.id)?.token ?? null);
      if (B.keptOut(foeToken) || !B.isCreature(foeActor, creatureOpts(foeActor?.isToken ? foeActor.token : null))) return;
      const key = B.kindKeyOf(foeActor); if (!key) return;
      B.op({ kind: "fall", key, sheet: B.sheetOf(foeActor), who: actor.id, whoName: actor.name, ref, scene: sceneName(tokenDoc), how: s.how,
        combat: combatId, ...B.unseenWhy(foeToken), ...B.metWhere(tokenDoc?.parent?.id, foeActor) });
    });
  };

  /**
   * A creature the book counts as slain is back on its feet in the same fight (the GM fixing a mistaken 0, or a healer):
   * the GM is asked whether to take the kill back, its chat card with it. Outside a fight, only a kill of the last minutes.
   */
  B.askTakeBack = async ({ name, card }) => {
    try {
      return await B.dialog("confirm", { word: B.t("BESTIARY.Word.TakeBack"),
        content: `<p>${foundry.utils.escapeHTML(B.t(card ? "BESTIARY.TakeBack.AskCard" : "BESTIARY.TakeBack.Ask", { name }))}</p>`,
        rejectClose: false });
    } catch (err) { B.warn("take back", err); return false; }
  };
  B.onRevived = async (actor) => {
    if (!B.isWriter() || B.inShape(actor) || !B.isCreature(actor, creatureOpts(actor?.isToken ? actor.token : null))) return false;
    const key = B.kindKeyOf(actor); if (!key) return false;
    await B.settled?.();
    const { combat } = B.fightOf(actor);
    const prefix = `${actor.uuid ?? actor.id ?? "?"}|${combat?.id ?? "-"}|`;
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)];
    const row = [...(k?.slain ?? [])].reverse().find((r) => String(r.ref ?? "").startsWith(prefix) && (combat || Date.now() - Date.parse(r.at) < 10 * 60 * 1000));
    if (!row) return false;
    const yes = await B.askTakeBack({ name: B.sheetOf(actor).name || k.name, card: !!B.cardOf?.(row.ref) });
    if (!yes) return false;
    return B.takeBack?.({ key: k.key, list: "slain", ref: row.ref }) ?? false;
  };

  /** The GM ended the encounter: once the last blows are in the book, the page of the fight rises for the table. */
  /** A named or great creature: its own sheet on the map (a linked token), or one with legendary actions or resistance. */
  B.isBig = (actor) => !!actor && (!actor.isToken || Number(actor.system?.resources?.legact?.max) > 0 || Number(actor.system?.resources?.legres?.max) > 0);

  /** Creatures still standing that the party met in a fight: they got away. Counted per kind. */
  B.escapesOf = (combatants, combatId, book) => {
    const counts = new Map();
    for (const c of combatants ?? []) {
      const actor = c?.actor; if (!actor || B.unseen(c) || B.keptOut(c.token) || c.isDefeated) continue;
      if (!B.isCreature(actor, creatureOpts(c.token)) || !(Number(actor.system?.attributes?.hp?.value) > 0)) continue;
      const key = B.kindKeyOf(actor), k = key ? book.kinds?.[B.resolveKey(book, key)] : null;
      if (!k?.meetings?.some((m) => m.combat === combatId)) continue;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  };
  /** A creature taken off the field alive in a running fight (its token gone, it fled): it got away. */
  B.onCombatantRemoved = (combatant) => {
    const combat = combatant?.parent ?? combatant?.combat;
    if (!B.isWriter() || !combat?.started || B.setting("escapes") === false) return;
    for (const [key, count] of B.escapesOf([combatant], combat.id, B.getBook())) B.op({ kind: "escape", key, combat: combat.id,
      scene: combat.scene?.name ?? "", count, ...B.metWhere(combat.scene?.id, null) });
  };

  /** A fight is over: what was kept for it goes (every client), the blows a little later so the last kill still finds its hitter. */
  B.forgetFight = (combat) => {
    if (!combat?.id) return;
    sightedIn.delete(combat.id);
    for (const set of [told, heardTold]) for (const m of [...set]) if (m.startsWith(`${combat.id}|`)) set.delete(m);
    const uuids = (combat.combatants?.contents ?? (Array.isArray(combat.combatants) ? combat.combatants : [])).map((c) => c?.token?.uuid).filter(Boolean);
    if (uuids.length) setTimeout(() => { for (const u of uuids) { lastHit.delete(u); blowLog.delete(u); landings.delete(u); } }, B.hitWait * 2 + 2000);
  };
  B.onCombatEnd = (combat) => {
    B.flushFights();
    B.forgetFight(combat);
    if (B.isWriter() && combat?.id && combat.started && B.setting("escapes") !== false) {
      for (const [key, count] of B.escapesOf(combat.combatants?.contents ?? combat.combatants ?? [], combat.id, B.getBook())) B.op({ kind: "escape",
        key, combat: combat.id, scene: combat.scene?.name ?? "", count, ...B.metWhere(combat.scene?.id, null) });
    }
    if (!B.isWriter() || !combat?.id || B.setting("fightRecap") === false) return;
    const rounds = Number(combat.round) || 0;
    setTimeout(async () => {
      await B.settled?.();
      if (!B.fightRecap(B.getBook(), combat.id)) return;
      B.recap({ combat: combat.id, rounds });
    }, B.hitWait * 2);
  };

  /** Lorekeeper 1.16.0 or later draws our line on its own Size Up card (E4, the owner's pick B). */
  B.lorekeeperRows = () => (Number(game.modules?.get?.("the-lorekeeper")?.api?.sizeUpRows) || 0) >= 1;
  /**
   * The row Lorekeeper's Size Up card carries for us (E4): what the read did to the party's book, and the page to open.
   * Pure: the book as it stands before the read lands.
   * @returns {{module: string, label: string, text: string, open: {key: string}}}
   */
  B.sizeUpRow = (book, key, earned, { t = (k) => k, bandName = (b) => b, persona = false, read = null } = {}) => {
    const k = book?.kinds?.[B.resolveKey(book, key)];
    // A rolled persona's card goes by the person's own name (Lorekeeper 1.19.2), so the row says whose page it is, as the
    // party knows it; a page they cannot see yet keeps the plain words (0.43.0).
    const name = persona ? B.publicName(k, { t }) : null;
    const word = !k?.bands?.[earned] ? "Opened" : "Known";
    const text = name ? t(`BESTIARY.SizeUp.${word}Of`, { band: bandName(earned), name }) : t(`BESTIARY.SizeUp.${word}`, { band: bandName(earned) });
    // The read's stamp rides in the row's open (0.55.0), so the GM's Take back on the card finds what this read wrote.
    return { module: B.ID, label: t("BESTIARY.Title"), text, open: { key: k?.key ?? key, ...(read ? { read } : {}) } };
  };

  /**
   * Lorekeeper's Size Up taught a band of a creature: the book learns it too. Since Lorekeeper 1.19.2 a rolled persona's
   * read (a person out of a fight, `persona: true`) is heard as well: it is the same creature kind under a person's name,
   * so it teaches the kind's page like any other read (0.43.0).
   */
  B.onSizeUp = ({ actor, token = null, character, band, rows, persona = false } = {}) => {
    if (!band || !B.FROM_LOREKEEPER[band]) return;
    const tokenDoc = actor?.isToken ? actor.token : (token ?? null);
    if (!B.isCreature(actor, creatureOpts(tokenDoc))) return;
    const key = B.kindKeyOf(actor); if (!key) return;
    const book = B.getBook(), k = book.kinds?.[B.resolveKey(book, key)];
    const earned = B.FROM_LOREKEEPER[band];
    // One card, the Bestiary inside it (E4): a row on Lorekeeper's card, on whichever client builds it, and none of ours.
    const inCard = Array.isArray(rows) && B.lorekeeperRows();
    // One stamp for everything this read writes (0.55.0): the GM can take the whole read back, after a reload too.
    const read = B.uid();
    if (inCard) rows.push(B.sizeUpRow(book, key, earned, { t: B.t, bandName: (b) => B.bandWords(key)[b]?.name ?? b, persona: !!persona, read }));
    // A trader's bounty on the token sized up (Angel's Emporium): a second row on the card, stamped WANTED. The card may
    // reach players, so a creature whose bounty is held back (a mystery, a hidden page, a disguise) gets none.
    const wanted = B.wantedOn({ tokenDoc, actor });
    const told = wanted && !(tokenDoc ? B.bountyVeil(tokenDoc) : B.bountyHeldBack(k));
    if (inCard && told) rows.push(B.wantedRow(key, wanted, { t: B.t }));
    if (!B.isWriter()) return;
    // Only a read that opens a band is worth the table's eyes; a read that teaches nothing new stays quiet.
    const opens = !k?.bands?.[earned];
    // Sizing a creature up is looking at it: a page the party never met in person is met now.
    if (!k || !B.metInPerson(k) || k.unmet) B.op({ kind: "meet", key, sheet: B.sheetOf(actor), scene: sceneName(tokenDoc), count: 1,
      glimpse: true, read, teaches: B.setting("meetTeaches") !== false, ...(inCard ? { quiet: true } : {}),
      ...B.metWhere(tokenDoc?.parent?.id, actor), ...B.mapAt(tokenDoc, { actorId: character?.id ?? null }) });
    const done = B.op({ kind: "learn", key, band: earned, by: character?.id ?? null, byName: character?.name ?? "", how: "roll", read, ...(inCard ? { quiet: true } : {}) });
    // The small book rises when a band opens, and also for a creature with a bounty on it, stamped (the owner's pick B).
    if (opens || wanted) Promise.resolve(done).then(() => B.rise({ key, band: earned, byName: character?.name ?? "", ...(wanted ? { wanted } : {}) }));
  };
  /** The bounty's row on Lorekeeper's Size Up card: the price and who pays, and the page to open. Pure. */
  B.wantedRow = (key, wanted, { t = (k) => k } = {}) => ({ module: B.ID, label: t("BESTIARY.Wanted.Word"),
    text: t("BESTIARY.Wanted.Stamp", { gp: wanted.gp, by: wanted.by }), open: { key, wanted: true } });

  /**
   * The page a token stands for, when this viewer may open it: a creature the book has, met by the party and not kept
   * out or hidden, for a player; any page for the GM (D-BE2, 0.40.0).
   */
  B.tokenKey = (tokenDoc, actor = tokenDoc?.actor) => {
    if (!tokenDoc || !actor || !B.isCreature(actor, { tokenDoc, includeFriendly: true })) return null;
    const isGM = !!game.user?.isGM;
    if (!isGM && (B.tokenUnseen(tokenDoc) || B.keptOut(tokenDoc))) return null;
    const key = B.kindKeyOf(actor); if (!key) return null;
    const book = B.getBook(); const k = book.kinds?.[B.resolveKey(book, key)];
    if (!k || (!isGM && (k.hidden || !k.first))) return null;
    return B.resolveKey(book, key);
  };
  /** The pages of the creatures in a fight this viewer may open, each once (E6's In this fight). */
  B.fightKeys = (combat, isGM = !!game.user?.isGM) => {
    const out = [];
    for (const c of combat?.combatants?.contents ?? []) {
      if (!isGM && B.unseen(c)) continue;
      const key = B.tokenKey(c.token, c.actor);
      if (key && !out.includes(key)) out.push(key);
    }
    return out;
  };
  /**
   * For other modules: open the book on a page (E4). A player gets only a page they may read; anything else is refused
   * quietly. Returns whether it opened.
   */
  /**
   * For other modules (0.45.0): the page an actor or token's creature has in this book, when this viewer may open it.
   * Lorekeeper's dossier asks it to offer In the Bestiary. Returns { key, name } or null.
   */
  B.pageForApi = (doc) => {
    const actor = doc?.documentName === "Token" ? doc.actor : doc;
    const raw = actor ? B.kindKeyOf(actor) : null; if (!raw) return null;
    const book = B.getBook(), key = B.resolveKey(book, raw), k = book.kinds?.[key];
    if (!k) return null;
    const isGM = !!game.user?.isGM;
    if (!isGM && !B.kindsFor(book, { isGM: false }).some((x) => x.key === key)) return null;
    return { key, name: isGM ? k.name : B.publicName(k, { t: (s, d) => (d ? game.i18n.format(s, d) : game.i18n.localize(s)) }) };
  };
  /**
   * The people Lorekeeper keeps a dossier on whose creature is this page (0.45.0), GM only: each { key, name }, by name.
   * A dossier's own actor (or the token it was read from) decides its page, so a rolled Veteran's dossier sits under Veteran.
   */
  B.dossiersFor = (pageKey) => {
    const L = globalThis.Lorekeeper;
    if (!game.user?.isGM || !game.modules?.get?.("the-lorekeeper")?.active || typeof L?.getRecord !== "function" || typeof L?.openDossier !== "function") return [];
    const book = B.getBook(), out = [];
    // Most faces keep no uuid (found live, 0.45.1): the key names the actor, an actor names the face it plays, or a
    // persona's key names its token.
    const playedBy = new Map();
    for (const a of game.actors?.contents ?? []) { const f = a?.flags?.["the-lorekeeper"]?.faceOf; if (f && !playedBy.has(f)) playedBy.set(f, a); }
    const tokenOf = (id) => { for (const sc of game.scenes?.contents ?? []) { const tk = sc.tokens?.get?.(id); if (tk) return tk; } return null; };
    for (const [key, s] of Object.entries(L.getRecord()?.subjects ?? {})) {
      let doc = null;
      if (s?.uuid) { try { doc = fromUuidSync(s.uuid); } catch { doc = null; } }
      if (!doc && key.startsWith("Actor.")) doc = game.actors?.get?.(key.slice(6)) ?? null;
      if (!doc) doc = playedBy.get(key) ?? null;
      if (!doc && key.startsWith("Persona.")) doc = tokenOf(key.slice(8));
      const actor = doc?.documentName === "Token" ? doc.actor : doc?.documentName === "Actor" || (doc && !doc.documentName && doc.type) ? doc : null;
      const raw = actor ? B.kindKeyOf(actor) : null;
      if (raw && B.resolveKey(book, raw) === pageKey) out.push({ key, name: s.mask?.realName || s.name || actor.name });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  };
  B.openForApi = ({ key = null } = {}) => {
    const book = B.getBook(), resolved = key ? B.resolveKey(book, key) : null;
    if (!resolved || !book.kinds?.[resolved]) return false;
    if (!game.user?.isGM && !B.kindsFor(book, { isGM: false }).some((k) => k.key === resolved)) return false;
    B.open({ key: resolved });
    return true;
  };
  /**
   * The token under the pointer, when it is a real one on this map. Foundry can keep a token of the scene before as the
   * layer's hover after the map changes (found live, 0.43.0): a destroyed token or one of another scene is let go, and
   * null comes back.
   */
  B.liveHover = () => {
    const layer = canvas?.tokens, t = layer?.hover ?? null;
    if (!t) return null;
    const here = canvas?.scene?.id ?? null, there = t.document?.parent?.id ?? null;
    if (!t.destroyed && t.document && !(here && there && here !== there)) return t;
    try { layer.hover = null; } catch (err) { B.warn("hover", err); }
    return null;
  };
  /**
   * Lorekeeper's Size Up on this token and no other (E7, found live 0.43.0). Its Size Up reads the token under the pointer
   * before the targets, so any other hover is let go and the token becomes the one target; the token also goes in as the
   * target for a Lorekeeper that takes one (1.19.2 reads only its kind).
   */
  B.sizeUpOn = (token, L = globalThis.Lorekeeper) => {
    const layer = canvas?.tokens;
    B.liveHover();
    if (layer?.hover && layer.hover !== token) { try { layer.hover = null; } catch (err) { B.warn("hover", err); } }
    token.setTarget?.(true, { user: game.user, releaseOthers: true });
    return L.sizeUp({ kind: "token", token: token.document });
  };
  /** B: the hovered token's page, else the first target's; with neither, the book opens or shuts as before (D-BE2). */
  B.keyPress = () => {
    let key = null;
    try {
      const hover = B.liveHover()?.document ?? null;
      const target = [...(game.user?.targets ?? [])][0]?.document ?? null;
      key = (hover && B.tokenKey(hover)) || (target && B.tokenKey(target)) || null;
    } catch (err) { B.warn("key", err); }
    if (key) B.openOn(key); else B.toggle();
    return true;
  };

  /**
   * The actor's own Bestiary switches, in its sheet's menu (GM, D-BE3, 0.40.0): keep every token of it out of the book,
   * and keep its page a mystery from the first meeting. Read by the meeting step, so they can be set before anyone meets it.
   */
  B.sheetControls = (app, controls) => {
    if (!game.user?.isGM || !Array.isArray(controls)) return;
    const actor = app?.document ?? app?.actor ?? null;
    if (!actor || actor.pack || !B.isCreature(actor, { includeFriendly: true })) return;
    const flag = (name) => !!actor.flags?.[B.ID]?.[name];
    const flip = async (name, on, word) => {
      if (on) await actor.setFlag(B.ID, name, true); else await actor.unsetFlag(B.ID, name);
      ui.notifications?.info?.(B.t(word, { name: actor.name }));
      // Foundry draws the header menu again only on a render that asks for the window, so the switch's words flip now
      // instead of on the next opening (D-BE3, found live 0.43.0).
      try { if (app?.rendered !== false) await app?.render?.({ window: { controls: true } }); } catch (err) { B.warn("sheet menu", err); }
    };
    controls.push(
      { action: "bkActorKeepOut", icon: flag("keepOut") ? "fa-solid fa-user-secret" : "fa-regular fa-eye",
        label: flag("keepOut") ? "BESTIARY.Sheet.LetIn" : "BESTIARY.Sheet.KeepOut", ownership: "OWNER",
        onClick: () => flip("keepOut", !flag("keepOut"), flag("keepOut") ? "BESTIARY.Sheet.LetInDone" : "BESTIARY.Sheet.KeepOutDone") },
      { action: "bkActorMystery", icon: flag("mystery") ? "fa-solid fa-mask" : "fa-regular fa-circle-question",
        label: flag("mystery") ? "BESTIARY.Sheet.NoMystery" : "BESTIARY.Sheet.Mystery", ownership: "OWNER",
        onClick: () => flip("mystery", !flag("mystery"), flag("mystery") ? "BESTIARY.Sheet.NoMysteryDone" : "BESTIARY.Sheet.MysteryDone") });
  };
})();
