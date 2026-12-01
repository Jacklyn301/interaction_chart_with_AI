
type Vec = { x: number; y: number };
type Enemy = { x: number; y: number; r: number; hp: number; speed: number; phase: number };
type Bullet = { x: number; y: number; vx: number; vy: number; life: number };
type Orb = { x: number; y: number; r: number; pulse: number };

const canvas = document.querySelector<HTMLCanvasElement>("#game")!;
const ctx = canvas.getContext("2d")!;
const W = 960, H = 600;
const ui = {
  score: document.querySelector<HTMLElement>("#score")!,
  hp: document.querySelector<HTMLElement>("#hp")!,
  energy: document.querySelector<HTMLElement>("#energy")!,
  wave: document.querySelector<HTMLElement>("#wave")!,
  overlay: document.querySelector<HTMLElement>("#overlay")!,
  overlayTitle: document.querySelector<HTMLElement>("#overlay-title")!,
  overlayText: document.querySelector<HTMLElement>("#overlay-text")!,
  start: document.querySelector<HTMLButtonElement>("#start")!,
  toast: document.querySelector<HTMLElement>("#toast")!,
  upgrade: document.querySelector<HTMLElement>("#upgrade")!,
  upgradeText: document.querySelector<HTMLElement>("#upgrade-text")!,
  upgradeButton: document.querySelector<HTMLButtonElement>("#upgrade-button")!
};

let running = false, gameOver = false, last = 0, elapsed = 0;
let score = 0, hp = 100, energy = 0, wave = 1, kills = 0;
let fireCooldown = 0, spawnClock = 0, toastClock = 0;
let damage = 1, fireRate = 0.22, speed = 245, shield = 0;
let shake = 0;
const keys = new Set<string>();
const bullets: Bullet[] = [], enemies: Enemy[] = [], orbs: Orb[] = [];
const player: Vec = { x: W / 2, y: H / 2 };
const mouse: Vec = { x: W / 2 + 100, y: H / 2 };
let pointerDown = false;

function resizeCanvas(): void {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.max(1, Math.floor(rect.width * dpr));
  canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function clamp(v: number, min: number, max: number): number { return Math.max(min, Math.min(max, v)); }
function rand(min: number, max: number): number { return min + Math.random() * (max - min); }
function dist(a: Vec, b: Vec): number { return Math.hypot(a.x - b.x, a.y - b.y); }
function showToast(message: string): void {
  ui.toast.textContent = message;
  ui.toast.classList.add("show");
  toastClock = 1.5;
}
function updateHUD(): void {
  ui.score.textContent = String(score).padStart(5, "0");
  ui.hp.textContent = `${Math.max(0, Math.ceil(hp))}%`;
  ui.energy.textContent = `${energy}/5`;
  ui.wave.textContent = String(wave).padStart(2, "0");
  ui.hp.style.setProperty("--hp", `${clamp(hp, 0, 100)}%`);
  document.querySelector<HTMLElement>(".hpbar")!.style.setProperty("--hp", `${clamp(hp, 0, 100)}%`);
}
function startGame(): void {
  score = 0; hp = 100; energy = 0; wave = 1; kills = 0;
  damage = 1; fireRate = 0.22; speed = 245; shield = 0;
  elapsed = 0; spawnClock = 0.7; fireCooldown = 0;
  bullets.length = 0; enemies.length = 0; orbs.length = 0;
  player.x = W / 2; player.y = H / 2;
  gameOver = false; running = true;
  ui.overlay.classList.add("hidden");
  ui.upgrade.classList.remove("visible");
  showToast("REACTOR ONLINE // SURVIVE");
  updateHUD();
  last = performance.now();
  requestAnimationFrame(loop);
}
function endGame(): void {
  running = false; gameOver = true;
  ui.overlayTitle.textContent = "SIGNAL LOST";
  ui.overlayText.innerHTML = `Final score <b>${score}</b> · ${kills} mutants neutralized<br>Reactor survived for ${Math.floor(elapsed)} seconds.`;
  ui.start.textContent = "REBOOT SYSTEM";
  ui.overlay.classList.remove("hidden");
}
function spawnEnemy(): void {
  const side = Math.floor(Math.random() * 4);
  const pad = 32;
  const p: Vec = side === 0 ? {x: rand(0,W), y:-pad} :
    side === 1 ? {x:W+pad, y:rand(0,H)} :
    side === 2 ? {x:rand(0,W), y:H+pad} : {x:-pad, y:rand(0,H)};
  const tough = Math.random() < Math.min(.12 + wave * .025, .42);
  enemies.push({ ...p, r: tough ? 19 : 13, hp: tough ? 3 + Math.floor(wave/4) : 1,
    speed: (tough ? 48 : 72) + wave * 5, phase: rand(0, Math.PI*2) });
}
function shoot(): void {
  const dx = mouse.x - player.x, dy = mouse.y - player.y;
  const len = Math.hypot(dx, dy) || 1;
  const spread = damage >= 3 ? [-0.09, 0, 0.09] : [0];
  spread.forEach(a => {
    const angle = Math.atan2(dy, dx) + a;
    bullets.push({ x: player.x + Math.cos(angle)*17, y: player.y + Math.sin(angle)*17,
      vx: Math.cos(angle)*590, vy: Math.sin(angle)*590, life: 1.1 });
  });
}
function collectOrb(index: number): void {
  const orb = orbs[index];
  orbs.splice(index, 1);
  energy++;
  score += 25;
  if (energy >= 5) {
    energy = 0;
    ui.upgradeText.textContent = "Choose your next mutation. Your build, your survival.";
    ui.upgrade.classList.add("visible");
    running = false;
    showToast("MUTATION AVAILABLE");
  } else showToast("+ ATP // ENERGY ACQUIRED");
  updateHUD();
}
function applyUpgrade(): void {
  const upgrades = [
    () => { damage++; showToast("PULSE DAMAGE +1"); },
    () => { fireRate = Math.max(.075, fireRate * .78); showToast("FIRE RATE INCREASED"); },
    () => { speed += 38; showToast("MOTOR PROTEINS OPTIMIZED"); },
    () => { hp = Math.min(100, hp + 35); showToast("MEMBRANE REPAIRED +35"); },
    () => { shield = Math.min(3, shield + 1); showToast("ROS SHIELD CHARGED"); }
  ];
  const names = ["Overclocked pulse", "Synaptic trigger", "Motor protein boost", "Membrane repair", "Antioxidant shield"];
  const pick = Math.floor(Math.random() * upgrades.length);
  upgrades[pick]();
  ui.upgradeButton.textContent = `INSTALL: ${names[pick].toUpperCase()}`;
  ui.upgrade.classList.remove("visible");
  running = true;
  last = performance.now();
  requestAnimationFrame(loop);
  updateHUD();
}
ui.upgradeButton.addEventListener("click", applyUpgrade);
ui.start.addEventListener("click", () => {
  if (!gameOver && ui.overlayTitle.textContent === "SYSTEM PAUSED") {
    ui.overlay.classList.add("hidden");
    running = true; last = performance.now(); requestAnimationFrame(loop);
  } else startGame();
});

window.addEventListener("keydown", e => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if ([" ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) e.preventDefault();
  if (k === "escape" && running) {
    running = false;
    ui.overlayTitle.textContent = "SYSTEM PAUSED";
    ui.overlayText.textContent = "Take a breath, operator. The reactor can wait.";
    ui.start.textContent = "RESUME";
    ui.overlay.classList.remove("hidden");
  } else if (k === "escape" && !running && !gameOver && !ui.upgrade.classList.contains("visible")) {
    ui.overlay.classList.add("hidden"); running = true; last = performance.now(); requestAnimationFrame(loop);
  }
});
window.addEventListener("keyup", e => keys.delete(e.key.toLowerCase()));

function pointerPosition(e: PointerEvent): Vec {
  const rect = canvas.getBoundingClientRect();
  return { x: (e.clientX - rect.left) / rect.width * W, y: (e.clientY - rect.top) / rect.height * H };
}
canvas.addEventListener("pointermove", e => Object.assign(mouse, pointerPosition(e)));
canvas.addEventListener("pointerdown", e => { pointerDown = true; Object.assign(mouse, pointerPosition(e)); canvas.setPointerCapture(e.pointerId); });
window.addEventListener("pointerup", () => pointerDown = false);

function update(dt: number): void {
  elapsed += dt;
  fireCooldown -= dt;
  spawnClock -= dt;
  toastClock -= dt;
  if (toastClock <= 0) ui.toast.classList.remove("show");
  if (elapsed > wave * 19) { wave++; showToast(`THREAT LEVEL ${wave} // INCREASED`); }
  const move = {x:0,y:0};
  if (keys.has("w") || keys.has("arrowup")) move.y--;
  if (keys.has("s") || keys.has("arrowdown")) move.y++;
  if (keys.has("a") || keys.has("arrowleft")) move.x--;
  if (keys.has("d") || keys.has("arrowright")) move.x++;
  const ml = Math.hypot(move.x, move.y) || 1;
  player.x = clamp(player.x + move.x/ml*speed*dt, 18, W-18);
  player.y = clamp(player.y + move.y/ml*speed*dt, 18, H-18);
  if ((pointerDown || keys.has(" ")) && fireCooldown <= 0) { shoot(); fireCooldown = fireRate; }

  if (spawnClock <= 0) {
    spawnEnemy();
    spawnClock = Math.max(.28, 1.05 - wave*.055) * rand(.7, 1.25);
  }
  bullets.forEach(b => { b.x += b.vx*dt; b.y += b.vy*dt; b.life -= dt; });
  for (let i=bullets.length-1;i>=0;i--) if (bullets[i].life<=0 || bullets[i].x<0 || bullets[i].x>W || bullets[i].y<0 || bullets[i].y>H) bullets.splice(i,1);

  enemies.forEach(enemy => {
    const dx=player.x-enemy.x, dy=player.y-enemy.y, d=Math.hypot(dx,dy)||1;
    enemy.x += dx/d*enemy.speed*dt;
    enemy.y += dy/d*enemy.speed*dt;
    enemy.phase += dt*4;
  });
  for (let i=enemies.length-1;i>=0;i--) {
    const e=enemies[i];
    for (let j=bullets.length-1;j>=0;j--) {
      const b=bullets[j];
      if (Math.hypot(e.x-b.x,e.y-b.y)<e.r+4) {
        e.hp -= damage; bullets.splice(j,1); shake = 3;
        if (e.hp<=0) {
          enemies.splice(i,1); kills++; score += 100 + wave*10;
          if (Math.random()<.72) orbs.push({x:e.x,y:e.y,r:7,pulse:rand(0,6)});
        }
        break;
      }
    }
    if (enemies[i] && dist(player,e)<e.r+12) {
      enemies.splice(i,1);
      if (shield>0) { shield--; showToast("SHIELD ABSORBED IMPACT"); }
      else { hp-=12; shake=9; showToast("MEMBRANE DAMAGE -12"); }
      if (hp<=0) { hp=0; updateHUD(); endGame(); return; }
    }
  }
  orbs.forEach(o => o.pulse += dt*4);
  for (let i=orbs.length-1;i>=0;i--) if (dist(player,orbs[i])<22) collectOrb(i);
  updateHUD();
}
function glow(color: string, blur: number): void { ctx.shadowColor=color; ctx.shadowBlur=blur; }
function drawGrid(): void {
  ctx.fillStyle="#070b16"; ctx.fillRect(0,0,W,H);
  ctx.lineWidth=1;
  for(let x=0;x<W;x+=40){ctx.strokeStyle="rgba(0,229,255,.055)";ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
  for(let y=0;y<H;y+=40){ctx.strokeStyle="rgba(255,79,216,.045)";ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
  const grad=ctx.createRadialGradient(W/2,H/2,30,W/2,H/2,470);
  grad.addColorStop(0,"rgba(20,40,75,.10)");grad.addColorStop(1,"rgba(0,0,0,.35)");
  ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
}
function draw(): void {
  ctx.save();
  if(shake>0){ctx.translate(rand(-shake,shake),rand(-shake,shake));shake=Math.max(0,shake-.6);}
  drawGrid();
  // ATP motes
  orbs.forEach(o=>{
    const r=o.r+Math.sin(o.pulse)*1.8;
    glow("#a3ff12",16);ctx.fillStyle="#b8ff4d";ctx.beginPath();ctx.arc(o.x,o.y,r,0,Math.PI*2);ctx.fill();
    ctx.shadowBlur=0;ctx.strokeStyle="rgba(163,255,18,.55)";ctx.beginPath();ctx.arc(o.x,o.y,r+6,0,Math.PI*2);ctx.stroke();
  });
  // Pulse projectiles
  bullets.forEach(b=>{glow("#00e5ff",14);ctx.fillStyle="#bdfaff";ctx.beginPath();ctx.arc(b.x,b.y,3.5,0,Math.PI*2);ctx.fill();});
  // ROS mutants
  enemies.forEach(e=>{
    glow("#ff4fd8",18);
    ctx.fillStyle="#38142f";ctx.strokeStyle="#ff4fd8";ctx.lineWidth=2;
    ctx.beginPath();ctx.arc(e.x,e.y,e.r+Math.sin(e.phase)*1.5,0,Math.PI*2);ctx.fill();ctx.stroke();
    ctx.shadowBlur=0;ctx.fillStyle="#ffd8f7";ctx.beginPath();ctx.arc(e.x-4,e.y-2,2,0,Math.PI*2);ctx.arc(e.x+4,e.y-2,2,0,Math.PI*2);ctx.fill();
    if(e.hp>1){ctx.fillStyle="#ff4fd8";ctx.fillRect(e.x-e.r,e.y-e.r-8,(e.hp/(3+Math.floor(wave/4)))*e.r*2,2);}
  });
  // Player ship
  const angle=Math.atan2(mouse.y-player.y,mouse.x-player.x);
  ctx.save();ctx.translate(player.x,player.y);ctx.rotate(angle);
  glow("#00e5ff",22);
  ctx.fillStyle="#102b40";ctx.strokeStyle="#00e5ff";ctx.lineWidth=2;
  ctx.beginPath();ctx.moveTo(18,0);ctx.lineTo(-12,-11);ctx.lineTo(-7,0);ctx.lineTo(-12,11);ctx.closePath();ctx.fill();ctx.stroke();
  ctx.shadowBlur=0;ctx.fillStyle="#eaffff";ctx.beginPath();ctx.arc(0,0,3,0,Math.PI*2);ctx.fill();
  if(shield>0){ctx.strokeStyle="rgba(163,255,18,.8)";ctx.lineWidth=1.5;ctx.beginPath();ctx.arc(0,0,23,0,Math.PI*2);ctx.stroke();}
  ctx.restore();
  // Aim reticle
  ctx.shadowBlur=8;ctx.strokeStyle="rgba(0,229,255,.7)";ctx.lineWidth=1;
  ctx.beginPath();ctx.arc(mouse.x,mouse.y,9,0,Math.PI*2);ctx.moveTo(mouse.x-14,mouse.y);ctx.lineTo(mouse.x-5,mouse.y);ctx.moveTo(mouse.x+5,mouse.y);ctx.lineTo(mouse.x+14,mouse.y);ctx.moveTo(mouse.x,mouse.y-14);ctx.lineTo(mouse.x,mouse.y-5);ctx.moveTo(mouse.x,mouse.y+5);ctx.lineTo(mouse.x,mouse.y+14);ctx.stroke();
  ctx.restore();
}
function loop(now: number): void {
  if(!running)return;
  const dt=Math.min((now-last)/1000,.033);last=now;
  update(dt);draw();
  if(running)requestAnimationFrame(loop);
}
draw();
