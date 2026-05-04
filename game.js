import * as THREE from "./vendor/three.module.js";

const canvas = document.querySelector("#game-canvas");
const scoreEl = document.querySelector("#score");
const timerEl = document.querySelector("#timer");
const speedEl = document.querySelector("#speed");
const overlay = document.querySelector("#overlay");
const overlayKicker = document.querySelector("#overlay-kicker");
const overlayTitle = document.querySelector("#overlay-title");
const overlayCopy = document.querySelector("#overlay-copy");
const restartButton = document.querySelector("#restart-button");
const hudRestartButton = document.querySelector("#hud-restart-button");
const feedbackEl = document.querySelector("#feedback");

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);
scene.fog = new THREE.Fog(0x000000, 38, 150);

const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: false,
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const camera = new THREE.PerspectiveCamera(66, 1, 0.1, 240);
const clock = new THREE.Clock();
const raycaster = new THREE.Raycaster();
const downVector = new THREE.Vector3(0, -1, 0);

const keys = new Set();
const obstacles = [];
const trackSegments = [];
const trackSurfaces = [];

const state = {
  running: false,
  score: 0,
  elapsed: 0,
  distance: 0,
  speed: 11.5,
  lateralVelocity: 0,
  spawnCursor: -28,
  obstacleId: 0,
  lastSpeedTier: 0,
  audioContext: null,
};

const world = {
  laneLimit: 8,
  slopeAngle: THREE.MathUtils.degToRad(-14),
  ballRadius: 1,
  trackWidth: 21,
  trackLength: 76,
};

const materials = {
  black: new THREE.MeshBasicMaterial({ color: 0x020402 }),
  ball: new THREE.MeshBasicMaterial({ color: 0x020402 }),
  neon: new THREE.LineBasicMaterial({ color: 0x67ff4d }),
  neonDim: new THREE.LineBasicMaterial({ color: 0x2fdc39 }),
  red: new THREE.LineBasicMaterial({ color: 0xff3030 }),
  redFill: new THREE.MeshBasicMaterial({ color: 0x0c0303 }),
  glow: new THREE.MeshBasicMaterial({ color: 0x67ff4d, transparent: true, opacity: 0.34 }),
};

const difficulty = {
  warmupSeconds: 1.5,
  startSpeed: 20,
  gentleSpeed: 38,
  maxSpeed: 84,
};

const ball = new THREE.Mesh(new THREE.SphereGeometry(world.ballRadius, 40, 28), materials.ball);
ball.castShadow = true;
scene.add(ball);

const ballMarker = new THREE.Mesh(
  new THREE.TorusGeometry(0.72, 0.035, 8, 48),
  materials.glow,
);
ballMarker.rotation.x = Math.PI / 2;
ball.add(ballMarker);

const ballWire = new THREE.LineSegments(
  new THREE.WireframeGeometry(new THREE.SphereGeometry(world.ballRadius * 1.01, 16, 10)),
  materials.neon,
);
ball.add(ballWire);

function addLights() {
  const hemi = new THREE.HemisphereLight(0x67ff4d, 0x000000, 0.6);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0x67ff4d, 1.2);
  sun.position.set(-11, 18, 8);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.camera.far = 55;
  sun.shadow.camera.left = -24;
  sun.shadow.camera.right = 24;
  sun.shadow.camera.top = 24;
  sun.shadow.camera.bottom = -24;
  scene.add(sun);
}

function createWireBox(width, height, depth, fillMaterial, lineMaterial) {
  const group = new THREE.Group();
  const geometry = new THREE.BoxGeometry(width, height, depth);
  const fill = new THREE.Mesh(geometry, fillMaterial);
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), lineMaterial);
  group.add(fill, edges);
  return group;
}

function createTrackSegment(index) {
  const group = new THREE.Group();
  const z = -index * world.trackLength;
  group.position.z = z;
  group.rotation.x = world.slopeAngle;

  const slab = new THREE.Mesh(new THREE.BoxGeometry(world.trackWidth, 0.48, world.trackLength), materials.black);
  slab.position.y = -0.34;
  slab.receiveShadow = true;
  group.add(slab);
  trackSurfaces.push(slab);

  const grid = new THREE.GridHelper(world.trackLength, 28, 0x67ff4d, 0x67ff4d);
  grid.material.transparent = true;
  grid.material.opacity = 0.45;
  grid.scale.x = world.trackWidth / world.trackLength;
  grid.position.y = 0.02;
  group.add(grid);

  for (let x = -world.trackWidth / 2 + 1.5; x <= world.trackWidth / 2 - 1.5; x += 2.5) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.09, world.trackLength), materials.glow);
    line.position.set(x, 0.11, 0);
    group.add(line);
  }

  for (let zLine = -world.trackLength / 2; zLine <= world.trackLength / 2; zLine += 4) {
    const line = new THREE.Mesh(new THREE.BoxGeometry(world.trackWidth, 0.09, 0.08), materials.glow);
    line.position.set(0, 0.12, zLine);
    group.add(line);
  }

  for (const x of [-world.trackWidth / 2, world.trackWidth / 2]) {
    const rail = createWireBox(0.34, 1, world.trackLength, materials.black, materials.neon);
    rail.position.set(x, 0.12, 0);
    group.add(rail);
  }

  const centerBeam = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.08, world.trackLength), materials.glow);
  centerBeam.position.y = 0.08;
  group.add(centerBeam);

  for (let i = -3; i <= 3; i += 1) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 0.22), materials.glow);
    stripe.position.set(i % 2 === 0 ? -2.1 : 2.1, 0.09, i * 10);
    stripe.rotation.y = i % 2 === 0 ? -0.52 : 0.52;
    stripe.receiveShadow = true;
    group.add(stripe);
  }

  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 9; i += 1) {
      const width = THREE.MathUtils.randFloat(3.2, 6.4);
      const height = THREE.MathUtils.randFloat(8, 24);
      const depth = THREE.MathUtils.randFloat(5, 10);
      const building = createWireBox(width, height, depth, materials.black, materials.neonDim);
      building.position.set(
        side * THREE.MathUtils.randFloat(14, 27),
        height / 2 - 0.4,
        -world.trackLength / 2 + 6 + i * 8.5 + THREE.MathUtils.randFloat(-1.5, 1.5),
      );
      group.add(building);
    }
  }

  scene.add(group);
  trackSegments.push(group);
}

function createObstacle(z, keepCenterClear = false) {
  const width = THREE.MathUtils.randFloat(1.45, 2.45);
  const height = THREE.MathUtils.randFloat(1.3, 2.25);
  const depth = THREE.MathUtils.randFloat(1.2, 2.1);
  let x = THREE.MathUtils.randFloatSpread(world.laneLimit * 1.72);
  if (keepCenterClear && Math.abs(x) < 3.1) {
    x = (Math.random() < 0.5 ? -1 : 1) * THREE.MathUtils.randFloat(3.4, world.laneLimit * 0.84);
  }

  const body = createWireBox(width, height, depth, materials.redFill, materials.red);

  const y = groundYAtZ(z) + height / 2;
  body.position.set(x, y, z);
  body.rotation.y = THREE.MathUtils.randFloat(-0.22, 0.22);
  body.userData = {
    scored: false,
    radius: Math.max(width, depth) * 0.58 + 0.16,
    id: state.obstacleId,
  };
  state.obstacleId += 1;

  scene.add(body);
  obstacles.push(body);
}

function disposeObstacle(obstacle) {
  obstacle.traverse((child) => {
    if (child.geometry) child.geometry.dispose();
  });
  scene.remove(obstacle);
}

function groundYAtZ(z) {
  return Math.tan(-world.slopeAngle) * z;
}

function resetGame() {
  ensureAudio();
  document.body.classList.remove("crashed", "score-pop");
  canvas.classList.remove("shake");
  for (const obstacle of obstacles.splice(0)) {
    disposeObstacle(obstacle);
  }

  state.running = true;
  state.score = 0;
  state.elapsed = 0;
  state.distance = 0;
  state.speed = difficulty.startSpeed;
  state.lateralVelocity = 0;
  state.spawnCursor = -44;
  state.obstacleId = 0;
  state.lastSpeedTier = 0;

  ball.position.set(0, groundYAtZ(0) + world.ballRadius, 0);
  ball.rotation.set(0, 0, 0);

  for (let i = 0; i < 8; i += 1) {
    createObstacle(state.spawnCursor, i < 2);
    state.spawnCursor -= THREE.MathUtils.randFloat(12, 17);
  }

  scoreEl.textContent = "0";
  timerEl.textContent = "0:00";
  speedEl.textContent = "1.1x";
  showFeedback("Go", false);
  overlay.classList.add("hidden");
}

function endGame() {
  state.running = false;
  document.body.classList.add("crashed");
  showFeedback("Crash", true);
  playLoseSound();
  overlayKicker.textContent = "Run over";
  overlayTitle.textContent = `Score ${state.score}`;
  overlayCopy.textContent = `You lasted ${formatTime(state.elapsed)}. Watch the red blocks, steer early, and try to beat your score.`;
  restartButton.textContent = "Restart";
  overlay.classList.remove("hidden");
}

function updateControls(delta) {
  const steer = Number(keys.has("ArrowRight")) - Number(keys.has("ArrowLeft"));
  const targetVelocity = steer * 16;
  state.lateralVelocity = THREE.MathUtils.damp(state.lateralVelocity, targetVelocity, 13, delta);
  ball.position.x += state.lateralVelocity * delta;
  ball.position.x = THREE.MathUtils.clamp(ball.position.x, -world.laneLimit, world.laneLimit);

  if (keys.has("ArrowUp")) state.speed += 7 * delta;
  if (keys.has("ArrowDown")) state.speed -= 4.4 * delta;
}

function updateTrack() {
  for (const segment of trackSegments) {
    const worldZ = segment.position.z + state.distance;
    if (worldZ > world.trackLength * 1.4) {
      segment.position.z -= world.trackLength * trackSegments.length;
    }
  }
}

function updateObstacles() {
  while (state.spawnCursor > ball.position.z - 170) {
    createObstacle(state.spawnCursor);
    const spacing = THREE.MathUtils.mapLinear(Math.min(state.elapsed, 24), 0, 24, 15, 8);
    state.spawnCursor -= THREE.MathUtils.randFloat(spacing, spacing + 5);
  }

  for (let i = obstacles.length - 1; i >= 0; i -= 1) {
    const obstacle = obstacles[i];
    const relativeZ = obstacle.position.z - ball.position.z;

    if (!obstacle.userData.scored && relativeZ > 2.2) {
      obstacle.userData.scored = true;
      state.score += 1;
      scoreEl.textContent = String(state.score);
      showFeedback("+1", false);
      playScoreSound();
    }

    if (relativeZ > 42) {
      obstacles.splice(i, 1);
      disposeObstacle(obstacle);
    }
  }
}

function collisionCheck() {
  for (const obstacle of obstacles) {
    const dz = Math.abs(obstacle.position.z - ball.position.z);
    if (dz > 2.2) continue;

    const dx = Math.abs(obstacle.position.x - ball.position.x);
    const hitX = dx < obstacle.userData.radius + world.ballRadius * 0.72;
    const hitZ = dz < obstacle.userData.radius + world.ballRadius * 0.46;
    if (hitX && hitZ) return true;
  }

  return false;
}

function updateCamera(delta) {
  const speedLift = THREE.MathUtils.clamp((state.speed - difficulty.startSpeed) / 64, 0, 1);
  const target = new THREE.Vector3(
    ball.position.x * 0.24,
    ball.position.y + 1.8 + speedLift * 0.55,
    ball.position.z + 8.6 + speedLift * 1.1,
  );
  camera.position.lerp(target, 1 - Math.exp(-delta * 7.4));
  camera.lookAt(ball.position.x * 0.3, ball.position.y - 0.7, ball.position.z - 18 - speedLift * 7);
}

function updateBallSurface() {
  raycaster.set(ball.position.clone().add(new THREE.Vector3(0, 12, 0)), downVector);
  const trackHits = raycaster.intersectObjects(trackSurfaces, false);
  const surfaceY = trackHits.length ? trackHits[0].point.y : groundYAtZ(ball.position.z);
  ball.position.y = surfaceY + world.ballRadius;
}

function updateDifficulty(delta) {
  const warmupProgress = Math.min(state.elapsed / difficulty.warmupSeconds, 1);
  const postWarmup = Math.max(state.elapsed - difficulty.warmupSeconds, 0);
  const challengeProgress = 1 - Math.exp(-postWarmup / 6);
  const warmupSpeed = THREE.MathUtils.lerp(
    difficulty.startSpeed,
    difficulty.gentleSpeed,
    warmupProgress,
  );
  const challengeSpeed = THREE.MathUtils.lerp(
    difficulty.gentleSpeed,
    difficulty.maxSpeed,
    challengeProgress,
  );
  const targetSpeed = state.elapsed < difficulty.warmupSeconds ? warmupSpeed : challengeSpeed;
  state.speed = THREE.MathUtils.damp(state.speed, targetSpeed, 4.2, delta);
  state.speed = THREE.MathUtils.clamp(state.speed, difficulty.startSpeed, difficulty.maxSpeed + 6);

  const speedTier = Math.floor((state.speed - difficulty.startSpeed) / 10);
  if (speedTier > state.lastSpeedTier) {
    state.lastSpeedTier = speedTier;
    showFeedback("Speed up", false);
  }
}

function formatTime(seconds) {
  const total = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(total / 60);
  const remaining = String(total % 60).padStart(2, "0");
  return `${minutes}:${remaining}`;
}

function updateHud() {
  timerEl.textContent = formatTime(state.elapsed);
  speedEl.textContent = `${(state.speed / 18).toFixed(1)}x`;
}

function showFeedback(message, isLoss) {
  feedbackEl.textContent = message;
  feedbackEl.classList.toggle("lose", isLoss);
  feedbackEl.classList.remove("show");
  void feedbackEl.offsetWidth;
  feedbackEl.classList.add("show");

  if (isLoss) {
    canvas.classList.remove("shake");
    void canvas.offsetWidth;
    canvas.classList.add("shake");
    return;
  }

  document.body.classList.add("score-pop");
  window.setTimeout(() => document.body.classList.remove("score-pop"), 180);
}

function ensureAudio() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!AudioContext) return;
  if (!state.audioContext) {
    state.audioContext = new AudioContext();
  }
  if (state.audioContext.state === "suspended") {
    state.audioContext.resume();
  }
}

function playTone(frequency, start, duration, volume) {
  const audio = state.audioContext;
  if (!audio) return;

  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, start);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(volume, start + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain);
  gain.connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

function playScoreSound() {
  ensureAudio();
  if (!state.audioContext) return;
  const now = state.audioContext.currentTime;
  playTone(660, now, 0.11, 0.08);
  playTone(990, now + 0.075, 0.13, 0.06);
}

function playLoseSound() {
  ensureAudio();
  if (!state.audioContext) return;
  const now = state.audioContext.currentTime;
  playTone(180, now, 0.22, 0.1);
  playTone(120, now + 0.16, 0.28, 0.08);
}

function animate() {
  const delta = Math.min(clock.getDelta(), 0.033);

  if (state.running) {
    state.elapsed += delta;
    updateControls(delta);
    updateDifficulty(delta);
    const downhillSpeed = state.speed * delta;
    state.distance += downhillSpeed;
    ball.position.z -= downhillSpeed;
    updateBallSurface();

    ball.rotation.x -= downhillSpeed / world.ballRadius;
    ball.rotation.z -= state.lateralVelocity * delta * 0.78;

    updateHud();

    updateTrack();
    updateObstacles();
    if (collisionCheck()) endGame();
  }

  updateCamera(delta);
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

function resize() {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}

function initialize() {
  addLights();
  for (let i = 0; i < 5; i += 1) createTrackSegment(i);

  ball.position.set(0, groundYAtZ(0) + world.ballRadius, 0);
  camera.position.set(0, 9, 15);
  camera.lookAt(0, 1, -12);

  window.addEventListener("resize", resize);
  window.addEventListener("keydown", (event) => {
    if (event.key.startsWith("Arrow")) {
      event.preventDefault();
      keys.add(event.key);
    }

    if ((event.key === "Enter" || event.key === " ") && !state.running) {
      resetGame();
    }
  });
  window.addEventListener("keyup", (event) => keys.delete(event.key));
  restartButton.addEventListener("click", resetGame);
  hudRestartButton.addEventListener("click", resetGame);

  resize();
  animate();
}

initialize();
