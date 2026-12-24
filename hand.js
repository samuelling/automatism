/* hand.js
   The hand. It is given eight control values and a murmured word at a time, never a
   position, and it never sees the sheet. Where the line goes is whatever the controls add up to.

   One gesture is one line of text:
     tenths-of-a-second  speed bend press width water shake flick ink  word
   Every control runs 0 to 99. Bend 50 is straight; lower turns left, higher turns right. */
'use strict';

MB.CHANNELS = ['speed','bend','press','width','water','shake','flick','ink'];
MB.REST = [.34, .5, .5, .20, .30, 0, 0, 0];                 // what a hand on a short leash falls back to
const EASE = [.70, .80, .40, .60, .50, .50, .25, .20];      // how much of the gesture each control takes to arrive
const ASP = 1.25, TAU = Math.PI * 2;
const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
const wrap = a => { a %= TAU; return a > Math.PI ? a - TAU : a < -Math.PI ? a + TAU : a; };

MB.rng = function (seed) {                                   // mulberry32
  let a = seed >>> 0; const f = () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  f.n = () => Math.sqrt(-2 * Math.log(1 - f() * .99999)) * Math.cos(TAU * f()); return f;
};
MB.hash = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/* Read one line of score. Forgiving, because a live hand is not a careful typist. */
MB.readLine = function (line) {
  const m = line.match(/^\s*(?:[-*]|\d+[.)])?\s*((?:\d+(?:\.\d+)?[\s,|]+){8}\d+(?:\.\d+)?)[\s,|:]*(.*)$/); if (!m) return null;
  const v = m[1].split(/[\s,|]+/).map(Number);
  return { d: clamp(v[0], 1, 80) / 10, c: v.slice(1, 9).map(x => clamp(x, 0, 99) / 99), word: m[2].replace(/["“”`*_]/g, '').replace(/^[-–—.\s]+|\s+$/g, '').slice(0, 40) };
};
MB.writeLine = g => [Math.round(g.d * 10), ...g.c.map(x => Math.round(x * 99)), g.word].join(' ');

/* Bouba and kiki: how sharp a word sounds, -1 round to 1 spiky. */
MB.edge = function (word) {
  const s = word.toLowerCase().replace(/[^a-z]/g, ''); if (!s) return 0;
  const k = (s.match(/[ktpizexcq]/g) || []).length, b = (s.match(/[bmlounw]/g) || []).length; return clamp((k - b) / s.length * 1.15, -1, 1);
};
/* The alphabet sits around the sheet, A at the top, clockwise. Returns the point on a rim inset by m (negative = outside). */
MB.rim = function (letter, m) {
  const i = letter.toUpperCase().charCodeAt(0) - 65; if (!(i >= 0 && i < 26)) return null;
  const w = 1 - 2 * m, h = ASP - 2 * m; let s = (i / 26) * 2 * (w + h) + w / 2;
  if (s >= 2 * (w + h)) s -= 2 * (w + h);
  if (s < w) return { x: m + s, y: m, side: 0 }; s -= w;
  if (s < h) return { x: 1 - m, y: m + s, side: 1 }; s -= h;
  if (s < w) return { x: 1 - m - s, y: ASP - m, side: 2 }; s -= w;
  return { x: m, y: ASP - m - s, side: 3 };
};
MB.letterOf = word => { const w = word.trim().split(/\s+/).pop() || '', m = w.match(/[a-z]/i); return m ? m[0].toUpperCase() : ''; };

MB.Hand = function (sheet) {
  const me = this, NB = 76;
  let R, queue, g, gt, from, auto, relT, relV, p, hd, arm, target, edge, kickAt, kickSign, lagX, lagY, load, pig, own, ph, trem, runs, armedAt, openEnd, turnTo, wob;
  me.holds = new Array(8).fill(null); me.leash = 1; me.finger = null; me.useWords = true;
  me.tilt = 0;

  me.begin = function (opt) {
    R = MB.rng(opt.seed || 1); queue = (opt.gestures || []).slice(); openEnd = !!opt.open; g = null; gt = 0;
    p = { x: opt.at ? opt.at[0] : .5, y: opt.at ? opt.at[1] : .6 }; hd = R() * TAU; arm = { x: 0, y: 0 }; target = null; edge = 0; kickAt = 0; kickSign = 1;
    auto = MB.REST.slice(); auto[2] = 0; from = auto.slice(); relT = new Array(8).fill(1); relV = auto.slice(); turnTo = null; wob = 0;
    lagX = new Float32Array(NB); lagY = new Float32Array(NB); load = new Float32Array(NB).fill(1); own = new Float32Array(NB); ph = [R() * 9, R() * 9, R() * 9, R() * 9];
    pig = new Float32Array(NB * 4); for (let i = 0; i < NB; i++) { own[i] = R(); lagX[i] = p.x; lagY[i] = p.y; pig[i * 4] = 1; }
    trem = { a: 1, b: 1 }; runs = []; armedAt = 0; me.time = 0; me.done = false; me.said = null; me.index = -1; me.out = auto.slice(); me.auto = auto.slice(); me.lift = 1; me.vel = 0;
    me.tip = { x: p.x, y: p.y }; me.vx = me.vy = 0; me.mix = [1, 0, 0, 0]; me.plop = 0; me.waiting = false;
  };
  me.feed = function (gesture) { queue.push(gesture); };
  me.close = function () { openEnd = false; };
  me.left = () => queue.length;
  me.release = function (i) { relV[i] = me.out[i]; relT[i] = 0; me.holds[i] = null; };

  const minjerk = t => t <= 0 ? 0 : t >= 1 ? 1 : t * t * t * (10 - 15 * t + 6 * t * t);   // how a human reach speeds up and slows down

  me.step = function (dt) {
    const W = sheet.w; me.said = null; me.plop = 0; me.time += dt;
    /* next gesture */
    if (g) gt += dt;
    while (!g || gt >= g.d) {
      if (!queue.length) {
        me.waiting = openEnd;
        if (openEnd) { if (g) { from = auto.slice(); g = null; } for (const i of [0, 2, 5, 6]) auto[i] += ((i === 0 ? .12 : 0) - auto[i]) * Math.min(1, dt * 5); break; }
        if (g && gt < g.d + .7) { auto[2] *= Math.exp(-dt * 9); auto[6] = 0; break; }
        me.done = true; auto[2] = 0; break;
      }
      me.waiting = false;
      const over = g ? gt - g.d : 0; g = queue.shift(); gt = Math.min(over, g.d * .5); from = auto.slice(); me.index++;
      if (g.word) { me.said = g.word; edge = me.useWords ? MB.edge(g.word) : 0; const l = MB.letterOf(g.word), r = me.useWords && l ? MB.rim(l, .13) : null; if (r) target = r; me.letter = l; kickAt = me.time + .04; }
      else { me.said = ''; edge *= .5; }
    }
    if (g && queue !== null && gt < g.d) for (let i = 0; i < 8; i++) auto[i] = from[i] + (g.c[i] - from[i]) * minjerk(gt / Math.max(.06, g.d * EASE[i]));

    /* the leash is a gain on everything I do; a held fader wins over me */
    const c = me.out;
    for (let i = 0; i < 8; i++) {
      let v = i === 7 ? auto[7] : clamp(MB.REST[i] + (auto[i] - MB.REST[i]) * me.leash, 0, 1);
      if (i === 2 && auto[2] < .04) v = 0;
      if (relT[i] < 1) { relT[i] = Math.min(1, relT[i] + dt / .45); v = relV[i] + (v - relV[i]) * minjerk(relT[i]); }
      c[i] = me.holds[i] === null ? v : me.holds[i]; me.auto[i] = auto[i];
    }
    if (me.done || (!g && me.waiting)) c[2] = 0;
    const spd = c[0], bend = c[1] * 2 - 1, wid = c[3], wat = c[4], shk = c[5], flk = c[6];
    const P = clamp((c[2] - .05) / .95, 0, 1), down = P > 0;

    /* wrist: speed and curvature, slowed in the bends by the two-thirds power law */
    let kap = Math.sign(bend) * Math.pow(Math.abs(bend), 1.75) * 46;
    if (edge < 0) kap *= 1 - .55 * edge;
    wob += (R.n() * 1.1 - wob) * dt * 3.5; kap *= 1 + .55 * clamp(wob, -1, 1.4);              // nobody bends evenly
    let v = spd < .015 ? 0 : (.015 + 1.30 * Math.pow(spd, 1.7)) * Math.pow(1 + Math.abs(kap) / 6, -1 / 3);
    if (edge > .12 && me.time > kickAt && v > .02) {          // a spiky word throws corners
      kickSign = R() < .82 ? -kickSign : kickSign; hd += kickSign * (.5 + 1.9 * R()) * edge; kickAt = me.time + (.07 + .16 * R()) / (.45 + spd);
    }
    /* shoulder: leans toward the letter the word starts with, or toward your finger */
    const aim = me.finger || target; let ax = 0, ay = 0;
    if (aim) {
      const k = me.finger ? 3.6 : down ? .34 * (.10 + .90 * Math.min(1, spd * 1.5)) : 2.3, cap = me.finger ? 1.7 : down ? .30 : 1.5;
      ax = (aim.x - p.x) * k; ay = (aim.y - p.y) * k; const q = Math.hypot(ax, ay); if (q > cap) { ax *= cap / q; ay *= cap / q; }
    }
    const as = 1 - Math.exp(-dt * 6); arm.x += (ax - arm.x) * as; arm.y += (ay - arm.y) * as;

    /* physiological tremor, 9 to 11 cycles a second, waxing and waning */
    trem.a += (.5 + R() * 1.1 - trem.a) * dt * 7; trem.b += (.5 + R() * 1.1 - trem.b) * dt * 6;
    const tA = Math.pow(shk, 1.7) * .030;

    const Rw = (.0011 + .050 * Math.pow(wid, 1.85)) * (.30 + .80 * Math.pow(P, .75)), Rp = Rw * W;
    /* small steps, counted for a 900 pixel sheet whatever the real one is, so a sitting comes out the same on every screen */
    const n = clamp(Math.ceil(Math.max((v + Math.hypot(arm.x, arm.y)) * dt * 180, Math.abs(v * kap) * dt / .16, tA * 14000 * dt)), 1, 7), h = dt / n;
    const NE = Math.round(clamp(9 + Rp * 1.7, 9, NB));
    const psi = -1.05 + .35 * Math.sin(me.time * .31 + ph[3]);  // which way the tuft lies on the paper
    const cs = Math.cos(psi), sn = Math.sin(psi), slant = -1.0 + .75 * Math.sin(me.time * .17 + ph[0]);
    const thick = 1.5 * wat + .25, desired = (.30 + 1.15 * (1 - .78 * wat)) * (.42 + .58 * Math.pow(P, .5));
    const rb = Math.max(.62, Rp / Math.sqrt(NE) * (.40 + .85 * Math.min(1, wat * 1.5)) * (Rp < 6 ? 1.35 : 1));
    const pack = Math.min(1.25, Rp / (NE * rb) * 1.5), lam = Math.max(48, 1.5 * (v + .05) / Rw);
    const capac = (.55 + 3.4 * wat) * (1 + 3.2 * Math.pow(1 - wid, 2));
    const pots = sheet.inks.length - 1, inkS = c[7] * pots, wasDown = armedAt > 0;
    const x0 = p.x, y0 = p.y;

    for (let s = 0; s < n; s++) {
      const om = v * kap; hd += om * h;
      /* the edge of the sheet turns the wrist; that is a reflex, not a decision */
      const m = .055, lx = p.x + Math.cos(hd) * (v * .20 + .01), ly = p.y + Math.sin(hd) * (v * .20 + .01);
      const over = Math.max(m - lx, lx - 1 + m, m - ly, ly - ASP + m, 0);
      if (over > 0 && !turnTo) turnTo = { x: .5 + (R() - .5) * .55, y: ASP * (.5 + (R() - .5) * .55), t: .9 };
      if (turnTo) { const da = wrap(Math.atan2(turnTo.y - p.y, turnTo.x - p.x) - hd); hd += clamp(da * 2, -1, 1) * h * (3 + 9 * v + Math.max(0, over) * 40); turnTo.t -= h; if (Math.abs(da) < .45 || turnTo.t < 0) turnTo = null; }
      /* fingers reach further along one slant than across it, so loops come out as leaning ovals */
      const fu = Math.cos(hd - slant) * 1.20, fw = Math.sin(hd - slant) * .74;
      const vx = (Math.cos(slant) * fu - Math.sin(slant) * fw) * v + arm.x, vy = (Math.sin(slant) * fu + Math.cos(slant) * fw) * v + arm.y;
      p.x = clamp(p.x + vx * h, -.015, 1.015); p.y = clamp(p.y + vy * h, -.015, ASP + .015);
      const tt = me.time + s * h, w1 = Math.sin(tt * TAU * 9.7 + ph[0]) * trem.a + .55 * Math.sin(tt * TAU * 11.3 + ph[1]) * trem.b, w2 = Math.sin(tt * TAU * 8.6 + ph[2]) * trem.b;
      const nx = -Math.sin(hd), ny = Math.cos(hd), tx = p.x + tA * (nx * w1 + .5 * Math.cos(hd) * w2), ty = p.y + tA * (ny * w1 + .5 * Math.sin(hd) * w2);
      me.tip.x = tx; me.tip.y = ty;

      for (let b = 0; b < NE; b++) {
        const rr = Math.sqrt((b + .5) / NE), an = b * 2.39996 + own[b] * .8, ox = Math.cos(an) * rr * 1.22 * Rw, oy = Math.sin(an) * rr * .62 * Rw;
        const gx = tx + ox * cs - oy * sn, gy = ty + ox * sn + oy * cs, k = 1 - Math.exp(-h * lam * (.55 + .9 * own[(b * 7 + 3) % NB]));
        const px = lagX[b], py = lagY[b];
        if (!down || !wasDown) { lagX[b] = gx; lagY[b] = gy; continue; }
        lagX[b] = px + (gx - px) * k; lagY[b] = py + (gy - py) * k;
        const touch = clamp((.42 + .80 * P - rr) * 5, 0, 1); if (touch <= 0) continue;
        const L = Math.hypot(lagX[b] - px, lagY[b] - py), ld = load[b], q = desired * pack * touch * (.22 + .78 * ld) * (.72 + .56 * own[(b * 5 + 1) % NB]);
        load[b] = Math.max(.10, ld - L / capac * (.5 + own[b]) * (.45 + .75 * P));
        const contact = clamp(.16 + .52 * ld + 1.05 * wat + .34 * P - .20 * v + (Rp < 5 ? .55 : 0), .14, 1.35), wd = thick * pack * touch * (.25 + .75 * ld) * (.10 + .90 * wat);
        const j = b * 4;
        if (L * W > .02) sheet.mark(px * W, py * W, lagX[b] * W, lagY[b] * W, rb, wd, contact, 0, own[b], pig[j] * q, pig[j+1] * q, pig[j+2] * q, pig[j+3] * q);
        if (v < .22) {                                         // resting: it soaks in
          const e = h * (1 - v / .22) * (.25 + 2.6 * wat) * pack * touch * ld;
          sheet.mark(lagX[b] * W, lagY[b] * W, lagX[b] * W, lagY[b] * W, rb * 1.3, e * 1.5, contact + .3, 2, own[b], pig[j] * e * .55, pig[j+1] * e * .55, pig[j+2] * e * .55, pig[j+3] * e * .55);
        }
      }
      for (let b = NE; b < NB; b++) { lagX[b] = tx; lagY[b] = ty; }
    }
    armedAt = down ? 1 : 0;

    /* ink: lifting the brush is a dip in the pot; hairs near a boundary take up both */
    const takeUp = 1 - Math.exp(-dt * (down ? 2.2 : 16));
    let m0 = 0, m1 = 0, m2 = 0, m3 = 0;
    for (let b = 0; b < NB; b++) {
      const s = clamp(inkS + (own[b] - .5) * .62, 0, pots), lo = Math.floor(s), f = s - lo, e = clamp((f - .32) / .36, 0, 1), sharp = e * e * (3 - 2 * e), j = b * 4;
      for (let k = 0; k < 4; k++) { const t = k === lo ? 1 - sharp : k === lo + 1 ? sharp : 0; pig[j + k] += (t - pig[j + k]) * takeUp; }
      if (!down) load[b] += (.62 + .38 * own[(b * 3 + 5) % NB] - load[b]) * Math.min(1, dt * 7);
      m0 += pig[j]; m1 += pig[j+1]; m2 += pig[j+2]; m3 += pig[j+3];
    }
    me.mix[0] = m0 / NB; me.mix[1] = m1 / NB; me.mix[2] = m2 / NB; me.mix[3] = m3 / NB;

    /* flick: drops leave along the way the hand is going */
    if (flk > .10) {
      let want = dt * 85 * flk * flk * (.25 + spd);
      while (want > 0 && R() < want) {
        want -= 1; const a = hd + R.n() * (.35 + .6 * (1 - spd)), dist = (.012 - Math.log(1 - R() * .995) * .085 * flk) * (.4 + spd), u = R();
        const r = (.0007 + .0085 * Math.pow(u, 5) * flk * (.5 + wid) + .0012 * u) * W, x = (me.tip.x + Math.cos(a) * dist) * W, y = (me.tip.y + Math.sin(a) * dist) * W;
        const st = r * Math.max(0, 3.0 * spd * R() - 1.1), j = Math.floor(R() * NB) * 4, q = .9 + .5 * R();
        sheet.mark(x, y, x + Math.cos(a) * st, y + Math.sin(a) * st, r, (.25 + .9 * wat) * clamp((r - .9) / 3, .04, 1), 1.1, 1, R(), pig[j] * q, pig[j+1] * q, pig[j+2] * q, pig[j+3] * q); me.plop = Math.max(me.plop, r / W);
        if (r > .0034 * W) for (let k = 2 + Math.floor(R() * 4); k--;) {                       // a big one throws a few small ones off its rim
          const e = R() * TAU, l = r * (1.25 + 1.3 * R() * R()), u = r * (.07 + .17 * R()); sheet.mark(x + Math.cos(e) * l, y + Math.sin(e) * l, x + Math.cos(e) * (l + u), y + Math.sin(e) * (l + u), u, .05, 1.2, 1, R(), pig[j] * q, pig[j+1] * q, pig[j+2] * q, pig[j+3] * q);
        }
      }
    }
    /* flood: too much water finds its own way down */
    if (down && wat > .62 && P > .35 && runs.length < 7 && R() < dt * 1.5 * (wat - .55) * (P + wid)) {
      const j = Math.floor(R() * NB) * 4; runs.push({ x: me.tip.x + (R() - .5) * Rw * 1.3, y: me.tip.y + Rw * .4, r: (.0011 + .0032 * R() * R() * (.4 + wid)), vol: .05 + .36 * R() * R() + .08 * wid, v: .05 + .09 * R(), a: R() * 9, c: [pig[j], pig[j+1], pig[j+2], pig[j+3]], w: .6 + R() * .5 });
    }
    for (let i = runs.length; i--;) {
      const d = runs[i], go = d.v * (.35 + .65 * Math.min(1, d.vol / .08)) * dt * (.75 + .5 * Math.sin(me.time * 3 + d.a)), x1 = d.x + (d.k = clamp((d.k || 0) + R.n() * dt * 1.6, -.16, .16)) * go, y1 = d.y + go; d.vol -= go; d.r *= 1 - dt * .10;
      const q = .34 * d.w; sheet.mark(d.x * W, d.y * W, x1 * W, y1 * W, d.r * W, .55, 1.3, 0, .5, d.c[0] * q, d.c[1] * q, d.c[2] * q, d.c[3] * q); d.x = x1; d.y = y1;
      if (d.vol <= 0 || d.y > ASP + .01) { sheet.mark(d.x * W, d.y * W, d.x * W, (d.y + d.r) * W, d.r * 1.15 * W, .7, 1.3, 1, .3, d.c[0] * .3, d.c[1] * .3, d.c[2] * .3, d.c[3] * .3); runs.splice(i, 1); }
    }

    me.vx = (p.x - x0) / dt; me.vy = (p.y - y0) / dt; me.vel = Math.hypot(me.vx, me.vy); me.press = P; me.radius = Rw;
    const z = down ? 0 : 1; me.lift += (z - me.lift) * Math.min(1, dt * (down ? 26 : 9));
    sheet.step(dt, down && Rp > 3 ? { x: me.tip.x, y: me.tip.y, r: Rw * .9, s: P * .8, vx: me.vx * dt, vy: me.vy * dt } : null, .12 + .88 * me.tilt, me.dry || 1);
  };
  me.settle = function (dt) { sheet.step(dt, null, .12 + .88 * me.tilt, me.dry || 1); };   // keep the water moving after the hand has gone
  return me;
};

/* Sleepwalking: no new decisions, only habit. Walk through everything I have already done; mostly
   carry on to the gesture that followed, and now and then slip sideways into a moment that felt the same. */
MB.sleepwalk = function (sittings, seed, length) {
  const R = MB.rng(seed), all = []; sittings.forEach((s, k) => s.gestures.forEach((g, i) => all.push({ g, next: i + 1 < s.gestures.length ? all.length + 1 : -1 })));
  const wt = [1, .9, 1.2, 1.1, .8, .6, .5, .7], far = (a, b) => a.c.reduce((s, x, i) => s + wt[i] * (x - b.c[i]) * (x - b.c[i]), 0);
  let at = Math.floor(R() * all.length), out = [], t = 0; const recent = [];
  while (t < length) {
    const g = all[at].g, j = x => clamp(x + R.n() * .045, 0, 1);
    const c = g.c.map((x, i) => i === 7 || x === 0 ? x : j(x)); out.push({ d: clamp(g.d * (1 + R.n() * .12), .1, 6), c, word: g.word }); t += out[out.length - 1].d;
    recent.push(at); if (recent.length > 40) recent.shift();
    if (all[at].next < 0 || R() < .24) {
      const pool = []; for (let k = 0; k < 90; k++) { const q = Math.floor(R() * all.length); if (all[q].next >= 0 && !recent.includes(all[q].next)) pool.push([far(all[q].g, g), all[q].next]); }
      pool.sort((a, b) => a[0] - b[0]); at = pool.length ? pool[Math.floor(R() * Math.min(5, pool.length))][1] : Math.floor(R() * all.length);
    } else at = all[at].next;
  }
  return out;
};
