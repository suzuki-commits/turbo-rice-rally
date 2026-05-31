const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");
const overlay = document.querySelector("#overlay");
const startButton = document.querySelector("#startButton");

const keys = new Set();
const taps = new Set();
const TAU = Math.PI * 2;

const track = {
  width: 185,
  points: [
    { x: 200, y: 520 },
    { x: 420, y: 250 },
    { x: 840, y: 220 },
    { x: 1120, y: 420 },
    { x: 1030, y: 760 },
    { x: 670, y: 840 },
    { x: 360, y: 760 }
  ]
};

const world = {
  width: 1320,
  height: 980,
  running: false,
  finished: false,
  time: 0,
  countdown: 0,
  cameraX: 0,
  cameraY: 0,
  shake: 0,
  message: "",
  messageTimer: 0,
  confetti: []
};

const player = {
  x: 205,
  y: 585,
  angle: -0.6,
  speed: 0,
  lap: 1,
  progress: 0,
  checkpoint: 0,
  rank: 4,
  boost: 0,
  drift: 0,
  driftSide: 0,
  item: null,
  itemCooldown: 0,
  offroad: false,
  spin: 0
};

const rivals = [
  { name: "Nori", color: "#50d19b", progress: 0.02, speed: 220, lap: 1, wobble: 0.4 },
  { name: "Miso", color: "#ff6b4a", progress: 0.05, speed: 214, lap: 1, wobble: 1.7 },
  { name: "Kome", color: "#7aa7ff", progress: 0.08, speed: 208, lap: 1, wobble: 3.1 }
];

const pickups = [
  { x: 540, y: 230, taken: 0 },
  { x: 880, y: 280, taken: 0 },
  { x: 1080, y: 540, taken: 0 },
  { x: 850, y: 795, taken: 0 },
  { x: 430, y: 760, taken: 0 }
];

const oil = [
  { x: 690, y: 232, r: 28 },
  { x: 1125, y: 462, r: 32 },
  { x: 610, y: 824, r: 30 }
];

const boosts = [
  { x: 330, y: 405, angle: -0.72 },
  { x: 1010, y: 333, angle: 0.72 },
  { x: 910, y: 792, angle: 2.9 }
];

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(640, Math.floor(rect.width * ratio));
  canvas.height = Math.max(360, Math.floor(rect.height * ratio));
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
}

function view() {
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  return { w: canvas.width / ratio, h: canvas.height / ratio };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function pointAt(progress) {
  const count = track.points.length;
  const scaled = ((progress % 1) + 1) % 1 * count;
  const index = Math.floor(scaled);
  const t = scaled - index;
  const p0 = track.points[index % count];
  const p1 = track.points[(index + 1) % count];
  return { x: lerp(p0.x, p1.x, t), y: lerp(p0.y, p1.y, t) };
}

function nearestTrackPoint(x, y) {
  let best = { distance: Infinity, progress: 0, x: 0, y: 0 };
  const samples = 180;
  for (let i = 0; i < samples; i++) {
    const p = pointAt(i / samples);
    const dx = x - p.x;
    const dy = y - p.y;
    const distance = Math.hypot(dx, dy);
    if (distance < best.distance) best = { distance, progress: i / samples, x: p.x, y: p.y };
  }
  return best;
}

function input(name) {
  if (name === "gas") return keys.has("ArrowUp") || keys.has("KeyW") || keys.has("gas");
  if (name === "brake") return keys.has("ArrowDown") || keys.has("KeyS");
  if (name === "left") return keys.has("ArrowLeft") || keys.has("KeyA") || keys.has("left");
  if (name === "right") return keys.has("ArrowRight") || keys.has("KeyD") || keys.has("right");
  if (name === "drift") return keys.has("Space") || keys.has("drift");
  if (name === "item") return taps.has("KeyE") || taps.has("item");
  return false;
}

function resetRace() {
  Object.assign(player, {
    x: 205,
    y: 585,
    angle: -0.6,
    speed: 0,
    lap: 1,
    progress: 0,
    checkpoint: 0,
    rank: 4,
    boost: 0,
    drift: 0,
    driftSide: 0,
    item: null,
    itemCooldown: 0,
    offroad: false,
    spin: 0
  });
  rivals.forEach((rival, index) => {
    rival.progress = 0.02 + index * 0.03;
    rival.lap = 1;
    rival.speed = [220, 214, 208][index];
  });
  pickups.forEach((pickup) => pickup.taken = 0);
  world.running = true;
  world.finished = false;
  world.time = 0;
  world.countdown = 2.2;
  world.message = "3周勝負!";
  world.messageTimer = 2;
  world.confetti = [];
  overlay.classList.add("hidden");
}

function update(dt) {
  world.time += dt;
  world.shake = Math.max(0, world.shake - dt * 18);
  world.messageTimer = Math.max(0, world.messageTimer - dt);

  pickups.forEach((pickup) => pickup.taken = Math.max(0, pickup.taken - dt));

  if (!world.running || world.finished) return;
  if (world.countdown > 0) {
    world.countdown -= dt;
    updateRivals(dt * 0.35);
    taps.clear();
    return;
  }

  updatePlayer(dt);
  updateRivals(dt);
  updateRank();
  updateCamera(dt);
  taps.clear();
}

function updatePlayer(dt) {
  const near = nearestTrackPoint(player.x, player.y);
  player.offroad = near.distance > track.width * 0.5;

  const traction = player.offroad ? 0.74 : 1;
  const maxForward = player.boost > 0 ? 485 : 345;
  const accel = input("gas") ? 470 : 0;
  const brake = input("brake") ? 620 : 0;

  if (input("gas")) player.speed += accel * dt;
  if (input("brake")) player.speed -= brake * dt;
  if (!input("gas") && !input("brake")) player.speed *= Math.pow(0.45, dt);
  player.speed *= player.offroad ? Math.pow(0.35, dt) : Math.pow(0.95, dt);
  player.speed = clamp(player.speed, -120, maxForward * traction);

  const steerInput = (input("left") ? -1 : 0) + (input("right") ? 1 : 0);
  const steeringPower = (player.speed >= 0 ? 1 : -1) * steerInput * (1.8 + Math.abs(player.speed) / 380);
  player.angle += steeringPower * dt;

  if (input("drift") && Math.abs(player.speed) > 150 && steerInput !== 0) {
    player.drift = clamp(player.drift + dt, 0, 1.15);
    player.driftSide = steerInput;
    player.angle += steerInput * dt * 1.35;
  } else if (player.drift > 0) {
    if (player.drift > 0.62) {
      player.boost = player.drift > 1 ? 1.25 : 0.72;
      world.message = player.drift > 1 ? "スーパーミニターボ!" : "ミニターボ!";
      world.messageTimer = .8;
      world.shake = .6;
    }
    player.drift = 0;
  }

  if (player.spin > 0) {
    player.spin -= dt;
    player.angle += 10 * dt;
    player.speed *= Math.pow(0.07, dt);
  }

  player.boost = Math.max(0, player.boost - dt);
  player.itemCooldown = Math.max(0, player.itemCooldown - dt);
  if (player.boost > 0) player.speed = Math.max(player.speed, 410);

  player.x += Math.cos(player.angle) * player.speed * dt;
  player.y += Math.sin(player.angle) * player.speed * dt;
  player.x = clamp(player.x, 40, world.width - 40);
  player.y = clamp(player.y, 40, world.height - 40);

  const progress = near.progress;
  if (player.progress > .85 && progress < .15) {
    player.lap += 1;
    world.message = player.lap <= 3 ? `${player.lap}周目!` : "FINISH!";
    world.messageTimer = 1.2;
  }
  player.progress = progress;

  if (player.lap > 3) finishRace();
  collectItems();
  useItem();
  hitOil();
  hitBoostPad();
}

function collectItems() {
  for (const pickup of pickups) {
    if (pickup.taken > 0) continue;
    if (Math.hypot(player.x - pickup.x, player.y - pickup.y) < 38) {
      pickup.taken = 5;
      player.item = Math.random() > .44 ? "にぎりターボ" : "味噌バリア";
      world.message = `${player.item} GET`;
      world.messageTimer = 1;
    }
  }
}

function useItem() {
  if (!input("item") || !player.item || player.itemCooldown > 0) return;
  if (player.item === "にぎりターボ") {
    player.boost = 1.45;
    world.shake = .8;
    world.message = "にぎりターボ!";
  } else {
    rivals.forEach((rival) => {
      if (Math.abs((rival.progress + rival.lap) - (player.progress + player.lap)) < .18) {
        rival.speed *= .82;
      }
    });
    world.message = "味噌バリア!";
  }
  world.messageTimer = 1;
  player.item = null;
  player.itemCooldown = .6;
}

function hitOil() {
  for (const puddle of oil) {
    if (Math.hypot(player.x - puddle.x, player.y - puddle.y) < puddle.r && player.spin <= 0) {
      player.spin = .85;
      world.message = "すべった!";
      world.messageTimer = .8;
      world.shake = 1;
    }
  }
}

function hitBoostPad() {
  for (const pad of boosts) {
    if (Math.hypot(player.x - pad.x, player.y - pad.y) < 54) {
      player.boost = Math.max(player.boost, .85);
      player.angle = lerp(player.angle, pad.angle, .08);
    }
  }
}

function updateRivals(dt) {
  rivals.forEach((rival, index) => {
    const speed = rival.speed + Math.sin(world.time * 1.6 + rival.wobble) * 18;
    rival.progress += (speed * dt) / 2900;
    if (rival.progress >= 1) {
      rival.progress -= 1;
      rival.lap += 1;
    }
    const p = pointAt(rival.progress);
    const next = pointAt(rival.progress + .006);
    rival.x = p.x + Math.sin(world.time * 2 + index) * 7;
    rival.y = p.y + Math.cos(world.time * 2.2 + index) * 7;
    rival.angle = Math.atan2(next.y - p.y, next.x - p.x);
  });
}

function updateRank() {
  const scores = [{ id: "player", value: player.lap + player.progress }];
  rivals.forEach((rival, index) => scores.push({ id: index, value: rival.lap + rival.progress }));
  scores.sort((a, b) => b.value - a.value);
  player.rank = scores.findIndex((entry) => entry.id === "player") + 1;
}

function finishRace() {
  world.finished = true;
  world.running = false;
  const result = player.rank === 1 ? "優勝!" : `${player.rank}位フィニッシュ`;
  overlay.querySelector(".tag").textContent = "RESULT";
  overlay.querySelector("h2").textContent = result;
  overlay.querySelector("p:last-of-type").textContent = `タイム ${world.time.toFixed(1)} 秒。もう一度、味噌ベイを攻める?`;
  startButton.textContent = "リトライ";
  overlay.classList.remove("hidden");
  for (let i = 0; i < 90; i++) {
    world.confetti.push({
      x: Math.random() * view().w,
      y: -Math.random() * 240,
      vx: -50 + Math.random() * 100,
      vy: 90 + Math.random() * 180,
      c: ["#ffdf58", "#47d1b7", "#ff6b4a", "#7aa7ff"][i % 4]
    });
  }
}

function updateCamera(dt) {
  const { w, h } = view();
  world.cameraX += (player.x - w / 2 - world.cameraX) * Math.min(1, dt * 6);
  world.cameraY += (player.y - h / 2 - world.cameraY) * Math.min(1, dt * 6);
  world.cameraX = clamp(world.cameraX, 0, world.width - w);
  world.cameraY = clamp(world.cameraY, 0, world.height - h);
}

function draw() {
  const { w, h } = view();
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "#275640";
  ctx.fillRect(0, 0, w, h);

  const shakeX = (Math.random() - .5) * world.shake * 9;
  const shakeY = (Math.random() - .5) * world.shake * 9;
  ctx.save();
  ctx.translate(-world.cameraX + shakeX, -world.cameraY + shakeY);
  drawWorld();
  drawRacers();
  ctx.restore();
  drawHud(w, h);
  drawConfetti(w, h);
}

function drawWorld() {
  drawBackgroundPattern();
  drawTrack("#2e2f2a", track.width + 28);
  drawTrack("#4a4a41", track.width);
  drawTrack("#6f7065", 10, true);
  drawFinishLine();
  drawBoostPads();
  drawOil();
  drawPickups();
}

function drawBackgroundPattern() {
  ctx.fillStyle = "#1d4b36";
  ctx.fillRect(0, 0, world.width, world.height);
  ctx.fillStyle = "rgb(255 255 255 / 6%)";
  for (let x = 0; x < world.width; x += 90) {
    for (let y = 0; y < world.height; y += 70) {
      ctx.beginPath();
      ctx.arc(x + (y % 140), y, 3, 0, TAU);
      ctx.fill();
    }
  }
}

function drawTrack(color, width, dashed = false) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (dashed) ctx.setLineDash([24, 30]);
  ctx.beginPath();
  track.points.forEach((p, i) => {
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  });
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function drawFinishLine() {
  ctx.save();
  ctx.translate(205, 585);
  ctx.rotate(-0.2);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? "#111" : "#fff";
    ctx.fillRect(-38 + i * 10, -86, 10, 172);
  }
  ctx.restore();
}

function drawBoostPads() {
  boosts.forEach((pad) => {
    ctx.save();
    ctx.translate(pad.x, pad.y);
    ctx.rotate(pad.angle);
    ctx.fillStyle = "#ffdf58";
    roundRect(-48, -22, 96, 44, 8);
    ctx.fillStyle = "#ff6b4a";
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-12, -14);
    ctx.lineTo(-12, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  });
}

function drawOil() {
  oil.forEach((puddle) => {
    ctx.fillStyle = "rgb(20 12 24 / 74%)";
    ctx.beginPath();
    ctx.ellipse(puddle.x, puddle.y, puddle.r * 1.25, puddle.r * .7, .3, 0, TAU);
    ctx.fill();
  });
}

function drawPickups() {
  pickups.forEach((pickup, index) => {
    if (pickup.taken > 0) return;
    const y = pickup.y + Math.sin(world.time * 5 + index) * 5;
    ctx.save();
    ctx.translate(pickup.x, y);
    ctx.rotate(world.time * 2);
    ctx.fillStyle = "#fff8e5";
    roundRect(-18, -18, 36, 36, 8);
    ctx.fillStyle = "#18231c";
    ctx.fillRect(-9, -7, 18, 14);
    ctx.restore();
  });
}

function drawRacers() {
  rivals.forEach((rival) => drawKart(rival.x, rival.y, rival.angle, rival.color, rival.name));
  drawKart(player.x, player.y, player.angle, "#ffcf3f", "YOU", true);
}

function drawKart(x, y, angle, color, label, isPlayer = false) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);

  if (isPlayer && player.boost > 0) {
    ctx.fillStyle = "rgb(255 223 88 / 42%)";
    ctx.beginPath();
    ctx.ellipse(-34, 0, 38, 18, 0, 0, TAU);
    ctx.fill();
  }

  ctx.fillStyle = "#111510";
  roundRect(-24, -16, 48, 32, 8);
  ctx.fillStyle = color;
  roundRect(-18, -21, 44, 42, 10);
  ctx.fillStyle = "#fff8e5";
  roundRect(-2, -12, 20, 24, 6);
  ctx.fillStyle = "#10110f";
  ctx.fillRect(14, -26, 12, 9);
  ctx.fillRect(14, 17, 12, 9);
  ctx.fillRect(-25, -24, 12, 10);
  ctx.fillRect(-25, 14, 12, 10);

  if (isPlayer && player.drift > 0) {
    ctx.fillStyle = player.drift > 1 ? "#7aa7ff" : "#ffdf58";
    ctx.beginPath();
    ctx.arc(-20, player.driftSide * 20, 7 + player.drift * 5, 0, TAU);
    ctx.fill();
  }

  ctx.restore();

  ctx.fillStyle = "#fff8e5";
  ctx.font = "900 13px Segoe UI, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(label, x, y - 34);
  ctx.textAlign = "left";
}

function drawHud(w, h) {
  ctx.fillStyle = "rgb(14 17 14 / 82%)";
  roundRect(14, 14, 384, 58, 8);
  ctx.fillStyle = "#fff8e5";
  ctx.font = "950 19px Segoe UI, sans-serif";
  ctx.fillText(`LAP ${Math.min(player.lap, 3)} / 3`, 32, 50);
  ctx.fillStyle = "#ffdf58";
  ctx.fillText(`${player.rank} 位`, 150, 50);
  ctx.fillStyle = "#47d1b7";
  ctx.fillText(`${Math.max(0, player.speed).toFixed(0)} km/h`, 238, 50);

  ctx.fillStyle = "rgb(14 17 14 / 82%)";
  roundRect(w - 230, 14, 216, 58, 8);
  ctx.fillStyle = "#fff8e5";
  ctx.fillText(player.item ? `ITEM ${player.item}` : "ITEM -", w - 212, 50);

  if (world.messageTimer > 0) {
    ctx.fillStyle = "rgb(255 223 88 / 92%)";
    roundRect(w / 2 - 145, 84, 290, 44, 8);
    ctx.fillStyle = "#20100a";
    ctx.textAlign = "center";
    ctx.fillText(world.message, w / 2, 113);
    ctx.textAlign = "left";
  }

  if (world.countdown > 0 && world.running) {
    const text = world.countdown > 1.4 ? "3" : world.countdown > .7 ? "2" : "1";
    ctx.fillStyle = "#fff0a8";
    ctx.font = "950 108px Segoe UI, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(text, w / 2, h / 2);
    ctx.textAlign = "left";
  }

  drawMiniMap(w, h);
}

function drawMiniMap(w, h) {
  const x = w - 190;
  const y = h - 130;
  const s = .11;
  ctx.fillStyle = "rgb(14 17 14 / 72%)";
  roundRect(x - 12, y - 18, 176, 118, 8);
  ctx.strokeStyle = "#7a7d70";
  ctx.lineWidth = 8;
  ctx.beginPath();
  track.points.forEach((p, i) => {
    const px = x + p.x * s;
    const py = y + p.y * s;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.stroke();

  ctx.fillStyle = "#ffcf3f";
  ctx.beginPath();
  ctx.arc(x + player.x * s, y + player.y * s, 5, 0, TAU);
  ctx.fill();
  rivals.forEach((rival) => {
    ctx.fillStyle = rival.color;
    ctx.beginPath();
    ctx.arc(x + rival.x * s, y + rival.y * s, 4, 0, TAU);
    ctx.fill();
  });
}

function drawConfetti(w, h) {
  if (!world.finished || world.confetti.length === 0) return;
  world.confetti.forEach((piece) => {
    piece.x += piece.vx / 60;
    piece.y += piece.vy / 60;
    ctx.fillStyle = piece.c;
    ctx.fillRect(piece.x, piece.y, 7, 12);
    if (piece.y > h + 20) piece.y = -20;
  });
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
  ctx.fill();
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(.033, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(loop);
}

window.addEventListener("keydown", (event) => {
  if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(event.code)) {
    event.preventDefault();
  }
  if (!keys.has(event.code)) taps.add(event.code);
  keys.add(event.code);
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

document.querySelectorAll("[data-hold]").forEach((button) => {
  const value = button.dataset.hold;
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    keys.add(value);
    button.setPointerCapture(event.pointerId);
  });
  button.addEventListener("pointerup", () => keys.delete(value));
  button.addEventListener("pointercancel", () => keys.delete(value));
});

document.querySelectorAll("[data-tap]").forEach((button) => {
  button.addEventListener("pointerdown", (event) => {
    event.preventDefault();
    taps.add(button.dataset.tap);
  });
});

startButton.addEventListener("click", resetRace);
window.addEventListener("resize", resizeCanvas);
resizeCanvas();
requestAnimationFrame(loop);
