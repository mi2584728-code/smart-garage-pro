// Smart Garage Pro - parking simulation for 10 slots.
// Everything below is plain browser JavaScript: no build step, no libraries.

// ---------------------------------------------------------------------------
// Elements and constants
// ---------------------------------------------------------------------------

// The 3D scene canvas and its 2D drawing context
const cv = document.getElementById('scene');
const g = cv.getContext('2d');

// Short helper: element by id
const $ = id => document.getElementById(id);

// Garage rules
const N = 10;          // number of parking slots
const FEE = 15;        // dollars charged per entry
const SPEED = 4.5;     // car speed in garage units per second

// Scene colours
const CYAN = [34, 211, 238];
const GOLD = [250, 214, 90];

// Car body colours, picked at random
const PAINT = [
  [233, 75, 60],
  [242, 193, 78],
  [78, 168, 222],
  [126, 224, 129],
  [199, 125, 255],
  [236, 239, 245],
  [255, 143, 171],
];

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

// slots[i] holds the car parked in slot i, or null when the slot is free
let slots = Array(N).fill(null);

// Every car on screen, including the ones driving in or out
let cars = [];

// Newest first, four lines kept
let log = [];

// Total money collected
let income = 0;

// 1 = night lighting, 0.5 = day lighting
let lit = 1;

// Slot chosen in the dropdown
let target = 0;

// Vertical compression of the floor; a drag on the scene changes it
let squash = 0.44;

// Barrier angle, 0 = closed, about 1.15 = open
let arm = 0;

// Timestamp of the previous animation frame
let last = 0;

// Canvas size in css pixels and the scale from garage units to pixels
let VW = 800;
let VH = 560;
let S = 40;

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------

// Builds a css colour from an rgb array and a brightness factor
const rgb = (c, k) => `rgb(${c[0] * k | 0},${c[1] * k | 0},${c[2] * k | 0})`;

// Isometric projection: garage units on the floor plan to screen pixels
const proj = (x, y, z = 0) => [
  VW / 2 + (x - y) * S * 0.87,
  VH / 2 - 10 * squash * S + (x + y) * S * squash - z * S,
];

// Centre of slot i on the floor plan
const slotPos = i => [1.6 + (i % 5) * 1.7, i < 5 ? 2.3 : 7.7];

// Traces a closed polygon through a list of 3D points
function path(pts) {
  g.beginPath();
  pts.forEach(([x, y, z = 0], i) => {
    const [a, b] = proj(x, y, z);
    if (i) {
      g.lineTo(a, b);
    } else {
      g.moveTo(a, b);
    }
  });
  g.closePath();
}

// Traces and fills a polygon, dimmed by the current light level
function fill(pts, color, k) {
  path(pts);
  g.fillStyle = rgb(color, k * lit);
  g.fill();
}

// Axis aligned rectangle on the floor
const quad = (x1, y1, x2, y2) => path([[x1, y1], [x2, y1], [x2, y2], [x1, y2]]);

// Draws a cuboid from its three visible faces
function box(x, y, z, w, d, h, color) {
  fill([[x, y + d, z], [x + w, y + d, z], [x + w, y + d, z + h], [x, y + d, z + h]], color, 0.55);
  fill([[x + w, y, z], [x + w, y + d, z], [x + w, y + d, z + h], [x + w, y, z + h]], color, 0.78);
  fill([[x, y, z + h], [x + w, y, z + h], [x + w, y + d, z + h], [x, y + d, z + h]], color, 1.15);
}

// ---------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------

// One car: shadow, body, cabin, roof
function drawCar(car) {
  const along = car.dir === 'x';
  const w = along ? 2.1 : 1.2;
  const d = along ? 1.2 : 2.1;

  g.globalAlpha = 0.4;
  quad(car.x - w / 2, car.y - d / 2, car.x + w / 2, car.y + d / 2);
  g.fillStyle = '#000';
  g.fill();
  g.globalAlpha = 1;

  box(car.x - w / 2, car.y - d / 2, 0.06, w, d, 0.34, car.color);
  box(car.x - w * 0.32, car.y - d * 0.26, 0.4, w * 0.64, d * 0.52, 0.26, [58, 76, 104]);
  box(car.x - w * 0.28, car.y - d * 0.22, 0.66, w * 0.56, d * 0.44, 0.06, car.color);
}

// Draws the whole scene
function draw() {
  g.clearRect(0, 0, VW, VH);

  // Background glow
  const glow = g.createRadialGradient(VW / 2, VH / 2, 0, VW / 2, VH / 2, S * 9);
  glow.addColorStop(0, rgb([22, 34, 52], lit));
  glow.addColorStop(1, rgb([9, 13, 22], lit));
  quad(0, 0, 10, 10);
  g.fillStyle = glow;
  g.fill();

  // Neon edge of the floor
  g.save();
  g.strokeStyle = g.shadowColor = rgb(CYAN, lit);
  g.lineWidth = 3;
  g.shadowBlur = 18;
  quad(0, 0, 10, 10);
  g.stroke();
  g.restore();

  // Floor grid
  g.strokeStyle = rgb(CYAN, 0.3 * lit);
  g.lineWidth = 1;
  for (let i = 1; i < 10; i++) {
    path([[i, 0], [i, 10]]);
    g.stroke();
    path([[0, i], [10, i]]);
    g.stroke();
  }

  // Parking slots: gold outline when free, cyan when taken
  slots.forEach((car, i) => {
    const [px, py] = slotPos(i);
    quad(px - 0.7, py - 1.05, px + 0.7, py + 1.05);
    g.fillStyle = rgb([8, 12, 20], lit);
    g.fill();
    g.strokeStyle = rgb(car ? CYAN : GOLD, car ? 0.55 : 0.9);
    g.lineWidth = 2;
    g.stroke();
  });

  // Barrier posts
  [4.1, 5.9].forEach(y => box(0, y, 0, 0.3, 0.3, 1.2, [214, 172, 40]));

  // Striped boom, lifted while a car waits at the entrance
  g.beginPath();
  g.moveTo(...proj(0.15, 4.35, 1.05));
  g.lineTo(...proj(0.15, 4.35 + 1.55 * Math.cos(arm), 1.05 + 1.55 * Math.sin(arm)));
  g.lineWidth = 6;
  g.strokeStyle = '#eef2f5';
  g.stroke();
  g.setLineDash([7, 7]);
  g.strokeStyle = '#d1483c';
  g.stroke();
  g.setLineDash([]);

  // Lamp posts
  [[9.4, 5], [0.7, 0.7]].forEach(([x, y]) => {
    box(x, y, 0, 0.24, 0.24, 1.45, [130, 145, 160]);
    g.beginPath();
    g.arc(...proj(x + 0.12, y + 0.12, 1.55), 5, 0, 7);
    g.fillStyle = rgb([255, 246, 205], lit);
    g.fill();
  });

  // Cars, painted from the back of the scene to the front
  [...cars].sort((a, b) => a.x + a.y - b.x - b.y).forEach(drawCar);
}

// ---------------------------------------------------------------------------
// Panel
// ---------------------------------------------------------------------------

// Rebuilds the counters, dropdown, slot list, log and earnings
function render() {
  const used = slots.filter(Boolean).length;

  const stats = [
    [`${used}/${N}`, 'inside'],
    [N - used, 'free'],
    [used, 'occupied'],
    [cars.length, 'cars'],
  ];
  $('stats').innerHTML = stats
    .map(([v, l]) => `<div class="stat"><b>${v}</b>${l}</div>`)
    .join('');

  $('slot').innerHTML = slots
    .map((c, i) => `<option value="${i}">Slot ${i + 1} - ${c ? c.plate : 'FREE'}</option>`)
    .join('');
  $('slot').value = target;

  $('list').innerHTML = slots
    .map((c, i) => `<li data-i="${i}" class="${c ? 'used' : ''}${i === target ? ' sel' : ''}"><b>Slot ${i + 1}</b><span>${c ? c.plate : 'FREE'}</span></li>`)
    .join('');

  $('log').innerHTML = log
    .map(t => `<li>${t}</li>`)
    .join('');

  $('earn').textContent = '$' + income.toFixed(2);
}

// Writes the status line under the scene
const say = t => $('say').textContent = t;

// Adds a line to the log with the current time, keeping the newest four
function addLog(t) {
  log.unshift(`${t} - ${new Date().toLocaleTimeString('en-GB')}`);
  log = log.slice(0, 4);
}

// The plate typed in the input, cleaned up
const plate = () => $('plate').value.trim().toUpperCase();

// Random plate like KRT-6828
const randPlate = () => String.fromCharCode(...[0, 1, 2].map(() => 65 + Math.random() * 25 | 0)) + '-' + (1000 + Math.random() * 9000 | 0);

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

// Parks a car in the chosen slot
function enter() {
  if (slots[target]) {
    return say(`Slot ${target + 1} is taken`);
  }

  const [px, py] = slotPos(target);
  const car = {
    x: -4,
    y: 5,
    dir: 'x',
    slot: target,
    plate: plate() || randPlate(),
    time: Date.now(),
    color: PAINT[Math.random() * PAINT.length | 0],
    path: [[0.6, 5], [px, 5], [px, py]],
  };

  slots[target] = car;
  cars.push(car);
  income += FEE;
  addLog(`Car Enter -> Slot ${target + 1} - ${car.plate}`);
  say(`${car.plate} entering slot ${target + 1}`);
  render();
  save();
}

// Sends the car in the chosen slot back out
function exit() {
  const car = slots[target];
  if (!car) {
    return say(`Slot ${target + 1} is empty`);
  }

  const [px, py] = slotPos(target);
  slots[target] = null;
  car.leaving = true;
  car.path = [[px, 5], [0.6, 5], [-4, 5]];
  addLog(`Car Exit <- Slot ${target + 1} - ${car.plate}`);
  say(`${car.plate} leaving`);
  render();
  save();
}

// Fills every free slot
function autoEnter() {
  slots.forEach((c, i) => {
    if (!c) {
      target = i;
      enter();
    }
  });
  target = 0;
  render();
  save();
}

// Removes the car whose plate is typed in the input
function remove() {
  const i = slots.findIndex(c => c && c.plate === plate());
  if (i < 0) {
    return say(`No car with plate ${plate() || 'empty'}`);
  }

  const car = slots[i];
  slots[i] = null;
  cars = cars.filter(c => c !== car);
  addLog(`Removed -> Slot ${i + 1} - ${car.plate}`);
  say(`${car.plate} removed`);
  render();
  save();
}

// Clears the garage
function reset() {
  slots = Array(N).fill(null);
  cars = [];
  log = [];
  income = 0;
  target = 0;
  say('Garage reset');
  localStorage.removeItem(KEY);
  $('info').hidden = true;
  if (demo) {
    toggleDemo();
  }
  render();
}

// Switches between night and day lighting
function toggleLight() {
  lit = lit === 1 ? 0.5 : 1;
  $('light').textContent = lit === 1 ? 'Night' : 'Day';
  draw();
}

// Dropdown changed
function pickSlot(e) {
  target = +e.target.value;
  render();
}

// Slot row clicked
function pickRow(e) {
  const li = e.target.closest('li');
  if (!li) {
    return;
  }

  target = +li.dataset.i;
  render();
}

// ---------------------------------------------------------------------------
// Saved garage, presentation mode and the tilt drag
// ---------------------------------------------------------------------------

// Key the garage is saved under in localStorage
const KEY = 'smart-garage-pro';

// Keeps the parked cars, the log and the earnings for the next visit
function save() {
  const saved = slots.map(c => c && [c.plate, c.color, c.time]);
  localStorage.setItem(KEY, JSON.stringify({ saved, log, income }));
}

// Brings the saved garage back after a refresh, cars already in their slots
function load() {
  const data = JSON.parse(localStorage.getItem(KEY) || 'null');
  if (!data) {
    return;
  }
  slots = (data.saved || []).map((car, i) => car && { x: slotPos(i)[0], y: slotPos(i)[1], dir: 'y', slot: i, plate: car[0], color: car[1], time: car[2] || Date.now(), path: [] });
  cars = slots.filter(Boolean);
  log = data.log || [];
  income = data.income || 0;
  say('Garage restored from the last visit');
}

// Presentation mode: the panel steps aside and the scene fills the screen
function present() {
  const on = document.body.classList.toggle('present');
  $('present').textContent = on ? 'Exit' : 'Present';
  fit();
}

// Pointer x where the tilt drag started, and whether a drag is running
let dragX = 0;
let dragging = false;
let moved = false;

function dragStart(e) {
  dragging = true;
  moved = false;
  dragX = e.clientX;
}

function dragMove(e) {
  if (!dragging) {
    return;
  }
  moved = moved || Math.abs(e.clientX - dragX) > 3;
  squash = Math.min(0.52, Math.max(0.30, squash + (e.clientX - dragX) * 0.0012));
  dragX = e.clientX;
  draw();
}

// A press without movement is a tap on the scene, so it picks a car
function dragEnd(e) {
  if (dragging && !moved && e.target === cv) {
    pickCar(e);
  }
  dragging = false;
}

// ---------------------------------------------------------------------------
// Auto demo, help panel and the tapped car
// ---------------------------------------------------------------------------

// Auto demo: cars come and go by themselves so the scene is alive on open
let demo = 0;

function demoStep() {
  const free = slots.map((c, i) => (c ? -1 : i)).filter(i => i >= 0);
  const used = slots.map((c, i) => (c ? i : -1)).filter(i => i >= 0);
  const pool = used.length > 6 ? used : free;
  if (!pool.length) {
    return;
  }
  target = pool[Math.random() * pool.length | 0];
  slots[target] ? exit() : enter();
}

// Starts or stops the automatic demo
function toggleDemo() {
  if (demo) {
    clearInterval(demo);
    demo = 0;
  } else {
    $('plate').value = '';
    demo = setInterval(demoStep, 2400);
  }
  $('demo').textContent = demo ? 'Demo: On' : 'Auto Demo';
  $('demo').classList.toggle('on', !!demo);
}

// Opens or closes the help panel
function help() {
  const box = $('helpbox');
  box.hidden = !box.hidden;
  $('help').classList.toggle('on', !box.hidden);
}

// Opens or closes the about panel
function about() {
  const box = $('about');
  box.hidden = !box.hidden;
  $('aboutbtn').classList.toggle('on', !box.hidden);
}

// Shows the plate, entry time and fee of the car the visitor tapped
function pickCar(e) {
  const box = cv.getBoundingClientRect();
  const x = e.clientX - box.left;
  const y = e.clientY - box.top;
  const near = c => c && Math.hypot(proj(c.x, c.y, 0.35)[0] - x, proj(c.x, c.y, 0.35)[1] - y) < 46;
  const hit = slots.find(near);
  $('info').hidden = !hit;
  if (!hit) {
    return;
  }
  const when = new Date(hit.time).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  $('info').innerHTML = `<b>${hit.plate}</b> &middot; Slot ${hit.slot + 1} &middot; entered ${when} &middot; $${FEE.toFixed(2)}`;
}

// ---------------------------------------------------------------------------
// Animation
// ---------------------------------------------------------------------------

// Moves a car along its path for one frame
function move(car, dt) {
  let step = SPEED * dt;

  while (step > 0 && car.path.length) {
    const [tx, ty] = car.path[0];
    const dx = tx - car.x;
    const dy = ty - car.y;
    const dist = Math.hypot(dx, dy);
    car.dir = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';

    if (dist <= step) {
      car.x = tx;
      car.y = ty;
      car.path.shift();
      step -= dist;
    } else {
      car.x += dx / dist * step;
      car.y += dy / dist * step;
      step = 0;
    }
  }

  if (!car.path.length && car.leaving) {
    car.gone = true;
  }
}

// One animation frame: move the cars, lift the barrier, redraw
function tick(t) {
  const dt = Math.min((t - last) / 1000 || 0, 0.05);
  last = t;

  cars.forEach(c => move(c, dt));
  cars = cars.filter(c => !c.gone);

  const waiting = cars.some(c => c.x < 1.8 && c.y > 3.5 && c.y < 6.5);
  arm += ((waiting ? 1.15 : 0) - arm) * Math.min(1, dt * 5);

  draw();
  requestAnimationFrame(tick);
}

// Fits the canvas to its box, including the screen pixel ratio
function fit() {
  const r = cv.getBoundingClientRect();
  const d = devicePixelRatio || 1;

  VW = r.width;
  VH = r.height;
  S = Math.min(VW / 19.5, VH / 11);
  cv.width = VW * d;
  cv.height = VH * d;
  g.setTransform(d, 0, 0, d, 0, 0);
  draw();
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

// Panel buttons
$('enter').onclick = enter;
$('exit').onclick = exit;
$('auto').onclick = autoEnter;
$('remove').onclick = remove;

// Footer buttons
$('reset').onclick = reset;
$('light').onclick = toggleLight;

// Panel inputs
$('slot').onchange = pickSlot;
$('list').onclick = pickRow;

// Presentation, auto demo, help and the tilt drag on the scene
$('present').onclick = present;
$('demo').onclick = toggleDemo;
$('help').onclick = help;
$('aboutbtn').onclick = about;
cv.addEventListener('pointerdown', dragStart);
cv.addEventListener('pointermove', dragMove);
addEventListener('pointerup', dragEnd);

// Keep the scene sharp when the window changes size
addEventListener('resize', fit);

// First paint: the saved garage first, then the scene
load();
fit();
render();
requestAnimationFrame(tick);
