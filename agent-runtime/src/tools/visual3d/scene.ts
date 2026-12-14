/** 场景脚本（注入到单文件 HTML 里执行）：three.js 失败即降级文字讲解，绝不白屏 */
export const SCENE_SCRIPT = `
const data = JSON.parse(document.getElementById('scene-data').textContent);
const labels = document.getElementById('labels');
const pointBox = document.getElementById('point');
const chaptersBox = document.getElementById('chapters');
const fallback = document.getElementById('fallback');
function esc(text) {
  return String(text == null ? '' : text).replace(/[&<>"]/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
  });
}
const flat = [];
data.chapters.forEach(function (chap, ci) {
  chap.points.forEach(function (pt) {
    flat.push({ ci: ci, label: pt.label, text: pt.text, chapter: chap.title });
  });
});
chaptersBox.innerHTML = data.chapters.map(function (chap, i) {
  const names = chap.points.map(function (p) { return p.label; }).join(' / ') || '（无要点）';
  return '<div class="chap" data-ci="' + i + '"><b>' + (i + 1) + '. ' + esc(chap.title) + '</b><div>' + esc(names) + '</div></div>';
}).join('');
function showPoint(item) {
  if (!item) return;
  pointBox.innerHTML = '<h3>' + esc(item.chapter) + ' · ' + esc(item.label) + '</h3><p>' + esc(item.text || '（该要点暂无补充说明）') + '</p>';
  const idx = String(flat.indexOf(item));
  Array.prototype.forEach.call(document.querySelectorAll('.hot'), function (el) {
    el.classList.toggle('sel', el.dataset.idx === idx);
  });
  Array.prototype.forEach.call(document.querySelectorAll('.chap'), function (el) {
    el.classList.toggle('on', el.dataset.ci === String(item.ci));
  });
}
function makeQuiz() {
  if (!flat.length) return;
  const target = flat[Math.floor(Math.random() * flat.length)];
  const options = [target.chapter];
  flat.forEach(function (item) {
    if (item.chapter !== target.chapter && options.length < 3 && options.indexOf(item.chapter) < 0) options.push(item.chapter);
  });
  options.sort(function () { return Math.random() - 0.5; });
  pointBox.innerHTML = '<h3>自测：' + esc(target.label) + ' 属于哪一章？</h3>' + options.map(function (opt) {
    return '<p><button class="quiz-opt" data-ok="' + (opt === target.chapter) + '">' + esc(opt) + '</button></p>';
  }).join('');
  Array.prototype.forEach.call(pointBox.querySelectorAll('.quiz-opt'), function (btn) {
    btn.addEventListener('click', function () {
      const right = btn.dataset.ok === 'true';
      btn.style.borderColor = right ? 'var(--ok)' : '#e05252';
      btn.textContent = btn.textContent + (right ? ' ✓ 正确' : ' ✗ 再想想');
    });
  });
}
document.getElementById('btn-quiz').addEventListener('click', makeQuiz);
Array.prototype.forEach.call(chaptersBox.querySelectorAll('.chap'), function (el) {
  el.addEventListener('click', function () {
    showPoint(flat.filter(function (f) { return String(f.ci) === el.dataset.ci; })[0]);
  });
});
function offline() {
  fallback.style.display = 'block';
  document.getElementById('fallback-list').innerHTML = flat.map(function (item) {
    return '<li><b>' + esc(item.label) + '</b>：' + esc(item.text) + '</li>';
  }).join('');
  if (flat[0]) showPoint(flat[0]);
}
let ready = false;
// 看门狗：CDN 慢或不可达时 3.5 秒就先给文字版，不让教师盯着空白等
const watchdog = setTimeout(function () { if (!ready) offline(); }, 3500);
let THREE = null;
let OrbitControls = null;
try {
  THREE = await import('three');
  OrbitControls = (await import('three/addons/controls/OrbitControls.js')).OrbitControls;
} catch (err) {
  THREE = null;
}
if (!THREE || !OrbitControls) {
  offline();
} else {
  render3D();
}
function render3D() {
  ready = true;
  clearTimeout(watchdog);
  fallback.style.display = 'none';
  const canvas = document.getElementById('c');
  const renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b1220);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 500);
  camera.position.set(6, 5, 9);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.autoRotate = true;
  controls.autoRotateSpeed = 0.7;
  scene.add(new THREE.AmbientLight(0xffffff, 0.75));
  const dir = new THREE.DirectionalLight(0xffffff, 1.1);
  dir.position.set(5, 8, 6);
  scene.add(dir);
  const grid = new THREE.GridHelper(24, 24, 0x1d3350, 0x152740);
  grid.position.y = -2.2;
  scene.add(grid);
  const group = new THREE.Group();
  scene.add(group);
  const palette = [0x4ea1ff, 0x31c48d, 0xf6b73c, 0xe05252, 0x9b7bf0];
  const anchors = [];
  const preset = data.preset || 'geometry';
  const count = Math.max(flat.length, 3);
  if (preset === 'solar') {
    group.add(new THREE.Mesh(new THREE.SphereGeometry(1.1, 32, 24), new THREE.MeshStandardMaterial({ color: 0xf6b73c, emissive: 0x8a5a00 })));
    for (let i = 0; i < count; i += 1) {
      const r = 2.4 + i * 1.15;
      const orbit = new THREE.Mesh(new THREE.TorusGeometry(r, 0.02, 8, 96), new THREE.MeshBasicMaterial({ color: 0x24405f }));
      orbit.rotation.x = Math.PI / 2;
      group.add(orbit);
      const planet = new THREE.Mesh(new THREE.SphereGeometry(0.38, 24, 18), new THREE.MeshStandardMaterial({ color: palette[i % palette.length] }));
      const angle = (i / count) * Math.PI * 2;
      planet.position.set(Math.cos(angle) * r, 0, Math.sin(angle) * r);
      group.add(planet);
      if (flat[i]) anchors.push({ item: flat[i], mesh: planet, offset: [0, 0.62, 0] });
    }
  } else if (preset === 'molecule') {
    const atoms = [];
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const atom = new THREE.Mesh(new THREE.SphereGeometry(0.46, 24, 18), new THREE.MeshStandardMaterial({ color: palette[i % palette.length], metalness: 0.2, roughness: 0.35 }));
      atom.position.set(Math.cos(angle) * 2.6, Math.sin(angle * 1.7) * 1.4, Math.sin(angle) * 2.6);
      group.add(atom);
      atoms.push(atom);
      if (flat[i]) anchors.push({ item: flat[i], mesh: atom, offset: [0, 0.75, 0] });
    }
    for (let i = 0; i < atoms.length; i += 1) {
      const from = atoms[i].position;
      const to = atoms[(i + 1) % atoms.length].position;
      group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([from, to]), new THREE.LineBasicMaterial({ color: 0x3a5b82 })));
    }
  } else if (preset === 'flow') {
    let prev = null;
    for (let i = 0; i < count; i += 1) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.9, 0.9), new THREE.MeshStandardMaterial({ color: palette[i % palette.length], roughness: 0.4 }));
      box.position.set((i - (count - 1) / 2) * 2.2, Math.sin(i) * 0.4, 0);
      group.add(box);
      if (flat[i]) anchors.push({ item: flat[i], mesh: box, offset: [0, 0.85, 0] });
      if (prev) group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([prev, box.position]), new THREE.LineBasicMaterial({ color: 0x4ea1ff })));
      prev = box.position;
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const angle = (i / count) * Math.PI * 2;
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(0.7, 1), new THREE.MeshStandardMaterial({ color: palette[i % palette.length], flatShading: true, roughness: 0.45 }));
      mesh.position.set(Math.cos(angle) * 3.1, Math.sin(i * 0.9) * 0.9, Math.sin(angle) * 3.1);
      mesh.rotation.set(angle, angle * 0.6, 0);
      group.add(mesh);
      if (flat[i]) anchors.push({ item: flat[i], mesh: mesh, offset: [0, 0.95, 0] });
    }
  }
  const els = anchors.map(function (anchor) {
    const el = document.createElement('div');
    el.className = 'hot';
    el.textContent = anchor.item.label;
    el.dataset.idx = String(flat.indexOf(anchor.item));
    el.addEventListener('click', function () { showPoint(anchor.item); });
    labels.appendChild(el);
    return { el: el, anchor: anchor };
  });
  document.getElementById('btn-rotate').addEventListener('click', function (ev) {
    controls.autoRotate = !controls.autoRotate;
    ev.currentTarget.classList.toggle('on', controls.autoRotate);
  });
  let wire = false;
  document.getElementById('btn-wire').addEventListener('click', function (ev) {
    wire = !wire;
    ev.currentTarget.classList.toggle('on', wire);
    group.traverse(function (obj) {
      const mat = obj.material;
      if (mat && 'wireframe' in mat) mat.wireframe = wire;
    });
  });
  document.getElementById('btn-reset').addEventListener('click', function () {
    camera.position.set(6, 5, 9);
    controls.target.set(0, 0, 0);
    controls.update();
  });
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas);
  resize();
  const v = new THREE.Vector3();
  function frame() {
    controls.update();
    group.rotation.y += 0.0006;
    renderer.render(scene, camera);
    els.forEach(function (entry) {
      v.copy(entry.anchor.mesh.position).add(new THREE.Vector3(entry.anchor.offset[0], entry.anchor.offset[1], entry.anchor.offset[2])).project(camera);
      entry.el.style.left = ((v.x * 0.5 + 0.5) * canvas.clientWidth) + 'px';
      entry.el.style.top = ((-v.y * 0.5 + 0.5) * canvas.clientHeight) + 'px';
      entry.el.style.display = v.z < 1 ? 'block' : 'none';
    });
    requestAnimationFrame(frame);
  }
  frame();
  if (flat[0]) showPoint(flat[0]);
}
`;