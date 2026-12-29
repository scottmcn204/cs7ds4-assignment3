const BACKGROUND  = '#0b0b0c';
const PAPAYA = '#FF8000';
const BLUE   = '#47C7FC';
const ASPHALT   = '#26262a';
const KERB_RED   = '#8a0012';
const KERB_WHITE = '#a8a8ad';

const TRACK_W = 18;
const KERB_W = 1;
const KERB_DASH = 20;

const NEUTRAL = '#b8b8bd';
const GAIN_HALF_WINDOW = 1.5;    // seconds either side of a point used to judge who is gaining
const GAIN_THRESHOLD = 2;        // only color gain map if gain is above this

const MUTED_TEXT = '#8a8a90', LABEL_TEXT = '#f2f2f2';
const CHART_W_FRAC = 0.48, CHART_H_FRAC = 0.55;   // chart block fraction of dashboard
const MAP_SHIFT_X = 100;
const TITLE_H = 80;

let norrisCar, piastriCar, weatherData, trackGeo, piastriGeo, norrisGeo, norrisLap, piastriLap;
let trackLL, proj;
let charts;
let chartGeom;
let hover = null;    //  fraction of the lap under the mouse and its spot on the track
const ANIM_SPEED = 1;      // 1 = real time
const ANIM_PAUSE = 1.5;    // seconds both cars wait at the line before anim restart
let animT = 0;
let playing = true;        // false = paused by the button
const HOVER_RADIUS = 30;   // how close the mouse must be to the lap line to count as hovering
let gainState = []; // pos - Nor, neg - Pia

function preload() {
  norrisCar = loadJSON('norris_mexico_2026_fastest_lap_car_data.json');
  piastriCar = loadJSON('piastri_mexico_2026_fastest_lap_car_data.json');
  weatherData = loadJSON('norris_mexico_2026_quali_weather.json');
  trackGeo = loadJSON('mx-1962.geojson');
  norrisGeo = loadJSON('norris_mexico_2026_georeferenced.json');
  piastriGeo = loadJSON('piastri_mexico_2026_georeferenced.json');
  norrisLap = loadJSON('norris_mexico_2026_fastest_quali_lap.json');
  piastriLap = loadJSON('piastri_mexico_2026_fastest_quali_lap.json');
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  norrisCar = Object.values(norrisCar);
  piastriCar = Object.values(piastriCar);
  const feat = trackGeo.features ? trackGeo.features[0] : trackGeo;
  trackLL = feat.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
  buildProjection();
  computeGain();
  buildCharts();
}

// Who is gaining
function computeGain() {
  const kx = Math.cos(radians(19.4));
  const elapsed = (lap, info) => lap.map(p => (Date.parse(p.t) - Date.parse(info.date_start)) / 1000);
  const distance = lap => {
    const d = [0];
    for (let i = 1; i < lap.length; i++) {
      const dx = (lap[i].latlng[1] - lap[i - 1].latlng[1]) * 111320 * kx;
      const dy = (lap[i].latlng[0] - lap[i - 1].latlng[0]) * 110574;
      d.push(d[i - 1] + Math.hypot(dx, dy));
    }
    return d;
  };
  const at = (xs, ys, x) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    let k = 1; while (xs[k] < x) k++;
    return ys[k - 1] + (x - xs[k - 1]) / (xs[k] - xs[k - 1]) * (ys[k] - ys[k - 1]);
  };
  const tN = elapsed(norrisGeo.lap, norrisLap), tP = elapsed(piastriGeo.lap, piastriLap);
  const dN = distance(norrisGeo.lap), dP = distance(piastriGeo.lap);
  // lead at each sample - pos is Norris, neg is Piastri
  const lead = dN.map((d, i) => d - at(tP, dP, tN[i]));
  const nearest = t => tN.reduce((b, x, k) => Math.abs(x - t) < Math.abs(tN[b] - t) ? k : b, 0);
  gainState = tN.map((t, i) => {
    const a = nearest(t - GAIN_HALF_WINDOW), b = nearest(t + GAIN_HALF_WINDOW);
    const rate = (lead[b] - lead[a]) / ((tN[b] - tN[a]) || 1);   // m/s
    return rate > GAIN_THRESHOLD ? 1 : rate < -GAIN_THRESHOLD ? -1 : 0;
  });
}

//  block that holds the charts
function chartRect() {
  const m = 16, w = Math.max(420, width * CHART_W_FRAC), h = Math.max(300, height * CHART_H_FRAC);
  return { x: m, y: height - h - m, w, h };
}

// map projection
function buildProjection() {
  const lat0 = trackLL.reduce((s, p) => s + p[0], 0) / trackLL.length;
  const kx = Math.cos(radians(lat0));
  const xs = trackLL.map(p => p[1] * kx), ys = trackLL.map(p => p[0]);
  const minX = min(xs), maxX = max(xs), minY = min(ys), maxY = max(ys);
  const pad = 40, r = chartRect();
  const left = pad, right = width - pad, top = pad + TITLE_H, bottom = height - pad;   // the track's area: the whole window
  const s = min((right - left) / (maxX - minX), (bottom - top) / (maxY - minY));
  const ox = left + ((right - left) - (maxX - minX) * s) / 2 + MAP_SHIFT_X, oy = top + ((bottom - top) - (maxY - minY) * s) / 2;
  proj = ([lat, lng]) => ({ x: ox + (lng * kx - minX) * s, y: oy + (maxY - lat) * s });
}


function drawTrack() {
  const ctx = drawingContext;
  const P = trackLL.map(proj);
  const n = P.length;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  ctx.save();
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt';
  const path = () => {
    ctx.beginPath();
    const m0 = mid(P[n - 1], P[0]);
    ctx.moveTo(m0.x, m0.y);
    for (let i = 0; i < n; i++) { const m = mid(P[i], P[(i + 1) % n]); ctx.quadraticCurveTo(P[i].x, P[i].y, m.x, m.y); }
    ctx.closePath();
  };
  // kerbs
  ctx.lineWidth = TRACK_W + 2 * KERB_W;
  ctx.strokeStyle = KERB_RED; ctx.setLineDash([]); path(); ctx.stroke();
  ctx.strokeStyle = KERB_WHITE; ctx.setLineDash([KERB_DASH, KERB_DASH]); path(); ctx.stroke();
  // asphalt
  ctx.setLineDash([]); ctx.lineWidth = TRACK_W; ctx.strokeStyle = ASPHALT; path(); ctx.stroke();
  ctx.restore();
  // norris lap, solid colour by who is gaining: papaya = Norris, blue = Piastri, grey = neutral
  strokeWeight(3); noFill();
  for (let i = 1; i < norrisGeo.lap.length; i++) {
    const a = proj(norrisGeo.lap[i - 1].latlng)
    const b = proj(norrisGeo.lap[i].latlng);
    stroke(gainState[i] > 0 ? PAPAYA : gainState[i] < 0 ? BLUE : NEUTRAL);
    line(a.x, a.y, b.x, b.y)
  }
}

// linear interpolation of ys over ascending xs
function interp(xs, ys, x) {
  if (x <= xs[0]) return ys[0];
  const last = xs.length - 1;
  if (x >= xs[last]) return ys[last];
  let k = 1; while (xs[k] < x) k++;
  const w = (x - xs[k - 1]) / ((xs[k] - xs[k - 1]) || 1);
  return ys[k - 1] + w * (ys[k] - ys[k - 1]);
}

// for each location: fraction of lap, seconds, total metres
function profile(geoLap, startIso) {
  const t0 = Date.parse(startIso), kx = Math.cos(radians(19.4)), d = [0], t = [];
  geoLap.forEach((p, i) => {
    t.push((Date.parse(p.t) - t0) / 1000);
    if (i) {
      const dx = (p.latlng[1] - geoLap[i - 1].latlng[1]) * 111320 * kx, dy = (p.latlng[0] - geoLap[i - 1].latlng[0]) * 110574;
      d.push(d[i - 1] + Math.hypot(dx, dy));
    }
  });
  return { f: d.map(v => v / d[d.length - 1]), t, total: d[d.length - 1] };
}

// Distance/time profile for one lap, with times anchored so the lap starts at 0 s and ends at the official lap time.
function anchored(geoLap, lapInfo) {
  const pr = profile(geoLap, lapInfo.date_start), first = pr.t[0], last = pr.t[pr.t.length - 1];
  const sc = lapInfo.lap_duration / (last - first), t0 = Date.parse(lapInfo.date_start);
  return { f: pr.f, t: pr.t.map(s => (s - first) * sc), total: pr.total, mapT: iso => ((Date.parse(iso) - t0) / 1000 - first) * sc };
}
// smoothing disatnce model over a lap - so animation doesnt jump form loc to loc
function distModel(car, info) {
  const t0 = Date.parse(info.date_start), T = info.lap_duration;
  const ct = car.map(c => (Date.parse(c.date) - t0) / 1000), v = car.map(c => c.speed / 3.6);   // m/s
  const t = [0, ...ct, T], sp = [v[0], ...v, v[v.length - 1]], d = [0];                         // pad to the lap's start and end
  for (let i = 1; i < t.length; i++) d.push(d[i - 1] + 0.5 * (sp[i] + sp[i - 1]) * (t[i] - t[i - 1]));
  const f = d.map(x => x / d[d.length - 1]);
  return { t, f, fOf: s => interp(t, f, s), tOf: x => interp(f, t, x) };
}

function buildCharts() {
  const M = { nor: distModel(norrisCar, norrisLap), pia: distModel(piastriCar, piastriLap) };
  const PN = profile(norrisGeo.lap, norrisLap.date_start);        // use norris lap locations for both
  const series = (key, car) => car.map((c, i) => ({
    f: M[key].f[i + 1],
    speed: c.speed, throttle: c.throttle, brake: c.brake, gear: c.n_gear,
  }));
  const A = { nor: anchored(norrisGeo.lap, norrisLap), pia: anchored(piastriGeo.lap, piastriLap) };
  const G = 400, delta = [];
  for (let g = 0; g <= G; g++) {
    const f = g / G;
    delta.push({ f, v: interp(A.pia.f, A.pia.t, f) - interp(A.nor.f, A.nor.t, f) });            // + = Norris ahead
  }
  charts = { nor: series('nor', norrisCar), pia: series('pia', piastriCar), delta, length: PN.total, lapF: PN.f };
  charts.line = { f: PN.f, lat: norrisGeo.lap.map(p => p.latlng[0]), lng: norrisGeo.lap.map(p => p.latlng[1]) };
  charts.model = M;
  charts.duration = Math.max(norrisLap.lap_duration, piastriLap.lap_duration);
}
function drawCharts() {
  const r = chartRect(), top = r.y + 6, bottom = r.y + r.h - 28, left = r.x + 54, right = r.x + r.w - 8, W = right - left;
  const panels = [
    { id: 'delta',    label: 'GAP (s)',        h: 1.3 },
    { id: 'speed',    label: 'SPEED (km/h)',   h: 1.7 },
    { id: 'throttle', label: 'THROTTLE (%)',   h: 0.9 },
    { id: 'brake',    label: 'BRAKE (ON/OFF)',          h: 0.6 },
    { id: 'gear',     label: 'GEAR (num)',           h: 0.9 },
  ];
  const gap = 15, unit = (bottom - top - gap * (panels.length - 1)) / panels.reduce((s, p) => s + p.h, 0);
  const xOf = f => left + f * W;
  chartGeom = { top, bottom, left, right, W, xOf };

  // value ranges
  const all = [...charts.nor, ...charts.pia];
  const dmax = 1.25;
  const dmin = -0.5
  const range = {
    delta: [dmin, dmax], speed: [0, Math.ceil(max(all.map(c => c.speed)) / 50) * 50],
    throttle: [0, 100], brake: [0, 100], gear: [1, Math.max(8, ...all.map(c => c.gear))],
  };
  const step = { delta: 0.5, speed: 50, throttle: 25, brake: 100, gear: 2 };

  let y = top;
  textFont('monospace');
  textSize(10);
  for (const p of panels) {
    const h = p.h * unit, [lo, hi] = range[p.id], yOf = v => y + h - ((v - lo) / (hi - lo)) * h;

    noStroke(); fill('#111113'); rect(left, y, W, h, 3);

    // distance gridlines every 250m
    stroke('#222226'); strokeWeight(1);
    for (let m = 0; m <= charts.length; m += 250) line(xOf(m / charts.length), y, xOf(m / charts.length), y + h);

    // y gridlines and labels
    for (let v = Math.ceil(lo / step[p.id]) * step[p.id]; v <= hi + 1e-9; v += step[p.id]) {
      stroke('#1b1b1f'); strokeWeight(1); line(left, yOf(v), right, yOf(v));
      stroke(MUTED_TEXT); line(left - 4, yOf(v), left, yOf(v));
      noStroke(); fill(MUTED_TEXT); textAlign(RIGHT, CENTER);
      const label =  p.id === 'brake' ? (v === 0 ? 'OFF' : 'ON') : nf(v, 0, p.id === 'delta' ? 2 : 0);
      text(label, left - 8, yOf(v));
    }



    noFill(); strokeWeight(1.5);
    if (p.id === 'delta') {
      stroke('#3a3a40'); line(left, yOf(0), right, yOf(0));
      strokeWeight(2);
      for (let i = 1; i < charts.delta.length; i++) {          // papaya = Norris ahead, blue = Piastri ahead
        const a = charts.delta[i - 1], b = charts.delta[i];
        stroke(b.v >= 0 ? PAPAYA : BLUE); line(xOf(a.f), yOf(a.v), xOf(b.f), yOf(b.v));
      }
    } else {
      for (const [d, col] of [[charts.pia, BLUE], [charts.nor, PAPAYA]]) {
        stroke(col);
        beginShape();
        d.forEach((s, i) => {
          const v = s[p.id];
          if ((p.id === 'gear' || p.id === 'brake') && i) vertex(xOf(s.f), yOf(d[i - 1][p.id])); // step lines
          vertex(xOf(s.f), yOf(v));
        });
        endShape();
      }
    }

    // panel label
    noStroke(); fill(LABEL_TEXT); textSize(10); textAlign(LEFT, TOP); text(p.label, left + 6, y + 4);


    y += h + gap;
  }

  // distance axis
  noStroke(); fill(MUTED_TEXT); textSize(10); textAlign(CENTER, TOP);
  for (let m = 0; m <= charts.length; m += 250) text(m, xOf(m / charts.length), bottom + 6);
  fill(LABEL_TEXT);
  textAlign(RIGHT, TOP); text('DISTANCE (m)', right - 260, bottom + 16);
}

// fraction of map hover is over
function updateHover() {
  hover = null;
  const lap = norrisGeo.lap, F = charts.lapF;
  let best = HOVER_RADIUS;
  for (let i = 1; i < lap.length; i++) {
    const a = proj(lap[i - 1].latlng), b = proj(lap[i].latlng);
    const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
    const t = constrain(((mouseX - a.x) * dx + (mouseY - a.y) * dy) / L2, 0, 1);   // where on segment
    const px = a.x + t * dx, py = a.y + t * dy, d = Math.hypot(mouseX - px, mouseY - py);
    if (d < best) { best = d; hover = { f: F[i - 1] + t * (F[i] - F[i - 1]), x: px, y: py }; }
  }
  cursor(hover ? CROSS : ARROW);
}

// return driver t seconds into lap
function runnerAt(key, t) {
  const f = charts.model[key].fOf(t), L = charts.line;
  return { f, ...proj([interp(L.f, L.lat, f), interp(L.f, L.lng, f)]) };
}

// Both cars driving their lap on the same clock: a dot on the track and a vertical line on the charts for each.
function drawRunners() {
  const g = chartGeom;
  for (const [key, col] of [['pia', BLUE], ['nor', PAPAYA]]) {
    const c = runnerAt(key, animT);
    if (g) { stroke(col); strokeWeight(1.5); line(g.xOf(c.f), g.top, g.xOf(c.f), g.bottom); }
    fill(col); stroke(BACKGROUND); strokeWeight(2); circle(c.x, c.y, 12);
  }
}

function drawHover() {
  if (!hover || !chartGeom) return;
  const g = chartGeom, x = g.xOf(hover.f);
  stroke(LABEL_TEXT); strokeWeight(1); line(x, g.top, x, g.bottom);       // line through all the charts
  noFill(); strokeWeight(2); circle(hover.x, hover.y, 14);                // ring on the track
  const label = Math.round(hover.f * charts.length) + ' m';
  noStroke(); fill(BACKGROUND); rect(x - 22, g.bottom + 4, 44, 14, 2);        // box to cover axis numbers
  fill(LABEL_TEXT); textSize(10); textAlign(CENTER, TOP);
  text(label, x, g.bottom + 6);                                               // distance on axis for line
}

// key in top left under title
const KEY_X = 16, KEY_W = 220;

function drawTitle() {
  fill(LABEL_TEXT); textSize(25); textAlign(LEFT, TOP);  text("Formula 1 Teammate Best Lap Qualifying Comparison", 20, 20);
  fill(MUTED_TEXT); textSize(18); textAlign(LEFT, TOP); text("Mexico City Grand Prix 2026", 20, 50);
}

function drawKey() {
  const x = KEY_X, right = KEY_X + KEY_W;
  let y = TITLE_H + 16;
  noStroke(); textFont('monospace'); textAlign(LEFT, TOP);

  // drivers key
  fill(MUTED_TEXT); textSize(10); text('CARS ON TRACK', x, y); y += 16;
  const drivers = [[PAPAYA, 'Lando Norris', norrisLap.lap_duration], [BLUE, 'Oscar Piastri', piastriLap.lap_duration]];
  for (const [col, name, secs] of drivers) {
    fill(col); circle(x + 5, y + 6, 9);
    fill(LABEL_TEXT); textSize(11); textAlign(LEFT, TOP); text(name, x + 18, y);
    fill(MUTED_TEXT); textAlign(RIGHT, TOP); text(secs + "s", right, y);
    y += 17;
  }
  fill(MUTED_TEXT); textAlign(LEFT, TOP); text('Gap', x + 18, y);
  textAlign(RIGHT, TOP); text('+' + (piastriLap.lap_duration - norrisLap.lap_duration).toFixed(3) + ' s', right, y);
  y += 30;

  // key: colour of the line on the track
  fill(MUTED_TEXT); textSize(10); textAlign(LEFT, TOP); text('LINE ON TRACK', x, y); y += 16;
  const states = [[PAPAYA, 'Norris gaining'], [BLUE, 'Piastri gaining'], [NEUTRAL, 'Neutral']];
  for (const [col, label] of states) {
    stroke(col); strokeWeight(3); line(x, y + 6, x + 12, y + 6);
    noStroke(); fill(LABEL_TEXT); textSize(11); text(label, x + 18, y);
    y += 17;
  }
  y += 100;
  fill(LABEL_TEXT); textSize(10); text('Hover on track to compare to Driver Input Charts', x, y);
}

// drawbuttons
const BTN_W = 60, BTN_H = 30, BTN_GAP = 8;
const buttons = () => ['PLAY', 'PAUSE', 'RESET'].map((label, i) => ({
  label, x: width - 16 - 3 * BTN_W - 2 * BTN_GAP + i * (BTN_W + BTN_GAP), y: 50, w: BTN_W, h: BTN_H,
}));
const buttonAt = (mx, my) => buttons().find(b => mx >= b.x && mx <= b.x + b.w && my >= b.y && my <= b.y + b.h);

function drawControls() {
  textFont('monospace'); textSize(11); textAlign(CENTER, CENTER);
  const over = buttonAt(mouseX, mouseY);
  for (const b of buttons()) {
    const active = (b.label === 'PLAY' && playing) || (b.label === 'PAUSE' && !playing);
    stroke(active ? PAPAYA : ASPHALT); strokeWeight(1);
    fill(ASPHALT);
    rect(b.x, b.y, b.w, b.h, 20);
    noStroke(); fill(active ? PAPAYA : LABEL_TEXT); text(b.label, b.x + b.w / 2, b.y + b.h / 2 + 1);
  }
  if (over) cursor(HAND);
  text("Animation Controls", width - 120, 40);
}

function mousePressed() {
  const b = buttonAt(mouseX, mouseY);
  if (!b) return;
  if (b.label === 'PLAY') playing = true;
  else if (b.label === 'PAUSE') playing = false;
  else animT = 0;                                  // reset
}

function draw() {
  background(BACKGROUND);
  updateHover();
  if (!hover && playing) animT = (animT + deltaTime / 1000 * ANIM_SPEED) % (charts.duration + ANIM_PAUSE);   // hover stop animation
  drawTitle();
  drawTrack();
  drawCharts();
  drawKey();
  drawControls();
  drawRunners();
  drawHover();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  buildProjection();
}
