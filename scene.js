// The 3D raceway behind the scoreboard: the garage circuit with everyone's cars on it.
// Tuned for a Fire TV Stick: few draw calls, no shadow maps, and it lowers its own
// resolution when frames are slow. onSlow() is called if even that is not enough.
const THREE_URL = 'https://cdn.jsdelivr.net/npm/three@0.160.1/build/three.module.min.js';
const L = 3.2, R = 1.35, LOOP_X = 1.9, LOOP_R = 0.8, SIDE = 0.27, BASE = 0.14, HALF = 0.21;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export async function createScene(canvas, { onSlow, visible }) {
  const T = await import(THREE_URL);
  const V = (x, y, z) => new T.Vector3(x, y, z);
  const gl = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  const scene = new T.Scene(), night = new T.Color('#0a1512');
  const paint2d = (wide, high, draw) => { const c = document.createElement('canvas'); c.width = wide; c.height = high; draw(c.getContext('2d'), wide, high); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; };
  scene.background = paint2d(16, 256, (x) => { const g = x.createLinearGradient(0, 0, 0, 256); g.addColorStop(0, '#05080d'); g.addColorStop(0.42, '#0f2b33'); g.addColorStop(0.56, '#1c4a45'); g.addColorStop(0.6, '#0a1512'); g.addColorStop(1, '#070d0b'); x.fillStyle = g; x.fillRect(0, 0, 16, 256); }); scene.fog = new T.Fog(night, 9, 22);
  const cam = new T.PerspectiveCamera(45, 16 / 9, 0.05, 60);
  scene.add(new T.HemisphereLight('#cfe6ff', '#1d3a24', 1.5));
  const sun = new T.DirectionalLight('#fff1d6', 2.6); sun.position.set(-4, 8, 5); scene.add(sun);

  // ---- the circuit, counterclockwise from the left end of the front straight ----
  const pts = [], add = (p, u, gap) => pts.push({ p, u: u.normalize(), gap: !!gap });
  const marksAt = {};
  for (let x = -L; x < L; x += 0.08) { if (!marksAt.portal && x >= 0) marksAt.portal = pts.length; if (!marksAt.pump && x >= 0.9) marksAt.pump = pts.length; add(V(x, 0, R), V(0, 1, 0)); }
  const curve = (cx, dir) => { for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI, s = Math.sin(a), k = 0.5 * Math.min(1, s * 2);
    add(V(cx + dir * R * s, 0.12 * Math.min(1, s * 2) , dir * R * Math.cos(a)), V(-dir * s * k, 1, -dir * Math.cos(a) * k)); } };
  curve(L, 1);
  for (let x = L; x > LOOP_X; x -= 0.08) add(V(x, 0, -R + SIDE * smooth(L, LOOP_X + 0.1, x)), V(0, 1, 0));
  marksAt.loopIn = pts.length;
  for (let i = 0; i < 72; i++) { const a = (i / 72) * 2 * Math.PI; add(V(LOOP_X - LOOP_R * Math.sin(a), LOOP_R * (1 - Math.cos(a)), -R + SIDE * Math.cos(a / 2)), V(Math.sin(a), Math.cos(a), 0)); }
  marksAt.loopOut = pts.length;
  for (let x = LOOP_X; x > -L; x -= 0.08) {
    const up = x > -1.7 ? 0.42 * smooth(-0.5, -1.7, x) : 0.42 * (1 - smooth(-2.05, -3.1, x)), gap = x < -1.7 && x > -2.05;
    add(V(x, up + (gap ? 0.05 : 0), -R - SIDE * (1 - smooth(LOOP_X, 0.6, x))), V(0, 1, 0), gap);
  }
  curve(-L, -1);
  const N = pts.length, dist = [0];
  pts.forEach((q) => (q.p.y += BASE));
  for (let i = 0; i < N; i++) dist.push(dist[i] + pts[i].p.distanceTo(pts[(i + 1) % N].p));
  for (let i = 0; i < N; i++) pts[i].t = pts[(i + 1) % N].p.clone().sub(pts[(i - 1 + N) % N].p).normalize();
  const total = dist[N], at = Object.fromEntries(Object.entries(marksAt).map(([k, i]) => [k, dist[i]]));
  function sample(s, out) {
    s = ((s % total) + total) % total;
    let lo = 0, hi = N; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (dist[m] <= s) lo = m; else hi = m; }
    const a = pts[lo], b = pts[(lo + 1) % N], f = (s - dist[lo]) / (dist[lo + 1] - dist[lo]);
    out.p.lerpVectors(a.p, b.p, f); out.t.lerpVectors(a.t, b.t, f).normalize(); out.u.lerpVectors(a.u, b.u, f);
    out.side.crossVectors(out.t, out.u).normalize(); out.u.crossVectors(out.side, out.t);
    return out;
  }
  const frame = () => ({ p: V(0, 0, 0), t: V(1, 0, 0), u: V(0, 1, 0), side: V(0, 0, 1) });

  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new T.Mesh(geo, mat); m.position.set(x, y, z); scene.add(m); return m; };
  function ribbon(section, material) {
    const pos = [], idx = [], w = section.length;
    pts.forEach((q) => { const side = V(0, 0, 0).crossVectors(q.t, q.u).normalize(); section.forEach(([a, b]) => { const v = q.p.clone().addScaledVector(side, a).addScaledVector(q.u, b); pos.push(v.x, v.y, v.z); }); });
    for (let i = 0; i < N; i++) { const j = (i + 1) % N; if (pts[i].gap) continue;
      for (let k = 0; k < w - 1; k += 2) idx.push(i * w + k, j * w + k, i * w + k + 1, i * w + k + 1, j * w + k, j * w + k + 1); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    return mesh(g, material);
  }
  const h = 0.075, o = HALF + 0.035;
  ribbon([[-HALF, h], [-HALF, 0], [-HALF, 0], [HALF, 0], [HALF, 0], [HALF, h]], new T.MeshPhongMaterial({ color: '#ff5a0a', specular: '#ffb080', shininess: 45, side: T.DoubleSide }));
  const black = new T.MeshPhongMaterial({ color: '#15181b', specular: '#59636b', shininess: 30, side: T.DoubleSide });
  ribbon([[-HALF, h], [-o, h], [-o, h], [-o, -0.11], [-o, -0.11], [o, -0.11], [o, -0.11], [o, h], [o, h], [HALF, h]], black);

  // ---- table, scenery, portal and pump ----
  const lam = (color) => new T.MeshLambertMaterial({ color });
  mesh(new T.PlaneGeometry(60, 60), lam('#0d1613'), 0, -1.2).rotation.x = -Math.PI / 2;
  // Turf with floodlight pools and grain painted in, so no extra lights are needed.
  const turf = (lit, dark) => paint2d(512, 256, (x, w2, h2) => {
    x.fillStyle = dark; x.fillRect(0, 0, w2, h2);
    for (const cx of [0.22, 0.78, 0.5]) { const g = x.createRadialGradient(cx * w2, 120, 0, cx * w2, 120, 150); g.addColorStop(0, lit); g.addColorStop(1, lit + '00'); x.fillStyle = g; x.fillRect(0, 0, w2, h2); }
    for (let i = 0; i < 9000; i++) { x.fillStyle = i % 2 ? 'rgba(0,0,0,.13)' : 'rgba(255,255,255,.07)'; x.fillRect(Math.random() * w2, Math.random() * h2, 2, 2); }
  });
  mesh(new T.BoxGeometry(11, 0.3, 5), new T.MeshLambertMaterial({ map: turf('#8d8c22', '#2c3209') }), 0, -0.16);
  const infield = new T.Shape(); infield.absarc(L, 0, R, -Math.PI / 2, Math.PI / 2); infield.absarc(-L, 0, R, Math.PI / 2, Math.PI * 1.5);
  const field = new T.ShapeGeometry(infield, 24), uv = field.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 9.1 + 0.5, uv.getY(i) / 2.7 + 0.5);
  mesh(field, new T.MeshLambertMaterial({ map: turf('#2fa552', '#0c3a1c') }), 0, 0.005).rotation.x = -Math.PI / 2;
  const bush = new T.InstancedMesh(new T.IcosahedronGeometry(0.16, 0), lam('#1d5a30'), 26), m4 = new T.Matrix4();
  for (let i = 0; i < 26; i++) { const a = i * 2.4, far = i % 4 === 0, r = far ? 0.55 : 1; const x = far ? Math.cos(a) * 2.6 : Math.cos(a) * 5, z = far ? Math.sin(a) * 0.4 : Math.sign(Math.sin(a)) * (1.98 + (i % 3) * 0.13);
    m4.makeScale(r + (i % 3) * 0.2, r, r).setPosition(x, 0.08, z); bush.setMatrixAt(i, m4); }
  scene.add(bush);
  const box = (x, y, z, w, hh, d, mat) => mesh(new T.BoxGeometry(w, hh, d), mat, x, y, z);
  for (const z of [R - 0.36, R + 0.36]) box(0, 0.16, z, 0.7, 0.34, 0.2, black);
  const beam = new T.MeshBasicMaterial({ color: '#4db8ff', transparent: true, opacity: 0.5, blending: T.AdditiveBlending, depthWrite: false });
  for (const x of [-0.18, 0.18]) box(x, 0.25, R, 0.02, 0.2, 0.44, beam);
  box(0.95, 0.35, R - 0.36, 0.4, 0.7, 0.24, black); box(0.95, 0.72, R - 0.14, 0.4, 0.16, 0.66, black);
  mesh(new T.CylinderGeometry(0.2, 0.22, 0.2, 20), new T.MeshPhongMaterial({ color: '#2196f3', shininess: 80 }), 0.95, 0.88, R - 0.2);

  const glowTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, '#fff'); g.addColorStop(0.25, 'rgba(255,255,255,.5)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new T.CanvasTexture(c); })();
  const glow = (color, opacity = 1) => ({ map: glowTex, color, opacity, transparent: true, blending: T.AdditiveBlending, depthWrite: false });
  for (const [x, z] of [[-5, -2.2], [5, -2.2]]) {
    mesh(new T.CylinderGeometry(0.03, 0.05, 3), black, x, 1.4, z); box(x, 2.9, z, 0.7, 0.3, 0.1, new T.MeshBasicMaterial({ color: '#fffbe8' }));
    const s = new T.Sprite(new T.SpriteMaterial({ ...glow('#ffe9b8', 0.4), fog: false })); s.position.set(x, 2.9, z + 0.1); s.scale.setScalar(3); scene.add(s);
  }

  // ---- raceway sign ----
  const signCanvas = document.createElement('canvas'); signCanvas.width = 1024; signCanvas.height = 192;
  const signTex = new T.CanvasTexture(signCanvas); signTex.colorSpace = T.SRGBColorSpace;
  const sign = new T.Group(); sign.position.set(-1.35, 0.42, -0.25); scene.add(sign); sign.visible = false;
  const face = new T.Mesh(new T.PlaneGeometry(3.2, 0.6), new T.MeshBasicMaterial({ map: signTex })); face.position.z = 0.035;
  sign.add(new T.Mesh(new T.BoxGeometry(3.3, 0.7, 0.06), black), face);
  let title = '';
  function setTitle(s) {
    if (s === title) return;
    title = s; sign.visible = !!s; if (!s) return;
    const x = signCanvas.getContext('2d'); x.fillStyle = '#f6f4ea'; x.fillRect(0, 0, 1024, 192);
    for (let i = 0; i < 64; i++) for (let j = 0; j < 2; j++) { x.fillStyle = (i + j) % 2 ? '#101416' : '#f6f4ea'; x.fillRect(i * 16, j * 16, 16, 16); x.fillRect(i * 16, 160 + j * 16, 16, 16); }
    let size = 124; const font = () => (x.font = `italic 800 ${size}px "Barlow Condensed", sans-serif`); font();
    while (x.measureText(s.toUpperCase()).width > 960 && size > 40) { size -= 4; font(); }
    x.fillStyle = '#d63c00'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s.toUpperCase(), 512, 100); signTex.needsUpdate = true;
  }

  // ---- cars ----
  const profile = (list, depth, bevel) => { const s = new T.Shape(list.map(([x, y]) => new T.Vector2(x, y))); const g = new T.ExtrudeGeometry(s, { depth, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 1 }); g.translate(0, 0, -depth / 2); return g; };
  const bodyGeo = profile([[-0.24, 0.045], [0.25, 0.04], [0.26, 0.07], [0.12, 0.105], [-0.08, 0.12], [-0.24, 0.125]], 0.17, 0.014);
  const cabinGeo = profile([[-0.17, 0.12], [0.1, 0.105], [0.0, 0.175], [-0.1, 0.178]], 0.1, 0.012);
  const wingGeo = new T.BoxGeometry(0.05, 0.012, 0.22), wheelGeo = new T.CylinderGeometry(0.047, 0.047, 0.23, 14); wheelGeo.rotateX(Math.PI / 2);
  const glass = new T.MeshPhongMaterial({ color: '#0c1218', specular: '#bcd8ff', shininess: 90 }), rubber = lam('#0b0c0d');
  const flat = new T.PlaneGeometry(1, 1); flat.rotateX(-Math.PI / 2);
  const shadowMat = new T.MeshBasicMaterial({ map: glowTex, color: '#000', transparent: true, opacity: 0.6, depthWrite: false });
  function makeCar(color) {
    const g = new T.Group(); g.matrixAutoUpdate = false;
    const paint = new T.MeshPhongMaterial({ color, specular: '#fff', shininess: 70 });
    const wing = new T.Mesh(wingGeo, paint); wing.position.set(-0.23, 0.175, 0);
    const front = new T.Mesh(wheelGeo, rubber), back = new T.Mesh(wheelGeo, rubber); front.position.set(0.155, 0.047, 0); back.position.set(-0.15, 0.047, 0);
    const shade = new T.Mesh(flat, shadowMat); shade.scale.set(0.8, 1, 0.42); shade.position.y = 0.006;
    const beamMat = new T.MeshBasicMaterial(glow('#fff3cf', 0.55)), lamp = new T.Mesh(flat, beamMat); lamp.scale.set(0.9, 1, 0.4); lamp.position.set(0.5, 0.012, 0);
    const trail = new T.Mesh(flat, new T.MeshBasicMaterial(glow(color, 0.8))); trail.position.set(-0.3, 0.06, 0); trail.scale.set(0.3, 1, 0.24);
    g.add(new T.Mesh(bodyGeo, paint), new T.Mesh(cabinGeo, glass), wing, front, back, shade, lamp, trail);
    g.userData = { trail }; scene.add(g); return g;
  }
  let cars = new Map();
  function setCars(racers) {
    const old = cars; cars = new Map();
    for (const r of racers) { const same = old.get(r.id); if (same?.color === r.color) { cars.set(r.id, same); old.delete(r.id); } else cars.set(r.id, { color: r.color, node: makeCar(r.color) }); }
    for (const c of old.values()) { scene.remove(c.node); c.node.children[0].material.dispose(); }
  }
  const f = frame(), f2 = frame(), basis = new T.Matrix4(), spin = new T.Matrix4();
  function place(node, s, streak) {
    sample(s, f); basis.makeBasis(f.t, f.u, f.side).setPosition(f.p); node.matrix.copy(basis); node.matrixWorldNeedsUpdate = true;
    const { trail } = node.userData; trail.scale.x = streak; trail.position.x = -0.2 - streak * 0.42;
  }

  // ---- directing: cine is the car being featured, otherwise everyone cruises ----
  const DUR = { full: 4800, tease: 3600, loop: 4200, fall: 3800 };
  let cine = null, shift = [0, 0], want = [0, 0], cut = true, cruise = 0;
  const eye = V(0, 3, 7), look = V(0, 0.3, 0), eyeTo = V(0, 0, 0), lookTo = V(0, 0, 0);
  const lap = (from, to) => to + (to < from ? total : 0);
  function direct(now, dt) {
    let fov = 38, rate = 2;
    if (cine) {
      const t = Math.min(1, (now - cine.start) / cine.ms), { node } = cine.car, gate = at.portal - 2, brink = at.loopIn - 0.25;
      let s, fall = 0;
      if (cine.kind === 'full') s = gate + (total + 1.5) * t;
      else if (cine.kind === 'tease') s = gate + (brink - gate) * (1 - (1 - t) ** 1.7);
      else if (cine.kind === 'loop') s = brink + (lap(brink, at.portal) + 1 - brink) * t;
      else { const k = Math.min(1, t / 0.45); s = brink + (at.loopIn + (at.loopOut - at.loopIn) * 0.43 - brink) * (1 - (1 - k) ** 1.6); fall = Math.max(0, t - 0.45) * (cine.ms / 1000); }
      for (const c of cars.values()) c.node.visible = c.node === node;
      place(node, s, cine.kind === 'fall' ? 0.3 : 1.1);
      if (fall) {
        const y = Math.max(0.16, f.p.y - 0.05 - 2.6 * fall * fall), landed = y === 0.16, a = Math.min(fall, 1) * 4.2;
        spin.makeRotationZ(a); basis.multiply(spin); basis.setPosition(f.p.x + Math.min(fall, 1) * 0.3, y + (landed ? 0.02 : 0), f.p.z + Math.min(fall, 1) * 0.55); node.matrix.copy(basis);
      }
      const inLoop = cine.kind === 'fall' || (s > at.loopIn - 1.1 && s < at.loopOut + 0.7);
      const shot = inLoop ? 'loop' : s > at.loopOut ? 'after' : 'chase';
      if (shot !== cine.shot) { cine.shot = shot; cut = true; }
      if (inLoop) { eyeTo.set(LOOP_X + 0.5, 0.75, 1.0); lookTo.set(LOOP_X - 0.45, 0.6, -R).lerp(f.p, 0.2); fov = 52; rate = 6; }
      else { eyeTo.copy(f.p).addScaledVector(f.t, -1.15).addScaledVector(f.side, 0.12); eyeTo.y = f.p.y + 0.5; lookTo.copy(f.p).addScaledVector(f.t, 1); lookTo.y += 0.05; fov = 68; rate = 9; }
      if (now - cine.start > cine.ms) { cine = null; cut = true; }
    } else {
      cruise += dt * 1.7; let i = 0; const n = Math.max(1, cars.size);
      for (const c of cars.values()) { c.node.visible = true; place(c.node, at.portal + cruise + (i * total) / n + Math.sin(now / 2300 + i * 1.9) * (total / n) * 0.22, 0.45); i++; }
      const a = Math.sin(now / 14000) * 0.75; const far = want[2] ?? 1; eyeTo.set(Math.sin(a) * 9.4 * far, 4.1 * far, Math.cos(a) * 9.4 * far); lookTo.set(0, 0.25, 0);
    }
    const k = cut ? 1 : 1 - Math.exp(-rate * dt); cut = false;
    eye.lerp(eyeTo, k); look.lerp(lookTo, k); cam.position.copy(eye); cam.lookAt(look);
    const to = cine ? [0, 0] : want; for (const j of [0, 1]) shift[j] += (to[j] - shift[j]) * (cine ? 1 : k);
    cam.fov = fov; cam.setViewOffset(w, hgt, -shift[0] * w, -shift[1] * hgt, w, hgt); // offsets are fractions of the screen
  }

  // ---- loop, sized to what the device can do ----
  const widths = [1280, 960, 640]; let level = 0, w = 0, hgt = 0, prev = 0, frames = 0, spent = 0, dead = false;
  function fit() {
    const cw = canvas.clientWidth, ch = canvas.clientHeight; if (!cw || !ch) return false;
    const px = Math.min(widths[level], cw * (window.devicePixelRatio || 1));
    const high = Math.round((px * ch) / cw);
    if (w !== px || hgt !== high) { w = px; hgt = high; gl.setSize(w, hgt, false); }
    return true;
  }
  function tick(now) {
    if (dead) return; requestAnimationFrame(tick);
    if (!visible() || !fit()) { prev = 0; return; }
    const gapMs = prev ? now - prev : 16; prev = now;
    direct(now, Math.min(gapMs, 100) / 1000); gl.render(scene, cam);
    if (gapMs < 400 && ++frames > 20) spent += gapMs; // the first frames compile shaders
    if (frames >= 80) { const avg = spent / 60; frames = spent = 0; if (avg > 38) { if (level < 2) level++; else if (avg > 70) stop(); } }
  }
  function stop() { dead = true; gl.dispose(); onSlow(); }
  canvas.addEventListener('webglcontextlost', () => { if (!dead) { dead = true; onSlow(); } });
  requestAnimationFrame(tick);

  return {
    set(racers, name, offset) { setCars(racers); setTitle(name); want = offset; },
    play(kind, id) { const car = cars.get(id); if (!car || dead) return; cine = { kind, car, ms: DUR[kind], start: performance.now() }; cut = true; },
    end() { if (cine) { cine = null; cut = true; } },
    stats: () => ({ level, avg: frames > 20 ? spent / (frames - 20) : 0, calls: gl.info.render.calls, tris: gl.info.render.triangles }),
  };
}
