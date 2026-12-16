// Bestiary 0.59.0: plays the two map moments (the owner's picks: first meeting C, kill C) over the real canvas. Loaded by
// the book only on the first map moment, never at load; the look itself (moments.js, generated from tools/fx-src) is loaded
// with it. After Lorekeeper 1.50.0's fx/engine.js and Second Throw 0.19.0's fx/live: a look is written against a small
// stage API (st.sprite, st.size, st.dim, st.shake, layers groundN / groundA under the tokens, fxN / fxA over them); here the
// ground layers go in the primary group just under the tokens and the effect layers in the interface group over them,
// scaled so a review grid square (110 units) is a scene grid square and placed on the creature. Real tokens stand in for
// the look's tokens through Ref, which turns its writes (a colour matrix, a fade) into changes on the token's mesh and puts
// every one back when the moment ends, so nothing the moment does to a token lasts. Rims are drawn from the token art's
// own outline (rim.js), never a tinted copy of the picture.
import { rimTexture } from "./rim.js";

const MOD = "the-bestiary";
/** A grid square on the review stage, in review units, and the creature's spot there. */
export const REVIEW_GRID = 110;
export const HOME = Object.freeze({ x: 520, y: 290 });
/** The largest camera shake, in screen pixels. */
export const MAX_SHAKE = 3;
/** How near (in grid squares) a hero must stand to hold the lantern itself; farther, the lantern hangs between them. */
export const HERO_REACH = 6;
/** How near (in grid squares) another creature of a kill batch must lie to send its ink into the same book. */
export const MORE_REACH = 6;

let bundle = null;
/** The look, loaded once. CONFIG.debug.bestiaryFx.v loads it again (for checks while the look is being worked on). */
export const loadMoments = () => {
  const v = globalThis.CONFIG?.debug?.bestiaryFx?.v;
  if (v) return import(`./moments.js?v=${encodeURIComponent(v)}`);
  return (bundle ??= import("./moments.js"));
};

const pt = (x, y) => ({ x, y, set(a, b = a) { this.x = a; this.y = b; return this; }, copyFrom(p) { this.x = p.x; this.y = p.y; return this; } });
const meshOf = (t) => (t?.mesh && !t.mesh.destroyed ? t.mesh : null);
/** Where a token is drawn now: its mesh follows a gliding token; token.center is the document's. */
export const centreOf = (t) => { const m = meshOf(t); return m?.position && Number.isFinite(m.position.x) ? { x: m.position.x, y: m.position.y } : t?.center ?? { x: 0, y: 0 }; };
const kill = (o) => { if (o && !o.destroyed) o.destroy({ children: true }); };

/** Is the token on this viewer's map: drawn, and for a player not a GM-hidden one. */
export const visible = (t) => !!t && !t.destroyed && t.visible !== false && !!meshOf(t) && !(t.document?.hidden && !game.user?.isGM);

/** The frame for one moment: review units scaled by k (one grid square per 110 units, more for a big creature), HOME on the creature. */
export function frameFor(center, gridSize, width = 0) {
  const k = Math.max((Number(gridSize) || 100) / REVIEW_GRID, (Number(width) || 0) / 2 / 58);
  const origin = { x: center.x - k * HOME.x, y: center.y - k * HOME.y };
  return { k, origin, toCanvas: (p) => ({ x: origin.x + k * p.x, y: origin.y + k * p.y }), toReview: (p) => ({ x: (p.x - origin.x) / k, y: (p.y - origin.y) / k }) };
}
/** A token's radius in review units, from its width on the canvas. */
export const reviewRadius = (width, k) => Math.max(10, (Number(width) || 100) / 2 / (k || 1));
/** The camera shake a look asked for, in screen pixels, held to a few. */
export const capShake = (amp, k = 1) => Math.min(Math.abs(Number(amp) || 0) * (k || 1) * 0.35, MAX_SHAKE);

/* ---------- layers ---------- */
function frontLayer() {
  const parent = canvas.interface ?? canvas.stage;
  let c = parent.children.find((ch) => ch.name === "bestiary-map-fx" && !ch.destroyed);
  if (!c) { c = new PIXI.Container(); c.name = "bestiary-map-fx"; c.eventMode = "none"; c.zIndex = 1050; parent.addChild(c); parent.sortDirty = true; parent.sortChildren?.(); }
  return c;
}
const front = () => { const c = new PIXI.Container(); c.eventMode = "none"; frontLayer().addChild(c); return c; };
// Under the tokens: a container in the primary group sorted just below the tokens at the creature's elevation.
function back(token) {
  const primary = canvas.primary;
  if (!primary) return front();
  const c = new PIXI.Container(); c.eventMode = "none"; c.name = "bestiary-map-fx-floor";
  c.elevation = token?.document?.elevation ?? 0;
  c.sortLayer = (globalThis.foundry?.canvas?.groups?.PrimaryCanvasGroup?.SORT_LAYERS?.TOKENS ?? 700) - 1;
  primary.addChild(c); primary.sortDirty = true;
  return c;
}
/** How many of the book's map containers are on the canvas now (a leak check counts them). */
export function liveCount() {
  const f = (canvas?.interface ?? canvas?.stage)?.children?.find?.((ch) => ch.name === "bestiary-map-fx" && !ch.destroyed);
  return (f?.children?.length ?? 0) + (canvas?.primary?.children ?? []).filter((ch) => ch.name === "bestiary-map-fx-floor" && !ch.destroyed).length;
}

/** A token as a look sees it: where it stands and its radius in review units, and writes that become changes on its mesh. */
class Ref {
  constructor(token, frame) {
    this.token = token; this.k = frame.k;
    const c = frame.toReview(centreOf(token)), r = reviewRadius(token.w, frame.k);
    this.home = { x: c.x, y: c.y, r };
    this.position = pt(c.x, c.y); this.scale = pt(r / 118, r / 118);
    this.rotation = 0; this.alpha = 1; this.visible = true; this.filters = null;
    const m = meshOf(token);
    this.texture = m?.texture ?? PIXI.Texture.EMPTY;
    // A copy of the picture scaled like the look's token (r / 118) times fit covers the real token.
    const tw = Number(this.texture?.width) || 0, mw = Number(m?.width) || Number(token?.w) || 0;
    this.fit = tw && mw ? (mw / (tw * frame.k)) / (r / 118) : 1;
    this.base = null;
  }
  get x() { return this.position.x; } set x(v) { this.position.x = v; }
  get y() { return this.position.y; } set y(v) { this.position.y = v; }
  apply() {
    const m = meshOf(this.token);
    if (!m) return;
    const b = (this.base ??= { alpha: m.alpha, filters: m.filters, faded: false, filtered: false });
    const a = this.visible === false ? 0 : this.alpha;
    if (a !== 1 || b.faded) { b.faded = true; m.alpha = (b.alpha ?? 1) * a; }
    if (this.filters?.length && !b.filtered) { b.filtered = true; m.filters = [...(b.filters ?? []), ...this.filters]; }
  }
  restore() {
    const m = meshOf(this.token), b = this.base;
    this.base = null;
    if (!m || !b) return;
    if (b.faded) m.alpha = b.alpha;
    if (b.filtered) m.filters = b.filters?.length ? b.filters : null;
    for (const f of this.filters ?? []) { try { f.destroy?.(); } catch { /* gone */ } }
    try { this.token?.renderFlags?.set?.({ refreshMesh: true }); } catch { /* older core */ }
  }
}

/** The glow: the additive layer drawn small and blurred at that size, laid over itself (no filter at screen size). */
const GLOW = [{ scale: 0.25, blur: 4, quality: 3, alpha: 0.8 }, { scale: 0.125, blur: 4, quality: 3, alpha: 0.55 }];

/** The stage a look draws on, laid over the canvas around the creature. */
class LiveStage {
  constructor(B, creature, frame) {
    const S = B.Stage.Stage.prototype;
    this.live = true; this.size = S.size; this.frame = frame; this.k = frame.k; this.refs = [];
    this.rims = new Map();
    // An additive copy of a real token's picture is drawn from its outline: a glow round the art, never a tinted copy.
    this.sprite = (t, layer, o = {}) => S.sprite.call(this, o.add && this.isTokenPicture(t) ? this.rimOf(t) : t, layer, o);
    this.zoom = 1; this.dimV = 0; this.shakeAmp = 0; this.shakeS = 0;
    this.back = back(creature); this.front = front();
    for (const c of [this.back, this.front]) { c.position.set(frame.origin.x, frame.origin.y); c.scale.set(frame.k); }
    this.wash = new PIXI.Sprite(B.Stage.T.soft()); this.wash.anchor.set(0.5); this.wash.tint = 0x0a0c14; this.wash.alpha = 0;
    this.groundN = new PIXI.Container(); this.groundA = new PIXI.Container();
    this.back.addChild(this.wash, this.groundN, this.groundA);
    this.fxN = new PIXI.Container(); this.fxA = new PIXI.Container();
    this.front.addChild(this.fxN, this.fxA);
    this.glows = [];
    const R = canvas.app?.renderer;
    if (R && PIXI.RenderTexture?.create) {
      for (const g of GLOW) {
        const w = Math.ceil(960 * g.scale), h = Math.ceil(540 * g.scale);
        const rt = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 }), rt2 = PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 });
        const src = new PIXI.Sprite(rt), blur = new PIXI.BlurFilter(g.blur, g.quality); blur.resolution = 1; src.filters = [blur];
        const out = new PIXI.Sprite(rt2); out.blendMode = PIXI.BLEND_MODES.ADD; out.alpha = g.alpha; out.scale.set(1 / g.scale);
        this.front.addChild(out);
        this.glows.push({ g, rt, rt2, src, out, m: new PIXI.Matrix() });
      }
    }
  }
  ref(token) { const r = new Ref(token, this.frame); this.refs.push(r); return r; }
  isTokenPicture(t) { return !!t && t !== PIXI.Texture.EMPTY && this.refs.some((r) => r.texture === t); }
  rimOf(t) { if (!this.rims.has(t)) this.rims.set(t, rimTexture(t)); return this.rims.get(t); }
  dim(v) { this.dimV = v; }
  ripple() { /* the map ripple is left out on the canvas: too costly for what it adds (as in every earlier port) */ }
  shake(amp, s) { this.shakeAmp = amp; this.shakeS = s; }
  /** After the look drew a frame: the token writes, the dark wash, the glow, the camera nudge. */
  frameDone() {
    for (const r of this.refs) r.apply();
    this.wash.position.set(HOME.x, HOME.y); this.wash.width = this.wash.height = 1700; this.wash.alpha = Math.min(0.55, 0.35 * Math.max(0, this.dimV));
    const R = canvas.app?.renderer, x0 = HOME.x - 480, y0 = HOME.y - 270;
    for (const L of this.glows) {
      if (L.rt.destroyed) continue;
      const q = L.g.scale; L.m.set(q, 0, 0, q, -x0 * q, -y0 * q); L.out.position.set(x0, y0);
      try { R.render(this.fxA, { renderTexture: L.rt, clear: true, transform: L.m }); R.render(L.src, { renderTexture: L.rt2, clear: true }); } catch { /* a lost context: no glow this frame */ }
    }
    try { this.fxA.updateTransform?.(); } catch { /* next frame */ }
    const px = capShake(this.shakeAmp, this.k), st = canvas.stage;
    if (st?.position && this.shakeBase) st.position.set(this.shakeBase.x + (px ? Math.sin(this.shakeS * 93) * px : 0), this.shakeBase.y + (px ? Math.cos(this.shakeS * 71) * px * 0.7 : 0));
  }
  end() {
    for (const r of this.refs) { try { r.restore(); } catch { /* the token went */ } }
    if (this.shakeBase && canvas.stage?.position) canvas.stage.position.set(this.shakeBase.x, this.shakeBase.y);
    for (const L of this.glows) { kill(L.src); try { L.rt.destroy(true); L.rt2.destroy(true); } catch { /* gone */ } }
    this.glows = [];
    for (const t of this.rims.values()) { try { if (t && t !== PIXI.Texture.EMPTY) t.destroy(true); } catch { /* gone */ } }
    this.rims.clear();
    kill(this.back); kill(this.front);
  }
}

const playing = new Set();
/** How many map moments play on this screen now. */
export const count = () => playing.size;
/** Stop everything playing (the canvas is going away). */
export function stopAll() { for (const end of [...playing]) end(); playing.clear(); return true; }

/** A cut-out of the creature's art for its shadow (a picture with a plain ground lifted off), or null to use the art itself. */
async function shadowOf(src) {
  if (!src) return null;
  try {
    const tex = await Promise.race([PIXI.Texture.fromURL(src), new Promise((r) => setTimeout(() => r(null), 1500))]);
    return tex?.baseTexture?.valid ? tex : null;
  } catch { return null; }
}

/**
 * Plays one map moment. kind "first" or "kill"; token the creature's token; hero a hero's token (the lantern's holder, or
 * the killer's, for its rim) or null; more other creatures' tokens of the same batch (a kill drains them into one book);
 * shadow a picture (data URL) of the creature's art with its plain ground lifted, or null. Resolves true once it played and
 * everything is put back; false when there is nothing to play it on.
 */
export async function playMoment({ kind, token, hero = null, more = [], shadow = null } = {}) {
  if (!globalThis.PIXI || !canvas?.ready || !canvas.app?.ticker || !visible(token)) return false;
  const B = await loadMoments();
  const fx = B.Looks?.[kind];
  if (!fx || !visible(token)) return false;
  const grid = Number(canvas.grid?.size) || 100, frame = frameFor(centreOf(token), grid, token.w);
  const shadowTex = kind === "first" ? await shadowOf(shadow) : null;
  let st, at;
  try {
    st = new LiveStage(B, token, frame);
    const C = st.ref(token), story = { C, H: null, more: [], side: 1 };
    const cover = canvas.dimensions?.sceneRect ?? canvas.dimensions?.rect ?? null;
    // The lantern's holder: a hero near enough holds it; one farther off sends it to hang between them; none, below left.
    if (hero && hero !== token && visible(hero)) {
      const c = centreOf(token), h = centreOf(hero), d = Math.hypot(h.x - c.x, h.y - c.y) / grid;
      if (d <= HERO_REACH) story.H = st.ref(hero);
      else { const p = frame.toReview(h), u = Math.hypot(p.x - HOME.x, p.y - HOME.y) || 1; story.from = { x: HOME.x + (p.x - HOME.x) / u * 300, y: HOME.y + (p.y - HOME.y) / u * 300 }; }
    }
    for (const t of more) {
      if (story.more.length >= 5 || !visible(t) || t === token) continue;
      const c = centreOf(token), m = centreOf(t);
      if (Math.hypot(m.x - c.x, m.y - c.y) / grid <= MORE_REACH) story.more.push(st.ref(t));
    }
    // The book opens on the creature's right, unless that is off the scene or the other creatures lie that way.
    if (kind === "kill") {
      const c = centreOf(token), room = cover ? cover.x + cover.width - c.x : Infinity, lean = story.more.reduce((a, r) => a + (r.x - HOME.x), 0);
      story.side = room < grid * 3.2 || lean > 55 ? -1 : 1;
      if (story.side === -1 && cover && c.x - cover.x < grid * 3.2) story.side = 1;
    }
    if (shadowTex) story.shadow = shadowTex;
    if (canvas.stage?.position) st.shakeBase = { x: canvas.stage.position.x, y: canvas.stage.position.y };
    at = fx.play(st, story);
  } catch (err) { st?.end(); shadowTex?.destroy(true); throw err; }
  const dur = fx.dur;
  await new Promise((resolve) => {
    const ticker = canvas.app.ticker;
    let ms = 0, done = false;
    const end = () => { if (done) return; done = true; ticker.remove(tick); playing.delete(end); try { st.end(); } catch (err) { console.warn(MOD, "| map moment", err); } try { shadowTex?.destroy(true); } catch { /* gone */ } resolve(); };
    const tick = () => {
      if (token.destroyed || !canvas.ready) return end();
      // Checks: CONFIG.debug.bestiaryFx = { hold: seconds } holds the moment at that second; { speed } slows it down.
      const dbg = globalThis.CONFIG?.debug?.bestiaryFx, hold = dbg?.hold;
      ms += (Number(ticker.deltaMS) || 16) * (Number(dbg?.speed) || 1);
      const held = hold != null && Number.isFinite(Number(hold)), s = held ? Math.min(Number(hold), dur) : Math.min(ms / 1000, dur);
      // Never on a token this viewer has stopped seeing (it walked into fog): the moment is not drawn while it is out of sight.
      const seen = visible(token); st.front.visible = st.back.visible = seen;
      try { at(s); st.frameDone(); } catch (err) { console.error(MOD, "| map moment", err); return end(); }
      if (!held && s >= dur) end();
    };
    playing.add(end);
    ticker.add(tick);
  });
  return true;
}
