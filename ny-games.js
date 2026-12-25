(() => {
  'use strict';

  const LED_COLORS = ['#ff2e2e', '#00e676', '#ffea00', '#00b0ff', '#ff4081'];
  const LAST_GAME = { left: null, right: null };

  const POOLS = {
    left: [
      { id: 'tank', title: "LED'li Kartopu Tankı", hint: 'Sürükle: hareket · Dokun / AT: kartopu (1 kez seker!)' },
      { id: 'archery', title: 'Yılbaşı Yay & Rüzgar', hint: 'Aşağı çek ve bırak · Karın açısından rüzgarı oku!' },
      { id: 'defense', title: 'Ağaç Savunması', hint: 'Dokun veya basılı tut · Çam ağacını koru!' }
    ],
    right: [
      { id: 'stack', title: 'Hediye Kulesi', hint: 'Dokun: hediye paketini üst üste bırak!' },
      { id: 'sled', title: 'Kızak Drift', hint: 'Parmağını sağa-sola kaydır · Bacalara otomatik hediye!' },
      { id: 'jetpack', title: 'Jetpack Kardan Adam', hint: 'Dokun: sıcak çikolata jetiyle yüksel!' }
    ]
  };

  let active = null; // { ac, raf, onExit, gameId, side, ctx, canvas, W, H, ... }
  let styleInjected = false;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

  function getBest(id) {
    try { return parseInt(localStorage.getItem('ituok_ny_best_' + id) || '0', 10) || 0; }
    catch (e) { return 0; }
  }
  function setBest(id, score) {
    const prev = getBest(id);
    if (score > prev) {
      try { localStorage.setItem('ituok_ny_best_' + id, String(score)); } catch (e) {}
      return score;
    }
    return prev;
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  function spawnParticles(list, x, y, count, colors, speed = 130, life = 0.55, size = 3.5) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.85);
      list.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        r: size * (0.55 + Math.random() * 0.7),
        life,
        maxLife: life,
        color: colors[i % colors.length]
      });
    }
  }

  function updateAndDrawParticles(ctx, list, dt, grav = 160) {
    for (let i = list.length - 1; i >= 0; i--) {
      const p = list[i];
      p.life -= dt;
      if (p.life <= 0) { list.splice(i, 1); continue; }
      p.vy += grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function updateAndDrawFloats(ctx, list, dt) {
    for (let i = list.length - 1; i >= 0; i--) {
      const f = list[i];
      f.life -= dt;
      if (f.life <= 0) { list.splice(i, 1); continue; }
      f.y -= 42 * dt;
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.life / f.maxLife);
      ctx.font = '800 15px system-ui, -apple-system, sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.65)';
      ctx.strokeText(f.text, f.x, f.y);
      ctx.fillStyle = f.color;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function segCircleHit(x1, y1, x2, y2, cx, cy, r) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    let t = 0;
    if (l2 > 0.0001) t = clamp(((cx - x1) * dx + (cy - y1) * dy) / l2, 0, 1);
    const px = x1 + t * dx, py = y1 + t * dy;
    const d = Math.hypot(cx - px, cy - py);
    return d <= r ? { x: px, y: py, d } : null;
  }

  function resolveCircleRect(cx, cy, r, b) {
    const nx = clamp(cx, b.x, b.x + b.w);
    const ny = clamp(cy, b.y, b.y + b.h);
    const dx = cx - nx, dy = cy - ny;
    const d2 = dx * dx + dy * dy;
    if (d2 >= r * r) return null;
    if (d2 < 0.0001) {
      const dl = cx - b.x, dr = b.x + b.w - cx, dt = cy - b.y, db = b.y + b.h - cy;
      const m = Math.min(dl, dr, dt, db);
      if (m === dl) return { x: b.x - r, y: cy, nx: -1, ny: 0 };
      if (m === dr) return { x: b.x + b.w + r, y: cy, nx: 1, ny: 0 };
      if (m === dt) return { x: cx, y: b.y - r, nx: 0, ny: -1 };
      return { x: cx, y: b.y + b.h + r, nx: 0, ny: 1 };
    }
    const d = Math.sqrt(d2);
    return { x: cx + (dx / d) * (r - d), y: cy + (dy / d) * (r - d), nx: dx / d, ny: dy / d };
  }

  function drawGiftBox(ctx, x, y, w, h, bodyColor, ribColor, ledPhase) {
    roundRectPath(ctx, x, y, w, h, 5);
    ctx.fillStyle = bodyColor;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.4)';
    ctx.stroke();

    ctx.fillStyle = ribColor;
    const rw = Math.max(4, Math.min(10, Math.min(w, h) * 0.2));
    ctx.fillRect(x + w / 2 - rw / 2, y, rw, h);
    ctx.fillRect(x, y + h / 2 - rw / 2, w, rw);

    if (ledPhase !== undefined) {
      const cols = [[x + 4, y + 4], [x + w - 4, y + 4], [x + 4, y + h - 4], [x + w - 4, y + h - 4]];
      cols.forEach((pt, idx) => {
        ctx.fillStyle = LED_COLORS[(Math.floor(ledPhase) + idx) % LED_COLORS.length];
        ctx.beginPath();
        ctx.arc(pt[0], pt[1], 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }

  function drawPineTree(ctx, cx, cy, scale, ledTime, flash) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#5d4037';
    ctx.fillRect(-6, 18, 12, 14);
    const tiers = [
      { y1: -34, y2: -4, hw: 20, c: '#1b5e20' },
      { y1: -16, y2: 12, hw: 26, c: '#2e7d32' },
      { y1: 0, y2: 24, hw: 32, c: '#388e3c' }
    ];
    tiers.forEach(t => {
      ctx.beginPath();
      ctx.moveTo(0, t.y1);
      ctx.lineTo(-t.hw, t.y2);
      ctx.lineTo(t.hw, t.y2);
      ctx.closePath();
      ctx.fillStyle = flash ? '#fff9c4' : t.c;
      ctx.fill();
      ctx.lineWidth = 1.4;
      ctx.strokeStyle = '#0d3b12';
      ctx.stroke();
    });
    const orbs = [[-9, -10], [8, -7], [-15, 6], [0, 3], [14, 7], [-19, 18], [0, 17], [18, 18]];
    orbs.forEach((o, i) => {
      ctx.fillStyle = LED_COLORS[(Math.floor(ledTime) + i) % LED_COLORS.length];
      ctx.beginPath();
      ctx.arc(o[0], o[1], 3.1, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.fillStyle = '#ffd600';
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 8.5 : 3.8;
      const a = (Math.PI / 5) * i - Math.PI / 2;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, -36 + Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, -36 + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function injectStyles() {
    if (styleInjected) return;
    styleInjected = true;
    const st = document.createElement('style');
    st.id = 'ny-games-style';
    st.textContent = `
      #nyGameOverlay {
        position: fixed;
        inset: 0;
        z-index: 420;
        display: flex;
        flex-direction: column;
        background: linear-gradient(180deg, #07142b 0%, #102a52 100%);
        color: #fff;
        font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif;
        touch-action: none;
        user-select: none;
        -webkit-user-select: none;
        overflow: hidden;
      }
      .nyg-topbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 12px;
        background: rgba(5, 12, 26, 0.92);
        border-bottom: 2px solid rgba(255, 214, 0, 0.45);
        flex-shrink: 0;
        transition: box-shadow 0.2s ease, border-color 0.2s ease;
      }
      .nyg-topbar.nyg-led-flash {
        border-bottom-color: #00e676;
        box-shadow: 0 3px 18px rgba(0, 230, 118, 0.8), 0 0 12px rgba(255, 234, 0, 0.8);
      }
      .nyg-title-wrap { min-width: 0; line-height: 1.2; }
      .nyg-title { font-size: 14px; font-weight: 800; color: #ffd600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .nyg-stats { font-size: 11px; color: #cde4ff; }
      .nyg-exit {
        flex-shrink: 0;
        border: none;
        border-radius: 8px;
        padding: 8px 12px;
        background: #dc3545;
        color: #fff;
        font-weight: 800;
        font-size: 12px;
        cursor: pointer;
        touch-action: manipulation;
      }
      .nyg-stage {
        position: relative;
        flex: 1;
        width: 100%;
        overflow: hidden;
      }
      #nyGameCanvas {
        display: block;
        width: 100%;
        height: 100%;
        touch-action: none;
      }
      .nyg-hint {
        position: absolute;
        left: 50%;
        bottom: 10px;
        transform: translateX(-50%);
        background: rgba(0, 0, 0, 0.55);
        color: #eaf4ff;
        padding: 4px 10px;
        border-radius: 99px;
        font-size: 11px;
        white-space: nowrap;
        max-width: 94%;
        overflow: hidden;
        text-overflow: ellipsis;
        pointer-events: none;
      }
      .nyg-fire-btn {
        position: absolute;
        right: 16px;
        bottom: 34px;
        width: 68px;
        height: 68px;
        border-radius: 50%;
        border: 3px solid #fff;
        background: radial-gradient(circle at 35% 30%, #4fc3f7, #0277bd);
        color: #fff;
        font-weight: 900;
        font-size: 15px;
        box-shadow: 0 0 14px rgba(0, 176, 255, 0.85);
        cursor: pointer;
        touch-action: none;
        display: none;
        align-items: center;
        justify-content: center;
      }
      .nyg-fire-btn:active { transform: scale(0.92); }
      .nyg-modal {
        position: absolute;
        inset: 0;
        background: rgba(4, 10, 22, 0.72);
        display: none;
        align-items: center;
        justify-content: center;
        padding: 16px;
      }
      .nyg-card {
        background: #102542;
        border: 2px solid #ffd600;
        border-radius: 14px;
        padding: 20px;
        width: 100%;
        max-width: 300px;
        text-align: center;
        box-shadow: 0 12px 32px rgba(0, 0, 0, 0.5);
      }
      .nyg-card h3 { margin: 0 0 6px; font-size: 20px; color: #ffd600; }
      .nyg-card p { margin: 4px 0 14px; font-size: 14px; color: #e2f1ff; line-height: 1.45; }
      .nyg-btn-row { display: flex; gap: 8px; }
      .nyg-btn {
        flex: 1;
        border: none;
        border-radius: 8px;
        padding: 11px 10px;
        font-weight: 800;
        font-size: 14px;
        cursor: pointer;
        touch-action: manipulation;
      }
      .nyg-btn-play { background: #28a745; color: #fff; }
      .nyg-btn-menu { background: #dc3545; color: #fff; }
    `;
    document.head.appendChild(st);
  }

  /* ==================== OYUN 1: LED'Lİ KARTOPU TANKI ==================== */
  function startTankGame(ui) {
    const { ctx, ac, signal } = ui;
    let W = ui.W, H = ui.H;
    const M = 14, TANK_R = 14, BUL_R = 5.5;
    let score = 0, wave = 1, over = false, tNow = 0;
    let shake = 0, player, enemies = [], bullets = [], boxes = [], particles = [], floats = [];
    let fireCooldown = 0;

    ui.fireBtn.style.display = 'flex';
    ui.setStats('Skor: 0 · Dalga: 1 · ❤️❤️❤️');

    const keys = new Set();
    let movePid = null, joyStartX = 0, joyStartY = 0, joyX = 0, joyY = 0, joyMoved = false, tapStartT = 0;
    let mouseX = W / 2, mouseY = H / 3, hasMouse = false;

    function buildBoxes() {
      boxes = [];
      const bw = clamp(W * 0.14, 42, 68);
      const bh = clamp(H * 0.065, 30, 44);
      const cx = W / 2, cy = H / 2;
      const presets = [
        [cx - bw * 1.9, cy - bh * 1.6], [cx + bw * 0.9, cy - bh * 1.6],
        [cx - bw * 0.5, cy - bh * 0.45],
        [cx - bw * 1.9, cy + bh * 0.9], [cx + bw * 0.9, cy + bh * 0.9]
      ];
      presets.forEach((p, idx) => {
        const bx = clamp(p[0], M + 36, W - M - 36 - bw);
        const by = clamp(p[1], M + 96, H - M - 104 - bh);
        boxes.push({
          x: bx, y: by, w: bw, h: bh,
          body: idx % 2 === 0 ? '#c62828' : '#2e7d32',
          rib: idx % 2 === 0 ? '#ffd600' : '#ffffff'
        });
      });
    }

    function spawnWave(wNum) {
      buildBoxes();
      enemies = [];
      const count = Math.min(6, 1 + wNum);
      for (let i = 0; i < count; i++) {
        const ex = M + 40 + ((W - 2 * M - 80) * (count === 1 ? 0.5 : i / (count - 1)));
        const ey = M + 44 + (i % 2) * 24;
        enemies.push({
          x: ex, y: ey, angle: Math.PI / 2,
          dir: rand(0.3, Math.PI - 0.3), turnT: rand(1.0, 2.2),
          fireT: rand(1.1, 2.5), chargeT: 0,
          speed: 52 + Math.min(48, wNum * 8),
          ledOff: i * 1.3
        });
      }
      if (wNum > 1) floats.push({ x: W / 2, y: H / 2 - 20, text: `DALGA ${wNum}!`, color: '#ffd600', life: 1.1, maxLife: 1.1 });
    }

    function resetAll() {
      score = 0; wave = 1; over = false; bullets = []; particles = []; floats = []; shake = 0;
      player = { x: W / 2, y: H - M - 48, angle: -Math.PI / 2, hp: 3, invuln: 1.0 };
      spawnWave(1);
      updateHud();
    }

    function updateHud() {
      const hearts = '❤️'.repeat(Math.max(0, player.hp)) + '🖤'.repeat(Math.max(0, 3 - player.hp));
      ui.setStats(`Skor: ${score} · D${wave} · ${hearts}`);
    }

    function fireFrom(origin, angle, owner) {
      if (owner === 'p') {
        if (bullets.filter(b => b.owner === 'p').length >= 4) return;
      }
      const sp = owner === 'p' ? 320 : 215 + Math.min(70, wave * 9);
      bullets.push({
        x: origin.x + Math.cos(angle) * (TANK_R + 7),
        y: origin.y + Math.sin(angle) * (TANK_R + 7),
        vx: Math.cos(angle) * sp,
        vy: Math.sin(angle) * sp,
        owner,
        bounces: 0,
        maxBounces: 1
      });
    }

    function fireAuto() {
      if (over || fireCooldown > 0) return;
      let targetAngle = player.angle;
      if (enemies.length > 0) {
        let bestE = enemies[0], bestD = Infinity;
        enemies.forEach(e => {
          const d = dist(player.x, player.y, e.x, e.y);
          if (d < bestD) { bestD = d; bestE = e; }
        });
        targetAngle = Math.atan2(bestE.y - player.y, bestE.x - player.x);
      }
      player.angle = targetAngle;
      fireFrom(player, targetAngle, 'p');
      fireCooldown = 0.22;
    }

    ui.fireBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      fireAuto();
    }, { signal });

    ui.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = ui.canvas.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      if (e.pointerType === 'mouse') {
        mouseX = px; mouseY = py; hasMouse = true;
        if (!over && fireCooldown <= 0) {
          player.angle = Math.atan2(py - player.y, px - player.x);
          fireFrom(player, player.angle, 'p');
          fireCooldown = 0.2;
        }
        return;
      }
      if (movePid === null) {
        movePid = e.pointerId;
        joyStartX = joyX = px; joyStartY = joyY = py;
        joyMoved = false; tapStartT = performance.now();
      }
    }, { signal });

    ui.canvas.addEventListener('pointermove', (e) => {
      const r = ui.canvas.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      if (e.pointerType === 'mouse') { mouseX = px; mouseY = py; hasMouse = true; return; }
      if (e.pointerId === movePid) {
        joyX = px; joyY = py;
        if (Math.hypot(joyX - joyStartX, joyY - joyStartY) > 10) joyMoved = true;
      }
    }, { signal });

    function endPtr(e) {
      if (e.pointerId !== movePid) return;
      const dtTap = performance.now() - tapStartT;
      if (!joyMoved && dtTap < 260 && !over && fireCooldown <= 0) {
        player.angle = Math.atan2(joyStartY - player.y, joyStartX - player.x);
        fireFrom(player, player.angle, 'p');
        fireCooldown = 0.2;
      }
      movePid = null;
    }
    ui.canvas.addEventListener('pointerup', endPtr, { signal });
    ui.canvas.addEventListener('pointercancel', endPtr, { signal });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.key === ' ') fireAuto();
      keys.add(e.key.toLowerCase());
    }, { signal });
    window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });

    function drawTank(obj, hullColor, isPlayer) {
      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.angle);
      if (isPlayer && obj.invuln > 0 && Math.floor(obj.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;

      // Paletler
      ctx.fillStyle = '#1b263b';
      ctx.fillRect(-15, -14, 30, 6);
      ctx.fillRect(-15, 8, 30, 6);
      // Gövde
      roundRectPath(ctx, -13, -10, 26, 20, 5);
      ctx.fillStyle = hullColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke();
      // LED şerit
      const ledIdx = Math.floor(tNow * 6 + (obj.ledOff || 0));
      [[-9, -10], [0, -10], [9, -10], [-9, 10], [0, 10], [9, 10]].forEach((p, i) => {
        ctx.fillStyle = LED_COLORS[(ledIdx + i) % LED_COLORS.length];
        ctx.beginPath();
        ctx.arc(p[0], p[1], 2.2, 0, Math.PI * 2);
        ctx.fill();
      });
      // Namlu
      ctx.fillStyle = '#e0f2fe';
      roundRectPath(ctx, 4, -3.5, 16, 7, 2.5);
      ctx.fill();
      ctx.strokeStyle = '#0d1b2a';
      ctx.stroke();
      // Taret
      ctx.beginPath();
      ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
      ctx.fillStyle = isPlayer ? '#ffd600' : '#ffffff';
      ctx.fill();
      ctx.stroke();
      if (!isPlayer && obj.chargeT > 0) {
        ctx.beginPath();
        ctx.arc(20, 0, 3 + Math.sin(tNow * 30) * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ff5252';
        ctx.fill();
      }
      ctx.restore();
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; buildBoxes(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (fireCooldown > 0) fireCooldown -= dt;
      if (shake > 0) shake = Math.max(0, shake - dt * 28);
      if (player.invuln > 0) player.invuln -= dt;

      if (!over) {
        // Hareket
        let mx = 0, my = 0;
        if (keys.has('w') || keys.has('arrowup')) my -= 1;
        if (keys.has('s') || keys.has('arrowdown')) my += 1;
        if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
        if (keys.has('d') || keys.has('arrowright')) mx += 1;
        if (movePid !== null && joyMoved) {
          const dx = joyX - joyStartX, dy = joyY - joyStartY;
          const d = Math.hypot(dx, dy);
          if (d > 4) { mx = dx / Math.max(40, d); my = dy / Math.max(40, d); }
        }
        const mLen = Math.hypot(mx, my);
        if (mLen > 0.05) {
          const nx = mx / Math.max(1, mLen), ny = my / Math.max(1, mLen);
          player.x += nx * 155 * dt;
          player.y += ny * 155 * dt;
          if (!hasMouse) player.angle = Math.atan2(ny, nx);
        }
        if (hasMouse) player.angle = Math.atan2(mouseY - player.y, mouseX - player.x);

        player.x = clamp(player.x, M + TANK_R, W - M - TANK_R);
        player.y = clamp(player.y, M + TANK_R, H - M - TANK_R);
        boxes.forEach(b => {
          const hit = resolveCircleRect(player.x, player.y, TANK_R, b);
          if (hit) { player.x = hit.x; player.y = hit.y; }
        });

        // Düşmanlar
        enemies.forEach((e, i) => {
          e.turnT -= dt;
          if (e.turnT <= 0) {
            e.dir += rand(-1.4, 1.4);
            e.turnT = rand(0.9, 2.1);
          }
          e.x += Math.cos(e.dir) * e.speed * dt;
          e.y += Math.sin(e.dir) * e.speed * dt;
          if (e.x < M + TANK_R || e.x > W - M - TANK_R) { e.dir = Math.PI - e.dir; e.x = clamp(e.x, M + TANK_R, W - M - TANK_R); }
          if (e.y < M + TANK_R || e.y > H - M - TANK_R) { e.dir = -e.dir; e.y = clamp(e.y, M + TANK_R, H - M - TANK_R); }
          boxes.forEach(b => {
            const hit = resolveCircleRect(e.x, e.y, TANK_R, b);
            if (hit) { e.x = hit.x; e.y = hit.y; e.dir += 1.6; }
          });
          // Birbirinden it
          for (let j = i + 1; j < enemies.length; j++) {
            const o = enemies[j];
            const d = dist(e.x, e.y, o.x, o.y);
            if (d < TANK_R * 2.1 && d > 0.1) {
              const push = (TANK_R * 2.1 - d) * 0.5;
              const ux = (o.x - e.x) / d, uy = (o.y - e.y) / d;
              e.x -= ux * push; e.y -= uy * push;
              o.x += ux * push; o.y += uy * push;
            }
          }

          e.angle = Math.atan2(player.y - e.y, player.x - e.x);
          e.fireT -= dt;
          if (e.fireT <= 0.38 && e.fireT > 0) e.chargeT = 1;
          else e.chargeT = 0;
          if (e.fireT <= 0) {
            fireFrom(e, e.angle + rand(-0.12, 0.12), 'e');
            e.fireT = rand(1.6, 2.7) * Math.max(0.55, 1 - wave * 0.06);
          }
        });

        // Kartopları
        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          b.x += b.vx * dt;
          b.y += b.vy * dt;

          let hitWall = false;
          if (b.x - BUL_R < M) { b.x = M + BUL_R; b.vx = Math.abs(b.vx); hitWall = true; }
          else if (b.x + BUL_R > W - M) { b.x = W - M - BUL_R; b.vx = -Math.abs(b.vx); hitWall = true; }
          if (b.y - BUL_R < M) { b.y = M + BUL_R; b.vy = Math.abs(b.vy); hitWall = true; }
          else if (b.y + BUL_R > H - M) { b.y = H - M - BUL_R; b.vy = -Math.abs(b.vy); hitWall = true; }

          if (!hitWall) {
            for (const box of boxes) {
              const hit = resolveCircleRect(b.x, b.y, BUL_R, box);
              if (hit) {
                b.x = hit.x; b.y = hit.y;
                const dot = b.vx * hit.nx + b.vy * hit.ny;
                if (dot < 0) { b.vx -= 2 * dot * hit.nx; b.vy -= 2 * dot * hit.ny; }
                hitWall = true;
                break;
              }
            }
          }

          if (hitWall) {
            if (b.bounces < b.maxBounces) {
              b.bounces++;
              spawnParticles(particles, b.x, b.y, 5, ['#fff', '#81d4fa'], 90, 0.25, 2.2);
            } else {
              spawnParticles(particles, b.x, b.y, 9, ['#fff', '#b3e5fc'], 110, 0.35, 3);
              bullets.splice(i, 1);
              continue;
            }
          }

          if (b.owner === 'p') {
            let killed = false;
            for (let j = enemies.length - 1; j >= 0; j--) {
              const e = enemies[j];
              if (dist(b.x, b.y, e.x, e.y) < TANK_R + BUL_R) {
                const pts = b.bounces > 0 ? 150 : 100;
                score += pts;
                spawnParticles(particles, e.x, e.y, 18, LED_COLORS.concat('#fff'), 180, 0.65, 4);
                floats.push({
                  x: e.x, y: e.y - 10,
                  text: b.bounces > 0 ? `SEKMİŞ! +${pts}` : `+${pts}`,
                  color: b.bounces > 0 ? '#ffd600' : '#ffffff',
                  life: 0.85, maxLife: 0.85
                });
                enemies.splice(j, 1);
                bullets.splice(i, 1);
                killed = true;
                updateHud();
                break;
              }
            }
            if (killed) continue;
          } else {
            if (player.invuln <= 0 && dist(b.x, b.y, player.x, player.y) < TANK_R + BUL_R - 2) {
              player.hp--;
              player.invuln = 1.4;
              shake = 9;
              spawnParticles(particles, player.x, player.y, 16, ['#ff5252', '#fff', '#ffd600'], 160, 0.55, 3.5);
              bullets.splice(i, 1);
              updateHud();
              if (player.hp <= 0) {
                over = true;
                const best = setBest('tank', score);
                ui.showOver('Oyun Bitti!', `Skor: ${score} · Dalga: ${wave}\nRekor: ${best}`);
              }
              continue;
            }
          }
        }

        if (enemies.length === 0 && !over) {
          wave++;
          player.hp = Math.min(3, player.hp + 1);
          bullets = [];
          spawnWave(wave);
          updateHud();
        }
      }

      // Çizim
      ctx.save();
      if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
      ctx.fillStyle = '#d9ecf7';
      ctx.fillRect(0, 0, W, H);
      // Kar dokusu noktaları
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 18; i++) {
        ctx.beginPath();
        ctx.arc(((i * 97) % W), ((i * 151) % H), 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // Şeker kamışı duvar çerçevesi
      ctx.fillStyle = '#b71c1c';
      ctx.fillRect(0, 0, W, M); ctx.fillRect(0, H - M, W, M);
      ctx.fillRect(0, 0, M, H); ctx.fillRect(W - M, 0, M, H);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 4;
      ctx.setLineDash([12, 12]);
      ctx.strokeRect(M / 2, M / 2, W - M, H - M);
      ctx.setLineDash([]);

      boxes.forEach(b => drawGiftBox(ctx, b.x, b.y, b.w, b.h, b.body, b.rib, tNow * 4));
      drawTank(player, '#1565c0', true);
      enemies.forEach(e => drawTank(e, '#b71c1c', false));

      bullets.forEach(b => {
        ctx.beginPath();
        ctx.arc(b.x, b.y, BUL_R, 0, Math.PI * 2);
        ctx.fillStyle = b.owner === 'p' ? '#ffffff' : '#ff8a80';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = b.bounces > 0 ? '#ffd600' : '#0288d1';
        ctx.stroke();
      });

      // Mobil joystick halkası
      if (movePid !== null && joyMoved) {
        ctx.beginPath();
        ctx.arc(joyStartX, joyStartY, 34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(11,37,89,0.22)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.65)';
        ctx.lineWidth = 2;
        ctx.stroke();
        const dx = joyX - joyStartX, dy = joyY - joyStartY;
        const d = Math.hypot(dx, dy);
        const kx = joyStartX + (d > 32 ? dx / d * 32 : dx);
        const ky = joyStartY + (d > 32 ? dy / d * 32 : dy);
        ctx.beginPath();
        ctx.arc(kx, ky, 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.fill();
      }

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
      ctx.restore();
    };
  }

  /* ==================== OYUN 2: YILBAŞI YAY & RÜZGAR ==================== */
  function startArcheryGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    let score = 0, arrowsLeft = 12, xCount = 0, wind = 0, over = false, tNow = 0;
    let bowX = W / 2, bowY = H - 84;
    let dragging = false, ptrId = null, pullSX = 0, pullSY = 0, pullX = 0, pullY = 0;
    let arrows = [], targets = [], snow = [], particles = [], floats = [], spawnT = 0;

    function initSnow() {
      snow = [];
      for (let i = 0; i < 42; i++) {
        snow.push({ x: Math.random() * W, y: Math.random() * H, r: rand(1.4, 3.0), vy: rand(42, 86) });
      }
    }

    function updateHud() {
      const dir = wind > 0.25 ? '→' : (wind < -0.25 ? '←' : '•');
      ui.setStats(`Skor: ${score} · Ok: ${arrowsLeft} · X: ${xCount} · ${dir} ${Math.abs(wind).toFixed(1)} m/s`);
    }

    function spawnTarget() {
      if (targets.length >= 4) return;
      const roll = Math.random();
      const fromLeft = Math.random() < 0.5;
      const y = rand(Math.max(82, H * 0.16), H * 0.52);
      const r = roll < 0.18 ? 19 : (roll < 0.55 ? 27 : 22);
      const kind = roll < 0.18 ? 'gift' : (roll < 0.55 ? 'target' : 'ornament');
      const sp = kind === 'gift' ? rand(115, 165) : rand(58, 112);
      targets.push({
        kind, r,
        x: fromLeft ? -r - 10 : W + r + 10,
        y,
        vx: fromLeft ? sp : -sp,
        bob: Math.random() * Math.PI * 2,
        color: LED_COLORS[Math.floor(Math.random() * LED_COLORS.length)]
      });
    }

    function resetAll() {
      bowX = W / 2; bowY = H - 84;
      score = 0; arrowsLeft = 12; xCount = 0; over = false;
      wind = rand(-2.8, 2.8);
      arrows = []; targets = []; particles = []; floats = [];
      spawnT = 0.2;
      initSnow();
      spawnTarget(); spawnTarget();
      updateHud();
    }

    ui.canvas.addEventListener('pointerdown', (e) => {
      if (over || arrowsLeft <= 0 || ptrId !== null) return;
      e.preventDefault();
      const r = ui.canvas.getBoundingClientRect();
      ptrId = e.pointerId; dragging = true;
      pullSX = pullX = e.clientX - r.left;
      pullSY = pullY = e.clientY - r.top;
    }, { signal });

    ui.canvas.addEventListener('pointermove', (e) => {
      if (!dragging || e.pointerId !== ptrId) return;
      const r = ui.canvas.getBoundingClientRect();
      pullX = e.clientX - r.left; pullY = e.clientY - r.top;
    }, { signal });

    function getLaunchVec() {
      const dx = pullSX - pullX;
      const dy = pullSY - pullY;
      const maxPull = Math.min(130, H * 0.22);
      const len = clamp(Math.hypot(dx, dy), 0, maxPull);
      if (len < 16 || dy > -14) return null;
      const ang = Math.atan2(dy, dx);
      const sp = 420 + (len / maxPull) * 480;
      return { vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, ratio: len / maxPull, ang };
    }

    function releasePtr(e) {
      if (e.pointerId !== ptrId) return;
      dragging = false; ptrId = null;
      if (over || arrowsLeft <= 0) return;
      const lv = getLaunchVec();
      if (!lv) return;
      arrowsLeft--;
      arrows.push({ x: bowX, y: bowY - 12, vx: lv.vx, vy: lv.vy });
      wind = clamp(wind + rand(-1.3, 1.3), -4.2, 4.2);
      updateHud();
    }
    ui.canvas.addEventListener('pointerup', releasePtr, { signal });
    ui.canvas.addEventListener('pointercancel', releasePtr, { signal });

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; bowX = W / 2; bowY = H - 84; initSnow(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;

      // Arka plan
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07142b'); g.addColorStop(1, '#1b3b6f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // Rüzgarlı kar taneleri (rüzgar yönünü okutur!)
      snow.forEach(s => {
        s.x += wind * 44 * dt;
        s.y += s.vy * dt;
        if (s.y > H) { s.y = -6; s.x = Math.random() * W; }
        if (s.x < -8) s.x = W + 6;
        if (s.x > W + 8) s.x = -6;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      });

      // Rüzgar bayrağı (üst orta)
      ctx.save();
      ctx.translate(W / 2, 26);
      ctx.fillStyle = 'rgba(0,0,0,0.45)';
      roundRectPath(ctx, -64, -13, 128, 26, 13);
      ctx.fill();
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = Math.abs(wind) > 2.5 ? '#ffea00' : '#b3e5fc';
      const wArrow = wind > 0.2 ? '→'.repeat(Math.min(3, Math.ceil(wind / 1.4))) : (wind < -0.2 ? '←'.repeat(Math.min(3, Math.ceil(-wind / 1.4))) : '—');
      ctx.fillText(`Rüzgar: ${wArrow} ${Math.abs(wind).toFixed(1)}`, 0, 4);
      ctx.restore();

      // Hedefler
      spawnT -= dt;
      if (spawnT <= 0 && !over) { spawnTarget(); spawnT = rand(1.1, 2.0); }
      for (let i = targets.length - 1; i >= 0; i--) {
        const tg = targets[i];
        tg.x += tg.vx * dt;
        tg.bob += dt * 3;
        const drawY = tg.y + Math.sin(tg.bob) * 5;
        if (tg.x < -tg.r - 40 || tg.x > W + tg.r + 40) { targets.splice(i, 1); continue; }

        if (tg.kind === 'target') {
          [[1, '#ffffff'], [0.8, '#222'], [0.6, '#00a8e8'], [0.42, '#e31c25'], [0.22, '#ffe600']].forEach(ring => {
            ctx.beginPath();
            ctx.arc(tg.x, drawY, tg.r * ring[0], 0, Math.PI * 2);
            ctx.fillStyle = ring[1];
            ctx.fill();
            ctx.lineWidth = 0.8; ctx.strokeStyle = '#111'; ctx.stroke();
          });
        } else if (tg.kind === 'gift') {
          drawGiftBox(ctx, tg.x - tg.r, drawY - tg.r * 0.85, tg.r * 2, tg.r * 1.7, '#ffb300', '#d50000', tNow * 8);
        } else {
          ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(tg.x, drawY - tg.r - 12); ctx.lineTo(tg.x, drawY - tg.r); ctx.stroke();
          ctx.beginPath(); ctx.arc(tg.x, drawY, tg.r, 0, Math.PI * 2);
          ctx.fillStyle = tg.color; ctx.fill();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.beginPath(); ctx.arc(tg.x - 6, drawY - 6, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
        }
      }

      // Oklar
      for (let i = arrows.length - 1; i >= 0; i--) {
        const a = arrows[i];
        const px = a.x, py = a.y;
        a.vx += wind * 68 * dt;
        a.vy += 340 * dt;
        a.x += a.vx * dt;
        a.y += a.vy * dt;

        let hit = false;
        for (let j = targets.length - 1; j >= 0; j--) {
          const tg = targets[j];
          const ty = tg.y + Math.sin(tg.bob) * 5;
          const sc = segCircleHit(px, py, a.x, a.y, tg.x, ty, tg.r + 3);
          if (sc) {
            hit = true;
            if (tg.kind === 'target') {
              const f = sc.d / tg.r;
              let pts = 10, lbl = '+10', col = '#fff';
              if (f <= 0.25) { pts = 50; lbl = 'X! +50 (+1 Ok)'; col = '#ffea00'; xCount++; arrowsLeft++; ui.flashLeds(); }
              else if (f <= 0.45) { pts = 35; lbl = '10! +35'; col = '#00e676'; ui.flashLeds(); }
              else if (f <= 0.68) { pts = 20; lbl = '+20'; col = '#4fc3f7'; }
              score += pts;
              floats.push({ x: tg.x, y: ty - 14, text: lbl, color: col, life: 1.0, maxLife: 1.0 });
              spawnParticles(particles, sc.x, sc.y, 16, [col, '#fff', '#ffd600'], 160, 0.55, 3.2);
            } else if (tg.kind === 'gift') {
              score += 60; arrowsLeft++;
              ui.flashLeds();
              floats.push({ x: tg.x, y: ty - 14, text: 'HEDİYE! +60 (+1 Ok)', color: '#ffd600', life: 1.05, maxLife: 1.05 });
              spawnParticles(particles, tg.x, ty, 20, LED_COLORS, 180, 0.65, 4);
            } else {
              score += 25;
              floats.push({ x: tg.x, y: ty - 14, text: '+25', color: tg.color, life: 0.8, maxLife: 0.8 });
              spawnParticles(particles, tg.x, ty, 14, [tg.color, '#fff'], 140, 0.5, 3);
            }
            targets.splice(j, 1);
            arrows.splice(i, 1);
            updateHud();
            break;
          }
        }
        if (hit) continue;
        if (a.y > H + 40 || a.x < -80 || a.x > W + 80) {
          arrows.splice(i, 1);
          continue;
        }

        const ang = Math.atan2(a.vy, a.vx);
        ctx.save();
        ctx.translate(a.x, a.y);
        ctx.rotate(ang);
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(10, 0); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(6, -3.5); ctx.lineTo(6, 3.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff5252';
        ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-24, -4); ctx.lineTo(-14, 0); ctx.lineTo(-24, 4); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      // Yay çizimi + kısa önizleme (rüzgar hariç)
      const lv = dragging ? getLaunchVec() : null;
      const aimAng = lv ? lv.ang : -Math.PI / 2;
      const drawAmt = lv ? lv.ratio * 24 : 0;

      if (lv) {
        let sx = bowX, sy = bowY - 12, vx = lv.vx, vy = lv.vy;
        for (let k = 0; k < 8; k++) {
          sx += vx * 0.04; sy += vy * 0.04; vy += 340 * 0.04;
          ctx.fillStyle = `rgba(255,255,255,${0.75 - k * 0.08})`;
          ctx.beginPath(); ctx.arc(sx, sy, 2.8, 0, Math.PI * 2); ctx.fill();
        }
      }

      // Kar tepesi zemin
      ctx.fillStyle = '#e3f2fd';
      ctx.beginPath();
      ctx.ellipse(W / 2, H + 10, W * 0.65, 62, 0, Math.PI, 0, false);
      ctx.fill();

      ctx.save();
      ctx.translate(bowX, bowY);
      ctx.rotate(aimAng + Math.PI / 2);
      // Kiriş
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(-36, 4);
      ctx.lineTo(0, 8 + drawAmt);
      ctx.lineTo(36, 4);
      ctx.stroke();
      // Yay gövdesi
      ctx.strokeStyle = '#ff8f00'; ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(-36, 4);
      ctx.quadraticCurveTo(0, -32, 36, 4);
      ctx.stroke();
      // Takılı ok
      if (arrowsLeft > 0) {
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, 8 + drawAmt); ctx.lineTo(0, -32 + drawAmt * 0.5); ctx.stroke();
      }
      ctx.restore();

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);

      if (!over && arrowsLeft === 0 && arrows.length === 0) {
        over = true;
        const best = setBest('archery', score);
        ui.showOver('Tur Bitti!', `Skor: ${score} · X Sayısı: ${xCount}\nRekor: ${best}`);
      }
    };
  }

  /* ==================== OYUN 3: AĞAÇ SAVUNMASI ==================== */
  function startDefenseGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    let score = 0, wave = 1, kills = 0, hp = 5, over = false, tNow = 0;
    let spawnT = 0.6, freezeT = 0, tripleT = 0, treeFlash = 0;
    let bullets = [], enemies = [], powerups = [], particles = [], floats = [];
    let holding = false, aimX = W / 2, aimY = 120, fireCD = 0;

    const treeX = () => W / 2;
    const treeY = () => H - 68;

    function updateHud() {
      const bonus = freezeT > 0 ? ' · ❄️DONDU' : (tripleT > 0 ? ' · ⚡3x' : '');
      ui.setStats(`Skor: ${score} · D${wave} · ${'⭐'.repeat(Math.max(0, hp))}${bonus}`);
    }

    function resetAll() {
      score = 0; wave = 1; kills = 0; hp = 5; over = false;
      freezeT = 0; tripleT = 0; treeFlash = 0; spawnT = 0.5;
      bullets = []; enemies = []; powerups = []; particles = []; floats = [];
      updateHud();
    }

    function fireAt(tx, ty) {
      if (over || fireCD > 0) return;
      const ox = treeX(), oy = treeY() - 28;
      const base = Math.atan2(Math.min(oy - 12, ty) - oy, tx - ox);
      const angles = tripleT > 0 ? [base - 0.18, base, base + 0.18] : [base];
      angles.forEach(a => {
        bullets.push({ x: ox, y: oy, vx: Math.cos(a) * 490, vy: Math.sin(a) * 490 });
      });
      fireCD = 0.2;
    }

    function pickPowerup(tx, ty) {
      for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        if (dist(tx, ty, p.x, p.y) < 32) {
          if (p.kind === 'freeze') {
            freezeT = 3.2;
            floats.push({ x: p.x, y: p.y, text: 'BUZ PATLAMASI!', color: '#80deea', life: 1.0, maxLife: 1.0 });
          } else {
            tripleT = 5.5;
            floats.push({ x: p.x, y: p.y, text: 'ÜÇLÜ OK!', color: '#ffea00', life: 1.0, maxLife: 1.0 });
          }
          spawnParticles(particles, p.x, p.y, 16, ['#80deea', '#ffea00', '#fff'], 150, 0.55, 3.5);
          powerups.splice(i, 1);
          updateHud();
          return true;
        }
      }
      return false;
    }

    ui.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = ui.canvas.getBoundingClientRect();
      aimX = e.clientX - r.left; aimY = e.clientY - r.top;
      if (!pickPowerup(aimX, aimY)) fireAt(aimX, aimY);
      holding = true;
    }, { signal });
    ui.canvas.addEventListener('pointermove', (e) => {
      if (!holding) return;
      const r = ui.canvas.getBoundingClientRect();
      aimX = e.clientX - r.left; aimY = e.clientY - r.top;
    }, { signal });
    const stopHold = () => { holding = false; };
    ui.canvas.addEventListener('pointerup', stopHold, { signal });
    ui.canvas.addEventListener('pointercancel', stopHold, { signal });

    function spawnEnemy() {
      const r = Math.random();
      let kind = 'cookie', hpE = 1, sp = 56 + wave * 6, rad = 16;
      if (wave >= 2 && r < 0.28) { kind = 'candy'; hpE = 1; sp = 94 + wave * 6; rad = 13; }
      else if (r > 0.72) { kind = 'snow'; hpE = 2; sp = 42 + wave * 4; rad = 19; }
      if (wave % 3 === 0 && enemies.length === 0 && Math.random() < 0.35) {
        kind = 'boss'; hpE = 5 + wave; sp = 32; rad = 28;
      }
      enemies.push({
        kind, hp: hpE, maxHp: hpE, sp, r: rad,
        x: rand(30, W - 30), y: -rad - 8,
        phase: Math.random() * Math.PI * 2
      });
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (fireCD > 0) fireCD -= dt;
      if (freezeT > 0) freezeT -= dt;
      if (tripleT > 0) tripleT -= dt;
      if (treeFlash > 0) treeFlash -= dt;
      if (holding && !over) fireAt(aimX, aimY);

      ctx.fillStyle = '#0c2240';
      ctx.fillRect(0, 0, W, H);
      // Kar zemin
      ctx.fillStyle = '#d7ecfb';
      ctx.fillRect(0, H - 56, W, 56);

      if (!over) {
        spawnT -= dt;
        if (spawnT <= 0) {
          spawnEnemy();
          spawnT = Math.max(0.55, 1.45 - wave * 0.1);
        }

        // Mermiler
        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          const px = b.x, py = b.y;
          b.x += b.vx * dt; b.y += b.vy * dt;
          if (b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) { bullets.splice(i, 1); continue; }

          let hit = false;
          for (let j = enemies.length - 1; j >= 0; j--) {
            const e = enemies[j];
            if (segCircleHit(px, py, b.x, b.y, e.x, e.y, e.r + 5)) {
              e.hp--;
              spawnParticles(particles, b.x, b.y, 7, ['#fff', '#80deea'], 100, 0.3, 2.5);
              bullets.splice(i, 1); hit = true;
              if (e.hp <= 0) {
                const pts = e.kind === 'boss' ? 120 : (e.kind === 'snow' ? 35 : 20);
                score += pts; kills++;
                floats.push({ x: e.x, y: e.y, text: `+${pts}`, color: '#fff', life: 0.7, maxLife: 0.7 });
                spawnParticles(particles, e.x, e.y, 14, LED_COLORS.concat('#fff'), 150, 0.5, 3.5);
                if (Math.random() < 0.14) {
                  powerups.push({
                    x: clamp(e.x, 34, W - 34), y: clamp(e.y, 50, H - 140),
                    kind: Math.random() < 0.5 ? 'freeze' : 'triple', life: 6
                  });
                }
                enemies.splice(j, 1);
                if (kills >= wave * 11) {
                  wave++;
                  ui.flashLeds();
                  floats.push({ x: W / 2, y: H / 2 - 40, text: `DALGA ${wave}!`, color: '#ffd600', life: 1.1, maxLife: 1.1 });
                }
                updateHud();
              }
              break;
            }
          }
          if (hit) continue;
        }

        // Düşmanlar
        const tx = treeX(), ty = treeY();
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          const spMul = freezeT > 0 ? 0.15 : 1;
          e.phase += dt * 3;
          const dx = tx - e.x, dy = ty - e.y;
          const d = Math.hypot(dx, dy) || 1;
          e.x += ((dx / d) * e.sp + Math.sin(e.phase) * (e.kind === 'cookie' ? 28 : 8)) * spMul * dt;
          e.y += (dy / d) * e.sp * spMul * dt;
          e.x = clamp(e.x, e.r, W - e.r);

          if (d < e.r + 28 || e.y > H - 56) {
            hp--; treeFlash = 0.25;
            spawnParticles(particles, tx, ty - 16, 16, ['#ff5252', '#ffd600'], 160, 0.5, 3.5);
            enemies.splice(i, 1);
            updateHud();
            if (hp <= 0) {
              over = true;
              const best = setBest('defense', score);
              ui.showOver('Ağaç Devrildi!', `Skor: ${score} · Dalga: ${wave}\nRekor: ${best}`);
            }
          }
        }
      }

      // Güçlendirmeler
      for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        p.life -= dt;
        if (p.life <= 0) { powerups.splice(i, 1); continue; }
        ctx.save();
        ctx.translate(p.x, p.y + Math.sin(tNow * 5 + i) * 4);
        ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.fillStyle = p.kind === 'freeze' ? '#00acc1' : '#fbc02d';
        ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.font = '16px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.kind === 'freeze' ? '❄️' : '⚡', 0, 1);
        ctx.restore();
      }

      // Düşman çizimi
      enemies.forEach(e => {
        ctx.save();
        ctx.translate(e.x, e.y);
        if (freezeT > 0) ctx.filter = 'hue-rotate(150deg) brightness(1.15)';
        if (e.kind === 'cookie') {
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#a46431'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
          ctx.fillStyle = '#111';
          ctx.beginPath(); ctx.arc(-5, -3, 2.2, 0, Math.PI * 2); ctx.arc(5, -3, 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(-6, 5); ctx.lineTo(6, 5); ctx.stroke();
        } else if (e.kind === 'candy') {
          ctx.rotate(tNow * 6);
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#fff'; ctx.fill();
          ctx.lineWidth = 4; ctx.strokeStyle = '#e53935'; ctx.setLineDash([7, 7]); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#f1f5f9'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = e.hp < e.maxHp ? '#ef5350' : '#90caf9'; ctx.stroke();
          ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.moveTo(-8, -7); ctx.lineTo(-2, -3); ctx.moveTo(8, -7); ctx.lineTo(2, -3); ctx.stroke();
          ctx.fillStyle = '#ff6d00';
          ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(9, 2); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
          if (e.kind === 'boss') {
            ctx.fillStyle = '#222'; ctx.fillRect(-14, -e.r - 12, 28, 12);
          }
        }
        ctx.restore();
      });

      // Mermiler
      bullets.forEach(b => {
        ctx.beginPath(); ctx.arc(b.x, b.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = '#e1f5fe'; ctx.fill();
        ctx.lineWidth = 1.6; ctx.strokeStyle = '#00e5ff'; ctx.stroke();
      });

      // Çam Ağacı (LED hızı dalga ile artar)
      drawPineTree(ctx, treeX(), treeY(), 1.12, tNow * (2.5 + wave * 1.4), treeFlash > 0);
      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 4: HEDİYE KULESİ (STACK) ==================== */
  function startStackGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    const BOX_H = 28;
    const GIFT_COLORS = [['#d32f2f', '#ffd600'], ['#2e7d32', '#fff'], ['#1565c0', '#fff'], ['#7b1fa2', '#ffd600'], ['#ef6c00', '#fff']];
    let baseW = Math.min(220, W * 0.56);
    let stack = [], activeBox = null, scraps = [], particles = [], floats = [];
    let score = 0, combo = 0, camY = 0, over = false, tNow = 0, gameOverDelay = 0;

    function updateHud() { ui.setStats(`Skor: ${score} · Kombo: ${combo} · Rekor: ${getBest('stack')}`); }

    function spawnNext() {
      const prev = stack[stack.length - 1];
      const pal = GIFT_COLORS[stack.length % GIFT_COLORS.length];
      const fromLeft = stack.length % 2 === 1;
      const speed = Math.min(400, 155 + stack.length * 10);
      activeBox = {
        x: fromLeft ? 10 : W - prev.w - 10,
        y: stack.length * BOX_H,
        w: prev.w,
        dir: fromLeft ? 1 : -1,
        speed,
        body: pal[0], rib: pal[1]
      };
    }

    function resetAll() {
      baseW = Math.min(220, W * 0.56);
      score = 0; combo = 0; camY = 0; over = false; gameOverDelay = 0;
      scraps = []; particles = []; floats = [];
      stack = [{ x: (W - baseW) / 2, y: 0, w: baseW, body: '#b71c1c', rib: '#ffd600' }];
      spawnNext();
      updateHud();
    }

    function dropBox() {
      if (over || !activeBox) return;
      const prev = stack[stack.length - 1];
      const cur = activeBox;
      const tol = Math.max(4, prev.w * 0.04);

      if (Math.abs(cur.x - prev.x) <= tol) {
        combo++;
        let newW = prev.w;
        let newX = prev.x;
        if (combo >= 3 && newW < baseW) {
          newW = Math.min(baseW, newW + 8);
          newX = clamp(newX - 4, 4, W - newW - 4);
        }
        stack.push({ x: newX, y: cur.y, w: newW, body: cur.body, rib: cur.rib, glow: 0.7 });
        score++;
        const sy = H - 80 - cur.y + camY;
        ui.flashLeds();
        spawnParticles(particles, newX + newW / 2, sy, 18, ['#ffd600', '#00e676', '#fff'], 170, 0.65, 3.8);
        floats.push({ x: newX + newW / 2, y: sy - 14, text: `MÜKEMMEL! x${combo}`, color: '#ffea00', life: 0.85, maxLife: 0.85 });
        activeBox = null;
        spawnNext();
        updateHud();
        return;
      }

      const left = Math.max(prev.x, cur.x);
      const right = Math.min(prev.x + prev.w, cur.x + cur.w);
      const overlap = right - left;

      if (overlap <= 0) {
        scraps.push({ x: cur.x, y: cur.y, w: cur.w, vx: cur.dir * 60, vy: 40, rot: 0, vrot: cur.dir * 2.5, body: cur.body, rib: cur.rib });
        activeBox = null;
        over = true;
        gameOverDelay = 0.55;
        return;
      }

      combo = 0;
      const cutX = cur.x < prev.x ? cur.x : right;
      const cutW = cur.w - overlap;
      scraps.push({
        x: cutX, y: cur.y, w: cutW,
        vx: cur.x < prev.x ? -85 : 85, vy: 20, rot: 0,
        vrot: cur.x < prev.x ? -3 : 3, body: cur.body, rib: cur.rib
      });
      stack.push({ x: left, y: cur.y, w: overlap, body: cur.body, rib: cur.rib });
      score++;
      activeBox = null;
      spawnNext();
      updateHud();
    }

    ui.canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); dropBox(); }, { signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ') { e.preventDefault(); dropBox(); }
    }, { signal });

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (activeBox) {
        activeBox.x += activeBox.dir * activeBox.speed * dt;
        if (activeBox.x <= 4) { activeBox.x = 4; activeBox.dir = 1; }
        if (activeBox.x + activeBox.w >= W - 4) { activeBox.x = W - 4 - activeBox.w; activeBox.dir = -1; }
      }
      const targetCam = Math.max(0, stack.length * BOX_H - H * 0.55);
      camY += (targetCam - camY) * Math.min(1, dt * 6);

      if (over && gameOverDelay > 0) {
        gameOverDelay -= dt;
        if (gameOverDelay <= 0) {
          const best = setBest('stack', score);
          ui.showOver('Kule Devrildi!', `Yükseklik: ${score}\nRekor: ${best}`);
        }
      }

      // Gökyüzü (yükseldikçe renklenir)
      const prog = Math.min(1, score / 35);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, prog > 0.5 ? '#1b0f3f' : '#091936');
      g.addColorStop(1, prog > 0.5 ? '#0e3c5c' : '#1b3f6b');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // Yıldızlar
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 24; i++) {
        const sy = ((i * 73 + camY * 0.15) % H);
        ctx.beginPath(); ctx.arc((i * 113) % W, sy, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      // Zemin kar
      const baseScreenY = H - 80 + camY;
      ctx.fillStyle = '#e3f2fd';
      ctx.fillRect(0, baseScreenY + BOX_H, W, H);

      stack.forEach((b, idx) => {
        const sy = H - 80 - b.y + camY;
        if (sy > H + 40 || sy < -50) return;
        drawGiftBox(ctx, b.x, sy, b.w, BOX_H, b.body, b.rib, tNow * 3 + idx * 0.5);
        if (b.glow > 0) {
          b.glow = Math.max(0, b.glow - dt * 1.4);
          ctx.strokeStyle = `rgba(255,234,0,${b.glow})`;
          ctx.lineWidth = 3;
          ctx.strokeRect(b.x - 1, sy - 1, b.w + 2, BOX_H + 2);
        }
      });

      if (activeBox) {
        const sy = H - 80 - activeBox.y + camY;
        drawGiftBox(ctx, activeBox.x, sy, activeBox.w, BOX_H, activeBox.body, activeBox.rib, tNow * 6);
      }

      for (let i = scraps.length - 1; i >= 0; i--) {
        const sc = scraps[i];
        sc.vy -= 520 * dt;
        sc.x += sc.vx * dt;
        sc.y += sc.vy * dt;
        sc.rot += sc.vrot * dt;
        const sy = H - 80 - sc.y + camY;
        if (sy > H + 80) { scraps.splice(i, 1); continue; }
        ctx.save();
        ctx.translate(sc.x + sc.w / 2, sy + BOX_H / 2);
        ctx.rotate(sc.rot);
        drawGiftBox(ctx, -sc.w / 2, -BOX_H / 2, sc.w, BOX_H, sc.body, sc.rib);
        ctx.restore();
      }

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 5: KIZAK DRIFT ==================== */
  function startSledGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    let roadW, roadX, bankW;
    let sleigh, speed, score, bonus, boostT, obsT, chimT, over, tNow;
    let obstacles = [], pads = [], chimneys = [], gifts = [], particles = [], floats = [];
    let targetX = null, keys = new Set();

    function calcRoad() {
      roadW = Math.min(W * 0.72, 400);
      roadX = (W - roadW) / 2;
      bankW = roadX;
    }

    function updateHud() {
      const total = Math.floor(score) + bonus;
      ui.setStats(`Skor: ${total}${boostT > 0 ? ' · ⚡HIZ!' : ''} · Rekor: ${getBest('sled')}`);
    }

    function resetAll() {
      calcRoad();
      sleigh = { x: W / 2, y: H - 105, w: 32, h: 48, tilt: 0 };
      targetX = W / 2;
      speed = 240; score = 0; bonus = 0; boostT = 0; obsT = 0.5; chimT = 0.9; over = false; tNow = 0;
      obstacles = []; pads = []; chimneys = []; gifts = []; particles = []; floats = [];
      updateHud();
    }

    ui.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = ui.canvas.getBoundingClientRect();
      targetX = e.clientX - r.left;
    }, { signal });
    ui.canvas.addEventListener('pointermove', (e) => {
      if (e.buttons === 0 && e.pointerType === 'mouse') return;
      const r = ui.canvas.getBoundingClientRect();
      targetX = e.clientX - r.left;
    }, { signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') e.preventDefault();
      keys.add(e.key.toLowerCase());
    }, { signal });
    window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });

    function spawnRow() {
      const laneW = roadW / 3;
      const safeLane = Math.floor(Math.random() * 3);
      for (let i = 0; i < 3; i++) {
        if (i === safeLane) {
          if (Math.random() < 0.22) {
            pads.push({ x: roadX + i * laneW + laneW / 2, y: -36, w: laneW * 0.55, h: 40 });
          }
          continue;
        }
        if (Math.random() < 0.72) {
          const kind = Math.random() < 0.5 ? 'snowball' : 'tree';
          obstacles.push({
            kind, x: roadX + i * laneW + laneW / 2, y: -36,
            r: kind === 'tree' ? 18 : 17
          });
        }
      }
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; calcRoad(); sleigh.y = H - 105; };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      const curSp = speed * (boostT > 0 ? 1.38 : 1);

      if (!over) {
        if (boostT > 0) boostT -= dt;
        score += curSp * dt * 0.05;
        speed = Math.min(480, speed + dt * 7);

        let keyMove = 0;
        if (keys.has('arrowleft') || keys.has('a')) keyMove -= 1;
        if (keys.has('arrowright') || keys.has('d')) keyMove += 1;
        if (keyMove !== 0) {
          targetX = clamp(sleigh.x + keyMove * 330 * dt, roadX + 20, roadX + roadW - 20);
        }
        if (targetX !== null) {
          const tx = clamp(targetX, roadX + 20, roadX + roadW - 20);
          const dx = tx - sleigh.x;
          sleigh.x += dx * Math.min(1, dt * 11);
          sleigh.tilt = clamp(dx * 0.012, -0.35, 0.35);
        }

        obsT -= dt;
        if (obsT <= 0) { spawnRow(); obsT = Math.max(0.5, 165 / curSp); }

        chimT -= dt;
        if (chimT <= 0) {
          const leftSide = Math.random() < 0.5;
          chimneys.push({
            x: leftSide ? Math.max(20, bankW * 0.5) : Math.min(W - 20, roadX + roadW + bankW * 0.5),
            y: -36, gifted: false
          });
          chimT = rand(1.1, 2.0);
        }

        pads.forEach(p => p.y += curSp * dt);
        pads = pads.filter(p => {
          if (Math.abs(p.x - sleigh.x) < p.w / 2 + 12 && Math.abs(p.y - sleigh.y) < p.h / 2 + 16) {
            boostT = 1.65; bonus += 50; ui.flashLeds();
            floats.push({ x: sleigh.x, y: sleigh.y - 26, text: 'LED HIZ! +50', color: '#00e676', life: 0.8, maxLife: 0.8 });
            return false;
          }
          return p.y < H + 60;
        });

        chimneys.forEach(c => {
          c.y += curSp * dt;
          if (!c.gifted && Math.abs(c.y - sleigh.y) < 34) {
            c.gifted = true;
            const pts = Math.abs(c.x - sleigh.x) < roadW * 0.6 ? 30 : 20;
            bonus += pts;
            gifts.push({ sx: sleigh.x, sy: sleigh.y, c, t: 0, pts });
          }
        });
        chimneys = chimneys.filter(c => c.y < H + 60);

        for (let i = obstacles.length - 1; i >= 0; i--) {
          const o = obstacles[i];
          o.y += curSp * dt;
          if (o.y > H + 50) { obstacles.splice(i, 1); continue; }
          if (dist(o.x, o.y, sleigh.x, sleigh.y) < o.r + 11) {
            if (boostT > 0) {
              bonus += 40;
              spawnParticles(particles, o.x, o.y, 14, LED_COLORS, 170, 0.5, 3.5);
              floats.push({ x: o.x, y: o.y, text: '+40', color: '#ffd600', life: 0.65, maxLife: 0.65 });
              obstacles.splice(i, 1);
            } else {
              over = true;
              const tot = Math.floor(score) + bonus;
              const best = setBest('sled', tot);
              spawnParticles(particles, sleigh.x, sleigh.y, 20, ['#fff', '#ff5252', '#ffd600'], 180, 0.65, 4);
              ui.showOver('Kaza Yaptın!', `Skor: ${tot}\nRekor: ${best}`);
            }
          }
        }
        updateHud();
      }

      // Çizim
      ctx.fillStyle = '#c8e3f5';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#f2f9ff';
      ctx.fillRect(roadX, 0, roadW, H);
      // Şerit çizgileri
      const off = (tNow * curSp) % 48;
      ctx.strokeStyle = 'rgba(130, 175, 220, 0.45)';
      ctx.lineWidth = 3;
      ctx.setLineDash([22, 26]);
      ctx.lineDashOffset = -off;
      for (let i = 1; i <= 2; i++) {
        const lx = roadX + (roadW / 3) * i;
        ctx.beginPath(); ctx.moveTo(lx, 0); ctx.lineTo(lx, H); ctx.stroke();
      }
      ctx.setLineDash([]);
      // Kenar LED bariyerleri
      for (let y = (tNow * curSp) % 36 - 36; y < H; y += 36) {
        ctx.fillStyle = LED_COLORS[Math.floor(Math.abs(y / 36 + tNow * 5)) % LED_COLORS.length];
        ctx.beginPath(); ctx.arc(roadX - 2, y, 3.2, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.arc(roadX + roadW + 2, y, 3.2, 0, Math.PI * 2); ctx.fill();
      }

      // Hız şeritleri
      pads.forEach(p => {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.fillStyle = 'rgba(0,230,118,0.28)';
        roundRectPath(ctx, -p.w / 2, -p.h / 2, p.w, p.h, 8); ctx.fill();
        ctx.strokeStyle = LED_COLORS[Math.floor(tNow * 10) % LED_COLORS.length];
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(-12, 8); ctx.lineTo(0, -10); ctx.lineTo(12, 8);
        ctx.stroke();
        ctx.restore();
      });

      // Bacalı evler
      chimneys.forEach(c => {
        ctx.fillStyle = '#8d6e63';
        roundRectPath(ctx, c.x - 18, c.y - 16, 36, 32, 4); ctx.fill();
        ctx.fillStyle = '#fff';
        roundRectPath(ctx, c.x - 20, c.y - 16, 40, 10, 4); ctx.fill();
        ctx.fillStyle = '#37474f';
        ctx.fillRect(c.x - 6, c.y - 6, 12, 12);
      });

      // Engeller
      obstacles.forEach(o => {
        if (o.kind === 'tree') {
          drawPineTree(ctx, o.x, o.y, 0.58, tNow * 3, false);
        } else {
          ctx.beginPath(); ctx.arc(o.x, o.y, o.r, 0, Math.PI * 2);
          ctx.fillStyle = '#ffffff'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#90caf9'; ctx.stroke();
        }
      });

      // Atılan hediyeler
      for (let i = gifts.length - 1; i >= 0; i--) {
        const gf = gifts[i];
        gf.t += dt * 3.1;
        if (gf.t >= 1) {
          floats.push({ x: gf.c.x, y: gf.c.y - 12, text: `🎁 +${gf.pts}`, color: '#ffd600', life: 0.75, maxLife: 0.75 });
          spawnParticles(particles, gf.c.x, gf.c.y, 10, ['#ffd600', '#ff5252', '#fff'], 100, 0.45, 2.8);
          gifts.splice(i, 1);
          continue;
        }
        const gx = gf.sx + (gf.c.x - gf.sx) * gf.t;
        const gy = gf.sy + (gf.c.y - gf.sy) * gf.t - Math.sin(gf.t * Math.PI) * 44;
        drawGiftBox(ctx, gx - 8, gy - 8, 16, 16, '#e53935', '#ffd600');
      }

      // Kızak
      ctx.save();
      ctx.translate(sleigh.x, sleigh.y);
      ctx.rotate(sleigh.tilt);
      if (boostT > 0) {
        ctx.shadowColor = LED_COLORS[Math.floor(tNow * 14) % LED_COLORS.length];
        ctx.shadowBlur = 16;
      }
      ctx.fillStyle = '#8d6e63';
      ctx.fillRect(-15, -24, 5, 48); ctx.fillRect(10, -24, 5, 48);
      roundRectPath(ctx, -12, -20, 24, 40, 8);
      ctx.fillStyle = '#d32f2f'; ctx.fill();
      ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2; ctx.stroke();
      ctx.beginPath(); ctx.arc(0, -2, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#fff'; ctx.fill();
      ctx.fillStyle = '#e53935';
      ctx.beginPath(); ctx.arc(0, -5, 5.5, Math.PI, 0); ctx.fill();
      ctx.restore();

      updateAndDrawParticles(ctx, particles, dt, 60);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 6: JETPACK KARDAN ADAM ==================== */
  function startJetpackGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    const GROUND_H = 54, PIPE_W = 54, GRAV = 1080, FLAP = -390;
    let p, pipes, particles, floats, score, state, spawnT, tNow;

    function updateHud() { ui.setStats(`Skor: ${score} · Rekor: ${getBest('jetpack')}`); }

    function resetAll() {
      p = { x: Math.min(115, W * 0.28), y: H * 0.44, vy: 0, r: 17 };
      pipes = []; particles = []; floats = [];
      score = 0; state = 'ready'; spawnT = 0.25; tNow = 0;
      updateHud();
    }

    function flap() {
      if (state === 'over') return;
      if (state === 'ready') state = 'play';
      p.vy = FLAP;
      spawnParticles(particles, p.x - 10, p.y + 12, 8, ['#fff', '#d7ccc8', '#8d6e63'], 95, 0.42, 4.2);
    }

    ui.canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); flap(); }, { signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'ArrowUp') { e.preventDefault(); flap(); }
    }, { signal });

    function spawnPipe() {
      const gap = Math.max(134, clamp(H * 0.27, 148, 195) - score * 1.1);
      const minTop = 58, maxTop = H - GROUND_H - gap - 58;
      pipes.push({
        x: W + 24,
        gapY: rand(minTop, Math.max(minTop + 20, maxTop)),
        gap, scored: false
      });
    }

    function drawCandyPillar(x, y, w, h, capBottom) {
      if (h <= 0) return;
      ctx.save();
      ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
      ctx.fillStyle = '#ffffff'; ctx.fillRect(x, y, w, h);
      ctx.fillStyle = '#e53935';
      for (let sy = y - w; sy < y + h + w; sy += 26) {
        ctx.beginPath();
        ctx.moveTo(x, sy); ctx.lineTo(x + w, sy + 16);
        ctx.lineTo(x + w, sy + 28); ctx.lineTo(x, sy + 12);
        ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = '#b71c1c'; ctx.lineWidth = 2; ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = '#ffd600';
      roundRectPath(ctx, x - 4, capBottom ? y + h - 12 : y, w + 8, 12, 4);
      ctx.fill();
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; p.x = Math.min(115, W * 0.28); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07142b'); g.addColorStop(1, '#1e4273');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      if (state === 'ready') {
        p.y = H * 0.44 + Math.sin(tNow * 4) * 10;
      } else if (state === 'play') {
        const sp = Math.min(230, 165 + score * 2.2);
        p.vy += GRAV * dt;
        p.y += p.vy * dt;
        if (p.y < 18) { p.y = 18; p.vy = Math.max(0, p.vy); }

        spawnT -= dt;
        if (spawnT <= 0) { spawnPipe(); spawnT = 1.65; }

        for (let i = pipes.length - 1; i >= 0; i--) {
          const pp = pipes[i];
          pp.x -= sp * dt;
          if (!pp.scored && pp.x + PIPE_W < p.x) {
            pp.scored = true; score++;
            floats.push({ x: p.x, y: p.y - 26, text: '+1', color: '#ffd600', life: 0.65, maxLife: 0.65 });
            if (score % 5 === 0) ui.flashLeds();
            updateHud();
          }
          if (pp.x + PIPE_W < -20) { pipes.splice(i, 1); continue; }

          const inX = p.x + p.r - 4 > pp.x && p.x - p.r + 4 < pp.x + PIPE_W;
          if (inX && (p.y - p.r + 4 < pp.gapY || p.y + p.r - 4 > pp.gapY + pp.gap)) {
            state = 'over';
          }
        }
        if (p.y + p.r > H - GROUND_H) state = 'over';

        if (state === 'over') {
          const best = setBest('jetpack', score);
          spawnParticles(particles, p.x, p.y, 18, ['#fff', '#81d4fa', '#ffd600'], 160, 0.6, 3.8);
          ui.showOver('Çarptın!', `Skor: ${score}\nRekor: ${best}`);
        }
      }

      pipes.forEach(pp => {
        drawCandyPillar(pp.x, 0, PIPE_W, pp.gapY, true);
        drawCandyPillar(pp.x, pp.gapY + pp.gap, PIPE_W, H - GROUND_H - (pp.gapY + pp.gap), false);
      });

      // Zemin kar + mini LED ışıklar
      ctx.fillStyle = '#e8f4fc';
      ctx.fillRect(0, H - GROUND_H, W, GROUND_H);
      for (let x = 16; x < W; x += 34) {
        ctx.fillStyle = LED_COLORS[Math.floor(x / 34 + tNow * 4) % LED_COLORS.length];
        ctx.beginPath(); ctx.arc(x, H - GROUND_H + 8, 3, 0, Math.PI * 2); ctx.fill();
      }

      // Jetpack Kardan Adam
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(clamp(p.vy / 580, -0.42, 0.6));
      // Jetpack
      roundRectPath(ctx, -20, -4, 10, 18, 3);
      ctx.fillStyle = '#6d4c41'; ctx.fill();
      ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 1.2; ctx.stroke();
      // Kardan adam gövde & kafa
      ctx.beginPath(); ctx.arc(0, 6, 12, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -8, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#90caf9'; ctx.lineWidth = 1.4; ctx.stroke();
      // Atkı & bere & burun
      ctx.fillStyle = '#e53935'; ctx.fillRect(-10, 0, 20, 4);
      ctx.beginPath(); ctx.moveTo(-9, -13); ctx.quadraticCurveTo(0, -28, 9, -13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(4, -9, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6d00';
      ctx.beginPath(); ctx.moveTo(8, -7); ctx.lineTo(17, -5); ctx.lineTo(8, -3); ctx.closePath(); ctx.fill();
      ctx.restore();

      updateAndDrawParticles(ctx, particles, dt, 180);
      updateAndDrawFloats(ctx, floats, dt);

      if (state === 'ready') {
        ctx.font = '800 20px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd600';
        ctx.fillText('Dokun ve Uç! ☕', W / 2, H * 0.28);
      }
    };
  }

  const RUNNERS = {
    tank: startTankGame,
    archery: startArcheryGame,
    defense: startDefenseGame,
    stack: startStackGame,
    sled: startSledGame,
    jetpack: startJetpackGame
  };

  function pickRandomGame(side) {
    const pool = POOLS[side] || POOLS.left;
    const candidates = pool.filter(g => g.id !== LAST_GAME[side]);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    LAST_GAME[side] = pick.id;
    return pick;
  }

  function close() {
    if (!active) return;
    cancelAnimationFrame(active.raf);
    active.ac.abort();
    active.overlay.remove();
    const cb = active.onExit;
    active = null;
    if (typeof cb === 'function') cb();
  }

  function launch(side, onExit) {
    close();
    injectStyles();
    const meta = pickRandomGame(side);

    const overlay = document.createElement('div');
    overlay.id = 'nyGameOverlay';
    overlay.innerHTML = `
      <div class="nyg-topbar">
        <div class="nyg-title-wrap">
          <div class="nyg-title">🎮 ${meta.title}</div>
          <div class="nyg-stats" id="nygStats"></div>
        </div>
        <button type="button" class="nyg-exit" id="nygExitBtn">✕ Menüye Dön</button>
      </div>
      <div class="nyg-stage" id="nygStage">
        <canvas id="nyGameCanvas"></canvas>
        <button type="button" class="nyg-fire-btn" id="nygFireBtn">AT</button>
        <div class="nyg-hint">${meta.hint}</div>
        <div class="nyg-modal" id="nygOverModal">
          <div class="nyg-card">
            <h3 id="nygOverTitle">Oyun Bitti</h3>
            <p id="nygOverText" style="white-space:pre-line;"></p>
            <div class="nyg-btn-row">
              <button type="button" class="nyg-btn nyg-btn-play" id="nygRetryBtn">Tekrar Oyna</button>
              <button type="button" class="nyg-btn nyg-btn-menu" id="nygMenuBtn">Menüye Dön</button>
            </div>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);

    const ac = new AbortController();
    const signal = ac.signal;
    const stage = overlay.querySelector('#nygStage');
    const canvas = overlay.querySelector('#nyGameCanvas');
    const ctx = canvas.getContext('2d');
    const topbar = overlay.querySelector('.nyg-topbar');
    const statsEl = overlay.querySelector('#nygStats');
    const fireBtn = overlay.querySelector('#nygFireBtn');
    const overModal = overlay.querySelector('#nygOverModal');

    let flashTimer = null;
    const ui = {
      canvas, ctx, ac, signal, fireBtn, W: 360, H: 520,
      onResize: null, onRestart: null,
      setStats: (txt) => { statsEl.textContent = txt; },
      flashLeds: () => {
        topbar.classList.add('nyg-led-flash');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => topbar.classList.remove('nyg-led-flash'), 550);
      },
      showOver: (title, text) => {
        overlay.querySelector('#nygOverTitle').textContent = title;
        overlay.querySelector('#nygOverText').textContent = text;
        overModal.style.display = 'flex';
      }
    };

    function resize() {
      const r = stage.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      ui.W = Math.max(240, r.width);
      ui.H = Math.max(240, r.height);
      canvas.width = Math.round(ui.W * dpr);
      canvas.height = Math.round(ui.H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (ui.onResize) ui.onResize(ui.W, ui.H);
    }

    resize();
    window.addEventListener('resize', resize, { signal });
    overlay.querySelector('#nygExitBtn').addEventListener('click', close, { signal });
    overlay.querySelector('#nygMenuBtn').addEventListener('click', close, { signal });
    overlay.querySelector('#nygRetryBtn').addEventListener('click', () => {
      overModal.style.display = 'none';
      if (ui.onRestart) ui.onRestart();
    }, { signal });

    const stepFn = RUNNERS[meta.id](ui);
    let lastT = performance.now();

    active = { ac, overlay, onExit, raf: 0 };

    function loop(now) {
      if (!active) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastT) / 1000));
      lastT = now;
      stepFn(dt);
      active.raf = requestAnimationFrame(loop);
    }
    active.raf = requestAnimationFrame(loop);
  }

  window.NYGames = { launch, close };
})();
