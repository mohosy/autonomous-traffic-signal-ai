const spawnInput = document.getElementById("spawn");
const aggressionInput = document.getElementById("aggression");
const minGreenInput = document.getElementById("minGreen");
const modeSelect = document.getElementById("mode");
const pauseBtn = document.getElementById("pause");
const injectBtn = document.getElementById("inject");
const resetBtn = document.getElementById("reset");
const metricsEl = document.getElementById("metrics");

const canvas = document.getElementById("sim");
const ctx = canvas.getContext("2d");

const world = { w: 1200, h: 820 };
const stopLine = {
  north: 350,
  south: 470,
  west: 530,
  east: 670
};

let running = true;
let simTime = 0;
let surge = 0;

let vehicles = [];
let idCounter = 1;

let phase = "NS";
let phaseTime = 0;

let throughput = 0;
let totalWait = 0;
let waitSamples = 0;
let maxQueueSeen = 0;

function updateLabels() {
  document.getElementById("spawnValue").textContent = Number(spawnInput.value).toFixed(1);
  document.getElementById("aggressionValue").textContent = Number(aggressionInput.value).toFixed(2);
  document.getElementById("minGreenValue").textContent = minGreenInput.value;
}

function resize() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.floor(rect.width * dpr);
  canvas.height = Math.floor(rect.height * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function laneConfig(dir) {
  if (dir === "north") return { x: world.w * 0.47, y: -25, vx: 0, vy: 1, axis: "y" };
  if (dir === "south") return { x: world.w * 0.53, y: world.h + 25, vx: 0, vy: -1, axis: "y" };
  if (dir === "west") return { x: -25, y: world.h * 0.53, vx: 1, vy: 0, axis: "x" };
  return { x: world.w + 25, y: world.h * 0.47, vx: -1, vy: 0, axis: "x" };
}

function createVehicle(dir) {
  const lane = laneConfig(dir);
  return {
    id: idCounter++,
    dir,
    x: lane.x,
    y: lane.y,
    vx: lane.vx,
    vy: lane.vy,
    speed: 74 + Math.random() * 24,
    wait: 0,
    spawnedAt: simTime,
    passedStop: false
  };
}

function shouldSpawn(dt, dir) {
  const base = Number(spawnInput.value);
  const directionFactor = dir === "north" || dir === "east" ? 1.06 : 0.94;
  const chance = dt * base * directionFactor * 0.95 + surge * dt * 0.25;
  return Math.random() < chance;
}

function spawnTraffic(dt) {
  ["north", "south", "west", "east"].forEach((dir) => {
    if (shouldSpawn(dt, dir)) {
      vehicles.push(createVehicle(dir));
    }
  });

  if (vehicles.length > 1200) {
    vehicles.splice(0, vehicles.length - 1200);
  }

  surge *= 0.97;
}

function queueLengths() {
  const q = { north: 0, south: 0, west: 0, east: 0 };
  vehicles.forEach((v) => {
    if (v.dir === "north" && v.y < stopLine.north && !v.passedStop) q.north += 1;
    if (v.dir === "south" && v.y > stopLine.south && !v.passedStop) q.south += 1;
    if (v.dir === "west" && v.x < stopLine.west && !v.passedStop) q.west += 1;
    if (v.dir === "east" && v.x > stopLine.east && !v.passedStop) q.east += 1;
  });
  return q;
}

function updateSignal(dt) {
  phaseTime += dt;
  const minGreen = Number(minGreenInput.value);

  if (modeSelect.value === "fixed") {
    if (phaseTime >= minGreen + 4) {
      phase = phase === "NS" ? "EW" : "NS";
      phaseTime = 0;
    }
    return;
  }

  const q = queueLengths();
  const nsScore = q.north + q.south * 1.05;
  const ewScore = q.west + q.east * 1.05;

  const aggression = Number(aggressionInput.value);
  const bias = (ewScore - nsScore) * (0.15 + aggression * 0.5);

  if (phaseTime < minGreen) return;

  if (phase === "NS" && bias > 1.7) {
    phase = "EW";
    phaseTime = 0;
  } else if (phase === "EW" && bias < -1.7) {
    phase = "NS";
    phaseTime = 0;
  }
}

function hasGreen(dir) {
  if (dir === "north" || dir === "south") return phase === "NS";
  return phase === "EW";
}

function updateVehicles(dt) {
  const q = queueLengths();
  const queueMax = Math.max(q.north, q.south, q.west, q.east);
  if (queueMax > maxQueueSeen) maxQueueSeen = queueMax;

  vehicles.forEach((v) => {
    let stopped = false;

    if (v.dir === "north" && !v.passedStop && v.y >= stopLine.north && !hasGreen(v.dir)) stopped = true;
    if (v.dir === "south" && !v.passedStop && v.y <= stopLine.south && !hasGreen(v.dir)) stopped = true;
    if (v.dir === "west" && !v.passedStop && v.x >= stopLine.west && !hasGreen(v.dir)) stopped = true;
    if (v.dir === "east" && !v.passedStop && v.x <= stopLine.east && !hasGreen(v.dir)) stopped = true;

    if (stopped) {
      v.wait += dt;
      totalWait += dt;
      waitSamples += 1;
      return;
    }

    v.x += v.vx * v.speed * dt;
    v.y += v.vy * v.speed * dt;

    if (v.dir === "north" && v.y > stopLine.north) v.passedStop = true;
    if (v.dir === "south" && v.y < stopLine.south) v.passedStop = true;
    if (v.dir === "west" && v.x > stopLine.west) v.passedStop = true;
    if (v.dir === "east" && v.x < stopLine.east) v.passedStop = true;
  });

  const before = vehicles.length;
  vehicles = vehicles.filter((v) => v.x > -40 && v.x < world.w + 40 && v.y > -40 && v.y < world.h + 40);
  throughput += before - vehicles.length;
}

function simulate(dt) {
  simTime += dt;
  spawnTraffic(dt);
  updateSignal(dt);
  updateVehicles(dt);
}

function worldToCanvas(p) {
  const sx = canvas.clientWidth / world.w;
  const sy = canvas.clientHeight / world.h;
  return { x: p.x * sx, y: p.y * sy };
}

function drawRoad() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;

  ctx.fillStyle = "#08121c";
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "#2b3443";
  const vx = w * 0.43;
  const vw = w * 0.14;
  const hy = h * 0.43;
  const hh = h * 0.14;

  ctx.fillRect(vx, 0, vw, h);
  ctx.fillRect(0, hy, w, hh);

  ctx.strokeStyle = "#627a95";
  ctx.lineWidth = 2;
  ctx.setLineDash([8, 8]);
  ctx.beginPath();
  ctx.moveTo(w * 0.5, 0);
  ctx.lineTo(w * 0.5, h);
  ctx.moveTo(0, h * 0.5);
  ctx.lineTo(w, h * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawSignalHeads() {
  const s = {
    north: worldToCanvas({ x: world.w * 0.46, y: world.h * 0.41 }),
    south: worldToCanvas({ x: world.w * 0.54, y: world.h * 0.59 }),
    west: worldToCanvas({ x: world.w * 0.41, y: world.h * 0.54 }),
    east: worldToCanvas({ x: world.w * 0.59, y: world.h * 0.46 })
  };

  function drawLamp(p, green) {
    ctx.fillStyle = green ? "#4ad66d" : "#ff6b6b";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
    ctx.fill();
  }

  drawLamp(s.north, phase === "NS");
  drawLamp(s.south, phase === "NS");
  drawLamp(s.west, phase === "EW");
  drawLamp(s.east, phase === "EW");
}

function drawVehicles() {
  vehicles.forEach((v) => {
    const p = worldToCanvas(v);
    ctx.fillStyle = "#81f0c6";
    ctx.fillRect(p.x - 4, p.y - 4, 8, 8);
  });
}

function draw() {
  drawRoad();
  drawSignalHeads();
  drawVehicles();

  ctx.fillStyle = "#d8e7f9";
  ctx.font = "12px Plus Jakarta Sans, sans-serif";
  ctx.fillText(`Phase: ${phase} | phase time: ${phaseTime.toFixed(1)}s`, 12, 20);
}

function updateMetrics() {
  const q = queueLengths();
  const avgWait = waitSamples ? totalWait / waitSamples : 0;
  const throughputRate = throughput / Math.max(1, simTime / 60);

  metricsEl.innerHTML = [
    `<strong>Controller:</strong> ${modeSelect.value === "adaptive" ? "Adaptive AI" : "Fixed Cycle"}`,
    `<strong>Runtime:</strong> ${simTime.toFixed(1)}s`,
    `<strong>Throughput:</strong> ${throughput} vehicles (${throughputRate.toFixed(1)}/min)`,
    `<strong>Avg Wait Sample:</strong> ${avgWait.toFixed(2)} s`,
    `<strong>Queues:</strong> N ${q.north} | S ${q.south} | W ${q.west} | E ${q.east}`,
    `<strong>Max Queue Observed:</strong> ${maxQueueSeen}`
  ].join("<br>");
}

function resetState() {
  vehicles = [];
  idCounter = 1;
  simTime = 0;
  surge = 0;
  phase = "NS";
  phaseTime = 0;
  throughput = 0;
  totalWait = 0;
  waitSamples = 0;
  maxQueueSeen = 0;
}

let last = performance.now();
function frame(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000);
  last = ts;

  if (running) {
    simulate(dt);
  }

  draw();
  updateMetrics();
  requestAnimationFrame(frame);
}

[spawnInput, aggressionInput, minGreenInput].forEach((el) => {
  el.addEventListener("input", updateLabels);
});

pauseBtn.addEventListener("click", () => {
  running = !running;
  pauseBtn.textContent = running ? "Pause" : "Resume";
});

injectBtn.addEventListener("click", () => {
  surge += 3.2;
});

resetBtn.addEventListener("click", resetState);
window.addEventListener("resize", () => {
  resize();
  draw();
});

updateLabels();
resize();
resetState();
requestAnimationFrame((ts) => {
  last = ts;
  requestAnimationFrame(frame);
});
