/* app.js
   The page around the hand: flying faders, the tracing, the brush you can see, sound,
   live drawing through Claude, prints and the workshop. */
'use strict';
{
const $ = id => document.getElementById(id), STEP = 1 / 60, RED = '#ff4b2e', LINE = '#f3ede2';
const store = { get(k, d) { try { const v = JSON.parse(localStorage.getItem('motor-babble-' + k)); return v === null ? d : v; } catch { return d; } }, set(k, v) { try { localStorage.setItem('motor-babble-' + k, JSON.stringify(v)); } catch {} } };
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const opt = Object.assign({ pace: 1, dry: 1, tilt: 0, words: true, latch: false, endless: false, watch: !calm }, store.get('settings', {}));
const NAMES = ['Speed', 'Bend', 'Press', 'Width', 'Water', 'Shake', 'Flick', 'Ink', 'Leash'];

const canvas = $('sheet'), strip = $('strip'), ghost = $('ghost'), board = $('board');
let sheet = null; try { sheet = new MB.Sheet(canvas); if (!sheet.gl) sheet = null; } catch (e) { console.error(e); sheet = null; }
if (!sheet) { $('none').hidden = false; ghost.hidden = true; }
const hand = sheet && new MB.Hand(sheet);

let cur = null, mode = 'wait', rec = [], words = [], recAt = 0, wet = 0, dirty = true, hurry = 3.6, away = 1, hover = 0, note = '', book = 0, endlessAt = 0, simW = 0, slow = 0, coarse = false, pen = 0;
let wide = false, B = { x: 0, y: 0, w: 300 }, dpr = 1, mass = { x: 0, y: 0, vx: 0, vy: 0 };

/* ---------- layout ---------- */
const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
$('rim').innerHTML = letters.map(l => `<span>${l}</span>`).join(''); const rim = [...$('rim').children];
const grain = out => coarse ? 640 : Math.max(720, Math.min(960, Math.round(out / 40) * 40));   // pixels across the painting itself
function layout() {
  const st = $('stage'); wide = matchMedia('(min-width:900px) and (min-aspect-ratio:1/1)').matches; const pad = wide ? 38 : 25;
  const s = Math.max(120, Math.floor(Math.min(st.clientWidth - 2 * pad, (st.clientHeight - 2 * pad + 8) / 1.25)));
  board.style.width = s + 'px'; board.style.height = s * 1.25 + 'px'; dpr = Math.min(3, window.devicePixelRatio || 1);
  const off = -(wide ? 18 : 14) / s; rim.forEach((el, i) => { const p = MB.rim(letters[i], off); el.style.left = p.x * 100 + '%'; el.style.top = p.y / 1.25 * 100 + '%'; });
  const out = Math.min(1500, Math.round(s * dpr));
  if (sheet) { if (!simW) { simW = grain(out); sheet.paperName = 'cold press'; sheet.setInks(['lampblack']); sheet.size(simW, out); } else if (canvas.width !== out) sheet.out(out); }
  const r = board.getBoundingClientRect(); B = { x: r.left, y: r.top, w: s };
  const g = Math.min(2, dpr); for (const c of [strip, ghost]) { c.width = Math.round(c.clientWidth * g); c.height = Math.round(c.clientHeight * g); c.g = g; }
  faders.forEach(f => { f.len = f.slot.clientHeight; }); dirty = true; ghost.box = null;
}

/* ---------- faders ---------- */
const faders = NAMES.map((n, i) => {
  const el = document.createElement('div'); el.className = 'f' + (i === 8 ? ' you' : ''); el.tabIndex = 0; el.id = 'fader-' + n.toLowerCase();
  el.setAttribute('role', 'slider'); el.setAttribute('aria-label', i === 8 ? 'Leash, how strongly Claude works the controls' : n); el.setAttribute('aria-orientation', 'vertical'); el.setAttribute('aria-valuemin', 0); el.setAttribute('aria-valuemax', i === 8 ? 150 : 99); el.setAttribute('aria-valuenow', i === 8 ? 100 : 0);
  el.innerHTML = `<i></i>${i === 1 ? '<u style="top:calc(12px + (100% - 12px - var(--fb))*.5)"></u>' : i === 8 ? '<u style="top:calc(12px + (100% - 12px - var(--fb))/3)"></u>' : ''}<s></s><b></b><span>${n}</span>`;
  $('faders').append(el); const f = { el, cap: el.querySelector('b'), slot: el.querySelector('i'), wish: el.querySelector('s'), len: 79, v: i === 8 ? 2 / 3 : 0, id: null };
  const put = v => { if (!hand) return; v = Math.max(0, Math.min(1, v)); f.v = v; if (i === 8) hand.leash = v * 1.5; else hand.holds[i] = v; el.classList.toggle('held', i < 8); el.classList.add('you'); el.setAttribute('aria-valuenow', Math.round(v * (i === 8 ? 150 : 99))); };
  const drop = () => { if (hand && i < 8 && hand.holds[i] !== null) { hand.release(i); el.classList.remove('held', 'you'); } };
  const at = e => { const r = el.getBoundingClientRect(); return 1 - (e.clientY - r.top - 12) / f.len; };
  el.addEventListener('pointerdown', e => { if (!hand) return; if (opt.latch && i < 8 && hand.holds[i] !== null && at(e) < -.09) return drop(); f.id = e.pointerId; try { el.setPointerCapture(e.pointerId); } catch {} f.grip = Math.abs(at(e) - f.v) < .16 ? f.v - at(e) : 0; put(at(e) + f.grip); });
  el.addEventListener('pointermove', e => { if (f.id === e.pointerId) put(at(e) + f.grip); });
  for (const n of ['pointerup', 'pointercancel']) el.addEventListener(n, e => { if (f.id === e.pointerId) { f.id = null; if (!opt.latch) drop(); } });
  el.addEventListener('dblclick', () => { if (i === 8) put(2 / 3); });
  el.addEventListener('keydown', e => { const d = { ArrowUp: .03, ArrowRight: .03, ArrowDown: -.03, ArrowLeft: -.03, PageUp: .15, PageDown: -.15 }[e.key]; if (!hand) return; if (d) { e.preventDefault(); put(f.v + d); } else if (e.key === 'Home') { e.preventDefault(); put(0); } else if (e.key === 'End') { e.preventDefault(); put(1); } else if (e.key === 'Escape') drop(); });
  el.addEventListener('blur', () => { if (f.id === null && !opt.latch) drop(); });
  f.drop = drop; f.el.addEventListener('contextmenu', e => e.preventDefault()); return f;
});
function moveFaders() {
  for (let i = 0; i < 9; i++) {
    const f = faders[i]; if (i < 8) { f.v = hand.out[i]; if (hand.holds[i] !== null) f.wish.style.transform = `translateY(${((1 - Math.max(0, Math.min(1, hand.auto[i]))) * f.len).toFixed(1)}px)`; }
    f.cap.style.transform = `translateY(${((1 - f.v) * f.len).toFixed(1)}px)`;
  }
}

/* touching the sheet pulls the arm */
const poke = e => { const r = canvas.getBoundingClientRect(); hand.finger = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.width }; };
if (hand) {
  canvas.addEventListener('pointerdown', e => { e.preventDefault(); try { canvas.setPointerCapture(e.pointerId); } catch {} poke(e); });
  canvas.addEventListener('pointermove', e => { if (hand.finger) poke(e); });
  for (const n of ['pointerup', 'pointercancel']) canvas.addEventListener(n, () => { hand.finger = null; });
}

/* ---------- the tracing ---------- */
function traceInto(x, X, y0, laneH, amp, from, to, white, red, lw) {
  let a = 0; while (a < rec.length - 1 && rec[a + 1].t < from) a++;
  const skip = Math.max(1, Math.floor((rec.length - a) / 700)); x.lineWidth = lw; x.lineJoin = 'round';
  for (let k = 0; k < 8; k++) {
    let on = null; const base = y0 + (k + .5) * laneH;
    for (let i = a; i < rec.length && rec[i].t <= to; i += skip) {
      const r = rec[i], held = !!(r.h & (1 << k)), px = X(r.t), py = base + (.5 - r.c[k]) * amp;
      if (on !== held) { if (on !== null) { x.lineTo(px, py); x.stroke(); } x.beginPath(); x.moveTo(px, py); x.strokeStyle = held ? red : white; on = held; } else x.lineTo(px, py);
    }
    if (on !== null) x.stroke();
  }
}
function fit(x, text, style, size, max) { let s = size; do { x.font = `${style} ${s}px "Old Standard TT",Georgia,serif`; s -= 1; } while (x.measureText(text).width > max && s > 12); return s + 1; }
function drawStrip() {
  const x = strip.getContext('2d'), w = strip.clientWidth, h = strip.clientHeight, big = h > 110; x.setTransform(strip.g, 0, 0, strip.g, 0, 0); x.clearRect(0, 0, w, h); x.textBaseline = 'alphabetic';
  const done = mode === 'done', T = hand.time, blind = !opt.watch && mode === 'draw' && !note, top = big ? 60 : h < 70 ? 28 : 32, lane = (h - top - 5) / 8;
  if (blind) { x.fillStyle = LINE; fit(x, 'drawing, unseen', 'italic', big ? 26 : 21, w - 32); x.fillText('drawing, unseen', 16, big ? 42 : 25); return; }
  if (note) { x.fillStyle = LINE; fit(x, note, 'italic', big ? 26 : 21, w - 32); x.fillText(note, 16, big ? 42 : 25); }
  if (done || (note && !rec.length)) {
    if (done && !note) { x.fillStyle = LINE; const s = fit(x, cur.title, 'italic', big ? 34 : 25, w - 32 - (big ? 0 : 0)); x.fillText(cur.title, 16, big ? 38 : 25); if (big) { x.font = '500 16px "Barlow Semi Condensed",sans-serif'; x.fillStyle = '#a89f94'; x.fillText(cur.sub, 16, 60); } }
    if (rec.length > 2) { const e = rec[rec.length - 1].t; traceInto(x, t => 16 + t / e * (w - 32), top + (big ? 8 : 0), lane * (big ? .92 : 1), lane * 1.9, 0, e, '#f3ede299', RED, 1); }
    return;
  }
  const pps = big ? 74 : 60, now = w * .77;
  x.strokeStyle = '#f3ede21c'; x.lineWidth = 1; x.beginPath(); for (let s = Math.floor(T); s > T - now / pps; s--) { const px = Math.round(now + (s - T) * pps) + .5; x.moveTo(px, h - 5); x.lineTo(px, h); } x.stroke();
  traceInto(x, t => now + (t - T) * pps, top, lane, lane * 2.6, T - now / pps - .2, T, '#f3ede2b0', RED, 1.1);
  for (let k = 0; k < 8; k++) { x.fillStyle = hand.holds[k] !== null ? RED : LINE; x.beginPath(); x.arc(now, top + (k + .5) * lane + (.5 - hand.out[k]) * lane * 2.6, 1.9, 0, 7); x.fill(); }
  if (note) return;
  x.font = `italic ${big ? 27 : 21}px "Old Standard TT",Georgia,serif`;
  const nw = words[words.length - 1]; if (nw) pen += (Math.max(0, nw.u + nw.w + 32 - w) - pen) * .16;                     // the writing moves only when a word needs the room
  for (let i = words.length; i--;) { const q = words[i], px = 16 + q.u - pen; if (px + q.w < -10) break; q.a = Math.min(1, q.a + .12); x.globalAlpha = q.a; x.fillStyle = i === words.length - 1 ? LINE : '#f3ede28c'; x.fillText(q.s, px, big ? 40 : 23); } x.globalAlpha = 1;
}
function murmur(s) {
  if (!s) return; const x = strip.getContext('2d'), big = strip.clientHeight > 110; x.font = `italic ${big ? 27 : 21}px "Old Standard TT",Georgia,serif`;
  const p = words[words.length - 1], w = x.measureText(s).width; words.push({ s, w, a: 0, u: p ? p.u + p.w + (big ? 11 : 9) : 0 });
  const i = hand.letter ? hand.letter.charCodeAt(0) - 65 : -1; if (i >= 0 && opt.words && opt.watch) { const el = rim[i]; el.classList.remove('lit'); void el.offsetWidth; el.classList.add('lit'); clearTimeout(el.t); el.t = setTimeout(() => el.classList.remove('lit'), 520); }
}

/* ---------- the brush you can see ---------- */
let potRGB = [[20, 18, 16], [20, 18, 16], [20, 18, 16], [20, 18, 16]];
function drawGhost(dt) {
  const x = ghost.getContext('2d'); x.setTransform(ghost.g, 0, 0, ghost.g, 0, 0);
  if (ghost.box) { const b = ghost.box; x.clearRect(b[0] - 6, b[1] - 6, b[2] - b[0] + 12, b[3] - b[1] + 12); ghost.box = null; }
  const goal = mode === 'draw' ? 0 : 1; away += (goal - away) * Math.min(1, dt * (goal ? 2.6 : 5)); if (away > .985 || !opt.watch) return;
  const W = B.w, press = hand.press || 0, wid = hand.out[3], idle = mode === 'draw' && (hand.waiting || (cur.open && !cur.gestures.length)); hover += ((idle ? 1 : 0) - hover) * Math.min(1, dt * 3);
  const tm = performance.now() / 1000, sway = hover * .035, tx = hand.tip.x + Math.sin(tm * 1.1) * sway, ty = hand.tip.y + Math.cos(tm * .8) * sway;
  /* it leans back against its own movement, on a soft spring */
  const k = 60, c = 11; mass.vx += ((-hand.vx * .20 - mass.x) * k - mass.vx * c) * dt; mass.vy += ((-hand.vy * .20 - mass.y) * k - mass.vy * c) * dt; mass.x = Math.max(-.5, Math.min(.5, mass.x + mass.vx * dt)); mass.y = Math.max(-.5, Math.min(.5, mass.y + mass.vy * dt));
  /* whoever holds it sits across the table, so the handle leans away from you */
  let dx = .64 - tx, dy = -.95 - ty; const d = Math.hypot(dx, dy); dx /= d; dy /= d; const cosE = .60, sinE = .80;
  let ax = dx * cosE + mass.x, ay = dy * cosE + mass.y, az = sinE; const n = Math.hypot(ax, ay, az); ax /= n; ay /= n; az /= n;
  const z0 = hand.lift * .045 + hover * .05 + away * .35, sx = tx + away * .5, sy = ty - away * 1.3;
  const P = t => ({ x: sx + ax * t, y: sy + ay * t, z: z0 + az * t }), scr = p => { const s = 2.7 / (2.7 - p.z); return [B.x + W * (.5 + (p.x - .5) * s), B.y + W * (.625 + (p.y - .625) * s), s * W]; };
  const tuft = .098 + .062 * wid, rf = .0100 + .0085 * wid, belly = .0105 + .018 * wid + .024 * wid * press, bend = press * (.012 + .024 * wid), sp = Math.hypot(hand.vx, hand.vy) || 1, q = Math.min(1, sp * 2.5);
  const base = tuft * (1 - .22 * press), ox = hand.vx / sp * q * bend, oy = hand.vy / sp * q * bend;
  const fer = base + .070, end = fer + .72, prof = t => t < fer ? rf * (1 - .18 * (t - base) / .07) : (u => rf * .82 + .0052 * Math.sin(Math.min(1, u * 2.2) * Math.PI * .5) - (rf * .82 - .0005) * Math.pow(u, 1.7))((t - fer) / (end - fer));
  const axis = [scr(P(base)), scr(P(end))], L2 = Math.hypot(axis[1][0] - axis[0][0], axis[1][1] - axis[0][1]) || 1, nx = -(axis[1][1] - axis[0][1]) / L2, ny = (axis[1][0] - axis[0][0]) / L2;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const grow = (a, b, r) => { if (a - r < x0) x0 = a - r; if (b - r < y0) y0 = b - r; if (a + r > x1) x1 = a + r; if (b + r > y1) y1 = b + r; };
  const tube = (t0, t1, m, f) => { const l = [], r = []; for (let i = 0; i <= m; i++) { const t = t0 + (t1 - t0) * i / m, s = scr(P(t)), rr = f(t) * s[2], ex = t < fer + .001 ? 1 : 1, a = s[0] + ox * W * ex, b = s[1] + oy * W * ex; l.push([a + nx * rr, b + ny * rr]); r.unshift([a - nx * rr, b - ny * rr]); grow(a, b, rr + 2); } x.beginPath(); [...l, ...r].forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); };
  const across = (t, f, stops) => { const s = scr(P(t)), r = f(t) * s[2], a = s[0] + ox * W, b = s[1] + oy * W, g = x.createLinearGradient(a - nx * r, b - ny * r, a + nx * r, b + ny * r); stops.forEach(([o, c]) => g.addColorStop(o, c)); return g; };
  x.globalAlpha = Math.max(0, 1 - away * 1.05);

  /* shadow: light from the upper left, softer the higher the handle. Pure black, because at alphas
     this low Safari rounds any tint into coloured bands */
  { const s0 = P(0), s1 = P(end), g = x.createLinearGradient(B.x + W * (s0.x + s0.z * .5), B.y + W * (s0.y + s0.z * .42), B.x + W * (s1.x + s1.z * .5), B.y + W * (s1.y + s1.z * .42)); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.35, 'rgba(0,0,0,.62)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; }
  x.globalAlpha = .048 * (1 - away);
  for (let g = 0; g < 10; g++) {
    const l = [], r = [];
    for (let i = 0; i <= 14; i++) { const t = end * i / 14, p = P(t), X = B.x + W * (p.x + p.z * .50), Y = B.y + W * (p.y + p.z * .42), rr = ((t < base ? belly * (t / base) * .9 : prof(t)) * (1 - .06 * g) + (.0010 + p.z * .0105) * g) * W; l.push([X + rr * .55, Y + rr * .83]); r.unshift([X - rr * .55, Y - rr * .83]); grow(X, Y, rr + 2); }
    x.beginPath(); [...l, ...r].forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath(); x.fill();
  }
  x.globalAlpha = Math.max(0, 1 - away * 1.05);

  /* hair, wet with whatever is in it */
  const tip = scr({ x: sx, y: sy, z: z0 }), b0 = scr(P(base)), bx = b0[0] + ox * W, by = b0[1] + oy * W, rb = rf * b0[2] * .96, bl = belly * W, mx = bx * .52 + tip[0] * .48, my = by * .52 + tip[1] * .48;
  const m = hand.mix, ink = [0, 1, 2].map(c => Math.round(potRGB[0][c] * m[0] + potRGB[1][c] * m[1] + potRGB[2][c] * m[2] + potRGB[3][c] * m[3]));
  x.beginPath(); x.moveTo(bx + nx * rb, by + ny * rb); x.quadraticCurveTo(mx + nx * bl * 1.5, my + ny * bl * 1.5, tip[0], tip[1]); x.quadraticCurveTo(mx - nx * bl * 1.5, my - ny * bl * 1.5, bx - nx * rb, by - ny * rb); x.closePath();
  let g = x.createLinearGradient(bx, by, tip[0], tip[1]); g.addColorStop(0, '#4a3020'); g.addColorStop(.30, '#7d5636'); g.addColorStop(.62, `rgb(${ink.map(v => Math.round(v * .8))})`); g.addColorStop(1, `rgb(${ink.map(v => Math.round(v * .55))})`); x.fillStyle = g; x.fill(); grow(tip[0], tip[1], 6); grow(mx, my, bl * 1.6 + 3);
  x.lineWidth = .7; x.strokeStyle = '#ffffff2e'; x.beginPath(); for (const o of [.45, .15, -.3]) { x.moveTo(bx + nx * rb * o, by + ny * rb * o); x.quadraticCurveTo(mx + nx * bl * 1.35 * o, my + ny * bl * 1.35 * o, tip[0], tip[1]); } x.stroke();

  tube(base - .004, fer, 4, prof); x.fillStyle = across(base + .02, prof, [[0, '#4c4a48'], [.26, '#b9b6b0'], [.38, '#ffffff'], [.52, '#a3a09a'], [1, '#3a3836']]); x.fill();
  x.strokeStyle = '#0005'; x.lineWidth = 1; for (const t of [base + .040, base + .047]) { const s = scr(P(t)), r = rf * s[2], a = s[0] + ox * W, b = s[1] + oy * W; x.beginPath(); x.moveTo(a + nx * r, b + ny * r); x.lineTo(a - nx * r, b - ny * r); x.stroke(); }
  tube(fer, end, 16, prof); x.fillStyle = across(fer + .22, prof, [[0, '#0b0908'], [.22, '#2c2622'], [.33, '#b7aca2'], [.41, '#3b332e'], [.75, '#15110f'], [1, '#040303']]); x.fill();
  tube(end - .085, end, 4, prof); x.fillStyle = across(end - .07, prof, [[0, '#9d9484'], [.33, '#fffaf0'], [.6, '#d9d0c0'], [1, '#857c6d']]); x.fill();
  x.globalAlpha = 1; ghost.box = [x0, y0, x1, y1];
}

/* ---------- sound: hair on paper, and drops ---------- */
let au = null;
function soundOn() {
  const C = window.AudioContext || window.webkitAudioContext; if (!C) return false; const ctx = new C(), n = ctx.sampleRate * 2, buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0); let b = 0;
  for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; b = b * .86 + w * .14; d[i] = (w * .35 + b * 1.6) * (.62 + .38 * Math.sin(i * .021 + 3 * Math.sin(i * .0007))); }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = .8; const hi = ctx.createBiquadFilter(); hi.type = 'highshelf'; hi.frequency.value = 3200; const g = ctx.createGain(); g.gain.value = 0; const out = ctx.createGain(); out.gain.value = .9;
  src.connect(bp); bp.connect(hi); hi.connect(g); g.connect(out); out.connect(ctx.destination); src.start(); au = { ctx, bp, hi, g, out, last: 0 }; return true;
}
function drawSound() {
  if (!au || au.ctx.state !== 'running') return; const t = au.ctx.currentTime, on = mode === 'draw' && opt.watch, v = Math.min(1.6, hand.vel || 0), p = hand.press || 0, wat = hand.out[4], wid = hand.out[3];
  au.g.gain.setTargetAtTime(on && p > 0 ? .55 * Math.pow(v, .75) * (.25 + .75 * p) * (.35 + .65 * wid) * (1 - .55 * wat) : 0, t, .02); au.bp.frequency.setTargetAtTime(420 + 2300 * Math.pow(v, .8) * (1.15 - .6 * wid), t, .03); au.hi.gain.setTargetAtTime(9 - 22 * wat, t, .05);
  if (hand.plop > .0012 && t - au.last > .035) { au.last = t; const o = au.ctx.createOscillator(), g = au.ctx.createGain(), f = 1500 - Math.min(1, hand.plop / .012) * 1050; o.frequency.setValueAtTime(f * .7, t); o.frequency.exponentialRampToValueAtTime(f * 1.7, t + .045); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(.12, t + .004); g.gain.exponentialRampToValueAtTime(.0001, t + .07); o.connect(g); g.connect(au.out); o.start(t); o.stop(t + .08); }
}
$('sound').onclick = () => { const on = $('sound').getAttribute('aria-pressed') !== 'true'; if (on) { if (!au && !soundOn()) return; au.ctx.resume().catch(() => {}); } else if (au) au.ctx.suspend(); $('sound').setAttribute('aria-pressed', on); };
document.addEventListener('visibilitychange', () => { if (!au) return; if (document.hidden) au.ctx.suspend(); else if ($('sound').getAttribute('aria-pressed') === 'true') au.ctx.resume().catch(() => {}); });

/* ---------- sheets ---------- */
const lum = h => { const c = [1, 3, 5].map(i => Math.pow(parseInt(h.substr(i, 2), 16) / 255, 2.2)); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
function setRoom(h) { if (!/^#[0-9a-f]{6}$/i.test(h || '')) return; const r = document.documentElement.style; r.setProperty('--room', h); r.setProperty('--on', lum(h) > .30 ? '#161210' : '#ffffff'); }
function setInks(names) { cur.inks = names; sheet.setInks(names); potRGB = names.map(n => MB.swatch(n, 1.5)); while (potRGB.length < 4) potRGB.push(potRGB[0]); $('fader-ink').querySelector('i').style.background = `linear-gradient(to top,${potRGB.map((c, i) => `rgb(${c}) ${[0, 28, 61, 94][i]}% ${[6, 39, 72, 100][i]}%`)})`; dirty = true; shopInk(); }
function setPaper(name) { cur.paper = name; sheet.setPaper(name, cur.seed); dirty = true; shopInk(); }
const nap = ms => new Promise(r => setTimeout(r, ms));
let token = 0;
async function start(s) {
  if (!sheet) return; const me = ++token; endlessAt = 0; mode = 'swap'; hand.finger = null;
  if (cur && !calm) { board.animate([{ transform: 'none' }, { transform: 'translateY(-125%) rotate(-4deg)' }], { duration: 380, easing: 'cubic-bezier(.5,0,.9,.4)', fill: 'forwards' }); await nap(370); if (me !== token) return; }
  cur = Object.assign({ paper: 'cold press', inks: ['lampblack', 'vermilion', 'ultramarine', 'ochre'], at: [.5, .6], seed: (Math.random() * 1e9) | 0, lines: [], gestures: [] }, s);
  simW = grain(canvas.width); if (sheet.w !== simW) sheet.size(simW, canvas.width); else sheet.clear();
  setRoom(cur.room); setInks(cur.inks); setPaper(cur.paper); rec = []; words = []; pen = 0; recAt = 0; wet = 0; note = cur.note || '';
  hand.leash = faders[8].v * 1.5; hand.useWords = opt.words; hand.tilt = opt.tilt; hand.dry = opt.dry; hand.begin(cur); mode = 'draw'; dirty = true; sheet.draw(); moveFaders();
  if (cur.kind === 'book') store.set('book', cur.i);
  board.getAnimations().forEach(a => a.cancel()); if (!calm && me > 1) board.animate([{ transform: 'translateY(40%) rotate(3deg)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: 'cubic-bezier(.1,.7,.2,1)' });
}
function finish() {
  mode = 'done'; wet = 16 * 60; if (!cur.title) cur.title = titleFrom(cur.gestures); $('live').textContent = `Finished: ${cur.title}. ${cur.sub}.`; if (opt.endless) endlessAt = performance.now() + 7000;
}
function titleFrom(gs) {
  const w = gs.map(g => g.word).filter(Boolean); if (!w.length) return 'Untitled'; let best = ''; for (let k = 0; k < 24; k++) { const i = Math.floor(Math.random() * Math.max(1, w.length - 2)), t = [...new Set(w.slice(i, i + 2 + (k % 2)))].join(' '); if (t.length > best.length && t.length < 30) best = t; } best = best || w[0]; return best[0].toUpperCase() + best.slice(1);
}
const fromBook = i => { const s = MB.SITTINGS[i]; return { kind: 'book', i, title: s.title, sub: `Notebook, sitting ${i + 1} of ${MB.SITTINGS.length}`, paper: s.paper, inks: s.inks.slice(), room: s.room, at: s.at, seed: 1924 + i * 7, gestures: s.gestures, lines: s.gestures.map(MB.writeLine) }; };
const LOOKS = [['cold press', 'lampblack,vermilion,ultramarine,ochre', '#2f5fc0'], ['laid', 'indigo,rose,gamboge,turquoise', '#8c2340'], ['smooth', 'lampblack,persimmon,cerulean,violet', '#d99a1c'], ['kraft', 'sepia,chalk,vermilion,indigo', '#0f4f57'], ['pink', 'lampblack,madder,viridian,lemon', '#43204f'], ['fog', 'indigo,violet,vermilion,chalk', '#c4482e'], ['cold press', 'lampblack,sepia,lampblack,vermilion', '#e2a3ac'], ['smooth', 'ultramarine,rose,lemon,turquoise', '#1b1b3a'], ['kraft', 'lampblack,chalk,cerulean,persimmon', '#7a2f1d'], ['laid', 'sepia,moss,madder,gamboge', '#3d6fa8'], ['pink', 'violet,vermilion,turquoise,lampblack', '#1f3d7a'], ['cold press', 'indigo,persimmon,moss,madder', '#e9b63a'], ['fog', 'lampblack,rose,lemon,ultramarine', '#5b1f3a']];
function sleepwalk() { const seed = (Math.random() * 1e9) | 0, R = MB.rng(seed), l = LOOKS[Math.floor(R() * LOOKS.length)], gs = MB.sleepwalk(MB.SITTINGS, seed, 42 + 22 * R()); return { kind: 'sleep', title: titleFrom(gs), sub: 'Sleepwalking', paper: l[0], inks: l[1].split(','), room: l[2], at: [.2 + .6 * R(), .25 + .75 * R()], seed, gestures: gs, lines: gs.map(MB.writeLine) }; }
function next() { stopLive(); start(++book < MB.SITTINGS.length ? fromBook(book) : sleepwalk()); }
$('next').onclick = next;

/* ---------- live: Claude writes, the brush follows ---------- */
let sample = null, ctl = null;
const PROMPT = word => `You are the hand in an automatic drawing, in the sense the surrealists meant: automatism, André Masson's pen moving before he knew what it was doing. You work a virtual ink brush through raw control values. You never see the sheet, and nothing you write is a position.

Do not plan a picture, describe one, or try to be good. ${word ? `The word whispered to you is "${word}". Start from it and drift away.` : 'Start with the first word that comes.'} Let each line be set off by the one before it: by its sound, its numbers, a slip, a rhyme, a wrong turn. Never go back.

First three lines, in this form:
paper: one of cold press, laid, smooth, kraft, pink, fog
inks: four, separated by commas, from ${Object.keys(MB.PIGMENTS).join(', ')} (the first carries most of the line)
room: a six-digit hex colour for the wall behind the sheet, deep or saturated, never grey

Then 45 to 60 gestures, one per line: nine whole numbers and a murmur, separated by spaces.
length speed bend press width water shake flick ink murmur
length: tenths of a second, 2 to 40
speed: 0 still, 30 slow, 60 quick, 99 violent
bend: 50 straight, lower curls left, higher curls right, 25 or 75 makes rings, 5 or 95 tight coils
press: 0 lifts the brush off and dips it, 99 leans hard
width: 0 a single hair, 25 a pen, 55 a brush, 99 a mop
water: 0 dry and scratchy, 35 inky, 90 a flood that runs
shake: 0 steady, 99 a tremor
flick: 0 none, 99 spatters
ink: 0, 33, 66 or 99 picks one of the four pots, in between loads two at once
murmur: one to three words, or nothing. Its last word pulls the arm toward that word's first letter on an alphabet set around the sheet. Spiky sounds throw corners, round ones curl.

Swing. Use the whole range of every control: long wet slow passages, bursts of four or five very short violent gestures, lifts between them, a stretch that is almost nothing. Hold a thing too long, then drop it. Leave some of the paper alone.

Last line:
title: two to six words out of the murmurs

Write only these lines.`;
const SAY = { not_granted: 'Claude wasn’t allowed to draw. The notebook still works.', sampling_disabled: 'Claude isn’t available on this account. The notebook still works.', rate_limited: 'Claude has hit a usage limit. Try again later.', session_expired: 'Sign in to Claude again, then try once more.', refused: 'Claude wouldn’t start from that word. Try another.' };
function stopLive() { if (ctl) { const c = ctl; ctl = null; c.abort(); if (hand) hand.close(); } $('unleash').textContent = 'Unleash'; }
async function goLive(word) {
  stopLive(); const me = ctl = new AbortController(), time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); $('unleash').textContent = 'Stop';
  const s = { kind: 'live', title: '', sub: `Live, ${time}`, open: true, gestures: [], lines: [], note: 'going under.', at: [.3 + Math.random() * .4, .35 + Math.random() * .55] }; const started = start(s); let pending = '', got = 0;
  const eat = raw => {
    const line = raw.trim(), m = line.match(/^\W{0,3}(paper|inks?|room|title)\W*[:=]\s*(.+?)[\s*`]*$/i); if (!line) return;
    if (m) { const k = m[1].toLowerCase(), v = m[2].trim(); if (k === 'paper') { const p = Object.keys(MB.PAPERS).find(p => v.toLowerCase().includes(p)); if (p) setPaper(p); } else if (k === 'room') { const h = v.match(/#[0-9a-f]{6}/i); if (h) setRoom(cur.room = h[0]); } else if (k === 'title') { cur.title = v.replace(/["“”]/g, '').slice(0, 60); } else { const names = v.toLowerCase().split(/[,;]\s*/).map(x => x.trim()).filter(x => MB.PIGMENTS[x]); if (names.length) { while (names.length < 4) names.push(names[0]); setInks(names.slice(0, 4)); } } return; }
    const g = MB.readLine(line); if (g && got < 140) { got++; note = ''; cur.gestures.push(g); cur.lines.push(MB.writeLine(g)); hand.feed(g); }
  };
  try {
    const lim = sample.limits ? await sample.limits().catch(() => null) : null, tier = lim && lim.modelTiers && lim.modelTiers.includes('inherit') ? 'inherit' : 'default';
    const hear = async ({ delta }) => { pending += delta; await started; if (ctl !== me) return; const l = pending.split('\n'); pending = l.pop(); l.forEach(eat); };
    await sample(PROMPT(word), { cache: false, signal: me.signal, modelTier: tier, effort: 'low', onText: hear }); await started; if (ctl === me && pending.trim()) eat(pending);
    if (ctl === me && !got) note = 'Nothing came. Try again.';
  } catch (e) {
    await started; if (e && e.code === 'cancelled') return; console.warn('live drawing stopped', e && e.code, e && e.message); if (!got) note = SAY[e && e.code] || 'The line to Claude dropped. Try again.'; $('live').textContent = note;
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(e && e.code)) { sample = null; $('unleash').disabled = true; }
  } finally { if (ctl === me) { ctl = null; hand.close(); $('unleash').textContent = 'Unleash'; if (!got) { mode = 'idle'; } } }
}
(async () => { try { sample = window.claude && window.claude.use ? await window.claude.use('sample') : null; } catch { sample = null; } if (sample && sheet) { $('unleash').disabled = false; $('whatlive').hidden = false; } else { $('unleash').hidden = true; $('next').classList.add('main'); } })();
$('unleash').onclick = () => { if (ctl) return stopLive(); open_($('ask')); (matchMedia('(pointer:coarse)').matches ? $('askf').querySelector('.go') : $('word')).focus({ preventScroll: true }); };
$('askx').onclick = () => close_($('ask'));
$('askf').onsubmit = e => { e.preventDefault(); const w = $('word').value.replace(/["\n\r]/g, ' ').trim(); close_($('ask')); goLive(w); };

/* ---------- prints ---------- */
async function makePrint() {
  const W = 1800, M = .125, c = sheet.print(W, M), x = c.getContext('2d'), top = W * 1.25, x0 = W * .055, e = rec.length ? rec[rec.length - 1].t : 1, dark = '#1b1512'; dirty = true;
  try { await document.fonts.load('italic 60px "Old Standard TT"'); } catch {}
  x.globalCompositeOperation = 'multiply'; if (rec.length > 2) { const lane = W * .0088; traceInto(x, t => x0 + t / e * (W - 2 * x0), top + W * .012, lane, lane * 1.9, 0, e, '#1b1512b0', '#d8321a', 2); }
  const y = c.height - W * .030, held = [...new Set(rec.flatMap(r => NAMES.slice(0, 8).filter((_, k) => r.h & (1 << k))))]; x.textBaseline = 'alphabetic'; x.fillStyle = dark;
  const by = held.length ? `Claude, eyes shut, with your hand on ${held.length > 3 ? 'everything' : held.join(' and ').toLowerCase()}` : 'Claude, eyes shut', day = new Date().toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' }), side = `${by}, ${day}`;
  x.font = `400 ${W * .0175}px "Old Standard TT",Georgia,serif`; const sw = x.measureText(side).width; x.fillText(side, W - x0 - sw, y); const t = cur.title || titleFrom(cur.gestures); fit(x, t, 'italic', W * .031, W - 2 * x0 - sw - W * .04); x.fillText(t, x0, y);
  x.globalCompositeOperation = 'source-over'; return c;
}
$('save').onclick = async () => {
  if (!cur || !sheet || mode === 'swap') return; const btn = $('save'); btn.disabled = true;
  try {
    const c = await makePrint(), blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .94)), name = `automatism-${(cur.title || 'print').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}.jpg`;
    const dl = window.claude && window.claude.use ? await window.claude.use('downloads').catch(() => null) : null;
    if (dl) { try { await dl.save({ filename: name, data: blob }); } catch (e) { if (e.code !== 'declined') showPrint(blob); } }
    else if (!window.claude) await keep(blob, name); else showPrint(blob);
  } catch (e) { console.error(e); } btn.disabled = false;
};
async function keep(blob, name) {
  const file = new File([blob], name, { type: 'image/jpeg' });
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; return showPrint(blob); } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function showPrint(blob) { const p = document.createElement('section'); p.className = 'panel'; p.setAttribute('role', 'dialog'); p.setAttribute('aria-label', 'Your print'); const u = URL.createObjectURL(blob); p.innerHTML = '<p>Press and hold the picture, or right-click it, to save it.</p><img alt="The finished print" style="display:block;width:100%;max-width:520px;margin:14px 0"><div class="row"><button type="button">Close</button></div>'; p.querySelector('img').src = u; p.querySelector('button').onclick = () => { p.remove(); URL.revokeObjectURL(u); }; document.body.append(p); p.querySelector('button').focus(); }

/* ---------- workshop ---------- */
let back = null, pot = 0;
function open_(el) { back = document.activeElement; el.hidden = false; }
function close_(el) { el.hidden = true; if (back && back.focus) back.focus({ preventScroll: true }); }
document.addEventListener('keydown', e => { if (e.key === 'Escape') { if (!$('ask').hidden) close_($('ask')); for (const [p, x] of [['work', 'workx'], ['what', 'whatx']]) if (!$(p).hidden) $(x).click(); } });
$('shop').onclick = () => { if (!$('what').hidden) $('whatx').click(); $('score').value = cur ? cur.lines.join('\n') : ''; open_($('work')); $('work').scrollTop = 0; $('shop').setAttribute('aria-expanded', true); $('workx').focus({ preventScroll: true }); };
$('workx').onclick = () => { close_($('work')); $('shop').setAttribute('aria-expanded', false); };
$('whatb').onclick = () => { if (!$('what').hidden) return $('whatx').click(); if (!$('work').hidden) $('workx').click(); open_($('what')); $('what').scrollTop = 0; $('whatb').setAttribute('aria-expanded', true); $('whatx').focus({ preventScroll: true }); };
$('whatx').onclick = () => { close_($('what')); $('whatb').setAttribute('aria-expanded', false); };
const dots = inks => `<span class="dots">${inks.map(n => `<i style="background:rgb(${MB.swatch(n, 1.5)})"></i>`).join('')}</span>`;
$('book').innerHTML = MB.SITTINGS.map((s, i) => `<button type="button" data-i="${i}"><span>${s.title}</span>${dots(s.inks)}</button>`).join('');
$('book').onclick = e => { const b = e.target.closest('button'); if (!b) return; stopLive(); book = +b.dataset.i; $('workx').click(); start(fromBook(book)); };
$('sleep').onclick = () => { stopLive(); $('workx').click(); start(sleepwalk()); };
$('pots').innerHTML = [0, 1, 2, 3].map(i => `<button type="button" data-i="${i}" aria-pressed="${!i}"></button>`).join('');
$('pots').onclick = e => { const b = e.target.closest('button'); if (b) { pot = +b.dataset.i; shopInk(); } };
$('pigs').innerHTML = Object.keys(MB.PIGMENTS).map(n => `<button type="button" data-n="${n}"><i style="background:rgb(${MB.swatch(n, 1.5)})"></i>${n[0].toUpperCase() + n.slice(1)}</button>`).join('');
$('pigs').onclick = e => { const b = e.target.closest('button'); if (b && cur) { const k = cur.inks.slice(); k[pot] = b.dataset.n; setInks(k); } };
$('papers').innerHTML = Object.keys(MB.PAPERS).map(n => `<button type="button" data-n="${n}">${n[0].toUpperCase() + n.slice(1)}</button>`).join('');
$('papers').onclick = e => { const b = e.target.closest('button'); if (b && cur) setPaper(b.dataset.n); };
function shopInk() { if (!cur) return; [...$('pots').children].forEach((b, i) => { b.style.background = `rgb(${MB.swatch(cur.inks[i], 1.5)})`; b.setAttribute('aria-pressed', i === pot); b.setAttribute('aria-label', `Pot ${i + 1}, ${cur.inks[i]}`); }); [...$('pigs').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.n === cur.inks[pot])); [...$('papers').children].forEach(b => b.setAttribute('aria-pressed', b.dataset.n === cur.paper)); }
const SETS = [['pace', 'Pace', 'How fast time runs for the hand.', [[.5, 'Half'], [1, 'Real'], [2, 'Double'], [4, '4×']]], ['dry', 'Drying', 'Slow keeps the sheet wet, so colours run into each other.', 'range', .3, 3], ['tilt', 'Tip the board', 'Wet ink runs further down the sheet.', 'range', 0, 1], ['words', 'Listen to the murmurs', 'Off, the words are said but don’t steer.'], ['latch', 'Faders stay where you leave them', 'Tap a fader’s name to hand it back to Claude.'], ['endless', 'Sheet after sheet', 'Starts the next drawing by itself.'], ['watch', 'Show it being drawn', 'Off, each sheet appears finished.']];
$('sets').innerHTML = SETS.map(([k, n, s, t, a, b]) => Array.isArray(t) ? `<div class="set"><span>${n}</span><small>${s}</small><div class="row" style="grid-column:1/-1;margin:4px 0" id="set-${k}">${t.map(([v, l]) => `<button type="button" data-v="${v}">${l}</button>`).join('')}</div></div>` : t ? `<div class="set"><label for="set-${k}">${n}</label><small>${s}</small><input id="set-${k}" type="range" min="${a}" max="${b}" step=".01"></div>` : `<div class="set"><label for="set-${k}">${n}</label><input id="set-${k}" type="checkbox"><small>${s}</small></div>`).join('');
function applySets() { [...$('set-pace').children].forEach(b => b.setAttribute('aria-pressed', +b.dataset.v === opt.pace)); for (const k of ['dry', 'tilt']) $('set-' + k).value = opt[k]; for (const k of ['words', 'latch', 'endless', 'watch']) $('set-' + k).checked = opt[k]; if (hand) { hand.dry = opt.dry; hand.tilt = opt.tilt; hand.useWords = opt.words; if (!opt.latch) faders.forEach(f => f.id === null && f.drop()); } store.set('settings', opt); }
$('set-pace').onclick = e => { const b = e.target.closest('button'); if (b) { opt.pace = +b.dataset.v; applySets(); } };
for (const k of ['dry', 'tilt']) $('set-' + k).oninput = e => { opt[k] = +e.target.value; applySets(); };
for (const k of ['words', 'latch', 'endless', 'watch']) $('set-' + k).onchange = e => { opt[k] = e.target.checked; if (k === 'endless' && opt.endless && mode === 'done') endlessAt = performance.now() + 1500; applySets(); };
$('drawit').onclick = () => { const gs = $('score').value.split('\n').map(MB.readLine).filter(Boolean); if (!gs.length) { $('score').focus(); return; } stopLive(); $('workx').click(); start({ kind: 'score', title: titleFrom(gs), sub: 'From the score', paper: cur.paper, inks: cur.inks, room: cur.room, at: cur.at, seed: cur.seed, gestures: gs, lines: gs.map(MB.writeLine) }); };
$('copyit').onclick = async () => { try { await navigator.clipboard.writeText($('score').value); $('copyit').textContent = 'Copied'; } catch { $('score').select(); $('copyit').textContent = 'Press copy'; } setTimeout(() => { $('copyit').textContent = 'Copy'; }, 1600); };

/* ---------- the loop ---------- */
let last = 0, acc = 0;
function log() { if (hand.time < recAt) return; recAt = hand.time + 1 / 30; let h = 0; for (let i = 0; i < 8; i++) if (hand.holds[i] !== null) h |= 1 << i; rec.push({ t: hand.time, c: Float32Array.from(hand.out), h }); }
function frame(t) {
  requestAnimationFrame(frame); const real = (t - last) / 1000; last = t; if (!cur || !(real > 0)) return;
  if (!wide && !($('work').hidden && $('what').hidden)) { if (au) au.g.gain.setTargetAtTime(0, au.ctx.currentTime, .02); return; }   // on a phone a panel covers the sheet, so the hand waits
  const dt = Math.min(.05, real); let k = 0;
  const idle = mode === 'draw' && cur.open && !cur.gestures.length;
  if (idle) { if (note.startsWith('going under')) note = 'going under' + '.'.repeat(1 + Math.floor(t / 450) % 3); }
  else if (mode === 'draw') {
    slow = real > .030 && opt.pace <= 1 ? slow + 1 : Math.max(0, slow - .5); if (slow > 80) coarse = true;   // a struggling phone gets a coarser sheet next time
    hurry += (1 - hurry) * Math.min(1, dt / 1.1); const cap = opt.watch ? Math.ceil(opt.pace * hurry) + 2 : 14; acc = opt.watch ? acc + dt * opt.pace * hurry : cap * STEP;
    while (acc >= STEP && k < cap && mode === 'draw') { hand.step(STEP); acc -= STEP; k++; if (hand.said) murmur(hand.said); log(); if (hand.done) finish(); } if (k >= cap) acc = 0;
  } else if (wet > 0) { hand.settle(STEP); wet--; k = 1; }
  const hidden = !opt.watch && mode === 'draw', busy = mode !== 'done' || k || dirty || away < .985 || strip.stale; if ((k || dirty) && !hidden) { sheet.draw(); dirty = false; }
  if (!hidden) moveFaders(); if (busy) { drawStrip(); drawGhost(dt); strip.stale = mode !== 'done'; } drawSound(); if (endlessAt && t > endlessAt && !ctl) { endlessAt = 0; next(); }
}
canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); mode = 'lost'; });
canvas.addEventListener('webglcontextrestored', () => location.reload());

const boot = saved => {
  if (saved && saved.word) $('word').value = saved.word; book = saved && saved.book >= 0 ? saved.book : (store.get('book', -1) + 1) % MB.SITTINGS.length; applySets(); layout(); new ResizeObserver(layout).observe($('stage')); addEventListener('resize', layout); if (!sheet) return;
  start(fromBook(Math.min(book, MB.SITTINGS.length - 1))); requestAnimationFrame(t => { last = t; requestAnimationFrame(frame); }); if (document.fonts) document.fonts.ready.then(layout);
};
const hot = window.claude && window.claude.hot; if (hot && hot.snapshot) hot.snapshot(() => ({ word: $('word').value, book })); if (hot && hot.ready) hot.ready(boot); else boot(hot && hot.data);
if (/[?&]debug\b/.test(location.search)) window.MBapp = { get state() { return { mode, cur, rec, simW, away }; }, hand, sheet, goLive, makePrint, next, start, fake(s) { sample = s; $('unleash').hidden = false; $('unleash').disabled = false; } };
}
