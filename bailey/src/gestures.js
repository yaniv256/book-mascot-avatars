// Bailey's gestures: each is a run of drawings traced from his clip (TORSO, by clip frame), shown for 1/12 s each as the clip was filmed on twos.
// words: when he says one, the gesture starts a quarter second before it. One plays at a time. eyes: sly = heavy lids, laugh = the happy arcs.
const JAWLINE = [[60, 352], [100, 366], [145, 376], [224, 385], [256, 387], [290, 385], [370, 376], [412, 365], [450, 352]];
const GESTURES = [
  { name: 'wide', eyes: 'laugh', words: /^(everything|everyone|connected|whole|world|huge|amazing|welcome)$/, inn: [84, 216, 218], hold: [220, 226, 232, 238, 232, 226], keep: 1.5, out: [218, 216, 84] },
  // drawn by hand, not traced: one arm up beside the head, the open hand raised. Viewers read it as a wave, so only words that go with a wave start it.
  // the numbers after @: forearm angle in degrees (0 = upright, minus = outward), fingers 0 together .. 1 spread, forearm length (shorter as it swings past, so the hand stays in the picture)
  { name: 'raise', eyes: '', words: /^(hi|hello|hey|question|questions|goodbye|bye)$/, inn: ['@-36,0,.3', '@-17,.6,.72'], hold: ['@-9,1', '@-13,1', '@-9,1', '@-6,1'], keep: 1.4, out: ['@-17,.6,.72', '@-36,0,.3'] },
  { name: 'hips', eyes: '', words: /^(ready|sure|proud|strong|dam|dams)$/, inn: ['#.35', '#.75'], hold: ['#1', '#1', '#.97', '#1'], keep: 1.5, out: ['#.75', '#.35'] } ];
const STEP = 1 / 12, span = (g) => (g.inn.length + g.out.length) * STEP + g.keep;
function gestureAt(g, u) { // the drawing at u seconds into the gesture, and how far the eyes are in it
  if (u < 0 || u >= span(g)) return null; const a = g.inn.length * STEP, b = a + g.keep, eyes = ease(u / (a * .8)) * (1 - ease((u - b) / (g.out.length * STEP)));
  if (u < a) return { f: g.inn[Math.floor(u / STEP)], eyes }; if (u < b) return { f: g.hold[Math.floor((u - a) / (STEP * 2)) % g.hold.length], eyes }; return { f: g.out[Math.min(g.out.length - 1, Math.floor((u - b) / STEP))], eyes }; }
const _paths = {};
function shapes(f) { if (_paths[f]) return _paths[f]; const r = {}; for (const n of ['dark', 'tan', 'fur', 'brown']) { const p = new Path2D(); for (const c of TORSO[f][n]) { c.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); } r[n] = p; } return (_paths[f] = r); }
const COL = { dark: '#2b1509', tan: '#f8c68a', fur: '#ac5627', brown: '#7b3d1c' };
const _p = (pts) => { const p = new Path2D(); pts.forEach((q, i) => (i ? p.lineTo(q[0], q[1]) : p.moveTo(q[0], q[1]))); p.closePath(); return p; };
const CHEST = _p(CORE), HEAD = _p([[-MX, 0], [-MX, 352], ...JAWLINE, [W + MX, 352], [W + MX, 0]]), LEGS = _p([[-MX, 640], [140, 640], [250, 668], [366, 640], [446, 640], [446, 656], [519, 656], [519, 560], [W + MX, 560], [W + MX, H], [-MX, H]]);
const TAILTOP = _p([[509, 560], [509, 591], [519, 595], [519, 664], [W + MX, 664], [W + MX, 560]]);   // from x 519 on the tail is the drawing's; left of it the resting hand hides it there, so that corner is the clip's
// what the resting hand hides in the drawing: the tail's upper left corner, its cut-off scales drawn whole
const CORNER = _p([[466, 594], [478, 593.4], [498, 593], [519, 595], [519, 657], [466, 657]]), SCALES = [[[497, 614], [503, 609], [512, 606.5], [534, 611], [516, 626]], [[467, 637], [478, 628], [489, 623], [506, 632], [477, 654], [467, 650]], [[515, 637], [545, 649], [516, 671], [486, 657]], [[473, 609], [481, 606.5], [490, 607], [484, 612]]].map(_p);
// a closed line through the points, round except where a point is marked as a corner
function _smooth(q) { const p = new Path2D(), n = q.length, t = (i) => { const a = q[(i + n - 1) % n], b = q[i % n], c = q[(i + 1) % n]; return b[2] ? [0, 0] : [(c[0] - a[0]) / 6, (c[1] - a[1]) / 6]; };
  p.moveTo(q[0][0], q[0][1]); for (let i = 0; i < n; i++) { const a = q[i], b = q[(i + 1) % n], u = t(i), v = t((i + 1) % n); p.bezierCurveTo(a[0] + u[0], a[1] + u[1], b[0] - v[0], b[1] - v[1], b[0], b[1]); } p.closePath(); return p; }
const ELBOW = [-14, 468], BODYSIDE = _p([[96, 340], [92, 372], [80, 505], [60, 520], [40, 680], [256, 680], [256, 340]]);
function drawPoint(k, plate, f) { const [deg, up, len = 1] = f.slice(1).split(',').map(Number), a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const R = ([x, y0, m]) => { const y = y0 + (1 - len) * 130 * Math.min(1, Math.max(0, (468 - y0) / 130)), dx = x - ELBOW[0], dy = y - ELBOW[1]; return [ELBOW[0] + dx * c - dy * s, ELBOW[1] + dx * s + dy * c, m]; }, V = (x, y) => [x, y];
  const open = Math.min(1, Math.max(0, -deg / 70)), crook = [24 + 4 * open, 414 - 14 * open];
  const arm = _smooth([[112, 376, 1], [70, 384], crook, R([12, 372]), R([10, 332, 1]), R([-40, 332, 1]), R([-48, 392]), R([-50, 450]), [-34, 492], [10, 508], [58, 506], [84, 494, 1], [112, 440, 1]]);
  // an open hand, four fingers fanned and the thumb out: on a paw this thick a single raised finger is easily misread
  const S = ([x, y, m]) => R([-15 + (x + 15) * (y > 330 ? 1 : 0.88), 338 + (y - 338) * 0.88, m]);
  const F = [[-46, 296, -30, 40], [-29, 284, -12, 50], [-9, 283, 5, 50], [9, 293, 22, 40]], o = 0.45 + 0.55 * up, pts = [S([-40, 338, 1]), S([-53, 316])];
  for (const [x, y, d, l] of F) { const t = d * o * Math.PI / 180, ux = Math.sin(t), uy = -Math.cos(t), L = l * (0.6 + 0.4 * up), w = 9.5; for (const [e, z] of [[-w, 0], [-w, L - 8], [-w * .55, L - 1.5], [w * .55, L - 1.5], [w, L - 8], [w, 0]]) pts.push(S([x + ux * z + uy * -e, y + uy * z + ux * e])); }
  pts.push(S([20, 304]), S([34, 296]), S([45, 291]), S([51, 299]), S([44, 312]), S([28, 326]), S([10, 338, 1])); const hand = _smooth(pts);
  // the body without its arm (the arms-wide drawing's flank), my arm's outline behind it, the arm's fur over the join
  k.save(); k.lineJoin = 'round'; k.strokeStyle = COL.dark; k.lineWidth = 28; k.stroke(arm); k.stroke(hand); k.restore();
  const w = document.createElement('canvas'); w.width = W + 2 * MX; w.height = H; const g = w.getContext('2d'); g.translate(MX, 0); drawTorso(g, plate, 232); k.save(); k.clip(BODYSIDE); k.drawImage(w, -MX, 0); k.restore();
  k.fillStyle = COL.fur; k.fill(arm); k.fillStyle = COL.brown; k.fill(hand);
  const line = (w, ...q) => { k.lineWidth = w; k.beginPath(); const [A, B, C] = q.map(R); k.moveTo(A[0], A[1]); k.quadraticCurveTo(B[0], B[1], C[0], C[1]); k.stroke(); };
  k.fill(_p([[11, 334], [11, 346], [2, 340], [-6, 353], [-15, 341], [-25, 354], [-32, 342], [-41, 350], [-41, 334]].map(R)));   // the hand's dark fur ends in points, as in his drawing
  k.save(); k.strokeStyle = COL.dark; k.lineCap = 'round'; line(5, [-25, 319], [-13, 312], [0, 317]); k.restore();
  // the crease under the arm, as in his resting drawing, and the shoulder's
  k.fillStyle = COL.dark; k.fill(_p([[116, 420], [106, 456], [92, 512], [72, 512], [84, 490], [98, 454]]));
  const head = new Path2D(); head.addPath(HEAD); k.save(); k.clip(head); k.drawImage(plate, 0, 0); k.restore();
  k.save(); k.clip(_p([[255, 0], [W + MX, 0], [W + MX, H], [255, H]])); k.drawImage(plate, 0, 0); k.restore();
  k.save(); k.clip(LEGS); k.clip(_p([[-MX, 0], [256, 0], [256, H], [-MX, H]])); k.drawImage(plate, 0, 0); k.restore(); }
// hands on the hips, drawn by hand: in the clip it is only passed through, the hands on the belly and no daylight under the arms, and nobody read it. '#t': 0 the resting arm .. 1 on the hip.
// Each point is [x, y at rest, x, y on the hip, corner]; the right side is the mirror image.
const HIPARM = [[112, 372, 112, 372, 1], [84, 380, 74, 382], [56, 420, 28, 420], [32, 474, -14, 468], [20, 512, -32, 504], [16, 540, -24, 532], [16, 560, 4, 552], [18, 580, 40, 566], [24, 598, 76, 584, 1], [82, 590, 92, 540, 1], [84, 556, 60, 522], [88, 524, 30, 503], [92, 494, 34, 482], [98, 462, 60, 454], [106, 432, 94, 430], [114, 440, 114, 440, 1]];
const HIPHAND = [[20, 556, 50, 520, 1], [18, 590, 44, 548], [24, 614, 52, 578], [38, 630, 70, 598], [52, 632, 86, 604], [60, 626, 98, 600], [68, 632, 110, 601], [80, 626, 122, 592], [84, 616, 128, 583], [92, 612, 138, 576], [96, 596, 142, 562], [90, 574, 128, 545], [84, 552, 96, 526, 1]];
const HIPTIPS = [[88, 548, 104, 522], [79, 564, 101, 548], [68, 549, 86, 535], [57, 568, 84, 564], [45, 551, 68, 547], [33, 569, 64, 576], [16, 552, 40, 556]], HIPLINES = [[[60, 624, 97, 598], [57, 610, 92, 588], [58, 596, 86, 574]], [[84, 612, 127, 582], [77, 602, 118, 572], [76, 588, 108, 560]]];
function drawHips(k, plate, f) { const t = +f.slice(1), Q = (q) => q.map(([a, b, c, d, m]) => [a + (c - a) * t, b + (d - b) * t, m]), all = (draw) => { for (const side of [1, -1]) { k.save(); if (side < 0) { k.translate(516, 0); k.scale(-1, 1); } draw(); k.restore(); } };
  const flank = _smooth([[123, 408, 1], [111, 444], [96, 486], [86, 532, 1], [60, 532, 1], [64, 496], [82, 452], [102, 428]]);
  const arm = _smooth(Q(HIPARM)), hand = _smooth(Q(HIPHAND)); k.lineJoin = k.lineCap = 'round'; const edge = () => { k.strokeStyle = COL.dark; k.lineWidth = 28; k.stroke(arm); k.stroke(hand); };
  const w = document.createElement('canvas'); w.width = W + 2 * MX; w.height = H; const g = w.getContext('2d'); g.translate(MX, 0); drawTorso(g, plate, 232);
  const low = _p([[-MX, 524], [W + MX, 524], [W + MX, H], [-MX, H]]), mid = _p([[112, 340], [96, 420], [80, 470], [70, 530], [446, 530], [436, 470], [420, 420], [404, 340]]);
  k.save(); k.clip(low); k.drawImage(w, -MX, 0); k.restore(); all(edge); k.save(); k.clip(mid); k.drawImage(w, -MX, 0); k.restore();
  all(() => { k.fillStyle = COL.fur; k.fill(_p([[100, 392], [132, 392], [130, 420], [120, 446], [104, 446]]));   // the arms-wide drawing's own crease goes
    k.fillStyle = COL.dark; k.fill(flank);   // the flank's outline, running up into the crease under the arm
    k.save(); k.clip(_p([[-MX, 490], [170, 490], [170, 680], [-MX, 680]])); edge(); k.restore();   // forearm and hand lie in front of the body
    k.fillStyle = COL.fur; k.fill(arm); k.fillStyle = COL.dark; k.save(); k.clip(_p([[40, 380], [150, 380], [150, 424 + 50 * t], [70, 424 + 50 * t]])); k.fill(flank); k.restore(); k.fillStyle = COL.brown; k.fill(hand); k.fillStyle = COL.fur; const wrist = _p([[10, 500], ...Q([[18, 540, 40, 510]]), ...Q(HIPTIPS).reverse(), [120, 500]]); k.save(); k.clip(hand); k.fill(wrist); k.restore(); k.save(); k.clip(arm); k.clip(wrist); k.strokeStyle = COL.fur; k.lineWidth = 3; k.stroke(hand); k.restore();
    k.strokeStyle = COL.dark; k.lineWidth = 7; for (const l of HIPLINES) { const [a, b, c] = Q(l); k.beginPath(); k.moveTo(a[0], a[1]); k.quadraticCurveTo(b[0], b[1], c[0], c[1]); k.stroke(); } });
  k.save(); k.clip(HEAD); k.drawImage(plate, 0, 0); k.restore(); }
function drawTorso(k, plate, f) { if (typeof f === 'string') return (f[0] === '#' ? drawHips : drawPoint)(k, plate, f);
 // only the arms and the outer fur come from the clip; chest, neck, head, legs and tail stay the drawing's, and every join lies inside plain fur
  const s = shapes(f); for (const [n, c] of [['dark', 'dark'], ['fur', 'fur'], ['tan', 'fur'], ['brown', 'brown']]) { k.fillStyle = COL[c]; k.fill(s[n], 'evenodd'); }
  k.save(); k.globalCompositeOperation = 'destination-out'; k.fill(TAILTOP); k.restore();
  k.fillStyle = COL.dark; k.fill(CORNER); k.fillStyle = '#603a27'; k.save(); k.clip(CORNER); for (const c of SCALES) k.fill(c); k.restore();
  for (const part of [LEGS, CHEST, HEAD]) { k.save(); k.clip(part); k.drawImage(plate, 0, 0); k.restore(); } }
