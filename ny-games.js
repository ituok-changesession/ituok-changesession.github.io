(() => {
  'use strict';

  const LED_COLORS = ['#ff2e2e', '#00e676', '#ffea00', '#00b0ff', '#ff4081'];
  const LAST_GAME = { left: null, right: null };

  const POOLS = {
    left: ['tank', 'archery', 'defense'],
    right: ['stack', 'wreath', 'jetpack']
  };

  let active = null;
  let styleInjected = false;

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rand = (a, b) => a + Math.random() * (b - a);
  const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const normAngle = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const angleDiff = (a, b) => {
    const d = Math.abs(normAngle(a) - normAngle(b));
    return d > Math.PI ? Math.PI * 2 - d : d;
  };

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
      ctx.strokeStyle = 'rgba(0,0,0,0.68)';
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

  function segRectHit(x1, y1, x2, y2, b, pad = 0) {
    const minX = b.x - pad, maxX = b.x + b.w + pad;
    const minY = b.y - pad, maxY = b.y + b.h + pad;
    let t0 = 0, t1 = 1;
    const dx = x2 - x1, dy = y2 - y1;
    const checks = [[-dx, x1 - minX], [dx, maxX - x1], [-dy, y1 - minY], [dy, maxY - y1]];
    for (let i = 0; i < 4; i++) {
      const p = checks[i][0], q = checks[i][1];
      if (Math.abs(p) < 1e-8) {
        if (q < 0) return false;
      } else {
        const r = q / p;
        if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
        else { if (r < t0) return false; if (r < t1) t1 = r; }
      }
    }
    return t0 <= t1;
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

  function drawPineTree(ctx, cx, cy, scale, ledTime) {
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
      ctx.fillStyle = t.c;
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

  function drawSnowmanDefender(ctx, cx, cy, flash, recoil, tNow) {
    ctx.save();
    ctx.translate(cx, cy + recoil * 5);
    if (flash) ctx.filter = 'brightness(1.5) sepia(0.4) hue-rotate(-30deg)';

    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#90caf9';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(0, 14, 21, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -10, 16, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -30, 12, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.fillStyle = '#d32f2f';
    roundRectPath(ctx, -13, -21, 26, 6, 3); ctx.fill();
    ctx.fillRect(4, -17, 6, 16);
    ctx.fillStyle = LED_COLORS[Math.floor(tNow * 5) % LED_COLORS.length];
    ctx.beginPath(); ctx.arc(7, -2, 2.2, 0, Math.PI * 2); ctx.fill();

    ctx.fillStyle = '#222';
    ctx.beginPath();
    ctx.arc(0, -8, 2, 0, Math.PI * 2);
    ctx.arc(0, 0, 2, 0, Math.PI * 2);
    ctx.arc(0, 12, 2.2, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.arc(-4.5, -33, 1.8, 0, Math.PI * 2);
    ctx.arc(4.5, -33, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff6d00';
    ctx.beginPath();
    ctx.moveTo(-2, -30); ctx.lineTo(10, -28); ctx.lineTo(-2, -26);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = '#e53935';
    ctx.beginPath();
    ctx.moveTo(-12, -39);
    ctx.quadraticCurveTo(0, -56, 12, -39);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff';
    roundRectPath(ctx, -13, -41, 26, 5, 2.5); ctx.fill();
    ctx.beginPath(); ctx.arc(10, -47, 3.6, 0, Math.PI * 2); ctx.fill();

    ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-14, -10); ctx.lineTo(-26, -19);
    ctx.moveTo(14, -10); ctx.lineTo(26, -19);
    ctx.stroke();
    ctx.fillStyle = '#e1f5fe'; ctx.strokeStyle = '#0288d1'; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(-26, -21, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(26, -21, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

    ctx.restore();
  }

  function drawTargetBands(ctx, x, y, w, h, faceX, faceW, ledPhase, glow) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    const fcx = faceX + faceW / 2;
    const layers = [
      { ratio: 1.0, fill: '#f8fafc' },
      { ratio: 0.8, fill: '#1e293b' },
      { ratio: 0.6, fill: '#00a8e8' },
      { ratio: 0.4, fill: '#e31c25' },
      { ratio: 0.2, fill: '#ffe600' }
    ];
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(x, y, w, h);
    layers.forEach(l => {
      const lw = faceW * l.ratio;
      ctx.fillStyle = l.fill;
      ctx.fillRect(fcx - lw / 2, y, lw, h);
    });

    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    layers.forEach(l => {
      const lw = faceW * l.ratio;
      ctx.beginPath();
      ctx.moveTo(fcx - lw / 2, y); ctx.lineTo(fcx - lw / 2, y + h);
      ctx.moveTo(fcx + lw / 2, y); ctx.lineTo(fcx + lw / 2, y + h);
      ctx.stroke();
    });

    ctx.strokeStyle = 'rgba(0,0,0,0.45)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(fcx, y + h * 0.25); ctx.lineTo(fcx, y + h * 0.75);
    ctx.moveTo(fcx - 5, y + h / 2); ctx.lineTo(fcx + 5, y + h / 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillRect(x, y, w, 4);

    if (ledPhase !== undefined) {
      for (let lx = x + 8; lx < x + w - 4; lx += 16) {
        ctx.fillStyle = LED_COLORS[(Math.floor(ledPhase + lx / 16)) % LED_COLORS.length];
        ctx.beginPath();
        ctx.arc(lx, y + h - 4, 2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();

    ctx.strokeStyle = glow > 0 ? '#ffea00' : '#0f172a';
    ctx.lineWidth = glow > 0 ? 3 : 1.8;
    ctx.strokeRect(x, y, w, h);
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
        border-radius: 0;
        flex-shrink: 0;
        transition: box-shadow 0.2s ease, border-color 0.2s ease;
      }
      .nyg-topbar.nyg-led-flash {
        border-bottom-color: #00e676;
        box-shadow: 0 3px 18px rgba(0, 230, 118, 0.8), 0 0 12px rgba(255, 234, 0, 0.8);
      }
      .nyg-stats {
        min-width: 0;
        font-size: 13px;
        font-weight: 700;
        color: #eaf4ff;
        line-height: 1.25;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .nyg-exit {
        flex-shrink: 0;
        border: 1px solid rgba(255, 255, 255, 0.25);
        border-radius: 0;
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
      .nyg-fire-btn {
        position: absolute;
        right: 16px;
        bottom: 24px;
        width: 68px;
        height: 68px;
        border-radius: 0;
        border: 3px solid #fff;
        background: linear-gradient(135deg, #4fc3f7, #0277bd);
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
        border-radius: 0;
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
        border: 1px solid rgba(255, 255, 255, 0.2);
        border-radius: 0;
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
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    const M = 14, TANK_R = 14, BUL_R = 5.5;
    let score = 0, wave = 1, over = false, tNow = 0, shake = 0, nextUid = 1;
    let player, enemies = [], bullets = [], boxes = [], powerups = [], particles = [], floats = [];
    let fireCooldown = 0, pwrSpawnT = 3.2;

    ui.fireBtn.style.display = 'flex';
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

    function hasLoS(x1, y1, x2, y2, pad = BUL_R - 0.5) {
      for (let i = 0; i < boxes.length; i++) {
        if (segRectHit(x1, y1, x2, y2, boxes[i], pad)) return false;
      }
      return true;
    }

    function findBankShotAngle(ox, oy, tx, ty) {
      const candidates = [
        { mx: tx, my: 2 * M - ty, wall: 't' },
        { mx: tx, my: 2 * (H - M) - ty, wall: 'b' },
        { mx: 2 * M - tx, my: ty, wall: 'l' },
        { mx: 2 * (W - M) - tx, my: ty, wall: 'r' }
      ];
      for (let i = 0; i < candidates.length; i++) {
        const c = candidates[i];
        let bx = 0, by = 0, t = 0;
        if (c.wall === 't' || c.wall === 'b') {
          const wy = c.wall === 't' ? M : H - M;
          const den = c.my - oy;
          if (Math.abs(den) < 1) continue;
          t = (wy - oy) / den;
          if (t <= 0 || t >= 1) continue;
          bx = ox + (c.mx - ox) * t;
          by = wy;
          if (bx <= M + BUL_R || bx >= W - M - BUL_R) continue;
        } else {
          const wx = c.wall === 'l' ? M : W - M;
          const den = c.mx - ox;
          if (Math.abs(den) < 1) continue;
          t = (wx - ox) / den;
          if (t <= 0 || t >= 1) continue;
          bx = wx;
          by = oy + (c.my - oy) * t;
          if (by <= M + BUL_R || by >= H - M - BUL_R) continue;
        }
        if (hasLoS(ox, oy, bx, by, BUL_R) && hasLoS(bx, by, tx, ty, BUL_R)) {
          return Math.atan2(c.my - oy, c.mx - ox);
        }
      }
      return null;
    }

    function spawnWave(wNum) {
      buildBoxes();
      enemies = [];
      const count = Math.min(6, 1 + wNum);
      for (let i = 0; i < count; i++) {
        const ex = M + 40 + ((W - 2 * M - 80) * (count === 1 ? 0.5 : i / (count - 1)));
        const ey = M + 44 + (i % 2) * 24;
        enemies.push({
          uid: nextUid++,
          x: ex, y: ey, angle: Math.PI / 2,
          dir: rand(0.3, Math.PI - 0.3), turnT: rand(1.0, 2.2),
          fireT: rand(0.9, 1.8), chargeT: 0,
          speed: 74 + Math.min(54, wNum * 9),
          ledOff: i * 1.3,
          speedT: 0, shield: false, weaponMode: 'normal', weaponT: 0, arrowAmmo: 0,
          flankSign: i % 2 === 0 ? 1 : -1, flipT: rand(2.2, 4.2), wallHitCD: 0
        });
      }
      if (wNum > 1) floats.push({ x: W / 2, y: H / 2 - 20, text: `DALGA ${wNum}!`, color: '#ffd600', life: 1.1, maxLife: 1.1 });
    }

    function spawnPowerup() {
      if (powerups.length >= 3) return;
      const baseKinds = ['speed', 'shield', 'bounce', 'arrow'];
      const hasHeal = powerups.some(o => o.kind === 'heal');
      let kind;
      if (!hasHeal && Math.random() < (player.hp < 3 ? 0.30 : 0.14)) {
        kind = 'heal';
      } else {
        kind = baseKinds[Math.floor(Math.random() * baseKinds.length)];
      }
      for (let tries = 0; tries < 22; tries++) {
        const px = rand(M + 34, W - M - 34);
        const py = rand(M + 70, H - M - 70);
        if (dist(px, py, player.x, player.y) < 58) continue;
        if (boxes.some(b => px > b.x - 24 && px < b.x + b.w + 24 && py > b.y - 24 && py < b.y + b.h + 24)) continue;
        if (powerups.some(o => dist(px, py, o.x, o.y) < 42)) continue;
        powerups.push({ kind, x: px, y: py, life: kind === 'heal' ? 14 : 12 });
        return;
      }
    }

    function applyPowerup(target, p, isPlayer) {
      if (p.kind === 'heal') {
        if (!isPlayer || target.hp >= 3) return false;
        target.hp = Math.min(3, target.hp + 1);
        floats.push({ x: p.x, y: p.y, text: 'CAN +1!', color: '#00e676', life: 0.95, maxLife: 0.95 });
        ui.flashLeds();
        spawnParticles(particles, p.x, p.y, 16, ['#00e676', '#ff5252', '#fff'], 150, 0.5, 3.3);
        updateHud();
        return true;
      }
      if (p.kind === 'speed') {
        target.speedT = 7.5;
        floats.push({ x: p.x, y: p.y, text: isPlayer ? 'HIZ!' : 'RAKİP HIZ!', color: '#00e5ff', life: 0.9, maxLife: 0.9 });
      } else if (p.kind === 'shield') {
        target.shield = true;
        floats.push({ x: p.x, y: p.y, text: isPlayer ? 'KALKAN!' : 'RAKİP KALKAN!', color: '#4fc3f7', life: 0.9, maxLife: 0.9 });
      } else if (p.kind === 'bounce') {
        target.weaponMode = 'bounce';
        target.weaponT = 8.5;
        target.arrowAmmo = 0;
        floats.push({ x: p.x, y: p.y, text: isPlayer ? '4× SEKME!' : 'RAKİP 4×SEK!', color: '#ff4081', life: 0.95, maxLife: 0.95 });
      } else {
        target.weaponMode = 'arrow';
        target.arrowAmmo = 3;
        target.weaponT = 0;
        floats.push({ x: p.x, y: p.y, text: isPlayer ? 'ARBALET ×3!' : 'RAKİP OK ×3!', color: '#ffd600', life: 0.95, maxLife: 0.95 });
      }
      if (isPlayer) ui.flashLeds();
      spawnParticles(particles, p.x, p.y, 14, LED_COLORS.concat('#fff'), 150, 0.5, 3.2);
      if (isPlayer) updateHud();
      return true;
    }

    function damagePlayer() {
      if (player.invuln > 0 || over) return;
      if (player.shield) {
        player.shield = false;
        player.invuln = 0.95;
        spawnParticles(particles, player.x, player.y, 18, ['#00e5ff', '#fff'], 170, 0.5, 3.5);
        floats.push({ x: player.x, y: player.y - 16, text: 'KALKAN KIRILDI!', color: '#00e5ff', life: 0.85, maxLife: 0.85 });
      } else {
        player.hp--;
        player.invuln = 1.3;
        shake = 9;
        spawnParticles(particles, player.x, player.y, 16, ['#ff5252', '#fff', '#ffd600'], 160, 0.55, 3.5);
        if (player.hp <= 0) {
          over = true;
          const best = setBest('tank', score);
          ui.showOver('Kaybettin', `Skor: ${score} · Dalga: ${wave}\nRekor: ${best}`);
        }
      }
      updateHud();
    }

    function resetAll() {
      score = 0; wave = 1; over = false; bullets = []; powerups = []; particles = []; floats = []; shake = 0; pwrSpawnT = 3.2;
      player = {
        uid: 'p',
        x: W / 2, y: H - M - 48, vx: 0, vy: 0, angle: -Math.PI / 2, hp: 3, invuln: 1.0,
        speedT: 0, shield: false, weaponMode: 'normal', weaponT: 0, arrowAmmo: 0
      };
      spawnWave(1);
      updateHud();
    }

    function updateHud() {
      const hearts = '❤️'.repeat(Math.max(0, player.hp)) + '🖤'.repeat(Math.max(0, 3 - player.hp));
      const tags = [];
      if (player.speedT > 0) tags.push(`⚡${Math.ceil(player.speedT)}s`);
      if (player.shield) tags.push('🛡️');
      if (player.weaponMode === 'bounce') tags.push(`🔁4x:${Math.ceil(player.weaponT)}s`);
      if (player.weaponMode === 'arrow' && player.arrowAmmo > 0) tags.push(`🏹${player.arrowAmmo}`);
      ui.setStats(`Skor:${score} · D${wave} · ${hearts}${tags.length ? ' · ' + tags.join(' ') : ''}`);
    }

    function fireFrom(origin, angle, owner) {
      const isArrow = origin.weaponMode === 'arrow' && origin.arrowAmmo > 0;
      const isBounce = origin.weaponMode === 'bounce';

      if (owner === 'p') {
        if (isArrow) {
          if (bullets.filter(b => b.owner === 'p' && b.isArrow).length >= 3) return;
        } else {
          if (bullets.filter(b => b.owner === 'p' && !b.isArrow).length >= 4) return;
        }
      } else {
        if (bullets.filter(b => b.owner === 'e' && b.srcUid === origin.uid).length >= (isBounce ? 3 : 2)) return;
      }

      if (isArrow) {
        const sp = owner === 'p' ? 470 : 410 + Math.min(75, wave * 9);
        bullets.push({
          x: origin.x + Math.cos(angle) * (TANK_R + 10),
          y: origin.y + Math.sin(angle) * (TANK_R + 10),
          vx: Math.cos(angle) * sp,
          vy: Math.sin(angle) * sp,
          angle,
          owner,
          srcUid: origin.uid,
          isArrow: true,
          hitSet: new Set(),
          kills: 0,
          bounces: 0,
          maxBounces: 0
        });
        origin.arrowAmmo--;
        if (origin.arrowAmmo <= 0) {
          origin.arrowAmmo = 0;
          origin.weaponMode = 'normal';
        }
        if (owner === 'p') updateHud();
      } else {
        const sp = owner === 'p'
          ? (isBounce ? 355 : 320)
          : (isBounce ? 285 : 245) + Math.min(85, wave * 10);
        bullets.push({
          x: origin.x + Math.cos(angle) * (TANK_R + 7),
          y: origin.y + Math.sin(angle) * (TANK_R + 7),
          vx: Math.cos(angle) * sp,
          vy: Math.sin(angle) * sp,
          owner,
          srcUid: origin.uid,
          isArrow: false,
          bounces: 0,
          maxBounces: isBounce ? 4 : 1
        });
      }
    }

    function fireForward() {
      if (over || fireCooldown > 0) return;
      fireFrom(player, player.angle, 'p');
      fireCooldown = player.speedT > 0 ? 0.14 : 0.22;
    }

    ui.fireBtn.addEventListener('pointerdown', (e) => {
      e.preventDefault(); e.stopPropagation();
      fireForward();
    }, { signal });

    ui.canvas.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const r = ui.canvas.getBoundingClientRect();
      const px = e.clientX - r.left, py = e.clientY - r.top;
      if (e.pointerType === 'mouse') {
        mouseX = px; mouseY = py; hasMouse = true;
        player.angle = Math.atan2(py - player.y, px - player.x);
        fireForward();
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
      if (!joyMoved && dtTap < 260) fireForward();
      movePid = null;
    }
    ui.canvas.addEventListener('pointerup', endPtr, { signal });
    ui.canvas.addEventListener('pointercancel', endPtr, { signal });

    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (e.key === ' ') fireForward();
      keys.add(e.key.toLowerCase());
    }, { signal });
    window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()), { signal });

    function drawTank(obj, hullColor, isPlayer) {
      ctx.save();
      ctx.translate(obj.x, obj.y);
      ctx.rotate(obj.angle);
      if (isPlayer && obj.invuln > 0 && Math.floor(obj.invuln * 12) % 2 === 0) ctx.globalAlpha = 0.45;

      if (isPlayer) {
        ctx.save();
        ctx.strokeStyle = obj.weaponMode === 'arrow' ? 'rgba(255,214,0,0.65)' : (obj.weaponMode === 'bounce' ? 'rgba(255,64,129,0.55)' : 'rgba(11,37,89,0.35)');
        ctx.lineWidth = 1.8;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(20, 0);
        ctx.lineTo(54, 0);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }

      ctx.fillStyle = '#1b263b';
      ctx.fillRect(-15, -14, 30, 6);
      ctx.fillRect(-15, 8, 30, 6);
      roundRectPath(ctx, -13, -10, 26, 20, 5);
      ctx.fillStyle = hullColor;
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.45)';
      ctx.stroke();

      const ledIdx = Math.floor(tNow * 6 + (obj.ledOff || 0));
      [[-9, -10], [0, -10], [9, -10], [-9, 10], [0, 10], [9, 10]].forEach((p, i) => {
        ctx.fillStyle = LED_COLORS[(ledIdx + i) % LED_COLORS.length];
        ctx.beginPath();
        ctx.arc(p[0], p[1], 2.2, 0, Math.PI * 2);
        ctx.fill();
      });

      if (obj.weaponMode === 'arrow' && obj.arrowAmmo > 0) {
        ctx.strokeStyle = '#ffd600';
        ctx.lineWidth = 3.2;
        ctx.beginPath();
        ctx.moveTo(8, -14);
        ctx.quadraticCurveTo(18, 0, 8, 14);
        ctx.stroke();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(8, -13); ctx.lineTo(2, 0); ctx.lineTo(8, 13);
        ctx.stroke();
        ctx.fillStyle = '#6d4c41';
        roundRectPath(ctx, -4, -3, 21, 6, 2); ctx.fill();
        ctx.strokeStyle = '#ffea00'; ctx.lineWidth = 2.2;
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(21, 0); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(24, 0); ctx.lineTo(18, -3.5); ctx.lineTo(18, 3.5); ctx.closePath(); ctx.fill();
      } else {
        ctx.fillStyle = obj.weaponMode === 'bounce' ? '#ff80ab' : '#e0f2fe';
        roundRectPath(ctx, 4, -3.5, 16, 7, 2.5);
        ctx.fill();
        ctx.strokeStyle = '#0d1b2a';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = obj.weaponMode === 'bounce' ? '#ff4081' : (isPlayer ? '#ffd600' : '#ffffff');
        ctx.fill();
        ctx.stroke();
      }

      if (!isPlayer && obj.chargeT > 0) {
        ctx.beginPath();
        ctx.arc(20, 0, 3 + Math.sin(tNow * 30) * 1.5, 0, Math.PI * 2);
        ctx.fillStyle = '#ff5252';
        ctx.fill();
      }
      ctx.restore();

      if (obj.weaponMode === 'arrow' && obj.arrowAmmo > 0) {
        for (let k = 0; k < obj.arrowAmmo; k++) {
          const px = obj.x + (k - (obj.arrowAmmo - 1) / 2) * 8;
          ctx.fillStyle = '#ffd600';
          ctx.strokeStyle = '#0f172a';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(px, obj.y - TANK_R - 9, 2.8, 0, Math.PI * 2);
          ctx.fill(); ctx.stroke();
        }
      }

      if (obj.shield) {
        ctx.save();
        ctx.strokeStyle = 'rgba(0, 229, 255, 0.9)';
        ctx.fillStyle = 'rgba(0, 229, 255, 0.14)';
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(obj.x, obj.y, TANK_R + 9 + Math.sin(tNow * 8) * 1.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; buildBoxes(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (fireCooldown > 0) fireCooldown -= dt;
      if (shake > 0) shake = Math.max(0, shake - dt * 28);
      if (player.invuln > 0) player.invuln -= dt;

      let hudDirty = false;
      if (player.speedT > 0) {
        const prev = Math.ceil(player.speedT);
        player.speedT = Math.max(0, player.speedT - dt);
        if (Math.ceil(player.speedT) !== prev) hudDirty = true;
      }
      if (player.weaponMode === 'bounce' && player.weaponT > 0) {
        const prev = Math.ceil(player.weaponT);
        player.weaponT = Math.max(0, player.weaponT - dt);
        if (player.weaponT === 0) { player.weaponMode = 'normal'; hudDirty = true; }
        else if (Math.ceil(player.weaponT) !== prev) hudDirty = true;
      }
      if (hudDirty) updateHud();

      if (!over) {
        pwrSpawnT -= dt;
        if (pwrSpawnT <= 0) { spawnPowerup(); pwrSpawnT = rand(4.8, 7.2); }

        const prevPX = player.x, prevPY = player.y;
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
        const moveSpd = player.speedT > 0 ? 235 : 155;
        if (mLen > 0.05) {
          const nx = mx / Math.max(1, mLen), ny = my / Math.max(1, mLen);
          player.x += nx * moveSpd * dt;
          player.y += ny * moveSpd * dt;
          if (!hasMouse) player.angle = Math.atan2(ny, nx);
          if (player.speedT > 0 && Math.random() < 0.4) {
            particles.push({ x: player.x, y: player.y, vx: -nx * 40, vy: -ny * 40, r: 2.5, life: 0.25, maxLife: 0.25, color: '#80deea' });
          }
        }
        if (hasMouse) player.angle = Math.atan2(mouseY - player.y, mouseX - player.x);

        player.x = clamp(player.x, M + TANK_R, W - M - TANK_R);
        player.y = clamp(player.y, M + TANK_R, H - M - TANK_R);
        boxes.forEach(b => {
          const hit = resolveCircleRect(player.x, player.y, TANK_R, b);
          if (hit) { player.x = hit.x; player.y = hit.y; }
        });

        const ivx = (player.x - prevPX) / Math.max(dt, 0.001);
        const ivy = (player.y - prevPY) / Math.max(dt, 0.001);
        player.vx += (ivx - player.vx) * Math.min(1, dt * 10);
        player.vy += (ivy - player.vy) * Math.min(1, dt * 10);

        // Güçlendirme toplama (can güçlendirmesini yalnızca oyuncu canı eksikse alabilir)
        for (let i = powerups.length - 1; i >= 0; i--) {
          const p = powerups[i];
          p.life -= dt;
          if (p.life <= 0) { powerups.splice(i, 1); continue; }
          if (dist(player.x, player.y, p.x, p.y) < TANK_R + 18) {
            if (applyPowerup(player, p, true)) {
              powerups.splice(i, 1);
              continue;
            }
          }
          if (p.kind === 'heal') continue;
          for (let j = 0; j < enemies.length; j++) {
            const e = enemies[j];
            if (dist(e.x, e.y, p.x, p.y) < TANK_R + 18) {
              if (applyPowerup(e, p, false)) {
                powerups.splice(i, 1);
                break;
              }
            }
          }
        }

        // Zeki rakip tank yapay zekâsı
        enemies.forEach((e, i) => {
          if (e.speedT > 0) e.speedT = Math.max(0, e.speedT - dt);
          if (e.weaponMode === 'bounce' && e.weaponT > 0) {
            e.weaponT = Math.max(0, e.weaponT - dt);
            if (e.weaponT === 0) e.weaponMode = 'normal';
          }
          if (e.wallHitCD > 0) e.wallHitCD = Math.max(0, e.wallHitCD - dt);
          e.flipT -= dt;
          if (e.flipT <= 0) { e.flankSign *= -1; e.flipT = rand(2.2, 4.4); }

          const dxP = player.x - e.x, dyP = player.y - e.y;
          const distP = Math.hypot(dxP, dyP) || 1;
          const angToP = Math.atan2(dyP, dxP);
          const directLoS = hasLoS(e.x, e.y, player.x, player.y, BUL_R - 0.5);
          const isArrowArmed = e.weaponMode === 'arrow' && e.arrowAmmo > 0;

          let steerX = 0, steerY = 0;

          // 1) İşe yarar bir güçlendirme varsa ona yönel (can hariç!)
          let bestP = null, bestScore = Infinity;
          for (let k = 0; k < powerups.length; k++) {
            const pw = powerups[k];
            if (pw.kind === 'heal') continue;
            const wants =
              (pw.kind === 'shield' && !e.shield) ||
              (pw.kind === 'speed' && e.speedT < 1.5) ||
              (pw.kind === 'arrow' && e.arrowAmmo === 0) ||
              (pw.kind === 'bounce' && e.weaponMode !== 'bounce' && e.arrowAmmo === 0);
            if (!wants) continue;
            const de = dist(e.x, e.y, pw.x, pw.y);
            const dp = dist(player.x, player.y, pw.x, pw.y);
            if (de < 280 || de < dp + 25) {
              if (de < bestScore) { bestScore = de; bestP = pw; }
            }
          }
          if (bestP) {
            const ap = Math.atan2(bestP.y - e.y, bestP.x - e.x);
            steerX += Math.cos(ap) * 1.35;
            steerY += Math.sin(ap) * 1.35;
          } else if (!directLoS && !isArrowArmed) {
            const fa = angToP + e.flankSign * 1.18;
            steerX += Math.cos(fa);
            steerY += Math.sin(fa);
          } else if (distP > 215) {
            const ca = angToP + e.flankSign * 0.35;
            steerX += Math.cos(ca);
            steerY += Math.sin(ca);
          } else if (distP < 115) {
            const ba = angToP + Math.PI + e.flankSign * 0.55;
            steerX += Math.cos(ba);
            steerY += Math.sin(ba);
          } else {
            const sa = angToP + e.flankSign * (Math.PI / 2);
            steerX += Math.cos(sa);
            steerY += Math.sin(sa);
          }

          // 2) Gelen oyuncu mermisi/okundan kaçınma
          for (let k = 0; k < bullets.length; k++) {
            const b = bullets[k];
            if (b.owner !== 'p') continue;
            const bsp = Math.hypot(b.vx, b.vy);
            if (bsp < 10) continue;
            const bnx = b.vx / bsp, bny = b.vy / bsp;
            const rx = e.x - b.x, ry = e.y - b.y;
            const proj = rx * bnx + ry * bny;
            if (proj > -10 && proj < 165) {
              const perp = Math.abs(rx * bny - ry * bnx);
              if (perp < TANK_R + 30) {
                const side = (b.vx * ry - b.vy * rx) >= 0 ? 1 : -1;
                const dWeight = (1 - proj / 170) * 3.1;
                steerX += -bny * side * dWeight;
                steerY += bnx * side * dWeight;
              }
            }
          }

          // 3) Duvar itişi
          const padW = M + TANK_R + 24;
          if (e.x < padW) steerX += 1.2;
          if (e.x > W - padW) steerX -= 1.2;
          if (e.y < padW) steerY += 1.2;
          if (e.y > H - padW) steerY -= 1.2;

          const sLen = Math.hypot(steerX, steerY) || 1;
          const eSpd = e.speed * (e.speedT > 0 ? 1.45 : 1);
          e.dir = Math.atan2(steerY / sLen, steerX / sLen);
          e.x += Math.cos(e.dir) * eSpd * dt;
          e.y += Math.sin(e.dir) * eSpd * dt;

          if (e.speedT > 0 && Math.random() < 0.35) {
            particles.push({ x: e.x, y: e.y, vx: -Math.cos(e.dir) * 36, vy: -Math.sin(e.dir) * 36, r: 2.3, life: 0.22, maxLife: 0.22, color: '#80deea' });
          }

          e.x = clamp(e.x, M + TANK_R, W - M - TANK_R);
          e.y = clamp(e.y, M + TANK_R, H - M - TANK_R);
          boxes.forEach(b => {
            const hit = resolveCircleRect(e.x, e.y, TANK_R, b);
            if (hit) {
              e.x = hit.x; e.y = hit.y;
              if (e.wallHitCD <= 0) {
                e.flankSign *= -1;
                e.wallHitCD = 0.85;
              }
            }
          });
          e.x = clamp(e.x, M + TANK_R, W - M - TANK_R);
          e.y = clamp(e.y, M + TANK_R, H - M - TANK_R);

          for (let j = i + 1; j < enemies.length; j++) {
            const o = enemies[j];
            const d = dist(e.x, e.y, o.x, o.y);
            if (d < TANK_R * 2.15 && d > 0.1) {
              const push = (TANK_R * 2.15 - d) * 0.5;
              const ux = (o.x - e.x) / d, uy = (o.y - e.y) / d;
              e.x -= ux * push; e.y -= uy * push; o.x += ux * push; o.y += uy * push;
            }
          }

          const estSpd = isArrowArmed ? (410 + Math.min(75, wave * 9)) : (245 + Math.min(85, wave * 10));
          const leadT = Math.min(0.65, distP / estSpd) * (0.42 + Math.min(0.42, wave * 0.08));
          const predX = clamp(player.x + player.vx * leadT, M + 12, W - M - 12);
          const predY = clamp(player.y + player.vy * leadT, M + 12, H - M - 12);

          let aimAngle = Math.atan2(predY - e.y, predX - e.x);
          let hasShot = isArrowArmed || directLoS;
          if (!hasShot) {
            const bank = findBankShotAngle(e.x, e.y, predX, predY);
            if (bank !== null) {
              aimAngle = bank;
              hasShot = true;
            }
          }
          e.angle = aimAngle;

          e.fireT -= dt;
          e.chargeT = (hasShot && e.fireT <= 0.34 && e.fireT > 0) ? 1 : 0;
          if (e.fireT <= 0 && hasShot) {
            fireFrom(e, aimAngle + rand(-0.06, 0.06), 'e');
            const speedMul = e.speedT > 0 ? 0.72 : 1;
            e.fireT = rand(1.05, 1.85) * Math.max(0.48, 1 - wave * 0.065) * speedMul;
          } else if (e.fireT < -0.2) {
            e.fireT = 0.25;
          }
        });

        // Mermiler ve Oklar
        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          const prevX = b.x, prevY = b.y;
          b.x += b.vx * dt;
          b.y += b.vy * dt;

          if (b.isArrow) {
            if (b.x < M || b.x > W - M || b.y < M || b.y > H - M) {
              spawnParticles(particles, clamp(b.x, M, W - M), clamp(b.y, M, H - M), 7, ['#ffd600', '#fff'], 110, 0.3, 2.5);
              bullets.splice(i, 1);
              continue;
            }
            if (b.owner === 'p') {
              for (let j = enemies.length - 1; j >= 0; j--) {
                const e = enemies[j];
                if (!b.hitSet.has(e.uid) && segCircleHit(prevX, prevY, b.x, b.y, e.x, e.y, TANK_R + 4)) {
                  b.hitSet.add(e.uid);
                  if (e.shield) {
                    e.shield = false;
                    spawnParticles(particles, e.x, e.y, 16, ['#00e5ff', '#fff'], 160, 0.45, 3.2);
                    floats.push({ x: e.x, y: e.y - 12, text: 'KALKAN KIRILDI!', color: '#00e5ff', life: 0.85, maxLife: 0.85 });
                  } else {
                    b.kills++;
                    const pts = 120 + (b.kills > 1 ? 60 : 0);
                    score += pts;
                    spawnParticles(particles, e.x, e.y, 18, ['#ffd600', '#fff', '#ff5252'], 180, 0.6, 3.8);
                    floats.push({
                      x: e.x, y: e.y - 10,
                      text: b.kills > 1 ? `DELİP GEÇTİ! +${pts}` : `OK! +${pts}`,
                      color: '#ffd600', life: 0.9, maxLife: 0.9
                    });
                    enemies.splice(j, 1);
                    updateHud();
                  }
                }
              }
            } else {
              if (player.invuln <= 0 && !b.hitSet.has('p') && segCircleHit(prevX, prevY, b.x, b.y, player.x, player.y, TANK_R + 1)) {
                b.hitSet.add('p');
                damagePlayer();
                bullets.splice(i, 1);
              }
            }
            continue;
          }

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
              spawnParticles(particles, b.x, b.y, 5, b.maxBounces > 1 ? ['#ff4081', '#ffd600'] : ['#fff', '#81d4fa'], 90, 0.25, 2.2);
            } else {
              spawnParticles(particles, b.x, b.y, 9, ['#fff', '#b3e5fc'], 110, 0.35, 3);
              bullets.splice(i, 1);
              continue;
            }
          }

          if (b.owner === 'p') {
            for (let j = enemies.length - 1; j >= 0; j--) {
              const e = enemies[j];
              if (dist(b.x, b.y, e.x, e.y) < TANK_R + BUL_R) {
                bullets.splice(i, 1);
                if (e.shield) {
                  e.shield = false;
                  spawnParticles(particles, e.x, e.y, 16, ['#00e5ff', '#fff'], 160, 0.45, 3.2);
                  floats.push({ x: e.x, y: e.y - 12, text: 'KALKAN KIRILDI!', color: '#00e5ff', life: 0.85, maxLife: 0.85 });
                } else {
                  const pts = 100 + b.bounces * 45;
                  score += pts;
                  spawnParticles(particles, e.x, e.y, 18, LED_COLORS.concat('#fff'), 180, 0.65, 4);
                  floats.push({
                    x: e.x, y: e.y - 10,
                    text: b.bounces > 0 ? `${b.bounces}× SEKME! +${pts}` : `+${pts}`,
                    color: b.bounces > 0 ? '#ffd600' : '#ffffff',
                    life: 0.85, maxLife: 0.85
                  });
                  enemies.splice(j, 1);
                  updateHud();
                }
                break;
              }
            }
          } else if (player.invuln <= 0 && dist(b.x, b.y, player.x, player.y) < TANK_R + BUL_R - 2) {
            bullets.splice(i, 1);
            damagePlayer();
          }
        }

        if (enemies.length === 0 && !over) {
          wave++;
          player.hp = Math.min(3, player.hp + 1);
          bullets = [];
          spawnWave(wave);
          spawnPowerup();
          updateHud();
        }
      }

      ctx.save();
      if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
      ctx.fillStyle = '#d9ecf7';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 18; i++) {
        ctx.beginPath(); ctx.arc(((i * 97) % W), ((i * 151) % H), 2.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#b71c1c';
      ctx.fillRect(0, 0, W, M); ctx.fillRect(0, H - M, W, M);
      ctx.fillRect(0, 0, M, H); ctx.fillRect(W - M, 0, M, H);
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; ctx.setLineDash([12, 12]);
      ctx.strokeRect(M / 2, M / 2, W - M, H - M); ctx.setLineDash([]);

      boxes.forEach(b => drawGiftBox(ctx, b.x, b.y, b.w, b.h, b.body, b.rib, tNow * 4));

      const pMeta = {
        speed: { col: '#00acc1', ico: '⚡', lbl: 'HIZ' },
        shield: { col: '#1976d2', ico: '🛡️', lbl: 'KALKAN' },
        bounce: { col: '#d81b60', ico: '🔁', lbl: '4×SEK' },
        arrow: { col: '#f57f17', ico: '🏹', lbl: 'OK×3' },
        heal: { col: '#2e7d32', ico: '❤️', lbl: 'CAN+1' }
      };
      powerups.forEach((p, idx) => {
        if (p.life < 3 && Math.floor(p.life * 8) % 2 === 0) return;
        const m = pMeta[p.kind];
        ctx.save();
        ctx.translate(p.x, p.y + Math.sin(tNow * 4 + idx) * 2.5);
        ctx.beginPath(); ctx.arc(0, 0, 17, 0, Math.PI * 2);
        ctx.fillStyle = m.col; ctx.fill();
        ctx.lineWidth = 2.2; ctx.strokeStyle = p.kind === 'heal' ? '#b9f6ca' : '#fff'; ctx.stroke();
        ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(m.ico, 0, -1);
        ctx.font = '900 8px sans-serif'; ctx.fillStyle = '#0f172a';
        ctx.fillText(m.lbl, 0, 23);
        ctx.restore();
      });

      drawTank(player, '#1565c0', true);
      enemies.forEach(e => drawTank(e, '#b71c1c', false));

      bullets.forEach(b => {
        if (b.isArrow) {
          ctx.save();
          ctx.translate(b.x, b.y);
          ctx.rotate(b.angle);
          ctx.strokeStyle = b.owner === 'p' ? '#ffd600' : '#ff5252';
          ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(-16, 0); ctx.lineTo(10, 0); ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(6, -4); ctx.lineTo(6, 4); ctx.closePath(); ctx.fill();
          ctx.fillStyle = b.owner === 'p' ? '#e53935' : '#222';
          ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(-20, -4); ctx.lineTo(-10, 0); ctx.lineTo(-20, 4); ctx.closePath(); ctx.fill();
          ctx.restore();
        } else {
          ctx.beginPath();
          ctx.arc(b.x, b.y, BUL_R, 0, Math.PI * 2);
          ctx.fillStyle = b.owner === 'p' ? (b.maxBounces > 1 ? '#fff0f6' : '#ffffff') : '#ff8a80';
          ctx.fill();
          ctx.lineWidth = b.bounces > 0 ? 2.4 : 1.6;
          ctx.strokeStyle = b.maxBounces > 1 ? (b.bounces > 0 ? '#ffd600' : '#ff4081') : (b.bounces > 0 ? '#ffd600' : (b.owner === 'p' ? '#0288d1' : '#b71c1c'));
          ctx.stroke();
        }
      });

      if (movePid !== null && joyMoved) {
        ctx.beginPath(); ctx.arc(joyStartX, joyStartY, 34, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(11,37,89,0.22)'; ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.65)'; ctx.lineWidth = 2; ctx.stroke();
        const dx = joyX - joyStartX, dy = joyY - joyStartY;
        const d = Math.hypot(dx, dy);
        ctx.beginPath();
        ctx.arc(joyStartX + (d > 32 ? dx / d * 32 : dx), joyStartY + (d > 32 ? dy / d * 32 : dy), 14, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255,255,255,0.78)'; ctx.fill();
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
    const SHOOT_COOLDOWN = 0.45;
    const getBowY = () => Math.round(H - clamp(H * 0.22, Math.min(138, H * 0.28), 190));
    let score = 0, lives = 5, xCount = 0, wind = 0, over = false, tNow = 0, missFlash = 0, shootCD = 0;
    let bowX = W / 2, bowY = getBowY();
    let dragging = false, ptrId = null, pullSX = 0, pullSY = 0, pullX = 0, pullY = 0;
    let arrows = [], targets = [], snow = [], particles = [], floats = [], spawnT = 0;

    function initSnow() {
      snow = [];
      for (let i = 0; i < 44; i++) {
        snow.push({ x: Math.random() * W, y: Math.random() * H, r: rand(1.4, 3.0), vy: rand(42, 86) });
      }
    }

    function updateHud() {
      const hearts = '❤️'.repeat(Math.max(0, lives)) + '🖤'.repeat(Math.max(0, 5 - lives));
      const dir = wind > 0.25 ? '→' : (wind < -0.25 ? '←' : '•');
      ui.setStats(`${hearts} · Skor:${score} · X:${xCount} · ${dir}${Math.abs(wind).toFixed(1)}`);
    }

    function getSpeedMult(vx) {
      const sp = Math.abs(vx);
      if (sp >= 68) return 2.5;
      if (sp >= 46) return 1.5;
      return 1;
    }

    function spawnTarget() {
      if (targets.length >= 4) return;
      const roll = Math.random();
      const fromLeft = Math.random() < 0.5;
      // Ekranın üstüne daha yakın şerit
      const minY = Math.max(70, H * 0.10);
      const maxY = Math.max(minY + 26, Math.min(H * 0.35, bowY - 120));
      const y = rand(minY, maxY);
      const kind = roll < 0.20 ? 'gift' : (roll < 0.58 ? 'target' : 'ornament');
      const r = kind === 'gift' ? 20 : (kind === 'target' ? 28 : 23);

      const tierRoll = Math.random();
      const ramp = Math.min(18, score * 0.015);
      let sp;
      if (tierRoll < 0.45) sp = rand(26, 42) + ramp * 0.3;
      else if (tierRoll < 0.80) sp = rand(47, 65) + ramp * 0.45;
      else sp = rand(70, 92) + ramp * 0.5;

      targets.push({
        kind, r,
        x: fromLeft ? -r - 8 : W + r + 8,
        y,
        vx: fromLeft ? sp : -sp,
        bob: Math.random() * Math.PI * 2,
        color: LED_COLORS[Math.floor(Math.random() * LED_COLORS.length)]
      });
    }

    function resetAll() {
      bowX = W / 2; bowY = getBowY();
      score = 0; lives = 5; xCount = 0; over = false; missFlash = 0; shootCD = 0;
      wind = rand(-2.5, 2.5);
      arrows = []; targets = []; particles = []; floats = [];
      spawnT = 0.8;
      initSnow();
      spawnTarget();
      updateHud();
    }

    ui.canvas.addEventListener('pointerdown', (e) => {
      if (over || ptrId !== null) return;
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
      if (len < 16 || dy > -12) return null;
      const ang = Math.atan2(dy, dx);
      const sp = 470 + (len / maxPull) * 460;
      return { vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, ratio: len / maxPull, ang };
    }

    function releasePtr(e) {
      if (e.pointerId !== ptrId) return;
      dragging = false; ptrId = null;
      if (over || shootCD > 0) return;
      const lv = getLaunchVec();
      if (!lv) return;
      arrows.push({ x: bowX, y: bowY - 12, vx: lv.vx, vy: lv.vy });
      shootCD = SHOOT_COOLDOWN;
      wind = clamp(wind + rand(-1.2, 1.2), -4.2, 4.2);
      updateHud();
    }
    ui.canvas.addEventListener('pointerup', releasePtr, { signal });
    ui.canvas.addEventListener('pointercancel', releasePtr, { signal });

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; bowX = W / 2; bowY = getBowY(); initSnow(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (missFlash > 0) missFlash = Math.max(0, missFlash - dt);
      if (shootCD > 0) shootCD = Math.max(0, shootCD - dt);

      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07142b'); g.addColorStop(1, '#1b3b6f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      snow.forEach(s => {
        s.x += wind * 44 * dt;
        s.y += s.vy * dt;
        if (s.y > H) { s.y = -6; s.x = Math.random() * W; }
        if (s.x < -8) s.x = W + 6;
        if (s.x > W + 8) s.x = -6;
        ctx.fillStyle = 'rgba(255,255,255,0.75)';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      });

      // Köşeli rüzgar göstergesi
      ctx.save();
      ctx.translate(W / 2, 18);
      ctx.fillStyle = 'rgba(0,0,0,0.58)';
      ctx.fillRect(-68, -11, 136, 22);
      ctx.strokeStyle = Math.abs(wind) > 2.5 ? '#ffea00' : 'rgba(179,229,252,0.45)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-68, -11, 136, 22);
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = Math.abs(wind) > 2.5 ? '#ffea00' : '#b3e5fc';
      const wArrow = wind > 0.2 ? '→'.repeat(Math.min(3, Math.ceil(wind / 1.4))) : (wind < -0.2 ? '←'.repeat(Math.min(3, Math.ceil(-wind / 1.4))) : '—');
      ctx.fillText(`Rüzgar: ${wArrow} ${Math.abs(wind).toFixed(1)}`, 0, 4);
      ctx.restore();

      spawnT -= dt;
      if (spawnT <= 0 && !over) {
        spawnTarget();
        spawnT = Math.max(1.25, 2.35 - Math.min(0.85, score * 0.001));
      }

      for (let i = targets.length - 1; i >= 0; i--) {
        const tg = targets[i];
        tg.x += tg.vx * dt;
        tg.bob += dt * 2.8;
        const drawY = tg.y + Math.sin(tg.bob) * 5;
        const mult = getSpeedMult(tg.vx);

        if ((tg.vx > 0 && tg.x > W + tg.r + 16) || (tg.vx < 0 && tg.x < -tg.r - 16)) {
          targets.splice(i, 1);
          if (!over) {
            lives--;
            missFlash = 0.35;
            floats.push({
              x: clamp(tg.x, 56, W - 56),
              y: clamp(drawY, 64, H - 140),
              text: 'KAÇTI! -1 ❤️', color: '#ff5252', life: 1.0, maxLife: 1.0
            });
            updateHud();
            if (lives <= 0) {
              over = true;
              const best = setBest('archery', score);
              ui.showOver('Kaybettin', `Skor: ${score} · X: ${xCount}\nRekor: ${best}`);
            }
          }
          continue;
        }

        if (mult >= 1.5) {
          const tailDir = tg.vx > 0 ? -1 : 1;
          ctx.save();
          ctx.strokeStyle = mult >= 2.5 ? 'rgba(255,214,0,0.65)' : 'rgba(129,212,250,0.45)';
          ctx.lineWidth = mult >= 2.5 ? 3 : 2;
          for (let k = -1; k <= 1; k++) {
            ctx.beginPath();
            ctx.moveTo(tg.x + tailDir * (tg.r + 4), drawY + k * 8);
            ctx.lineTo(tg.x + tailDir * (tg.r + (mult >= 2.5 ? 24 : 14)), drawY + k * 8);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (tg.kind === 'target') {
          [[1, '#ffffff'], [0.8, '#222'], [0.6, '#00a8e8'], [0.42, '#e31c25'], [0.22, '#ffe600']].forEach(ring => {
            ctx.beginPath(); ctx.arc(tg.x, drawY, tg.r * ring[0], 0, Math.PI * 2);
            ctx.fillStyle = ring[1]; ctx.fill(); ctx.lineWidth = 0.8; ctx.strokeStyle = '#111'; ctx.stroke();
          });
        } else if (tg.kind === 'gift') {
          drawGiftBox(ctx, tg.x - tg.r, drawY - tg.r * 0.85, tg.r * 2, tg.r * 1.7, '#ffb300', '#d50000', tNow * 8);
        } else {
          ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(tg.x, drawY - tg.r - 12); ctx.lineTo(tg.x, drawY - tg.r); ctx.stroke();
          ctx.beginPath(); ctx.arc(tg.x, drawY, tg.r, 0, Math.PI * 2);
          ctx.fillStyle = tg.color; ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.stroke();
          ctx.beginPath(); ctx.arc(tg.x - 6, drawY - 6, 4.5, 0, Math.PI * 2);
          ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill();
        }

        if (mult > 1) {
          ctx.font = '800 10px sans-serif'; ctx.textAlign = 'center';
          ctx.fillStyle = mult >= 2.5 ? '#ffea00' : '#80deea';
          ctx.fillText(`${mult}×`, tg.x, drawY - tg.r - (tg.kind === 'ornament' ? 14 : 6));
        }
      }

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
          const sc = segCircleHit(px, py, a.x, a.y, tg.x, ty, tg.r + 4);
          if (sc) {
            hit = true;
            const mult = getSpeedMult(tg.vx);
            const multTxt = mult > 1 ? ` (${mult}×)` : '';
            if (tg.kind === 'target') {
              const f = sc.d / tg.r;
              let base = 10, prefix = '', col = '#fff';
              if (f <= 0.25) { base = 40; prefix = 'X! '; col = '#ffea00'; xCount++; ui.flashLeds(); }
              else if (f <= 0.45) { base = 25; prefix = '10! '; col = '#00e676'; ui.flashLeds(); }
              else if (f <= 0.68) { base = 15; col = '#4fc3f7'; }
              const pts = Math.round(base * mult);
              score += pts;
              floats.push({ x: tg.x, y: ty - 14, text: `${prefix}+${pts}${multTxt}`, color: col, life: 1.0, maxLife: 1.0 });
              spawnParticles(particles, sc.x, sc.y, 16, [col, '#fff', '#ffd600'], 160, 0.55, 3.2);
            } else if (tg.kind === 'gift') {
              const pts = Math.round(35 * mult);
              score += pts;
              ui.flashLeds();
              floats.push({ x: tg.x, y: ty - 14, text: `HEDİYE! +${pts}${multTxt}`, color: '#ffd600', life: 1.05, maxLife: 1.05 });
              spawnParticles(particles, tg.x, ty, 20, LED_COLORS, 180, 0.65, 4);
            } else {
              const pts = Math.round(15 * mult);
              score += pts;
              floats.push({ x: tg.x, y: ty - 14, text: `+${pts}${multTxt}`, color: tg.color, life: 0.85, maxLife: 0.85 });
              spawnParticles(particles, tg.x, ty, 14, [tg.color, '#fff'], 140, 0.5, 3);
            }
            targets.splice(j, 1);
            arrows.splice(i, 1);
            updateHud();
            break;
          }
        }
        if (hit) continue;
        if (a.y > H + 40 || a.x < -80 || a.x > W + 80) { arrows.splice(i, 1); continue; }

        const ang = Math.atan2(a.vy, a.vx);
        ctx.save();
        ctx.translate(a.x, a.y); ctx.rotate(ang);
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(-20, 0); ctx.lineTo(10, 0); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(6, -3.5); ctx.lineTo(6, 3.5); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff5252';
        ctx.beginPath(); ctx.moveTo(-18, 0); ctx.lineTo(-24, -4); ctx.lineTo(-14, 0); ctx.lineTo(-24, 4); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      const lv = dragging ? getLaunchVec() : null;
      const aimAng = lv ? lv.ang : -Math.PI / 2;
      const drawAmt = (lv && shootCD <= 0) ? lv.ratio * 24 : 0;

      if (lv && shootCD <= 0) {
        let sx = bowX, sy = bowY - 12, vx = lv.vx, vy = lv.vy;
        for (let k = 0; k < 8; k++) {
          sx += vx * 0.04; sy += vy * 0.04; vy += 340 * 0.04;
          ctx.fillStyle = `rgba(255,255,255,${0.75 - k * 0.08})`;
          ctx.beginPath(); ctx.arc(sx, sy, 2.8, 0, Math.PI * 2); ctx.fill();
        }
      }

      ctx.fillStyle = '#e3f2fd';
      ctx.beginPath();
      ctx.ellipse(W / 2, H + 12, W * 0.65, Math.min(90, Math.max(48, (H - bowY) * 0.56)), 0, Math.PI, 0, false);
      ctx.fill();

      ctx.save();
      ctx.translate(bowX, bowY); ctx.rotate(aimAng + Math.PI / 2);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-36, 4); ctx.lineTo(0, 8 + drawAmt); ctx.lineTo(36, 4); ctx.stroke();
      ctx.strokeStyle = '#ff8f00'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-36, 4); ctx.quadraticCurveTo(0, -32, 36, 4); ctx.stroke();
      if (shootCD <= 0) {
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, 8 + drawAmt); ctx.lineTo(0, -32 + drawAmt * 0.5); ctx.stroke();
      }
      ctx.restore();

      if (shootCD > 0) {
        const prog = 1 - shootCD / SHOOT_COOLDOWN;
        ctx.save();
        ctx.strokeStyle = 'rgba(11,37,89,0.35)';
        ctx.lineWidth = 3.5;
        ctx.beginPath(); ctx.arc(bowX, bowY + 26, 10, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = '#ff8f00';
        ctx.beginPath(); ctx.arc(bowX, bowY + 26, 10, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * prog); ctx.stroke();
        ctx.restore();
      }

      if (missFlash > 0) {
        ctx.save();
        ctx.strokeStyle = `rgba(255, 46, 46, ${missFlash * 2})`;
        ctx.lineWidth = 14;
        ctx.strokeRect(0, 0, W, H);
        ctx.restore();
      }

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 3: KARDAN ADAM SAVUNMASI ==================== */
  function startDefenseGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    let score = 0, wave = 1, kills = 0, hp = 5, over = false, tNow = 0, nextUid = 1;
    let spawnT = 0.45, freezeT = 0, tripleT = 0, turretT = 0, turretCD = 0;
    let freezeLvl = 0, tripleLvl = 0, turretLvl = 0;
    let hitFlash = 0, recoil = 0;
    let wind = 0, targetWind = 3.5, windTimer = 2.6;
    let bullets = [], enemies = [], powerups = [], particles = [], floats = [], snow = [];
    let holding = false, aimX = W / 2, aimY = 120, fireCD = 0;

    const defX = () => W / 2;
    const defY = () => H - 72;

    const getSlowMul = () => Math.max(0.06, 0.38 * Math.pow(0.68, Math.max(0, freezeLvl - 1)));
    const getTurretInterval = () => Math.max(0.20, 0.78 * Math.pow(0.77, Math.max(0, turretLvl - 1)));
    const getTripleDmg = () => Math.max(1, tripleLvl);

    function pickNextWind(cur) {
      for (let t = 0; t < 10; t++) {
        const w = rand(-8.4, 8.4);
        if (Math.abs(w - cur) >= 3.2) return w;
      }
      return cur >= 0 ? rand(-8.4, -3.0) : rand(3.0, 8.4);
    }

    function initSnow() {
      snow = [];
      for (let i = 0; i < 48; i++) {
        snow.push({ x: Math.random() * W, y: Math.random() * H, r: rand(1.3, 2.8), vy: rand(46, 94) });
      }
    }

    function updateHud() {
      const bTags = [];
      if (freezeT > 0) bTags.push(`❄️L${freezeLvl}:${Math.ceil(freezeT)}s`);
      if (tripleT > 0) bTags.push(`⚡L${tripleLvl}:${Math.ceil(tripleT)}s`);
      if (turretT > 0) bTags.push(`🏹L${turretLvl}:${Math.ceil(turretT)}s`);
      ui.setStats(`Skor:${score} · D${wave} · ${'⭐'.repeat(Math.max(0, hp))}${bTags.length ? ' · ' + bTags.join(' ') : ''}`);
    }

    function resetAll() {
      score = 0; wave = 1; kills = 0; hp = 5; over = false;
      freezeT = 0; tripleT = 0; turretT = 0; turretCD = 0;
      freezeLvl = 0; tripleLvl = 0; turretLvl = 0;
      hitFlash = 0; recoil = 0;
      wind = rand(-4.0, 4.0);
      targetWind = pickNextWind(wind);
      windTimer = rand(1.9, 3.4);
      spawnT = 0.4;
      bullets = []; enemies = []; powerups = []; particles = []; floats = [];
      initSnow();
      updateHud();
    }

    function fireAt(tx, ty) {
      if (over || fireCD > 0) return;
      const ox = defX(), oy = defY() - 22;
      const base = Math.atan2(Math.min(oy - 12, ty) - oy, tx - ox);
      const isTriple = tripleT > 0;
      const angles = isTriple ? [base - 0.18, base, base + 0.18] : [base];
      const dmg = isTriple ? getTripleDmg() : 1;
      angles.forEach(a => {
        bullets.push({
          x: ox, y: oy, vx: Math.cos(a) * 510, vy: Math.sin(a) * 510,
          isArrow: false, hitSet: null, dmg
        });
      });
      recoil = 1;
      fireCD = 0.17;
    }

    function fireTurretArrow(tx, ty) {
      if (enemies.length === 0) return;
      let target = enemies[0], bestD = Infinity;
      enemies.forEach(e => {
        const d = dist(tx, ty, e.x, e.y);
        if (d < bestD) { bestD = d; target = e; }
      });
      const ang = Math.atan2(target.y - ty, (target.x - wind * 16) - tx);
      bullets.push({
        x: tx, y: ty - 14,
        vx: Math.cos(ang) * 560,
        vy: Math.sin(ang) * 560,
        isArrow: true,
        hitSet: new Set(),
        dmg: 1
      });
    }

    function pickPowerup(tx, ty) {
      for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        if (dist(tx, ty, p.x, p.y) < 36) {
          if (p.kind === 'freeze') {
            freezeLvl = Math.min(6, freezeLvl + 1);
            freezeT = Math.min(6.0, 3.5 + (freezeLvl - 1) * 0.45);
            const slowPct = Math.round((1 - getSlowMul()) * 100);
            floats.push({ x: p.x, y: p.y, text: `YAVAŞLAT Lv.${freezeLvl} (-%${slowPct})`, color: '#80deea', life: 1.05, maxLife: 1.05 });
          } else if (p.kind === 'triple') {
            tripleLvl = Math.min(6, tripleLvl + 1);
            tripleT = Math.min(9.5, 6.0 + (tripleLvl - 1) * 0.6);
            floats.push({ x: p.x, y: p.y, text: `ÜÇLÜ x${getTripleDmg()} HASAR`, color: '#ffea00', life: 1.05, maxLife: 1.05 });
          } else {
            turretLvl = Math.min(6, turretLvl + 1);
            turretT = Math.min(14.5, 9.0 + (turretLvl - 1) * 0.9);
            turretCD = Math.min(turretCD, getTurretInterval());
            floats.push({ x: p.x, y: p.y, text: `TARET Lv.${turretLvl}`, color: '#ffd600', life: 1.1, maxLife: 1.1 });
          }
          ui.flashLeds();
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

    function spawnOneEnemy() {
      const slalomWave = wave >= 2 && (wave % 2 === 0 || wave >= 5);
      if (slalomWave && enemies.filter(e => e.kind === 'slalom').length < 2 && Math.random() < 0.25) {
        const rad = 15;
        const fromLeft = Math.random() < 0.5;
        enemies.push({
          uid: nextUid++,
          kind: 'slalom',
          hp: wave >= 6 ? 2 : 1,
          maxHp: wave >= 6 ? 2 : 1,
          sp: 62 + Math.min(36, (wave - 1) * 3.0),
          hDir: fromLeft ? 1 : -1,
          hSpeed: clamp(W * 0.85, 250, 420) + Math.min(100, (wave - 1) * 10),
          r: rad,
          x: fromLeft ? rad + 8 : W - rad - 8,
          y: -rad - 8,
          phase: 0
        });
        return;
      }

      const r = Math.random();
      let kind = 'cookie', hpE = 1, sp = 66 + Math.min(48, (wave - 1) * 4.5), rad = 16;
      if (r < 0.30) {
        kind = 'candy'; hpE = 1; sp = 94 + Math.min(54, (wave - 1) * 4.5); rad = 13;
      } else if (r > 0.66) {
        kind = 'snow';
        hpE = 2 + Math.min(4, Math.floor(wave / 5));
        sp = 50 + Math.min(34, (wave - 1) * 3.2);
        rad = 19;
      }
      if (wave % 2 === 0 && enemies.filter(e => e.kind === 'boss').length === 0 && Math.random() < 0.12) {
        kind = 'boss';
        hpE = Math.round(5 + Math.min(14, wave * 1.2));
        sp = 38 + Math.min(20, (wave - 1) * 1.8);
        rad = 28;
      }
      enemies.push({
        uid: nextUid++,
        kind, hp: hpE, maxHp: hpE, sp, r: rad,
        x: rand(28, W - 28), y: -rad - 8,
        phase: Math.random() * Math.PI * 2
      });
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; initSnow(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (fireCD > 0) fireCD -= dt;
      if (hitFlash > 0) hitFlash = Math.max(0, hitFlash - dt);
      if (recoil > 0) recoil = Math.max(0, recoil - dt * 6);

      // Daha sık ve daha sert değişen rüzgar (ana zorluk kaynağı)
      windTimer -= dt;
      if (windTimer <= 0) {
        targetWind = pickNextWind(wind);
        windTimer = rand(1.9, 3.4);
      }
      wind += (targetWind - wind) * Math.min(1, dt * 2.1);

      let hudDirty = false;
      if (freezeT > 0) {
        const p = Math.ceil(freezeT);
        freezeT = Math.max(0, freezeT - dt);
        if (Math.ceil(freezeT) !== p) hudDirty = true;
      }
      if (tripleT > 0) {
        const p = Math.ceil(tripleT);
        tripleT = Math.max(0, tripleT - dt);
        if (Math.ceil(tripleT) !== p) hudDirty = true;
      }
      if (turretT > 0) {
        const p = Math.ceil(turretT);
        turretT = Math.max(0, turretT - dt);
        if (Math.ceil(turretT) !== p) hudDirty = true;
        turretCD -= dt;
        if (turretCD <= 0 && !over) {
          fireTurretArrow(defX() - 62, defY() + 8);
          fireTurretArrow(defX() + 62, defY() + 8);
          turretCD = getTurretInterval();
        }
      }
      if (hudDirty) updateHud();
      if (holding && !over) fireAt(aimX, aimY);

      ctx.fillStyle = '#0c2240';
      ctx.fillRect(0, 0, W, H);

      // Rüzgarlı kar taneleri (güçlü rüzgarda çizgi izi bırakır)
      snow.forEach(s => {
        s.x += wind * 42 * dt;
        s.y += s.vy * dt;
        if (s.y > H) { s.y = -6; s.x = Math.random() * W; }
        if (s.x < -12) s.x = W + 8;
        if (s.x > W + 12) s.x = -8;
        if (Math.abs(wind) > 3.5) {
          ctx.strokeStyle = 'rgba(255,255,255,0.52)';
          ctx.lineWidth = s.r * 0.7;
          ctx.beginPath();
          ctx.moveTo(s.x, s.y);
          ctx.lineTo(s.x - wind * 2.2, s.y - 3);
          ctx.stroke();
        } else {
          ctx.fillStyle = 'rgba(255,255,255,0.65)';
          ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
        }
      });

      ctx.fillStyle = '#d7ecfb';
      ctx.fillRect(0, H - 56, W, 56);
      drawPineTree(ctx, 26, H - 62, 0.52, tNow * (2 + wave * 0.6));
      drawPineTree(ctx, W - 26, H - 62, 0.52, tNow * (2 + wave * 0.6) + 1.5);

      // Köşeli rüzgar göstergesi + şiddet çubuğu
      ctx.save();
      ctx.translate(W / 2, 20);
      ctx.fillStyle = 'rgba(0,0,0,0.64)';
      ctx.fillRect(-76, -12, 152, 24);
      ctx.strokeStyle = Math.abs(wind) > 5.0 ? '#ffea00' : 'rgba(179,229,252,0.5)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-76, -12, 152, 24);
      const barW = clamp(Math.abs(wind) / 8.4, 0, 1) * 72;
      ctx.fillStyle = Math.abs(wind) > 5.5 ? '#ff5252' : (Math.abs(wind) > 3.0 ? '#ffea00' : '#4fc3f7');
      ctx.fillRect(wind >= 0 ? 0 : -barW, 8, barW, 3);
      ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillStyle = Math.abs(wind) > 5.0 ? '#ffea00' : '#e1f5fe';
      const wArrow = wind > 0.3 ? '→'.repeat(Math.min(4, Math.ceil(wind / 2.1))) : (wind < -0.3 ? '←'.repeat(Math.min(4, Math.ceil(-wind / 2.1))) : '—');
      ctx.fillText(`Rüzgar: ${wArrow} ${Math.abs(wind).toFixed(1)}`, 0, 3);
      ctx.restore();

      if (!over) {
        // Daha yumuşak zorluk artışı
        spawnT -= dt;
        if (spawnT <= 0) {
          spawnOneEnemy();
          if (wave >= 3 && Math.random() < Math.min(0.24, (wave - 2) * 0.04)) spawnOneEnemy();
          spawnT = Math.max(0.56, 1.05 - Math.min(0.49, (wave - 1) * 0.032));
        }

        for (let i = bullets.length - 1; i >= 0; i--) {
          const b = bullets[i];
          const px = b.x, py = b.y;
          b.vx += wind * (b.isArrow ? 24 : 58) * dt;
          b.x += b.vx * dt;
          b.y += b.vy * dt;
          if (b.x < -30 || b.x > W + 30 || b.y < -30 || b.y > H + 30) { bullets.splice(i, 1); continue; }

          for (let j = enemies.length - 1; j >= 0; j--) {
            const e = enemies[j];
            if (b.isArrow && b.hitSet.has(e.uid)) continue;
            if (segCircleHit(px, py, b.x, b.y, e.x, e.y, e.r + 5)) {
              if (b.isArrow) b.hitSet.add(e.uid);
              e.hp -= (b.dmg || 1);
              spawnParticles(particles, b.x, b.y, 6, b.isArrow ? ['#ffd600', '#fff'] : (b.dmg >= 2 ? ['#ffd600', '#ff9800'] : ['#fff', '#80deea']), 100, 0.28, 2.4);
              if (e.hp <= 0) {
                const pts = e.kind === 'boss' ? 140 : (e.kind === 'slalom' ? 55 : (e.kind === 'snow' ? 35 : 20));
                score += pts; kills++;
                floats.push({ x: e.x, y: e.y, text: `+${pts}`, color: e.kind === 'slalom' ? '#ffd600' : '#fff', life: 0.65, maxLife: 0.65 });
                spawnParticles(particles, e.x, e.y, 12, LED_COLORS.concat('#fff'), 150, 0.48, 3.2);
                const dropChance = e.kind === 'boss' ? 0.60 : (e.kind === 'slalom' ? 0.34 : 0.20);
                if (Math.random() < dropChance) {
                  const pRoll = Math.random();
                  const pKind = pRoll < 0.36 ? 'turret' : (pRoll < 0.68 ? 'triple' : 'freeze');
                  powerups.push({ x: clamp(e.x, 34, W - 34), y: clamp(e.y, 56, H - 140), kind: pKind, life: 7.0 });
                }
                enemies.splice(j, 1);
                if (kills >= wave * 15) {
                  wave++;
                  ui.flashLeds();
                  const waveTxt = (wave >= 2 && (wave % 2 === 0 || wave >= 5)) ? `DALGA ${wave}! (SLALOM)` : `DALGA ${wave}!`;
                  floats.push({ x: W / 2, y: H / 2 - 40, text: waveTxt, color: '#ffd600', life: 1.2, maxLife: 1.2 });
                }
                updateHud();
              }
              if (!b.isArrow) { bullets.splice(i, 1); break; }
            }
          }
        }

        const tx = defX(), ty = defY();
        const spMul = freezeT > 0 ? getSlowMul() : 1;
        for (let i = enemies.length - 1; i >= 0; i--) {
          const e = enemies[i];
          if (e.kind === 'slalom') {
            e.x += e.hDir * e.hSpeed * spMul * dt;
            if (e.x <= e.r + 6) { e.x = e.r + 6; e.hDir = 1; }
            else if (e.x >= W - e.r - 6) { e.x = W - e.r - 6; e.hDir = -1; }
            e.y += e.sp * spMul * dt;
          } else {
            e.phase += dt * 3.5;
            const dx = tx - e.x, dy = ty - e.y;
            const d = Math.hypot(dx, dy) || 1;
            e.x += ((dx / d) * e.sp + Math.sin(e.phase) * (e.kind === 'cookie' ? 30 : 8)) * spMul * dt;
            e.y += (dy / d) * e.sp * spMul * dt;
            e.x = clamp(e.x, e.r, W - e.r);
          }

          const dToDef = dist(e.x, e.y, tx, ty);
          if (dToDef < e.r + 24 || e.y > H - 54) {
            hp--; hitFlash = 0.25;
            spawnParticles(particles, tx, ty - 14, 16, ['#ff5252', '#ffd600'], 160, 0.5, 3.5);
            enemies.splice(i, 1);
            updateHud();
            if (hp <= 0) {
              over = true;
              const best = setBest('defense', score);
              ui.showOver('Kaybettin', `Skor: ${score} · Dalga: ${wave}\nRekor: ${best}`);
            }
          }
        }
      }

      for (let i = powerups.length - 1; i >= 0; i--) {
        const p = powerups[i];
        p.life -= dt;
        if (p.life <= 0) { powerups.splice(i, 1); continue; }
        const curLvl = p.kind === 'freeze' ? freezeLvl : (p.kind === 'turret' ? turretLvl : tripleLvl);
        ctx.save();
        ctx.translate(p.x, p.y + Math.sin(tNow * 5 + i) * 4);
        ctx.beginPath(); ctx.arc(0, 0, 18, 0, Math.PI * 2);
        ctx.fillStyle = p.kind === 'freeze' ? '#00acc1' : (p.kind === 'turret' ? '#d84315' : '#fbc02d');
        ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
        ctx.font = '15px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(p.kind === 'freeze' ? '❄️' : (p.kind === 'turret' ? '🏹' : '⚡'), 0, -1);
        ctx.font = '900 9px sans-serif'; ctx.fillStyle = '#ffffff';
        ctx.fillText(`L${Math.min(6, curLvl + 1)}`, 0, 24);
        ctx.restore();
      }

      enemies.forEach(e => {
        ctx.save();
        ctx.translate(e.x, e.y);
        if (freezeT > 0) ctx.filter = 'hue-rotate(150deg) brightness(1.15)';
        if (e.kind === 'slalom') {
          const tail = -e.hDir;
          ctx.strokeStyle = 'rgba(255, 214, 0, 0.72)';
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.moveTo(tail * 14, -7); ctx.lineTo(tail * 34, -7);
          ctx.moveTo(tail * 16, 0); ctx.lineTo(tail * 42, 0);
          ctx.moveTo(tail * 14, 7); ctx.lineTo(tail * 34, 7);
          ctx.stroke();

          ctx.rotate(tNow * 10 * e.hDir);
          ctx.beginPath();
          for (let k = 0; k < 10; k++) {
            const rr = k % 2 === 0 ? e.r + 2 : e.r * 0.56;
            const a = (Math.PI / 5) * k;
            if (k === 0) ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
            else ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
          }
          ctx.closePath();
          ctx.fillStyle = '#ff1744'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#ffd600'; ctx.stroke();
          ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2);
          ctx.fillStyle = '#fff'; ctx.fill();
        } else if (e.kind === 'cookie') {
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#a46431'; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
          ctx.fillStyle = '#111';
          ctx.beginPath(); ctx.arc(-5, -3, 2.2, 0, Math.PI * 2); ctx.arc(5, -3, 2.2, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#ff1744'; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(-6, 5); ctx.lineTo(6, 5); ctx.stroke();
        } else if (e.kind === 'candy') {
          ctx.rotate(tNow * 6.5);
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#fff'; ctx.fill(); ctx.lineWidth = 4; ctx.strokeStyle = '#e53935'; ctx.setLineDash([7, 7]); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.beginPath(); ctx.arc(0, 0, e.r, 0, Math.PI * 2);
          ctx.fillStyle = '#f1f5f9'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = e.hp < e.maxHp ? '#ef5350' : '#90caf9'; ctx.stroke();
          ctx.strokeStyle = '#111'; ctx.lineWidth = 2.4;
          ctx.beginPath(); ctx.moveTo(-8, -7); ctx.lineTo(-2, -3); ctx.moveTo(8, -7); ctx.lineTo(2, -3); ctx.stroke();
          ctx.fillStyle = '#ff6d00';
          ctx.beginPath(); ctx.moveTo(0, -1); ctx.lineTo(9, 2); ctx.lineTo(0, 5); ctx.closePath(); ctx.fill();
          if (e.kind === 'boss') { ctx.fillStyle = '#222'; ctx.fillRect(-14, -e.r - 12, 28, 12); }
        }
        ctx.restore();
      });

      bullets.forEach(b => {
        if (b.isArrow) {
          const ang = Math.atan2(b.vy, b.vx);
          ctx.save();
          ctx.translate(b.x, b.y); ctx.rotate(ang);
          ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.8;
          ctx.beginPath(); ctx.moveTo(-14, 0); ctx.lineTo(9, 0); ctx.stroke();
          ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.moveTo(13, 0); ctx.lineTo(6, -3.5); ctx.lineTo(6, 3.5); ctx.closePath(); ctx.fill();
          ctx.restore();
        } else {
          const dmg = b.dmg || 1;
          ctx.beginPath(); ctx.arc(b.x, b.y, 5.2 + Math.min(3.2, (dmg - 1) * 0.65), 0, Math.PI * 2);
          ctx.fillStyle = dmg >= 3 ? '#fff59d' : '#e1f5fe';
          ctx.fill();
          ctx.lineWidth = dmg >= 2 ? 2.2 : 1.6;
          ctx.strokeStyle = dmg >= 2 ? '#ff9800' : '#00e5ff';
          ctx.stroke();
        }
      });

      if (turretT > 0) {
        [defX() - 62, defX() + 62].forEach((tx, idx) => {
          const ty = defY() + 8;
          ctx.save();
          ctx.translate(tx, ty);
          ctx.strokeStyle = '#5d4037'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.moveTo(-10, 18); ctx.lineTo(0, 2); ctx.lineTo(10, 18); ctx.stroke();
          ctx.strokeStyle = '#ff8f00'; ctx.lineWidth = 3.5;
          ctx.beginPath(); ctx.moveTo(-16, -2); ctx.quadraticCurveTo(0, -24, 16, -2); ctx.stroke();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2;
          ctx.beginPath(); ctx.moveTo(-16, -2); ctx.lineTo(16, -2); ctx.stroke();
          ctx.fillStyle = LED_COLORS[(Math.floor(tNow * 8) + idx) % LED_COLORS.length];
          ctx.beginPath(); ctx.arc(0, 2, 3.2, 0, Math.PI * 2); ctx.fill();
          ctx.restore();
        });
      }

      drawSnowmanDefender(ctx, defX(), defY(), hitFlash > 0, recoil, tNow);
      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 4: HEDEF KULESİ ==================== */
  function startStackGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    const BOX_H = 38;
    let baseW = Math.min(180, W * 0.48);
    let stack = [], activeBox = null, scraps = [], particles = [], floats = [];
    let score = 0, combo = 0, camY = 0, over = false, tNow = 0, gameOverDelay = 0;

    function updateHud() { ui.setStats(`Skor: ${score} · Seri: ${combo} · Rekor: ${getBest('stack')}`); }

    function spawnNext() {
      const prev = stack[stack.length - 1];
      const fromLeft = stack.length % 2 === 1;
      // Daha yavaş ve kolay tempo
      const speed = Math.min(330, 128 + stack.length * 7);
      activeBox = {
        x: fromLeft ? 4 : W - prev.w - 4,
        faceX: fromLeft ? 4 + (prev.faceX - prev.x) : (W - prev.w - 4) + (prev.faceX - prev.x),
        faceW: prev.faceW,
        y: stack.length * BOX_H,
        w: prev.w,
        dir: fromLeft ? 1 : -1,
        speed
      };
    }

    function resetAll() {
      baseW = Math.min(180, W * 0.48);
      score = 0; combo = 0; camY = 0; over = false; gameOverDelay = 0;
      scraps = []; particles = []; floats = [];
      const startX = (W - baseW) / 2;
      stack = [{ x: startX, faceX: startX, faceW: baseW, y: 0, w: baseW, glow: 0 }];
      spawnNext();
      updateHud();
    }

    function dropBox() {
      if (over || !activeBox) return;
      const prev = stack[stack.length - 1];
      const cur = activeBox;

      const diff = Math.abs(cur.x - prev.x);
      if (diff <= 2.5) {
        combo++;
        score += 2;
        const grow = Math.min(8, Math.max(0, baseW - prev.w));
        const newW = prev.w + grow;
        const idealX = prev.x - grow / 2;
        const newX = clamp(idealX, 4, W - 4 - newW);
        const newFaceX = prev.faceX + (newX - idealX);
        stack.push({ x: newX, faceX: newFaceX, faceW: prev.faceW, y: cur.y, w: newW, glow: 0.9 });
        const sy = H - 84 - cur.y + camY;
        ui.flashLeds();
        spawnParticles(particles, newX + newW / 2, sy, 18, ['#ffd600', '#00e676', '#fff'], 170, 0.65, 3.8);
        floats.push({
          x: newX + newW / 2, y: sy - 14,
          text: grow > 0 ? `TAM MERKEZ! +GENİŞ (x${combo})` : `TAM MERKEZ! x${combo}`,
          color: '#ffea00', life: 0.95, maxLife: 0.95
        });
        activeBox = null;
        spawnNext();
        updateHud();
        return;
      }

      const left = Math.max(prev.x, cur.x);
      const right = Math.min(prev.x + prev.w, cur.x + cur.w);
      const overlap = right - left;

      if (overlap <= 0) {
        scraps.push({
          x: cur.x, faceX: cur.faceX, faceW: cur.faceW, y: cur.y, w: cur.w,
          vx: cur.dir * 75, vy: 40, rot: 0, vrot: cur.dir * 2.8
        });
        activeBox = null;
        over = true;
        gameOverDelay = 0.55;
        return;
      }

      combo = 0;
      const cutX = cur.x < prev.x ? cur.x : right;
      const cutW = cur.w - overlap;
      scraps.push({
        x: cutX, faceX: cur.faceX, faceW: cur.faceW, y: cur.y, w: cutW,
        vx: cur.x < prev.x ? -95 : 95, vy: 20, rot: 0,
        vrot: cur.x < prev.x ? -3.2 : 3.2
      });
      stack.push({ x: left, faceX: cur.faceX, faceW: cur.faceW, y: cur.y, w: overlap, glow: 0 });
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
        const dx = activeBox.dir * activeBox.speed * dt;
        activeBox.x += dx;
        activeBox.faceX += dx;
        if (activeBox.x <= 4) {
          const fix = 4 - activeBox.x;
          activeBox.x = 4; activeBox.faceX += fix; activeBox.dir = 1;
        }
        if (activeBox.x + activeBox.w >= W - 4) {
          const fix = (W - 4 - activeBox.w) - activeBox.x;
          activeBox.x += fix; activeBox.faceX += fix; activeBox.dir = -1;
        }
      }
      const targetCam = Math.max(0, stack.length * BOX_H - H * 0.55);
      camY += (targetCam - camY) * Math.min(1, dt * 6);

      if (over && gameOverDelay > 0) {
        gameOverDelay -= dt;
        if (gameOverDelay <= 0) {
          const best = setBest('stack', score);
          ui.showOver('Kaybettin', `Skor: ${score}\nRekor: ${best}`);
        }
      }

      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, score > 20 ? '#1b0f3f' : '#091936');
      g.addColorStop(1, '#17385f');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      for (let i = 0; i < 24; i++) {
        ctx.beginPath(); ctx.arc((i * 113) % W, (i * 73 + camY * 0.15) % H, 1.5, 0, Math.PI * 2); ctx.fill();
      }
      const baseScreenY = H - 84 + camY;
      ctx.fillStyle = '#e3f2fd';
      ctx.fillRect(0, baseScreenY + BOX_H, W, H);
      drawPineTree(ctx, 28, baseScreenY + BOX_H - 22, 0.58, tNow * 3);
      drawPineTree(ctx, W - 28, baseScreenY + BOX_H - 22, 0.58, tNow * 3 + 1.4);

      stack.forEach((b, idx) => {
        const sy = H - 84 - b.y + camY;
        if (sy > H + 50 || sy < -60) return;
        drawTargetBands(ctx, b.x, sy, b.w, BOX_H, b.faceX, b.faceW, tNow * 3 + idx * 0.5, b.glow);
        if (b.glow > 0) b.glow = Math.max(0, b.glow - dt * 1.4);
      });

      if (activeBox) {
        const sy = H - 84 - activeBox.y + camY;
        drawTargetBands(ctx, activeBox.x, sy, activeBox.w, BOX_H, activeBox.faceX, activeBox.faceW, tNow * 6, 0);
      }

      for (let i = scraps.length - 1; i >= 0; i--) {
        const sc = scraps[i];
        sc.vy -= 540 * dt;
        sc.x += sc.vx * dt; sc.faceX += sc.vx * dt;
        sc.y += sc.vy * dt;
        sc.rot += sc.vrot * dt;
        const sy = H - 84 - sc.y + camY;
        if (sy > H + 80) { scraps.splice(i, 1); continue; }
        ctx.save();
        ctx.translate(sc.x + sc.w / 2, sy + BOX_H / 2);
        ctx.rotate(sc.rot);
        drawTargetBands(ctx, -sc.w / 2, -BOX_H / 2, sc.w, BOX_H, -sc.w / 2 + (sc.faceX - sc.x), sc.faceW, undefined, 0);
        ctx.restore();
      }

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
    };
  }

  /* ==================== OYUN 5: ÇELENK OKÇUSU ==================== */
  function startWreathGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    let stage = 1, rot = 0, spinVel = 1.65, tNow = 0;
    let arrowsLeft = 6, stuckArrows = [], blockers = [], flying = null;
    let state = 'play', waitT = 0, wreathBurst = 0, shake = 0;
    let particles = [], floats = [], snow = [];

    const cx = () => W / 2;
    const cy = () => clamp(H * 0.35, 130, 225);
    const radius = () => clamp(Math.min(W, H) * 0.185, 58, 86);
    const bowY = () => H - 84;

    function initSnow() {
      snow = [];
      for (let i = 0; i < 36; i++) {
        snow.push({ x: Math.random() * W, y: Math.random() * H, r: rand(1.2, 2.6), vy: rand(30, 68) });
      }
    }

    function updateHud() {
      const best = getBest('wreath_stage');
      ui.setStats(`Tur: ${stage} · Kalan Ok: ${arrowsLeft} · Rekor: Tur ${Math.max(best, stage)}`);
    }

    function setupStage(sNum) {
      stage = sNum;
      setBest('wreath_stage', stage);
      arrowsLeft = Math.min(10, 5 + Math.floor(sNum * 0.8));
      stuckArrows = []; blockers = []; flying = null;
      state = 'play'; wreathBurst = 0;

      const occ = [];
      const pickFreeAngle = (minGap) => {
        for (let t = 0; t < 45; t++) {
          const a = Math.random() * Math.PI * 2;
          if (occ.every(o => angleDiff(a, o) >= minGap)) { occ.push(a); return a; }
        }
        return null;
      };

      const types = ['candy', 'gift', 'ornament'];
      const blkCount = Math.min(5, 1 + Math.ceil(sNum * 0.65));
      for (let i = 0; i < blkCount; i++) {
        const a = pickFreeAngle(0.68);
        if (a !== null) {
          const kind = types[(sNum + i) % types.length];
          blockers.push({
            angle: a,
            kind,
            hitHalf: kind === 'gift' ? 0.24 : 0.22,
            color: i % 2 === 0 ? '#ffd600' : '#ff1744'
          });
        }
      }
      updateHud();
    }

    function resetAll() {
      rot = 0; shake = 0; particles = []; floats = [];
      initSnow();
      setupStage(1);
    }

    function shoot() {
      if (state !== 'play' || flying || arrowsLeft <= 0) return;
      flying = { x: cx(), y: bowY() - 26, vy: -1120 };
    }

    ui.canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); shoot(); }, { signal });
    window.addEventListener('keydown', (e) => {
      if (e.key === ' ' || e.key === 'ArrowUp') { e.preventDefault(); shoot(); }
    }, { signal });

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; initSnow(); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (shake > 0) shake = Math.max(0, shake - dt * 28);

      const dir = stage % 2 === 0 ? -1 : 1;
      const base = Math.min(3.3, 1.35 + stage * 0.22);
      if (stage >= 3) {
        spinVel = dir * base * (0.45 + 0.85 * Math.sin(tNow * (1.2 + stage * 0.14)));
      } else {
        spinVel = dir * base;
      }
      if (state === 'play') rot += spinVel * dt;

      if (state === 'clear') {
        waitT -= dt;
        wreathBurst += dt * 220;
        if (waitT <= 0) setupStage(stage + 1);
      } else if (state === 'fail') {
        waitT -= dt;
        if (waitT <= 0 && !ui.isOverShown) {
          ui.isOverShown = true;
          const best = setBest('wreath_stage', stage);
          ui.showOver('Kaybettin', `Ulaşılan Tur: ${stage}\nEn İyi Tur: ${best}`);
        }
      }

      if (flying && state === 'play') {
        const prevY = flying.y;
        flying.y += flying.vy * dt;
        const rimY = cy() + radius();
        if (flying.y <= rimY && prevY >= cy()) {
          flying = null;
          const localA = normAngle(Math.PI / 2 - rot);
          const hitArrow = stuckArrows.some(a => angleDiff(localA, a.angle) < 0.19);
          const hitBlk = blockers.some(b => angleDiff(localA, b.angle) < b.hitHalf);

          if (hitArrow || hitBlk) {
            state = 'fail';
            waitT = 0.55;
            shake = 10;
            spawnParticles(particles, cx(), rimY, 22, ['#ff5252', '#ffd600', '#fff'], 200, 0.65, 3.8);
            floats.push({ x: cx(), y: rimY - 12, text: 'ENGEL!', color: '#ff5252', life: 0.9, maxLife: 0.9 });
          } else {
            stuckArrows.push({ angle: localA, col: LED_COLORS[stuckArrows.length % LED_COLORS.length] });
            arrowsLeft--;
            spawnParticles(particles, cx(), rimY, 8, ['#fff', '#81d4fa'], 90, 0.3, 2.5);
            updateHud();

            if (arrowsLeft === 0) {
              state = 'clear';
              waitT = 0.72;
              ui.flashLeds();
              spawnParticles(particles, cx(), cy(), 30, LED_COLORS.concat('#fff', '#2e7d32'), 230, 0.8, 4.2);
              floats.push({ x: cx(), y: cy(), text: `TUR ${stage} TAMAM!`, color: '#ffd600', life: 1.1, maxLife: 1.1 });
            }
          }
        }
      }

      ctx.save();
      if (shake > 0) ctx.translate(rand(-shake, shake), rand(-shake, shake));
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07142b'); g.addColorStop(1, '#12305a');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      snow.forEach(s => {
        s.y += s.vy * dt;
        if (s.y > H) { s.y = -6; s.x = Math.random() * W; }
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2); ctx.fill();
      });

      const wx = cx(), wy = cy(), R = radius();

      ctx.save();
      ctx.translate(wx, wy);
      ctx.rotate(rot);

      stuckArrows.forEach(a => {
        ctx.save();
        ctx.rotate(a.angle);
        const off = wreathBurst;
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(R - 8 + off, 0); ctx.lineTo(R + 34 + off, 0); ctx.stroke();
        ctx.fillStyle = a.col;
        ctx.beginPath(); ctx.moveTo(R + 28 + off, 0); ctx.lineTo(R + 38 + off, -5); ctx.lineTo(R + 34 + off, 0); ctx.lineTo(R + 38 + off, 5); ctx.closePath(); ctx.fill();
        ctx.restore();
      });

      blockers.forEach(b => {
        ctx.save();
        ctx.rotate(b.angle);
        const off = wreathBurst;
        if (b.kind === 'candy') {
          roundRectPath(ctx, R - 6 + off, -6, 26, 12, 5);
          ctx.fillStyle = '#fff'; ctx.fill();
          ctx.strokeStyle = '#e53935'; ctx.lineWidth = 3.5; ctx.setLineDash([5, 5]); ctx.stroke(); ctx.setLineDash([]);
        } else if (b.kind === 'gift') {
          ctx.strokeStyle = 'rgba(255, 46, 46, 0.85)'; ctx.lineWidth = 2.5;
          roundRectPath(ctx, R - 3 + off, -12, 24, 24, 5); ctx.stroke();
          drawGiftBox(ctx, R - 1 + off, -10, 20, 20, '#b71c1c', '#ffd600');
        } else {
          ctx.beginPath(); ctx.arc(R + 11 + off, 0, 12, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 46, 46, 0.9)'; ctx.lineWidth = 2.4; ctx.stroke();
          ctx.beginPath(); ctx.arc(R + 11 + off, 0, 9.5, 0, Math.PI * 2);
          ctx.fillStyle = b.color; ctx.fill();
          ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.4; ctx.stroke();
          ctx.strokeStyle = '#111'; ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(R + 7 + off, -4); ctx.lineTo(R + 15 + off, 4);
          ctx.moveTo(R + 15 + off, -4); ctx.lineTo(R + 7 + off, 4);
          ctx.stroke();
        }
        ctx.restore();
      });

      if (state !== 'clear') {
        ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.strokeStyle = '#1b5e20'; ctx.lineWidth = 22; ctx.stroke();
        ctx.strokeStyle = '#2e7d32'; ctx.lineWidth = 14; ctx.stroke();
        for (let i = 0; i < 12; i++) {
          const a = (Math.PI * 2 * i) / 12;
          ctx.fillStyle = LED_COLORS[(Math.floor(tNow * 6) + i) % LED_COLORS.length];
          ctx.beginPath(); ctx.arc(Math.cos(a) * R, Math.sin(a) * R, 4, 0, Math.PI * 2); ctx.fill();
        }
        const ir = R - 10;
        [[1, '#fff'], [0.8, '#222'], [0.6, '#00a8e8'], [0.4, '#e31c25'], [0.2, '#ffe600']].forEach(ring => {
          ctx.beginPath(); ctx.arc(0, 0, ir * ring[0], 0, Math.PI * 2);
          ctx.fillStyle = ring[1]; ctx.fill();
          ctx.lineWidth = 0.8; ctx.strokeStyle = '#111'; ctx.stroke();
        });
      }
      ctx.restore();

      if (flying) {
        ctx.save();
        ctx.translate(flying.x, flying.y);
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.moveTo(0, 28); ctx.lineTo(0, -10); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(-4.5, -6); ctx.lineTo(4.5, -6); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff5252';
        ctx.beginPath(); ctx.moveTo(0, 26); ctx.lineTo(-5, 34); ctx.lineTo(0, 30); ctx.lineTo(5, 34); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      const by = bowY();
      ctx.save();
      ctx.translate(wx, by);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.moveTo(-34, 0); ctx.lineTo(0, flying ? 4 : 16); ctx.lineTo(34, 0); ctx.stroke();
      ctx.strokeStyle = '#ff8f00'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(-34, 0); ctx.quadraticCurveTo(0, -28, 34, 0); ctx.stroke();
      if (!flying && arrowsLeft > 0) {
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.8;
        ctx.beginPath(); ctx.moveTo(0, 16); ctx.lineTo(0, -26); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(0, -32); ctx.lineTo(-4, -23); ctx.lineTo(4, -23); ctx.closePath(); ctx.fill();
      }
      ctx.restore();

      for (let i = 0; i < arrowsLeft; i++) {
        const ay = H - 36 - i * 11;
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(16, ay); ctx.lineTo(40, ay); ctx.stroke();
        ctx.fillStyle = '#ff5252';
        ctx.beginPath(); ctx.arc(40, ay, 2.2, 0, Math.PI * 2); ctx.fill();
      }

      updateAndDrawParticles(ctx, particles, dt);
      updateAndDrawFloats(ctx, floats, dt);
      ctx.restore();
    };
  }

  /* ==================== OYUN 6: OKÇU KARDAN ADAM ==================== */
  function startJetpackGame(ui) {
    const { ctx, signal } = ui;
    let W = ui.W, H = ui.H;
    const GROUND_H = 54, PIPE_W = 54, GRAV = 1080, FLAP = -392;
    let p, pipes, shotArrows, particles, floats, score, state, spawnT, tNow, recoilT;

    function updateHud() { ui.setStats(`Skor: ${score} · Rekor: ${getBest('jetpack')}`); }

    function resetAll() {
      p = { x: Math.min(115, W * 0.28), y: H * 0.44, vy: 0, r: 17 };
      pipes = []; shotArrows = []; particles = []; floats = [];
      score = 0; state = 'ready'; spawnT = 0.25; tNow = 0; recoilT = 0;
      updateHud();
    }

    function flap() {
      if (state === 'over') return;
      if (state === 'ready') state = 'play';
      p.vy = FLAP;
      recoilT = 0.16;
      shotArrows.push({
        x: p.x,
        y: p.y + 18,
        vx: -28,
        vy: 560,
        stuck: false,
        life: 1.4
      });
      spawnParticles(particles, p.x, p.y + 20, 7, ['#fff', '#ffd600', '#e1f5fe'], 90, 0.35, 3);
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
      ctx.fillRect(x - 4, capBottom ? y + h - 12 : y, w + 8, 12);
    }

    resetAll();
    ui.onResize = (nw, nh) => { W = nw; H = nh; p.x = Math.min(115, W * 0.28); };
    ui.onRestart = resetAll;

    return function step(dt) {
      tNow += dt;
      if (recoilT > 0) recoilT = Math.max(0, recoilT - dt);
      const curSp = state === 'play' ? Math.min(230, 165 + score * 2.2) : 0;

      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, '#07142b'); g.addColorStop(1, '#1e4273');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      if (state === 'ready') {
        p.y = H * 0.44 + Math.sin(tNow * 4) * 10;
      } else if (state === 'play') {
        p.vy += GRAV * dt;
        p.y += p.vy * dt;
        if (p.y < 18) { p.y = 18; p.vy = Math.max(0, p.vy); }

        spawnT -= dt;
        if (spawnT <= 0) { spawnPipe(); spawnT = 1.65; }

        for (let i = pipes.length - 1; i >= 0; i--) {
          const pp = pipes[i];
          pp.x -= curSp * dt;
          if (!pp.scored && pp.x + PIPE_W < p.x) {
            pp.scored = true; score++;
            floats.push({ x: p.x, y: p.y - 26, text: '+1', color: '#ffd600', life: 0.65, maxLife: 0.65 });
            if (score % 5 === 0) ui.flashLeds();
            updateHud();
          }
          if (pp.x + PIPE_W < -20) { pipes.splice(i, 1); continue; }

          const inX = p.x + p.r - 4 > pp.x && p.x - p.r + 4 < pp.x + PIPE_W;
          if (inX && (p.y - p.r + 4 < pp.gapY || p.y + p.r - 4 > pp.gapY + pp.gap)) state = 'over';
        }
        if (p.y + p.r > H - GROUND_H) state = 'over';

        if (state === 'over') {
          const best = setBest('jetpack', score);
          spawnParticles(particles, p.x, p.y, 18, ['#fff', '#81d4fa', '#ffd600'], 160, 0.6, 3.8);
          ui.showOver('Kaybettin', `Skor: ${score}\nRekor: ${best}`);
        }
      }

      for (let i = shotArrows.length - 1; i >= 0; i--) {
        const a = shotArrows[i];
        a.life -= dt;
        if (a.life <= 0) { shotArrows.splice(i, 1); continue; }
        if (!a.stuck) {
          a.x += (a.vx - curSp * 0.45) * dt;
          a.y += a.vy * dt;
          if (a.y >= H - GROUND_H + 6) {
            a.y = H - GROUND_H + 6;
            a.stuck = true;
            spawnParticles(particles, a.x, a.y - 4, 5, ['#fff', '#e3f2fd'], 70, 0.25, 2.2);
          }
        } else {
          a.x -= curSp * dt;
        }
        ctx.save();
        ctx.globalAlpha = Math.min(1, a.life * 1.4);
        ctx.translate(a.x, a.y);
        ctx.strokeStyle = '#ffd600'; ctx.lineWidth = 2.6;
        ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(0, 2); ctx.stroke();
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(-3.8, 0); ctx.lineTo(3.8, 0); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#ff5252';
        ctx.beginPath(); ctx.moveTo(0, -22); ctx.lineTo(-4.5, -28); ctx.lineTo(0, -25); ctx.lineTo(4.5, -28); ctx.closePath(); ctx.fill();
        ctx.restore();
      }

      pipes.forEach(pp => {
        drawCandyPillar(pp.x, 0, PIPE_W, pp.gapY, true);
        drawCandyPillar(pp.x, pp.gapY + pp.gap, PIPE_W, H - GROUND_H - (pp.gapY + pp.gap), false);
      });

      ctx.fillStyle = '#e8f4fc';
      ctx.fillRect(0, H - GROUND_H, W, GROUND_H);
      for (let x = 16; x < W; x += 34) {
        ctx.fillStyle = LED_COLORS[Math.floor(x / 34 + tNow * 4) % LED_COLORS.length];
        ctx.beginPath(); ctx.arc(x, H - GROUND_H + 8, 3, 0, Math.PI * 2); ctx.fill();
      }

      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(clamp(p.vy / 640, -0.35, 0.45));

      const strPull = recoilT > 0 ? -4 : 6;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(-16, 13); ctx.lineTo(0, 10 - strPull); ctx.lineTo(16, 13); ctx.stroke();
      ctx.strokeStyle = '#ff8f00'; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(-16, 13); ctx.quadraticCurveTo(0, 26, 16, 13); ctx.stroke();

      ctx.beginPath(); ctx.arc(0, 6, 12, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
      ctx.beginPath(); ctx.arc(0, -8, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#90caf9'; ctx.lineWidth = 1.4; ctx.stroke();
      ctx.fillStyle = '#e53935'; ctx.fillRect(-10, 0, 20, 4);
      ctx.beginPath(); ctx.moveTo(-9, -13); ctx.quadraticCurveTo(0, -28, 9, -13); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#111'; ctx.beginPath(); ctx.arc(4, -9, 1.8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff6d00';
      ctx.beginPath(); ctx.moveTo(8, -7); ctx.lineTo(17, -5); ctx.lineTo(8, -3); ctx.closePath(); ctx.fill();
      ctx.restore();

      updateAndDrawParticles(ctx, particles, dt, 180);
      updateAndDrawFloats(ctx, floats, dt);

      if (state === 'ready') {
        ctx.font = '800 19px sans-serif'; ctx.textAlign = 'center';
        ctx.fillStyle = '#ffd600';
        ctx.fillText('Dokun ve Aşağı Ok At! 🏹', W / 2, H * 0.28);
      }
    };
  }

  const RUNNERS = {
    tank: startTankGame,
    archery: startArcheryGame,
    defense: startDefenseGame,
    stack: startStackGame,
    wreath: startWreathGame,
    jetpack: startJetpackGame
  };

  function pickRandomGame(side) {
    const pool = POOLS[side] || POOLS.left;
    const candidates = pool.filter(id => id !== LAST_GAME[side]);
    const pick = candidates[Math.floor(Math.random() * candidates.length)] || pool[0];
    LAST_GAME[side] = pick;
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
    const gameId = pickRandomGame(side);

    const overlay = document.createElement('div');
    overlay.id = 'nyGameOverlay';
    overlay.innerHTML = `
      <div class="nyg-topbar">
        <div class="nyg-stats" id="nygStats"></div>
        <button type="button" class="nyg-exit" id="nygExitBtn">✕ Menüye Dön</button>
      </div>
      <div class="nyg-stage" id="nygStage">
        <canvas id="nyGameCanvas"></canvas>
        <button type="button" class="nyg-fire-btn" id="nygFireBtn">AT</button>
        <div class="nyg-modal" id="nygOverModal">
          <div class="nyg-card">
            <h3 id="nygOverTitle">Kaybettin</h3>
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
      canvas, ctx, ac, signal, fireBtn, W: 360, H: 520, isOverShown: false,
      onResize: null, onRestart: null,
      setStats: (txt) => { statsEl.textContent = txt; },
      flashLeds: () => {
        topbar.classList.add('nyg-led-flash');
        clearTimeout(flashTimer);
        flashTimer = setTimeout(() => topbar.classList.remove('nyg-led-flash'), 550);
      },
      showOver: (title, text) => {
        ui.isOverShown = true;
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
      ui.isOverShown = false;
      if (ui.onRestart) ui.onRestart();
    }, { signal });

    const stepFn = RUNNERS[gameId](ui);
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
