/* Assetless canvas view for the experiment. Open index.html only when scheduled. */
(function () {
  'use strict';
  const {
    Cloth, Replay, DT, GRID, SPACING, CYLINDER_RADIUS, CYLINDER_DRAW_HALF_LENGTH, TEAR_RATIO, TEAR_TICKS,
    THREAD_START, REPLAY_TICKS, alphaForRatio, point,
  } = ClothTouch;
  const { solidFacet, occludedPolygons, visibleSegments } = ClothDepth;
  const $ = id => document.getElementById(id);
  const canvas = $('cloth');
  const ctx = canvas.getContext('2d');
  const mode = $('mode');
  const slider = $('elasticity');
  const material = $('material');
  const materialStretch = { stretch: 45, cotton: 45 };
  const tear = $('tear');
  const replayButton = $('replay');
  const pointerGrabs = new Map();
  let cloth;
  let replay = null;
  let camera;
  let solid = [];
  let facets = [];
  let last = null;
  let accumulator = 0;
  let skipped = 0;
  let pendingInput = null;
  let inputDrawMs = null;
  let replayEnd = false;
  let lastStatus = '';
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const subtract = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = v => {
    const length = Math.hypot(...v);
    return length > 1e-10 ? v.map(x => x / length) : [0, 0, 1];
  };
  const light = unit([-0.32, 0.85, 0.52]);
  const clamp = (x, low, high) => Math.max(low, Math.min(high, x));

  function setReplayControls(active) {
    mode.disabled = active;
    material.disabled = active;
    slider.disabled = active;
    tear.disabled = active;
    replayButton.textContent = active ? 'Stop replay' : 'Play tiny replay';
  }

  function stopReplay() {
    if (!replay) return;
    cloth.endGrab('replay-left');
    cloth.endGrab('replay-right');
    replay = null;
    setReplayControls(false);
  }

  function releasePointers() {
    for (const [id, grab] of pointerGrabs) {
      cloth.endGrab(id);
      if (grab.companion !== null) cloth.endGrab(grab.companion);
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    }
    pointerGrabs.clear();
  }

  function reset() {
    if (cloth) {
      stopReplay();
      releasePointers();
    }
    cloth = new Cloth({ mode: mode.value, material: material.value, elasticity: Number(slider.value) / 100, tear: tear.checked });
    replayEnd = false;
    last = null;
    accumulator = 0;
    skipped = 0;
    pendingInput = null;
    inputDrawMs = null;
    resize();
  }

  function resize() {
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const yaw = cloth.mode === 'cylinder' ? 0.47 : 0.10;
    const pitch = cloth.mode === 'cylinder' ? 0.33 : 0.10;
    const view = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const right = [Math.cos(yaw), 0, -Math.sin(yaw)];
    const up = cross(view, right);
    camera = { width, height, right, up, view, scale: Math.min(width / 4.1, height / 4.0), centerY: cloth.mode === 'cylinder' ? -0.20 : 0 };
    solid = cloth.mode === 'cylinder' ? cylinderItems() : [];
    facets = solid.map(item => solidFacet(item.points)).filter(Boolean);
  }

  function project(p) {
    return {
      x: camera.width / 2 + dot(p, camera.right) * camera.scale,
      y: camera.height / 2 - (dot(p, camera.up) - camera.centerY) * camera.scale,
      z: dot(p, camera.view),
    };
  }

  function path(points) {
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  }

  function polygon(points, fill) {
    path(points);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }

  function line(points, color, width) {
    path(points);
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.stroke();
  }

  function circle(p, r, color, stroke = null) {
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
    if (stroke) {
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = stroke;
      ctx.stroke();
    }
  }

  function background() {
    ctx.fillStyle = '#202b2e';
    ctx.fillRect(0, 0, camera.width, camera.height);
    // Sparse reference marks make a translucent face and open topology legible.
    ctx.strokeStyle = '#344145';
    ctx.lineWidth = 1;
    ctx.beginPath();
    const spacing = 32;
    for (let x = camera.width % spacing / 2; x < camera.width; x += spacing) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, camera.height);
    }
    for (let y = camera.height % spacing / 2; y < camera.height; y += spacing) {
      ctx.moveTo(0, y);
      ctx.lineTo(camera.width, y);
    }
    ctx.stroke();
  }

  function cylinderItems() {
    const items = [];
    const count = 56;
    const lengthSegments = 1; // axial strips are planar and share one shade
    const ring = (x, angle) => [x, CYLINDER_RADIUS * Math.cos(angle), CYLINDER_RADIUS * Math.sin(angle)];
    for (let i = 0; i < count; i++) {
      const a = i * 2 * Math.PI / count;
      const b = (i + 1) * 2 * Math.PI / count;
      const mid = (a + b) / 2;
      const normal = [0, Math.cos(mid), Math.sin(mid)];
      if (dot(normal, camera.view) <= 0) continue;
      const g = Math.round(68 + 51 * Math.max(0, dot(normal, light)));
      const fill = `rgb(${g - 7},${g},${g + 5})`;
      for (let segment = 0; segment < lengthSegments; segment++) {
        const x0 = CYLINDER_DRAW_HALF_LENGTH * (2 * segment / lengthSegments - 1);
        const x1 = CYLINDER_DRAW_HALF_LENGTH * (2 * (segment + 1) / lengthSegments - 1);
        const points = [ring(x0, a), ring(x1, a), ring(x1, b), ring(x0, b)].map(project);
        items.push({ depth: points.reduce((sum, p) => sum + p.z, 0) / 4, points, fill });
      }
    }
    const x = Math.sign(camera.view[0]) * CYLINDER_DRAW_HALF_LENGTH;
    const cap = Array.from({ length: count }, (_, i) => project(ring(x, i * 2 * Math.PI / count)));
    items.push({ depth: dot([x, 0, 0], camera.view), points: cap, fill: '#48565b' });
    return items;
  }

  function draw() {
    background();
    const world = Array.from({ length: GRID * GRID }, (_, v) => point(cloth.positions, v));
    const screen = world.map(project);
    for (const item of solid) polygon(item.points, item.fill);
    const items = [];
    for (const face of cloth.faces) {
      const points = face.map(v => screen[v]);
      const ratio = cloth.faceRatio(face);
      const normal = unit(cross(subtract(world[face[1]], world[face[0]]), subtract(world[face[2]], world[face[0]])));
      const shade = 0.62 + 0.38 * Math.abs(dot(normal, light));
      const tension = clamp((ratio - 1.08) / 0.72, 0, 1);
      const r = Math.round((215 + 24 * tension) * shade);
      const g = Math.round((211 - 25 * tension) * shade);
      const b = Math.round((185 - 45 * tension) * shade);
      items.push({ depth: (points[0].z + points[1].z + points[2].z) / 3, points, fill: `rgba(${r},${g},${b},${alphaForRatio(ratio)})` });
    }
    const holeBoundary = new Set(cloth.tearEvent ? cloth.tearEvent.boundary : []);
    for (const [key, edge] of cloth.edges) {
      const points = [screen[edge.a], screen[edge.b]];
      const ratio = cloth.edgeRatio(edge);
      const strained = ratio >= THREAD_START;
      const hole = holeBoundary.has(key);
      if (!strained && !hole && edge.faces === 2 && edge.b - edge.a !== 1 && edge.b - edge.a !== GRID) continue;
      // Every line follows a live distance edge. Bright threads are a render
      // cue only; no separate strand mechanics are implied.
      const color = hole ? '#f1b16d' : strained ? `rgba(255,230,166,${0.28 + 0.66 * clamp((ratio - THREAD_START) / 0.5, 0, 1)})` : edge.faces === 1 ? '#a6aa96' : 'rgba(66,68,56,0.10)';
      const width = hole ? 2.2 : strained ? Math.max(0.85, 1.8 / Math.sqrt(ratio)) : edge.faces === 1 ? 1 : 0.65;
      items.push({ depth: (points[0].z + points[1].z) / 2 + 0.012, points, color, width });
    }
    items.sort((a, b) => a.depth - b.depth);
    for (const item of items) {
      if (!facets.length) {
        if (item.fill) polygon(item.points, item.fill);
        else line(item.points, item.color, item.width);
      } else if (item.fill) {
        path(item.points);
        ctx.closePath();
        // The opaque visible cylinder facets tile its projection. Cut only
        // the portions of this triangle that are actually behind those planes.
        for (const cut of occludedPolygons(item.points, facets)) {
          ctx.moveTo(cut[0].x, cut[0].y);
          for (let i = 1; i < cut.length; i++) ctx.lineTo(cut[i].x, cut[i].y);
          ctx.closePath();
        }
        ctx.fillStyle = item.fill;
        ctx.fill('evenodd');
      } else {
        for (const segment of visibleSegments(item.points, facets)) line(segment, item.color, item.width);
      }
    }
    for (let v = 0; v < world.length; v++) {
      if (!cloth.baseMass[v]) circle(screen[v], 2.5, '#677b7c');
    }
    for (const grab of cloth.grabs.values()) {
      const at = screen[grab.vertex];
      const target = project(grab.target);
      if (Math.hypot(at.x - target.x, at.y - target.y) > 3) {
        line([at, target], '#e1bc7b', 1);
        circle(target, 3, '#202b2e', '#e1bc7b');
      }
      circle(at, 6, '#243134', '#ffe2a7');
      circle(at, 2, '#ffe2a7');
    }
  }

  // Orthographic view ray, used to reject picks behind the solid cylinder.
  function behindCylinder(p) {
    if (cloth.mode !== 'cylinder') return false;
    const [, dy, dz] = camera.view;
    const a = dy * dy + dz * dz;
    const b = 2 * (p[1] * dy + p[2] * dz);
    const c = p[1] * p[1] + p[2] * p[2] - CYLINDER_RADIUS * CYLINDER_RADIUS;
    const disc = b * b - 4 * a * c;
    if (a < 1e-10 || disc < 0) return false;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    return t > 0.001 && Math.abs(p[0] + t * camera.view[0]) < CYLINDER_DRAW_HALF_LENGTH;
  }

  function localPointer(event) {
    const rect = canvas.getBoundingClientRect();
    return [event.clientX - rect.left, event.clientY - rect.top];
  }

  function pick(x, y) {
    let best = null;
    const radius = Math.max(22, SPACING * camera.scale * 1.25);
    const used = new Set(Array.from(cloth.grabs.values(), grab => grab.vertex));
    for (let v = 0; v < cloth.baseMass.length; v++) {
      if (!cloth.baseMass[v] || used.has(v)) continue;
      const at = point(cloth.positions, v);
      if (behindCylinder(at)) continue;
      const p = project(at);
      const screenDistance = Math.hypot(p.x - x, p.y - y);
      if (screenDistance > radius) continue;
      // Small depth tie-breaker for nearly coincident projected vertices.
      const score = screenDistance - p.z * 1.3;
      if (!best || score < best.score) best = { vertex: v, at, score };
    }
    return best;
  }

  function adjacentPin(vertex) {
    const row = Math.floor(vertex / GRID);
    const col = vertex % GRID;
    const neighbors = [];
    if (col > 0) neighbors.push(vertex - 1);
    if (col + 1 < GRID) neighbors.push(vertex + 1);
    if (row > 0) neighbors.push(vertex - GRID);
    if (row + 1 < GRID) neighbors.push(vertex + GRID);
    // Shift-drag on a mouse holds an adjacent live edge endpoint for the
    // duration of that gesture, so a mouse can also perform a two-point pinch.
    for (const neighbor of neighbors) {
      if (cloth.baseMass[neighbor] && !behindCylinder(point(cloth.positions, neighbor)) &&
          cloth.beginGrab('shift-pin', neighbor)) return 'shift-pin';
    }
    return null;
  }

  function markInput(at) {
    // Multiple pointer events in a frame coalesce to the earliest pending event.
    if (!pendingInput) pendingInput = { at, tick: cloth.tick + 1 };
  }

  canvas.addEventListener('pointerdown', event => {
    const receivedAt = performance.now();
    if (event.button !== 0 || pointerGrabs.size >= 2) return;
    event.preventDefault();
    stopReplay();
    replayEnd = false;
    const [x, y] = localPointer(event);
    const hit = pick(x, y);
    if (!hit || !cloth.beginGrab(event.pointerId, hit.vertex)) return;
    const companion = event.shiftKey && event.pointerType === 'mouse' && pointerGrabs.size === 0 ? adjacentPin(hit.vertex) : null;
    pointerGrabs.set(event.pointerId, { x, y, start: hit.at, scale: camera.scale, right: camera.right, up: camera.up, companion });
    canvas.setPointerCapture(event.pointerId);
    markInput(receivedAt);
  });
  canvas.addEventListener('pointermove', event => {
    const receivedAt = performance.now();
    const grab = pointerGrabs.get(event.pointerId);
    if (!grab) return;
    event.preventDefault();
    const [x, y] = localPointer(event);
    const dx = (x - grab.x) / grab.scale;
    const dy = (grab.y - y) / grab.scale;
    cloth.moveGrab(event.pointerId, grab.start.map((p, i) => p + dx * grab.right[i] + dy * grab.up[i]));
    markInput(receivedAt);
  });
  function pointerEnd(event) {
    const receivedAt = performance.now();
    const grab = pointerGrabs.get(event.pointerId);
    if (!grab) return;
    pointerGrabs.delete(event.pointerId);
    cloth.endGrab(event.pointerId);
    if (grab.companion !== null) cloth.endGrab(grab.companion);
    markInput(receivedAt);
  }
  canvas.addEventListener('pointerup', pointerEnd);
  canvas.addEventListener('pointercancel', pointerEnd);
  canvas.addEventListener('lostpointercapture', pointerEnd);
  window.addEventListener('blur', releasePointers);
  window.addEventListener('resize', () => {
    releasePointers();
    resize();
  });
  document.addEventListener('visibilitychange', () => {
    releasePointers();
    last = null;
    accumulator = 0;
    pendingInput = null;
  });

  slider.addEventListener('input', () => {
    $('elasticity-value').value = `${slider.value}%`;
    materialStretch[material.value] = Number(slider.value);
    cloth.setElasticity(Number(slider.value) / 100);
    replayEnd = false;
  });
  material.addEventListener('change', () => {
    slider.value = materialStretch[material.value];
    $('elasticity-value').value = `${slider.value}%`;
    reset();
  });
  mode.addEventListener('change', reset);
  tear.addEventListener('change', () => {
    cloth.setTearEnabled(tear.checked);
    replayEnd = false;
  });
  $('reset').addEventListener('click', reset);
  replayButton.addEventListener('click', () => {
    if (replay) {
      stopReplay();
      return;
    }
    reset();
    replay = new Replay(cloth);
    setReplayControls(true);
  });

  function updateReadouts() {
    const m = cloth.metrics();
    $('ratio').textContent = `${m.maxRatio.toFixed(2)}×`;
    $('opacity').textContent = `${Math.round(m.minAlpha * 100)}%`;
    $('faces').textContent = `${m.faces}`;
    $('motion').textContent = `${m.maxStep.toFixed(3)} / tick`;
    $('latency').textContent = inputDrawMs === null ? '—' : `${inputDrawMs.toFixed(1)} ms`;
    $('skips').textContent = `${skipped}`;
    let status = cloth.tearEvent ? `Hole at tick ${cloth.tearEvent.tick}: ${cloth.tearEvent.facesRemoved} faces and ${cloth.tearEvent.edgesRemoved.length} edge removed.` :
      tear.checked ? `Hole armed: cell peak edge ratio ≥ ${TEAR_RATIO.toFixed(2)} for ${TEAR_TICKS} ticks.` : 'Mesh intact. Visual thinning enabled.';
    if (replay) status += ` Replay ${Math.floor(replay.frame / 12) * 12}/${REPLAY_TICKS}.`;
    else if (replayEnd) status += ' Replay complete.';
    if (status !== lastStatus) {
      $('state').textContent = status;
      lastStatus = status;
    }
  }

  function frame(now) {
    if (last !== null) accumulator += Math.max(0, (now - last) / 1000);
    last = now;
    if (replayEnd && pointerGrabs.size === 0) accumulator = 0;
    let steps = 0;
    while (accumulator >= DT && steps < 8) {
      if (replay) {
        replay.next();
        if (replay.frame === REPLAY_TICKS) {
          stopReplay();
          replayEnd = true;
        }
      } else if (!replayEnd || pointerGrabs.size > 0) {
        cloth.step();
      }
      accumulator -= DT;
      steps++;
    }
    if (accumulator >= DT) {
      const excess = Math.floor(accumulator / DT);
      skipped += excess;
      accumulator -= excess * DT;
    }
    draw();
    if (pendingInput && cloth.tick >= pendingInput.tick) {
      inputDrawMs = performance.now() - pendingInput.at;
      pendingInput = null;
    }
    updateReadouts();
    requestAnimationFrame(frame);
  }

  reset();
  requestAnimationFrame(frame);
})();
