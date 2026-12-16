globalThis.Bestiary ??= {};

// What plays on the table's screens: the pen that writes a name, a page drawn in, the cards that rise for a first meeting, a kill, a recap or a reveal, and the chat card a deed posts. Split from book-world.js in 0.57.1; every name it shares goes through the Bestiary namespace.
(() => {
  const B = globalThis.Bestiary;
  const actorOf = (key) => game.actors?.get?.(String(key).split(".")[1]) ?? null;
  /**
   * Trace a name in thin pen lines, letter by letter, then fill it with ink. The real text keeps its place and goes unseen
   * while each letter is drawn over it at its measured spot, so a name that wraps, a ledger's great first letter and a
   * folio's capitals all land exactly where they sit at rest.
   */
  B.penName = async (pen, { wait = 0, step: pace = null, ink = false, quiet = false } = {}) => {
    const h2 = pen.parentElement; if (!h2) return;
    if (!quiet) B.sound("pen", { delay: wait, dur: Math.min(2, Math.max(0.6, (pace ?? 0.06) * String(pen.textContent ?? "").length)) });
    h2.querySelector(".bk-pen-svg")?.remove();
    pen.classList.add("bk-pen-on");
    const stop = () => { if (svg) svg.remove(); else h2.querySelector(".bk-pen-svg")?.remove(); if (!h2.querySelector(".bk-pen-svg")) pen.classList.remove("bk-pen-on"); };
    let svg = null;
    try {
      const style = getComputedStyle(pen), lead = getComputedStyle(h2, "::first-letter");
      if (getComputedStyle(h2).position === "static") h2.style.position = "relative";
      await document.fonts?.load?.(`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`);
      if (!pen.isConnected) return;
      const node = pen.firstChild; if (node?.nodeType !== 3 || !node.length) return stop();
      const box = h2.getBoundingClientRect(), zoom = (box.width / h2.offsetWidth) || 1, range = document.createRange();
      const place = [...node.data].map((ch, i) => { range.setStart(node, i); range.setEnd(node, i + 1); const r = range.getBoundingClientRect(); return { ch, x: (r.left - box.left) / zoom, top: (r.top - box.top) / zoom }; });
      const probe = document.createElement("i"); probe.style.cssText = "display:inline-block;width:0;height:0"; pen.append(probe);
      const base = (probe.getBoundingClientRect().bottom - box.top) / zoom - place.at(-1).top; probe.remove();
      const drawn = place.filter((c) => c.ch.trim()), step = pace ?? B.penStep(drawn.length), size = parseFloat(style.fontSize), upper = style.textTransform === "uppercase";
      const NS = "http://www.w3.org/2000/svg"; svg = document.createElementNS(NS, "svg");
      // `ink`: each letter inks in whole (a page being drawn) instead of being traced by the pen.
      svg.setAttribute("class", ink ? "bk-pen-svg bk-pen-ink" : "bk-pen-svg"); svg.setAttribute("aria-hidden", "true"); svg.style.setProperty("--dash", `${size * 8}px`);
      drawn.forEach((c, i) => {
        const text = document.createElementNS(NS, "text"), big = c === place[0] && parseFloat(lead.fontSize) !== size;
        text.textContent = upper ? c.ch.toUpperCase() : c.ch;
        text.setAttribute("x", c.x); text.setAttribute("y", (big ? (place[1]?.top ?? c.top) : c.top) + base);
        text.style.setProperty("--d", `${wait + i * step}s`);
        if (c === place[0]) { text.style.color = lead.color; if (big) text.style.fontSize = lead.fontSize; }
        svg.append(text);
      });
      h2.append(svg);
      setTimeout(stop, (wait + drawn.length * step + (ink ? .5 : 1.3)) * 1000);
    } catch (err) { B.warn("pen", err); stop(); }
  };

  /**
   * A page being drawn (0.46.0, the owner's pick "Pen sketch"): a pen works across the portrait and the picture appears
   * stroke by stroke as an ink sketch with a small nib at the working edge, its real colours come up, the name inks in
   * letter by letter, and the seal of each band the party holds presses down with one ring. Everything it adds sits over
   * the page and is taken away at the end, so the page at rest is the page as the template drew it; a redraw mid-way simply
   * shows that page. Any portrait: a picture (the sheet's or the party's own), or the pencil stand-in when there is none.
   * Only transform, opacity and clip-path move. Returns false when the book is to stay still.
   */
  const drawing = new WeakMap();
  B.drawStop = (plate, { settled = false } = {}) => {
    const run = drawing.get(plate); if (!run) return;
    drawing.delete(plate); run.over = true; clearTimeout(run.timer);
    for (const a of run.moves) { try { a.cancel(); } catch { /* already gone */ } }
    run.overlay?.remove(); run.shot?.classList.remove("bk-sk-under");
    if (run.pen) { run.pen.parentElement?.querySelector(".bk-pen-svg")?.remove(); run.pen.classList.remove("bk-pen-on"); }
    for (const seal of run.seals) { seal.classList.remove("bk-press"); seal.style.removeProperty("--d"); }
    // At the moment's own end the kind line keeps its paint: its ink is still drying (bkDry, 3 s), and taking it off
    // snapped the red to black. Cut short (a new draw, the page turned), it is taken off so the next draw starts clean.
    if (!settled && run.kind?.getAttribute("data-fx") === "paint") { run.kind.removeAttribute("data-fx"); run.kind.style.removeProperty("--w"); }
    run.root?.classList.remove("bk-drawing");
  };
  B.drawPage = async (plate, { wait = 0 } = {}) => {
    const root = plate?.closest?.(".bk"), shot = plate?.querySelector?.(".bk-p-shot");
    if (!root || !plate.isConnected || B.motionLevel() !== "all") return false;
    B.drawStop(plate);
    const pen = plate.querySelector(".bk-p-name .bk-pen");
    const run = { root, shot, pen, moves: [], seals: [], overlay: null, kind: null, timer: null, over: false };
    drawing.set(plate, run);
    // The page waits blank where the pen will work: the picture, the name and its line, and the seals.
    root.classList.add("bk-drawing"); pen?.classList.add("bk-pen-on");
    try {
      // A picture still on its way is given a moment; one that never comes is the pencil stand-in (the book swaps it itself).
      const coming = shot?.querySelector(":scope > img");
      if (coming && !(coming.complete && coming.naturalWidth > 0)) {
        await new Promise((done) => { const go = () => setTimeout(done, 0); coming.addEventListener("load", go, { once: true }); coming.addEventListener("error", go, { once: true }); setTimeout(done, 1200); });
      } else await null;
      if (run.over) return false;
      if (!plate.isConnected) { B.drawStop(plate); return false; }
      const img = shot?.querySelector(":scope > img"), loaded = !!img && img.complete && img.naturalWidth > 0, blank = !img && shot?.classList.contains("sketch");
      // The seals on the pages themselves, never on a leaf that is turning away.
      const seals = [...root.querySelectorAll(".bk-page .bk-p-text .bk-p-rubric:not(.lock) .bk-p-seal")].filter((el) => el.offsetParent !== null);
      const letters = [...String(pen?.textContent ?? "")].filter((ch) => ch.trim()).length;
      const T = B.drawTimes({ letters, seals: seals.length, wait }), ms = (s) => Math.round(s * 1000);
      // 1. The portrait: the ink sketch uncovered stroke by stroke, the nib at the working edge, then the colours.
      if (shot && (loaded || blank)) {
        const overlay = document.createElement("div"); overlay.className = "bk-sk"; overlay.setAttribute("aria-hidden", "true");
        const ink = document.createElement("div"); ink.className = blank ? "bk-sk-ink bk-sk-plain" : "bk-sk-ink";
        const own = blank ? getComputedStyle(shot) : null, strokes = B.sketchStrokes({ from: T.pen[0], to: T.pen[1] });
        for (const s of strokes) {
          const el = document.createElement("div"); el.className = "bk-sk-stroke";
          if (blank) for (const p of ["backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat"]) el.style[p] = own[p];
          else el.style.backgroundImage = `url(${JSON.stringify(img.currentSrc || img.src)})`;
          ink.append(el);
          run.moves.push(el.animate([{ clipPath: s.start }, { clipPath: s.full }], { delay: ms(s.at[0]), duration: Math.max(1, ms(s.at[1] - s.at[0])), easing: "linear", fill: "both" }));
        }
        const nib = document.createElement("div"); nib.className = "bk-sk-nib"; nib.append(document.createElement("i"));
        const span = T.pen[1] - T.pen[0], frames = strokes.flatMap((s) => [{ transform: `translate(${s.from[0]}%, ${s.from[1]}%)`,
          offset: Math.min(1, Math.max(0, (s.at[0] - T.pen[0]) / span)) }, { transform: `translate(${s.to[0]}%, ${s.to[1]}%)`,
          offset: Math.min(1, Math.max(0, (s.at[1] - T.pen[0]) / span)) }]);
        run.moves.push(nib.animate(frames, { delay: ms(T.pen[0]), duration: ms(span), easing: "linear", fill: "both" }));
        run.moves.push(nib.animate([{ opacity: 0 }, { opacity: 1, offset: .04 }, { opacity: 1, offset: .96 }, { opacity: 0 }], { delay: ms(T.pen[0]), duration: ms(span), fill: "both" }));
        overlay.append(ink, nib); shot.append(overlay); run.overlay = overlay;
        if (blank) shot.classList.add("bk-sk-under");
        else {
          const fade = { delay: ms(T.colour[0]), duration: ms(T.colour[1] - T.colour[0]), easing: "ease-out", fill: "both" };
          run.moves.push(img.animate([{ opacity: 0 }, { opacity: 1 }], fade), ink.animate([{ opacity: 1 }, { opacity: 0 }], fade));
        }
        B.sound("pen", { delay: T.pen[0], dur: span });
      } else if (img) run.moves.push(img.animate([{ opacity: 0 }, { opacity: 1 }], { delay: ms(T.colour[0]), duration: ms(T.colour[1] - T.colour[0]), easing: "ease-out", fill: "both" }));
      // 2. The name, letter by letter, and the line under it.
      if (pen) B.penName(pen, { wait: T.name, step: B.DRAW.letter, ink: true, quiet: true });
      const kind = plate.querySelector(".bk-p-kind");
      if (kind) { kind.style.setProperty("--w", `${T.kind}s`); kind.setAttribute("data-fx", "paint"); run.kind = kind; }
      // 3. The seal of each band held presses down, and one ring goes out from it.
      seals.forEach((seal, i) => { seal.style.setProperty("--d", `${T.stamps[i]}s`); seal.classList.add("bk-press"); });
      run.seals = seals;
      run.timer = setTimeout(() => B.drawStop(plate, { settled: true }), ms(T.end) + 150);
      return true;
    } catch (err) { B.warn("draw", err); B.drawStop(plate); return false; }
  };
  /** One soft ring from a band's seal or dot as it lights (0.46.0). Runs once; the class goes with the next redraw. */
  B.pingDot = (el, { age = 0 } = {}) => {
    if (!el?.classList || B.motionLevel() === "off") return false;
    el.classList.remove("bk-ping"); void el.offsetWidth;
    if (age > 0) el.style.setProperty("--bk-ping-at", `${-age / 1000}s`); else el.style.removeProperty("--bk-ping-at");
    el.classList.add("bk-ping");
    return true;
  };

  /** A card just posted to chat unrolls from the top like a slip of paper; one read back from the log stays still. */
  B.cardArrives = (card, message) => {
    if (B.motionLevel() !== "all" || Date.now() - (Number(message?.timestamp) || 0) > 4000) return;
    card.classList.add("bk-arrive");
  };

  /** How much this player's book moves: all, marks (no turning pages or cover) or off. Their computer's reduced-motion wish wins. */
  B.motionLevel = () => (globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ? "off" : (B.setting("motion") ?? "all"));

  /** A Size Up opened a band: the small book rises on every screen, the band word and the reader only, never the lore. */
  B.rise = (data) => {
    try { game.socket.emit(B.SOCKET, { type: "rise", ...data }); } catch (err) { B.warn("socket", err); }
    B.playRise(data);
  };
  /** One small book at a time, each beside the chat for a few seconds. */
  let riseQueue = Promise.resolve(), riseWaiting = 0;
  const riseCard = (cls, left, right, key, after = null) => new Promise((done) => {
    const el = document.createElement("div");
    el.className = `the-bestiary bk-rise ${cls}`; el.setAttribute("role", "status");
    el.innerHTML = `<div>${left}</div><div>${right}</div>`;
    B.applyLook(el, B.lookNow());
    el.style.setProperty("--bk-rise-right", `${(document.querySelector("#sidebar")?.offsetWidth ?? 0) + 20}px`);
    let gone = false;
    const leave = () => { if (gone) return; gone = true; el.remove(); B.offEscape(leave); done(); };
    el.addEventListener("click", () => { leave(); B.open({ key }); });
    document.body.append(el);
    B.onEscape(leave);
    after?.(el);
    setTimeout(leave, 3600);
  });
  const queueRise = (show, { most = Infinity } = {}) => {
    if (riseWaiting >= most) return;
    riseWaiting++;
    riseQueue = riseQueue.then(show).catch((err) => B.warn("rise", err)).then(() => { riseWaiting--; });
  };
  /** A page this viewer may see a moment about: the shared rule for the party, everything for the GM. */
  const kindFor = (key) => { const book = B.getBook(), kind = book.kinds?.[B.resolveKey(book, key)]; return kind && (game.user?.isGM ? !kind.hidden : B.partySees(kind)) ? kind : null; };
  /** Escape sends away the newest thing that rose for the table (a small book, the page of the fight), before any window. */
  const escapers = [];
  B.onEscape = (fn) => { escapers.push(fn); if (escapers.length === 1) document.addEventListener("keydown", escKey, true); };
  B.offEscape = (fn) => { const i = escapers.indexOf(fn); if (i >= 0) escapers.splice(i, 1); if (!escapers.length) document.removeEventListener("keydown", escKey, true); };
  const escKey = (ev) => { if (ev.key !== "Escape" || !escapers.length) return; ev.preventDefault(); ev.stopPropagation(); escapers.at(-1)(); };
  const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
  const picture = (img) => (img ? `<img src="${esc(img)}" alt="" />` : `<span class="bk-port sketch"></span>`);

  B.playRise = ({ key, band, byName, note = "", wanted = null } = {}) => {
    if (typeof document === "undefined" || B.motionLevel() === "off") return;
    const kind = kindFor(key); if (!kind) return;
    queueRise(() => {
      B.sound("blot", { delay: 0.3 });
      const name = B.publicName(kind, { t: B.t }) ?? kind.name;
      // A bounty on the creature sized up (the owner's pick B): a WANTED stamp beside the name, the price and the trader
      // under it. Never for a player on a mystery: the stamp would say which creature the trader's bounty names.
      const stamp = B.stampFor(kind, wanted, { isGM: !!game.user?.isGM });
      const head = stamp ? `<span class="bk-rise-head"><b>${esc(name)}</b><span class="bk-stamp"><i>${esc(B.t("BESTIARY.Wanted.Word"))}</i><em>${esc(B.t("BESTIARY.Wanted.Stamp", { gp: stamp.gp,
        by: stamp.by }))}</em></span></span>` : `<b>${esc(name)}</b>`;
      return riseCard(stamp ? "bk-rise-wanted" : "", picture(B.publicPicture(kind)), `${head}${note || byName ? `<small>${esc(note || B.t("BESTIARY.Rise.By", { who: byName }))}</small>` : ""}<span class="bk-band ${esc(band)}">${esc(B.bandWords(key)[band]?.name ?? band)}</span>`, key);
    });
  };

  /** A first meeting or a mystery lifted, for the whole table. */
  B.moment = (moment) => {
    try { game.socket.emit(B.SOCKET, { type: "moment", moment }); } catch (err) { B.warn("socket", err); }
    B.playMoment(moment);
  };
  // A fight's creatures are met in one burst: gather them, so several make one page and one makes its card.
  let firsts = [], firstsWait = null;
  const playFirsts = () => { const batch = firsts; firsts = []; const page = B.newPage(B.getBook(), batch, { t: B.t }); if (page) B.playSheet(page); else { const one = batch.find((m) => kindFor(m.key)); if (one) B.playFirst(one); } };
  B.playMoment = (moment) => {
    if (typeof document === "undefined" || B.motionLevel() === "off") return;
    if (moment?.type === "reveal") B.playReveal(moment);
    if (moment?.type === "practice") B.playRise({ key: moment.key, band: moment.band, note: B.t("BESTIARY.Rise.Practice", { n: moment.n }) });
    if (moment?.type === "first") { firsts.push(moment); clearTimeout(firstsWait); firstsWait = setTimeout(playFirsts, 700); }
  };
  /** The party's name for it is struck out and the true one written beneath; the sketch becomes the picture. */
  B.playReveal = ({ key, was } = {}) => {
    const kind = kindFor(key); if (!kind) return;
    const img = B.pictureOf(kind);
    queueRise(() => riseCard("bk-reveal", `<span class="bk-reveal-pic"><span class="sketch"></span>${img ? `<img src="${esc(img)}" alt="" />` : ""}</span>`, `<span class="bk-reveal-old">${esc(was || B.t("BESTIARY.Unknown"))}</span><b>${esc(kind.name)}</b><small>${esc(B.t("BESTIARY.Reveal.Lifted"))}</small>`, key));
  };
  /** Whether a picture's shadow would be the creature's shape, not a black box or a disc. A picture that will not load is no. */
  /** What a picture can do for a shadow: already a cut-out, clear corners (a round token), or its plain background lifted off. Null when it will not load. */
  B.readPicture = (src) => new Promise((done) => {
    if (!src) { done(null); return; }
    const img = new Image(); const stop = setTimeout(() => done(null), 1500);
    img.crossOrigin = "anonymous";
    img.onerror = () => { clearTimeout(stop); done(null); };
    img.onload = () => {
      clearTimeout(stop);
      try {
        const size = 24, tiny = document.createElement("canvas"); tiny.width = tiny.height = size;
        const t = tiny.getContext("2d", { willReadFrequently: true }); t.drawImage(img, 0, 0, size, size);
        const a = t.getImageData(0, 0, size, size).data, alpha = Uint8Array.from({ length: size * size }, (_, i) => a[i * 4 + 3]);
        const scale = Math.min(1, 240 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(img.naturalWidth * scale)); c.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const g = c.getContext("2d", { willReadFrequently: true }); g.drawImage(img, 0, 0, c.width, c.height);
        const px = g.getImageData(0, 0, c.width, c.height), cut = B.floodCut(px.data, c.width, c.height);
        let lifted = null;
        if (cut) {
          px.data.set(cut); g.putImageData(px, 0, 0);
          const box = B.opaqueBox(cut, c.width, c.height), trim = document.createElement("canvas"); trim.width = box.w; trim.height = box.h;
          trim.getContext("2d").drawImage(c, box.x, box.y, box.w, box.h, 0, 0, box.w, box.h);
          lifted = trim.toDataURL("image/png");
        }
        done({ cutout: B.alphaIsCutout(alpha, size), clear: alpha[0] < 24, lifted });
      } catch { done({ cutout: false, clear: false, lifted: null }); }
    };
    img.src = src;
  });
  /** A shadow that fills with colour, from the art as it is or with its plain background lifted; else the picture out of the dark. A mystery stays a shadow. */
  B.playFirst = ({ key, scene } = {}) => {
    const kind = kindFor(key); if (!kind) return;
    queueRise(async () => {
      B.sound("page");
      const img = B.publicPicture(kind), where = esc(scene ? B.t("BESTIARY.First.At", { scene }) : B.t("BESTIARY.First.Bare"));
      if (kind.mystery || B.heardOnly(kind)) return riseCard("bk-first", picture(null), `<span class="bk-first-q">${esc(kind.alias || B.t("BESTIARY.First.New"))}</span><small>${where}</small>`, key);
      const token = actorOf(key)?.prototypeToken?.texture?.src;
      const token2 = token && token !== img ? token : null, seen = await B.readPicture(img), tok = token2 ? await B.readPicture(token2) : null;
      const chosen = kind.shadow ? await B.readPicture(kind.shadow) : null;
      const shadow = chosen ? (chosen.lifted ?? kind.shadow) : (seen?.cutout ? img : (tok?.cutout ? token2 : (seen?.lifted ?? tok?.lifted ?? null)));
      const writes = B.motionLevel() === "all", penned = (el) => { if (writes) B.penName(el.querySelector(".bk-swap .bk-pen"), { wait: 1.3, step: .05 }); };
      const words = `<span class="bk-swap"><span class="bk-first-q">${esc(B.t("BESTIARY.First.New"))}</span><b><span class="bk-pen">${esc(kind.name)}</span></b></span><small>${where}</small>`, inked = writes ? " bk-inked-name" : "";
      if (shadow) return riseCard(`bk-first bk-shadow${inked}`, picture(shadow), words, key, penned);
      // A painted scene or a framed token cannot be cut: the picture itself comes up out of the dark.
      if (seen) return riseCard(`bk-first bk-shadow${seen.clear ? "" : " bk-framed"}${inked}`, picture(img), words, key, penned);
      return riseCard("bk-first bk-plain", picture(tok ? token2 : null), `<b>${esc(kind.name)}</b><small>${where}</small>`, key);
    }, { most: 4 });
  };

  /** The fight ended: the page rises on every screen. */
  B.recap = (data) => {
    try { game.socket.emit(B.SOCKET, { type: "recap", ...data }); } catch (err) { B.warn("socket", err); }
    B.playRecap(data);
  };
  B.playRecap = ({ combat, rounds = 0 } = {}) => {
    if (typeof document === "undefined" || B.motionLevel() === "off") return;
    const recap = B.fightRecap(B.getBook(), combat, { rounds, t: B.t });
    if (recap) B.playSheet(recap);
  };
  /** A page that rises for the table, its rows writing in one by one: the page of the fight, or what is new to the book. A click sends it away. */
  B.playSheet = (page) => {
    document.querySelector(".bk-recap")?.remove();
    const esc = foundry.utils.escapeHTML, step = page.wide ? .3 : .55, start = .9, pen = B.motionLevel() === "all";
    const row = (r, i) => `<div class="bk-recap-row ${r.fell ? "fell" : ""}" style="--d:${(start + i * step).toFixed(2)}s">${r.img ? `<span class="bk-port"><img src="${esc(r.img)}" alt="" /></span>` : `<span class="bk-port sketch"></span>`}<div><span class="bk-who"><span class="bk-pen">${esc(r.title)}</span></span>${r.blow ? `<small>${esc(r.blow)}</small>` : ""}</div>${r.fell || r.plain ? "<div></div>" : `<div class="bk-recap-mark"></div>`}</div>`;
    const count = page.rows.length + (page.more ? 1 : 0), read = start + count * step + (pen ? 1.2 : .4);
    const hold = read + Math.max(3, count * .5), el = document.createElement("div");
    el.className = `the-bestiary bk-recap ${page.wide ? "wide" : ""}`; el.setAttribute("role", "status"); B.sound("page");
    el.innerHTML = `<div class="bk-recap-sheet" title="${esc(B.t("BESTIARY.Recap.Close"))}"><div class="bk-recap-page"><div class="bk-recap-title"><span class="bk-pen">${esc(page.title)}</span></div><div class="bk-rule"></div><div class="bk-recap-rows">${page.rows.map(row).join("")}${page.more ? `<div class="bk-recap-row more" style="--d:${(start + page.rows.length * step).toFixed(2)}s"><span></span><div>${esc(B.t("BESTIARY.Recap.More", { n: page.more }))}</div><div></div></div>` : ""}</div><div class="bk-recap-sum" style="--d:${read.toFixed(2)}s">${esc(page.sum)}</div></div></div>`;
    B.applyLook(el, B.lookNow());
    el.style.setProperty("--out", `${hold.toFixed(2)}s`);
    let gone = false;
    const leave = () => { if (gone) return; gone = true; el.remove(); B.offEscape(leave); };
    el.querySelector(".bk-recap-sheet").addEventListener("click", leave);
    document.body.append(el);
    B.onEscape(leave);
    if (pen) {
      B.penName(el.querySelector(".bk-recap-title .bk-pen"), { wait: .35, step: .045 });
      el.querySelectorAll(".bk-who .bk-pen").forEach((name, i) => B.penName(name, { wait: start + i * step, step: .03 }));
    }
    setTimeout(leave, (hold + .5) * 1000);
  };

  /** A short card in chat for the whole table: a band learned, a creature slain. */
  B.announce = async (op, before, after) => {
    const card = B.cardFor(op, before, after, { t: B.t, bandName: (b) => B.bandWords()[b].name });
    if (!card) return;
    const esc = foundry.utils.escapeHTML;
    const mark = card.kind === "kill" ? `<div class="bk-card-mark"></div>` : card.band ? `<span class="bk-band ${esc(card.band)}">${esc(card.bandWord)}</span>` : card.img ? `<img src="${esc(card.img)}" alt="" />` : "";
    const content = `<div class="bk-card bk-chat the-bestiary" data-key="${esc(card.key)}"><div><b><span class="bk-pen">${esc(card.title)}</span></b>${card.lines.map((l) => `<small>${esc(l)}</small>`).join("")}<button type="button" class="bk-card-open" data-key="${esc(card.key)}">${esc(B.t("BESTIARY.Card.Open"))}</button></div>${mark}</div>`;
    try { await ChatMessage.create({ content, speaker: { alias: B.t("BESTIARY.Title") }, flags: { [B.ID]: { key: card.key, ...(op.ref ? { ref: op.ref } : {}) } } }); } catch (err) { B.warn("card", err); }
  };
  /** The chat card a kill or a fall posted, found by the deed's own ref; null when it posted none (or it is gone). */
  B.cardOf = (ref) => (ref ? (game.messages?.contents ?? []).find((m) => m.flags?.[B.ID]?.ref === ref) ?? null : null);

  /* ---------- 0.59.0: the book's moments on the map (the owner's picks: first meeting C, kill C) ---------- */
  /**
   * A map packet carries Foundry ids and nothing else: the scene, the creature's token and a hero's token. Never a name, a
   * picture or a page key, so a mystery creature's real name cannot reach a player this way. Anything else is dropped.
   */
  const MAP_ID = /^[A-Za-z0-9]{1,32}$/;
  B.mapId = (v) => (typeof v === "string" && MAP_ID.test(v) ? v : null);
  /** The most moments one packet carries, how long the writer gathers before sending (an area spell's kills go as one), and how many more creatures drain into one book. */
  B.MAP_MOST = 12;
  B.MAP_GATHER = 350;
  B.MAP_MORE = 5;
  /**
   * Whether a change to the book is a moment for the map: { kind: "first" | "kill", scene, token, hero } with ids only, or
   * null. Only when the op says where (op.map), on a page the party can see: a page the GM hides, or one known only from a
   * kill nobody saw, plays nothing, and neither does a kill nobody saw (a hidden token or a creature never met). Pure.
   */
  B.mapMomentOf = (op, before, after) => {
    const scene = B.mapId(op?.map?.scene), token = B.mapId(op?.map?.token);
    if (!scene || !token || (op.kind !== "meet" && op.kind !== "kill")) return null;
    const now = after?.kinds?.[B.resolveKey(after, op.key)], was = before?.kinds?.[B.resolveKey(before, op.key)];
    if (!B.partySees(now)) return null;
    const hero = B.mapId(op.map.hero);
    if (op.kind === "meet" && now.first && !was?.first) return { kind: "first", scene, token, hero };
    if (op.kind === "kill" && (now.slain?.length ?? 0) > (was?.slain?.length ?? 0) && B.publicRow(now.slain.at(-1))) return { kind: "kill", scene, token, hero };
    return null;
  };
  /** A packet's list made fair: ids only, one moment per kind and token, at most MAP_MOST. Pure. */
  B.mapList = (list) => {
    const out = [], had = new Set();
    for (const m of Array.isArray(list) ? list : []) {
      const kind = m?.kind === "first" || m?.kind === "kill" ? m.kind : null, scene = B.mapId(m?.scene), token = B.mapId(m?.token);
      if (!kind || !scene || !token || had.has(`${kind}|${token}`)) continue;
      had.add(`${kind}|${token}`);
      out.push({ kind, scene, token, hero: B.mapId(m?.hero) });
      if (out.length >= B.MAP_MOST) break;
    }
    return out;
  };
  /**
   * What this screen plays for a list, merged into what already waits: on the scene it shows only, one first meeting and one
   * kill at most, each on its first creature with the rest of its kind riding along (a kill batch drains them all into one
   * book: ten kills from one spell never stack ten books). First meetings before kills. Pure.
   */
  B.mapPlan = (list, sceneId, waiting = []) => {
    const plan = (waiting ?? []).map((p) => ({ ...p, more: [...(p.more ?? [])] }));
    for (const m of B.mapList(list)) {
      if (!sceneId || m.scene !== sceneId) continue;
      const p = plan.find((x) => x.kind === m.kind);
      if (!p) { plan.push({ kind: m.kind, token: m.token, hero: m.hero, more: [] }); continue; }
      if (p.token !== m.token && !p.more.includes(m.token) && p.more.length < B.MAP_MORE) p.more.push(m.token);
      p.hero ??= m.hero;
    }
    return plan.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "first" ? -1 : 1));
  };
  /** Whether this viewer wants map moments: their own switch, and the book's motion not off (their computer's reduced-motion wish counts). */
  B.mapOn = () => B.setting("mapMoments") !== false && B.motionLevel() !== "off";

  /** The writing GM: a moment for the map, gathered for a moment so a burst of them travels as one packet. */
  let mapOut = [], mapTimer = null;
  B.mapSend = (m) => {
    if (!m) return;
    mapOut.push(m);
    if (mapTimer) return;
    mapTimer = setTimeout(() => {
      mapTimer = null;
      const list = B.mapList(mapOut); mapOut = [];
      if (!list.length) return;
      try { game.socket.emit(B.SOCKET, { type: "map", list }); } catch (err) { B.warn("socket", err); }
      B.playMap(list);
    }, B.MAP_GATHER);
  };

  /** A token this screen sees on its map: drawn, and for a player not one the GM hides. */
  const seesToken = (t) => !!t && !t.destroyed && t.visible !== false && !(t.document?.hidden && !game.user?.isGM);
  /** The hero nearest a creature that this screen sees: a token a player owns. */
  B.heroNear = (token) => {
    const c = token?.center; if (!c) return null;
    let best = null, bd = Infinity;
    for (const t of globalThis.canvas?.tokens?.placeables ?? []) {
      if (t === token || !seesToken(t) || !t.actor?.hasPlayerOwner) continue;
      const d = Math.hypot(t.center.x - c.x, t.center.y - c.y); if (d < bd) { bd = d; best = t; }
    }
    return best;
  };
  /** A cut-out of a token's art for its thrown shadow when the art has a plain ground; null when the art is already a cut-out (or will not load). */
  B.shadowPicture = async (token) => {
    const pic = await B.readPicture(token?.document?.texture?.src);
    return pic && !pic.cutout ? pic.lifted ?? null : null;
  };
  /** What plays a moment: the engine, loaded on the first one (never at load). Tests put their own here. */
  B.mapPlayer = null;
  const player = async () => B.mapPlayer ?? (await import("./fx/engine.js")).playMoment;
  let mapWaiting = [], mapBusy = false;
  /** Every screen: a list of moments from the writing GM. Plays them one at a time, a new burst joining what waits. */
  B.playMap = (list) => {
    if (!B.mapOn() || !globalThis.canvas?.ready) return;
    mapWaiting = B.mapPlan(list, globalThis.canvas.scene?.id ?? null, mapWaiting);
    mapNext();
  };
  const mapNext = async () => {
    if (mapBusy || !mapWaiting.length) return;
    mapBusy = true;
    const p = mapWaiting.shift();
    try {
      const get = (id) => globalThis.canvas?.tokens?.get?.(id) ?? null;
      // The first creature of the batch this screen can see takes the moment; the rest it sees ride along.
      const seen = [p.token, ...p.more].map(get).filter(seesToken);
      if (seen.length && B.mapOn()) {
        const token = seen[0], hero = (p.hero && seesToken(get(p.hero)) ? get(p.hero) : null) ?? B.heroNear(token);
        const shadow = p.kind === "first" ? await B.shadowPicture(token).catch(() => null) : null;
        const play = await player();
        await play({ kind: p.kind, token, hero, more: seen.slice(1), shadow });
      }
    } catch (err) { B.warn("map moment", err); }
    finally { mapBusy = false; mapNext(); }
  };
})();
