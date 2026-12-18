// main.js
// Visualização 3D do sistema solar interior com os asteroides próximos da Terra (NEOs).
// Os dados vêm do scene.js (gerado pelo export_scene.py). Aqui só se calculam as posições e se desenha.
// As fórmulas são as mesmas do orbits.py, passadas para JavaScript para animar em tempo real.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { CSS2DRenderer, CSS2DObject } from "three/addons/renderers/CSS2DRenderer.js";

// =====================================DADOS=====================================
// O scene.js mete os dados em window.SCENE
const S = window.SCENE;
if (!S) {
  const box = document.querySelector("#error");
  box.style.display = "flex";
  box.querySelector(".panel").innerHTML =
    "<h2>Faltam os dados</h2>Não foi encontrado o ficheiro <code>scene.js</code> na mesma pasta.<br>" +
    "Corre primeiro <code>python export_scene.py</code> na pasta do projeto e volta a abrir esta página.";
  throw new Error("scene.js em falta");
}
const A = S.asteroids;                                                                              // tabela dos asteroides, cada coluna é uma lista
const N = A.id.length;                                                                              // n de asteroides exportados

// =====================================CONSTANTES=====================================
const AU = 10;                                  // 1 UA = 10 unidades na cena, senão os números ficavam muito pequenos
const DEG = Math.PI / 180;                                                                          // graus para radianos
const AU_KM = 149597870.7, LD_KM = 384400;                                                          // km numa UA e numa distância lunar (LD)
const JD_UNIX = 2440587.5, JD_J2000 = 2451545.0;                                                    // datas julianas de 1970 (Unix) e de 2000 (J2000, referência dos planetas)
// Classes orbitais, pela mesma ordem do CLASS_CODES do export_scene.py
const CLASSES = [
  { code: "IEO", name: "Atira",  color: "#a78bfa" },
  { code: "ATE", name: "Aten",   color: "#34d399" },
  { code: "APO", name: "Apollo", color: "#fb923c" },
  { code: "AMO", name: "Amor",   color: "#60a5fa" },
];
const SPEEDS = [               // dias simulados por cada segundo real
  { d: 1 / 24, label: "1 H/S" }, { d: 1, label: "1 DIA/S" }, { d: 7, label: "1 SEM/S" },
  { d: 30, label: "1 MÊS/S" }, { d: 91, label: "3 MESES/S" }, { d: 365.25, label: "1 ANO/S" },
];
const MONTHS = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];

// Passa da eclíptica (x, y, z) em UA para a cena do three.js, que tem o y para cima.
const toScene = (x, y, z, out) => out.set(x * AU, z * AU, -y * AU);
const jdFromMs = (ms) => ms / 864e5 + JD_UNIX;                                                      // milissegundos do Date para data juliana
const msFromJd = (jd) => (jd - JD_UNIX) * 864e5;                                                    // e ao contrario
const fmt = (v, d = 0) => v.toLocaleString("pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d });   // numeros com virgula
// Devolve a data juliana como texto
function fmtDate(jd, withTime = true) {
  const t = new Date(msFromJd(jd));
  const s = `${String(t.getUTCDate()).padStart(2, "0")} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`;
  return withTime ? `${s}  ${String(t.getUTCHours()).padStart(2, "0")}:${String(t.getUTCMinutes()).padStart(2, "0")}` : s;
}

// =====================================MECÂNICA ORBITAL (igual ao orbits.py)=====================================
// Resolve a equação de Kepler  M = E − e·sin(E)  em ordem a E.
// Não dá para isolar o E, por isso usa-se o método de Newton (igual ao solve_kepler do orbits.py).
// E0 é o E do frame anterior: como o asteroide quase não mexe entre frames, converge em 1 ou 2 iterações.
function solveKepler(M, e, E0) {
  M = ((M + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;                      // mete o M entre -π e π
  let E = E0 !== undefined && !Number.isNaN(E0) ? E0 : (e < 0.8 ? M : (M >= 0 ? Math.PI : -Math.PI));   // estimativa inicial
  for (let k = 0; k < 15; k++) {
    const dE = (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));                                   // f(E) / f'(E)
    E -= dE;
    if (Math.abs(dE) < 1e-10) break;                                                                // já está preciso o suficiente
  }
  return E;
}

// Devolve os vetores P e Q da órbita (rotação por ω, i e Ω).
// P aponta para o periélio e Q está 90 graus a  frente, no plano da orbita.
// A posição é  x'·P + y'·Q , por isso isto so se calcula uma vez por asteroide.
function orbitBasis(i, node, peri) {
  const cO = Math.cos(node), sO = Math.sin(node), cw = Math.cos(peri), sw = Math.sin(peri);
  const ci = Math.cos(i), si = Math.sin(i);
  return [cO * cw - sO * sw * ci, sO * cw + cO * sw * ci, sw * si,
          -cO * sw - sO * cw * ci, -sO * sw + cO * cw * ci, cw * si];
}

// Elementos dos planetas (Standish, JPL), válidos entre 1800 e 2050.
// el = valores em J2000, rt = quanto mudam por século, pela ordem [a, e, I, L, ϖ, Ω]
// size = tamanho visual quando a câmara está longe, km = raio real
const PLANETS = [
  { name: "Mercúrio", color: "#b9b4a6", size: 0.11, km: 2440,
    el: [0.38709927, 0.20563593, 7.00497902, 252.25032350, 77.45779628, 48.33076593],
    rt: [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081] },
  { name: "Vénus", color: "#f2c28b", size: 0.17, km: 6052,
    el: [0.72333566, 0.00677672, 3.39467605, 181.97909950, 131.60246718, 76.67984255],
    rt: [0.00000390, -0.00004107, -0.00078890, 58517.81538729, 0.00268329, -0.27769418] },
  { name: "Terra", color: "#5aa9ff", size: 0.19, km: 6371,
    el: [1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    rt: [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0] },
  { name: "Marte", color: "#e0694e", size: 0.14, km: 3390,
    el: [1.52371034, 0.09339410, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    rt: [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343] },
];
// Devolve os elementos de um planeta numa data (mudam muito devagar ao longo dos séculos)
function planetElements(p, jd) {
  const T = (jd - JD_J2000) / 36525;                                                                // séculos desde J2000
  const [a, e, I, L, varpi, node] = p.el.map((v, k) => v + p.rt[k] * T);
  return { a, e, i: I * DEG, node: node * DEG, peri: (varpi - node) * DEG, M: (L - varpi) * DEG };   // ω = ϖ − Ω  e  M = L − ϖ
}
// Devolve a posição (x, y, z) de um planeta numa data, em UA
function planetXYZ(p, jd) {
  const o = planetElements(p, jd);
  const E = solveKepler(o.M, o.e);
  const B = orbitBasis(o.i, o.node, o.peri);
  const xp = o.a * (Math.cos(E) - o.e), yp = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
  return [B[0] * xp + B[3] * yp, B[1] * xp + B[4] * yp, B[2] * xp + B[5] * yp];
}

// =====================================PREPARAÇÃO DOS ASTEROIDES=====================================
// Tudo o que não muda com o tempo calcula-se uma vez só, para o ciclo de animação ser rápido.
const basis = new Float64Array(N * 6), bAxis = new Float64Array(N), Eprev = new Float64Array(N).fill(NaN);   // P e Q de cada asteroide, semi-eixo menor b e último E calculado
const M0 = new Float64Array(N), nRad = new Float64Array(N);                                         // M na epoch e quanto avança por dia, em radianos
for (let k = 0; k < N; k++) {
  const B = orbitBasis(A.i[k] * DEG, A.node[k] * DEG, A.peri[k] * DEG);
  basis.set(B, k * 6);
  bAxis[k] = A.a[k] * Math.sqrt(1 - A.e[k] * A.e[k]);                                               // b = a·√(1−e²)
  M0[k] = A.M[k] * DEG;
  nRad[k] = A.n[k] * DEG;
}
// Devolve a posição de um asteroide numa data (UA, eclíptica). Mesmos passos do positions() do orbits.py.
function asteroidXYZ(k, jd, out) {
  const M = M0[k] + nRad[k] * (jd - A.epoch[k]);                                                    // 1. M avança no tempo
  const E = solveKepler(M, A.e[k], Eprev[k]);                                                       // 2. equação de Kepler
  Eprev[k] = E;
  const a = A.a[k], e = A.e[k], o = k * 6;
  const xp = a * (Math.cos(E) - e), yp = bAxis[k] * Math.sin(E);                                    // 3. posição no plano da órbita
  out[0] = basis[o] * xp + basis[o + 3] * yp;                                                       // 4. rodar para 3D
  out[1] = basis[o + 1] * xp + basis[o + 4] * yp;
  out[2] = basis[o + 2] * xp + basis[o + 5] * yp;
  return out;
}

// Aproximações à Terra agrupadas por asteroide, para a ficha não ter de procurar na lista toda.
const approachesOf = new Map();
{
  const P = S.approaches;
  for (let j = 0; j < P.idx.length; j++) {
    const k = P.idx[j];
    if (!approachesOf.has(k)) approachesOf.set(k, []);
    approachesOf.get(k).push({ jd: P.jd[j], km: P.km[j], ld: P.ld[j], v: P.v[j] });
  }
}

// =====================================CENA THREE.JS=====================================
// Renderer principal (WebGL) e um segundo só para as etiquetas em HTML.
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.querySelector("#view").appendChild(renderer.domElement);

const labelRenderer = new CSS2DRenderer({ element: document.querySelector("#labels") });
labelRenderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.00005, 5000);
camera.position.set(0, 17, 21);                                                                     // camara inicial: inclinada, por cima do Sol
// Controlos da câmara: arrastar roda, botão direito move, roda do rato faz zoom
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 0.0004;                                                                      // deixa chegar muito perto (centenas de km)
controls.maxDistance = 220;
controls.zoomSpeed = 1.2;

// Devolve uma textura de brilho (gradiente redondo), usada no Sol e nos planetas
function glowTexture(stops) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  stops.forEach(([o, col]) => grd.addColorStop(o, col));
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const GLOW = glowTexture([[0, "rgba(255,255,255,1)"], [0.2, "rgba(255,255,255,0.55)"], [0.5, "rgba(255,255,255,0.12)"], [1, "rgba(255,255,255,0)"]]);
// Cria um halo luminoso com a cor e o tamanho pedidos
function glowSprite(color, size, opacity = 1) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: GLOW, color, transparent: true, opacity,
    blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.set(size, size, 1); return s;
}
// Cria uma etiqueta HTML que acompanha um objeto 3D
function makeLabel(text, cls = "") {
  const d = document.createElement("div"); d.className = "label " + cls; d.textContent = text;
  return new CSS2DObject(d);
}

// Fundo de estrelas: 5000 pontos aleatórios numa esfera muito grande à volta de tudo
{
  const n = 5000, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  for (let k = 0; k < n; k++) {
    const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, r = 1500 + Math.random() * 800;
    const s = Math.sqrt(1 - u * u);
    pos.set([r * s * Math.cos(th), r * u, r * s * Math.sin(th)], k * 3);
    const t = Math.random(), b = 0.35 + Math.random() * 0.65;
    col.set([b * (0.8 + 0.2 * t), b * 0.88, b * (1.05 - 0.25 * t)], k * 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  scene.add(new THREE.Points(g, new THREE.PointsMaterial({ size: 1.1, vertexColors: true, sizeAttenuation: false,
    transparent: true, opacity: 0.55, depthWrite: false })));
}

// Grelha da eclíptica (plano da órbita da Terra): anéis a cada 0,5 UA e raios a cada 30°
const grid = new THREE.Group();
{
  const mat = new THREE.LineBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.07, depthWrite: false });
  const matMajor = new THREE.LineBasicMaterial({ color: 0x4fd1c5, transparent: true, opacity: 0.14, depthWrite: false });
  for (let r = 0.5; r <= 4.0001; r += 0.5) {
    const pts = [];
    for (let k = 0; k <= 180; k++) { const t = k / 180 * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(t) * r * AU, 0, Math.sin(t) * r * AU)); }
    grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), Number.isInteger(r) ? matMajor : mat));
    if (Number.isInteger(r)) {
      const l = makeLabel(`${r} UA`); l.element.style.opacity = "0.45"; l.element.style.fontSize = "9px";
      l.position.set(r * AU, 0, 0); grid.add(l);
    }
  }
  for (let k = 0; k < 12; k++) {
    const t = k / 12 * Math.PI * 2;
    grid.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(Math.cos(t) * 0.5 * AU, 0, Math.sin(t) * 0.5 * AU),
      new THREE.Vector3(Math.cos(t) * 4 * AU, 0, Math.sin(t) * 4 * AU)]), mat));
  }
}
scene.add(grid);

// Sol: esfera + dois halos. A geometria tem raio 1 e é escalada no scaleBodies()
const sun = new THREE.Group(), sunBody = new THREE.Group();
sunBody.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: 0xfff1c9 })));
sunBody.add(glowSprite(0xffc56b, 10));
sunBody.add(glowSprite(0xff9a3c, 26, 0.35));
sun.add(sunBody);
const sunLabel = makeLabel("Sol", "sun"); sun.add(sunLabel);
const SUN_R = 696000 / AU_KM * AU;                                                                  // raio real do Sol na escala da cena
scene.add(sun);

// Ajusta o tamanho do Sol e dos planetas conforme a distância da câmara.
// À escala real a Terra seria invisível na vista geral, por isso há um tamanho mínimo no ecrã,
// e quando a câmara se aproxima fica com o tamanho real (importante no Apophis).
function scaleBodies() {
  const sDist = camera.position.length();
  const rs = Math.max(SUN_R, sDist * 0.0155);
  sunBody.scale.setScalar(rs); sunLabel.position.set(0, rs * 1.5 + sDist * 0.012, 0);
  for (const p of PLANETS) {
    const d = camera.position.distanceTo(p.obj.position);
    const r = Math.max(p.trueR, d * 0.0068 * (p.size / 0.19));
    p.body.scale.setScalar(r); p.label.position.set(0, r + d * 0.012, 0);
  }
}

// Planetas: esfera + brilho + etiqueta + linha da órbita
const planetOrbits = new THREE.Group();
scene.add(planetOrbits);
const jdNow = jdFromMs(Date.now());
for (const p of PLANETS) {
  // geometria de raio 1, é escalada em cada frame no scaleBodies()
  p.obj = new THREE.Group();
  p.body = new THREE.Group();
  p.body.add(new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), new THREE.MeshBasicMaterial({ color: p.color })));
  p.body.add(glowSprite(p.color, 9, 0.55));
  p.obj.add(p.body);
  p.label = makeLabel(p.name); p.obj.add(p.label);
  p.trueR = p.km / AU_KM * AU;                                                                      // raio real do planeta na escala da cena
  scene.add(p.obj);
  const o = planetElements(p, jdNow), B = orbitBasis(o.i, o.node, o.peri), pts = [], v = new THREE.Vector3();
  for (let k = 0; k <= 360; k++) {
    const E = k / 360 * Math.PI * 2, xp = o.a * (Math.cos(E) - o.e), yp = o.a * Math.sqrt(1 - o.e * o.e) * Math.sin(E);
    pts.push(toScene(B[0] * xp + B[3] * yp, B[1] * xp + B[4] * yp, B[2] * xp + B[5] * yp, v).clone());
  }
  planetOrbits.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
    new THREE.LineBasicMaterial({ color: p.color, transparent: true, opacity: 0.55, depthWrite: false })));
}
const EARTH = PLANETS[2];                                                                           // a Terra é usada muitas vezes (distâncias)

// ---------------- asteroides ----------------
// Todos os asteroides são um único objeto Points (muito mais rápido do que um objeto por asteroide).
// Cada atributo é uma lista com um valor por asteroide.
const posAttr = new THREE.BufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);   // posição, atualizada em cada frame
const colAttr = new THREE.BufferAttribute(new Float32Array(N * 3), 3);                              // cor da classe
const sizeAttr = new THREE.BufferAttribute(new Float32Array(N), 1);                                 // tamanho conforme o diâmetro
const phaAttr = new THREE.BufferAttribute(new Float32Array(N), 1);                                  // 1 se for PHA
const visAttr = new THREE.BufferAttribute(new Float32Array(N).fill(1), 1);                          // 1 se passa nos filtros
{
  const c = new THREE.Color();
  for (let k = 0; k < N; k++) {
    c.set(CLASSES[A.cls[k]].color);
    colAttr.setXYZ(k, c.r, c.g, c.b);
    const d = A.d_m[k] ?? 30;                                                                       // sem diâmetro, assume 30 m
    sizeAttr.setX(k, Math.min(4.5, Math.max(0.55, 1 + 0.85 * Math.log10(d / 30))));                 // escala logarítmica, como nos gráficos do notebook
    phaAttr.setX(k, A.pha[k]);
  }
}
const astGeo = new THREE.BufferGeometry();
astGeo.setAttribute("position", posAttr);
astGeo.setAttribute("aColor", colAttr);
astGeo.setAttribute("aSize", sizeAttr);
astGeo.setAttribute("aPha", phaAttr);
astGeo.setAttribute("aVis", visAttr);
astGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);                                 // esfera enorme para o three.js nunca esconder os pontos
// Shader: desenha cada ponto como um círculo com brilho, e os PHAs levam um anel vermelho à volta
const astMat = new THREE.ShaderMaterial({
  uniforms: { uScale: { value: 1 }, uDanger: { value: new THREE.Color("#f43f5e") } },
  vertexShader: `
    attribute vec3 aColor; attribute float aSize; attribute float aPha; attribute float aVis;
    uniform float uScale; varying vec3 vColor; varying float vPha;
    void main() {
      vColor = aColor; vPha = aPha;
      if (aVis < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }       // escondido pelos filtros: manda o ponto para fora do ecrã
      vec4 mv = modelViewMatrix * vec4(position, 1.0);
      gl_PointSize = clamp(aSize * uScale / -mv.z, 2.4, 28.0) * (aPha > 0.5 ? 1.6 : 1.0);           // mais longe = mais pequeno, PHAs 60% maiores
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform vec3 uDanger; varying vec3 vColor; varying float vPha;
    void main() {
      float d = length(gl_PointCoord - 0.5);
      if (d > 0.5) discard;                                                                         // fora do círculo não desenha
      vec3 col; float alpha;
      if (vPha > 0.5) {                                                                             // PHA: núcleo + anel vermelho
        float core = smoothstep(0.24, 0.0, d);
        float ring = smoothstep(0.08, 0.0, abs(d - 0.40));
        col = vColor * core * 1.4 + uDanger * ring * 1.3;
        alpha = max(core, ring);
      } else {                                                                                 // normal: só brilho
        float core = smoothstep(0.5, 0.0, d);
        col = vColor * (0.55 + core);
        alpha = core;
      }
      gl_FragColor = vec4(col, alpha);
    }`,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const asteroids = new THREE.Points(astGeo, astMat);
asteroids.frustumCulled = false;
scene.add(asteroids);

// ---------------- seleçao ----------------
// Órbita destacada, marcador (anel) e etiqueta do objeto selecionado.
const selOrbit = new THREE.Line(new THREE.BufferGeometry(),
  new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, depthWrite: false }));
selOrbit.visible = false; scene.add(selOrbit);
// Textura do marcador: anel com 4 traços, desenhado num canvas
const RING = (() => {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  g.strokeStyle = "#4fd1c5"; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 52, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 3; [[64, 2, 64, 22], [64, 106, 64, 126], [2, 64, 22, 64], [106, 64, 126, 64]].forEach(([a, b, c2, d]) => {
    g.beginPath(); g.moveTo(a, b); g.lineTo(c2, d); g.stroke(); });
  return new THREE.CanvasTexture(c);
})();
const marker = new THREE.Sprite(new THREE.SpriteMaterial({ map: RING, transparent: true, depthWrite: false,
  depthTest: false, sizeAttenuation: false }));
marker.scale.set(0.05, 0.05, 1); marker.visible = false; scene.add(marker);
const selLabel = makeLabel("", "sel"); selLabel.visible = false; scene.add(selLabel);

// Devolve os pontos da órbita completa de um asteroide (para desenhar a linha)
function orbitPoints(k, segs = 512) {
  const pts = [], o = k * 6, a = A.a[k], e = A.e[k];
  for (let j = 0; j <= segs; j++) {
    const E = j / segs * Math.PI * 2, xp = a * (Math.cos(E) - e), yp = bAxis[k] * Math.sin(E);
    pts.push(toScene(basis[o] * xp + basis[o + 3] * yp, basis[o + 1] * xp + basis[o + 4] * yp,
                     basis[o + 2] * xp + basis[o + 5] * yp, new THREE.Vector3()));
  }
  return pts;
}
// Órbitas extra desenhadas pelas visitas guiadas (podem ser várias ao mesmo tempo)
const extraOrbits = new THREE.Group(); scene.add(extraOrbits);
// Apaga as órbitas extra que existiam e desenha as novas
function setExtraOrbits(list) {           // list: [{ k, color, opacity }]
  extraOrbits.children.forEach((l) => l.geometry.dispose()); extraOrbits.clear();
  for (const { k, color, opacity = 0.5 } of list) {
    extraOrbits.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(orbitPoints(k, 256)),
      new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })));
  }
}

// =====================================ESTADO=====================================
// Tudo o que muda enquanto a página está aberta fica aqui.
const state = {
  jd: jdNow, speedIdx: 2, dir: 1, paused: true,     // arranca em pausa, na data de hoje
  selected: null,            // null, ou { kind: "ast", k } ou { kind: "planet", p }
  follow: false,
  filters: { classes: new Set(), pha: false, sentry: false, dMin: 0, moidMax: 0.5 },   // arranca sem classes ativas
};
const tmp = [0, 0, 0], v3 = new THREE.Vector3();                                                    // reutilizados para não criar objetos novos em cada frame

// =====================================FILTROS=====================================
// Contagens totais, para mostrar ao lado de cada filtro
const counts = { cls: [0, 0, 0, 0], pha: 0, sentry: 0 };
for (let k = 0; k < N; k++) { counts.cls[A.cls[k]]++; counts.pha += A.pha[k]; counts.sentry += A.sentry[k]; }

// Aplica os filtros a todos os asteroides, como as máscaras do filter_asteroids():
// todas as condições têm de ser verdade, e um filtro em "todos" não elimina nada.
function applyFilters() {
  const f = state.filters; let n = 0;
  for (let k = 0; k < N; k++) {
    const d = A.d_m[k], moid = A.moid[k];
    const ok = f.classes.has(A.cls[k]) && (!f.pha || A.pha[k]) && (!f.sentry || A.sentry[k])
      && (f.dMin <= 1 || (d !== null && d >= f.dMin))                                               // diâmetro mínimo de 1 m = "todos"
      && (f.moidMax >= 0.5 || (moid !== null && moid <= f.moidMax));                                // MOID de 0,5 UA = "todos"
    visAttr.array[k] = ok ? 1 : 0; n += ok;
  }
  visAttr.needsUpdate = true;
  document.querySelector("#visible").innerHTML = `${fmt(n)} <small>/ ${fmt(N)} VISÍVEIS</small>`;
}

// ---- painel dos filtros
// Cria uma checkbox por classe (começam desligadas) e a legenda das cores
const clsBox = document.querySelector("#classes"), legendItems = document.querySelector("#legendItems");
CLASSES.forEach((c, k) => {
  const row = document.createElement("label"); row.className = "chk row";
  row.innerHTML = `<span><input type="checkbox" data-k="${k}"> <span class="dot" style="color:${c.color};background:${c.color}"></span> ${c.name}</span><span class="count">${fmt(counts.cls[k])}</span>`;
  row.querySelector("input").addEventListener("change", (ev) => {
    ev.target.checked ? state.filters.classes.add(k) : state.filters.classes.delete(k); applyFilters();
  });
  clsBox.appendChild(row);
  legendItems.insertAdjacentHTML("beforeend", `<span><span class="dot" style="color:${c.color};background:${c.color}"></span> ${c.name}</span>`);
});
legendItems.insertAdjacentHTML("beforeend", `<span><span class="ring"></span> PHA</span>`);
document.querySelector("#nPha").textContent = fmt(counts.pha);
document.querySelector("#nSentry").textContent = fmt(counts.sentry);
document.querySelector("#onlyPha").addEventListener("change", (e) => { state.filters.pha = e.target.checked; applyFilters(); });
document.querySelector("#onlySentry").addEventListener("change", (e) => { state.filters.sentry = e.target.checked; applyFilters(); });
const dMin = document.querySelector("#dMin"), moidMax = document.querySelector("#moidMax");
// Devolve o diâmetro como texto (m ou km)
function sizeLabel(m) { return m <= 1 ? "todos" : m < 1000 ? `${fmt(m)} m` : `${fmt(m / 1000, m < 1e4 ? 1 : 0)} km`; }
// O slider do diâmetro está em log10(metros): 0 = 1 m, 4 = 10 km
function onSize() { const m = Math.pow(10, +dMin.value); state.filters.dMin = m; document.querySelector("#dVal").textContent = sizeLabel(m); applyFilters(); }
function onMoid() { const v = +moidMax.value; state.filters.moidMax = v; document.querySelector("#moidVal").textContent = v >= 0.5 ? "todos" : `${fmt(v, 3)} UA`; applyFilters(); }
dMin.addEventListener("input", onSize); moidMax.addEventListener("input", onMoid);
document.querySelector("#showGrid").addEventListener("change", (e) => { grid.visible = e.target.checked; });
document.querySelector("#showPlanetOrbits").addEventListener("change", (e) => { planetOrbits.visible = e.target.checked; });
document.querySelector("#showLabels").addEventListener("change", (e) => {
  [sunLabel, ...PLANETS.map((p) => p.label)].forEach((l) => { l.visible = e.target.checked; });
});

// ---- pesquisa por nome
// Mostra até 8 resultados (planetas primeiro). Ao clicar, seleciona e segue o objeto.
const nameLower = A.name.map((s) => s.toLowerCase());                                               // nomes em minúsculas, para a pesquisa ignorar maiúsculas
const search = document.querySelector("#search"), results = document.querySelector("#results");
search.addEventListener("input", () => {
  const q = search.value.trim().toLowerCase(); results.innerHTML = "";
  if (q.length < 2) return;
  let shown = 0;
  for (const p of PLANETS) if (p.name.toLowerCase().includes(q)) {
    const d = document.createElement("div"); d.textContent = p.name;
    d.onclick = () => { select({ kind: "planet", p }); state.follow = true; results.innerHTML = ""; }; results.appendChild(d); shown++;
  }
  for (let k = 0; k < N && shown < 8; k++) if (nameLower[k].includes(q)) {
    const d = document.createElement("div"); d.textContent = A.name[k];
    d.onclick = () => { select({ kind: "ast", k }); state.follow = true; results.innerHTML = ""; }; results.appendChild(d); shown++;
  }
  if (!shown) results.innerHTML = `<div style="cursor:default;color:var(--text-dim)">Sem resultados</div>`;
});

// =====================================TEMPO=====================================
const elDate = document.querySelector("#date"), elSpeed = document.querySelector("#speed"), elWarn = document.querySelector("#warn");
const btnPlay = document.querySelector("#play"), btnRev = document.querySelector("#rev");
// Atualiza a barra do tempo (velocidade, botão play/pausa e sentido)
function updateTimeUI() {
  elSpeed.textContent = (state.dir < 0 ? "◂ " : "") + SPEEDS[state.speedIdx].label;
  btnPlay.textContent = state.paused ? "▶" : "❚❚";
  btnPlay.setAttribute("aria-label", state.paused ? "Continuar" : "Pausa");
  btnRev.classList.toggle("on", state.dir < 0);
}
// Pausa ou continua o tempo
function setPaused(p) { state.paused = p; updateTimeUI(); }
btnPlay.onclick = () => setPaused(!state.paused);
btnRev.onclick = () => { state.dir *= -1; updateTimeUI(); };
document.querySelector("#slower").onclick = () => { state.speedIdx = Math.max(0, state.speedIdx - 1); updateTimeUI(); };
document.querySelector("#faster").onclick = () => { state.speedIdx = Math.min(SPEEDS.length - 1, state.speedIdx + 1); updateTimeUI(); };
document.querySelector("#today").onclick = () => { state.jd = jdFromMs(Date.now()); };
// Calendário: salta para a data escolhida e fica em pausa
document.querySelector("#jump").addEventListener("change", (e) => {
  if (e.target.value) { state.jd = jdFromMs(Date.parse(e.target.value + "T00:00:00Z")); setPaused(true); }
});
document.querySelector("#apophis").onclick = () => runTour("apophis");

// =====================================SELEÇÃO E FICHA=====================================
const info = document.querySelector("#info");
// Mostra um aviso na ficha
function alertInfo(msg) { info.style.display = "block"; info.innerHTML = `<h2>Aviso</h2>${msg}`; }

// Devolve a posição do objeto selecionado (asteroide ou planeta)
function selectedXYZ(out) {
  const s = state.selected;
  if (!s) return null;
  if (s.kind === "ast") return asteroidXYZ(s.k, state.jd, out);
  const p = planetXYZ(s.p, state.jd); out[0] = p[0]; out[1] = p[1]; out[2] = p[2]; return out;
}

// Seleciona um objeto (null limpa): órbita, marcador, etiqueta e ficha
function select(sel) {
  state.selected = sel;
  if (!sel) { selOrbit.visible = marker.visible = selLabel.visible = false; info.style.display = "none"; state.follow = false; return; }
  if (sel.kind === "ast") {
    const k = sel.k;
    selOrbit.geometry.dispose();
    selOrbit.geometry = new THREE.BufferGeometry().setFromPoints(orbitPoints(k));
    selOrbit.material.color.set(A.pha[k] ? "#f43f5e" : CLASSES[A.cls[k]].color);
    selOrbit.visible = true;
    selLabel.element.textContent = A.name[k];
    selLabel.visible = true;
  } else {
    selOrbit.visible = false; selLabel.visible = false;
  }
  marker.visible = true;
  info.style.display = "block";
  renderInfo(true);
}

// Escreve a ficha do objeto selecionado. Atualiza no máximo 5 vezes por segundo,
// porque as distâncias mudam com o tempo.
let lastInfo = 0;
function renderInfo(force = false) {
  const s = state.selected; if (!s) return;
  const now = performance.now(); if (!force && now - lastInfo < 200) return; lastInfo = now;
  const p = selectedXYZ(tmp), r = Math.hypot(p[0], p[1], p[2]);
  const ep = planetXYZ(EARTH, state.jd), dE = Math.hypot(p[0] - ep[0], p[1] - ep[1], p[2] - ep[2]) * AU_KM;   // distância à Terra em km

  if (s.kind === "planet") {
    info.innerHTML = `<h2>Planeta</h2><div class="name">${s.p.name}</div>
      <div class="kv"><span>Distância ao Sol</span><span class="live">${fmt(r, 3)} UA</span>
      ${s.p !== EARTH ? `<span>Distância à Terra</span><span class="live">${fmt(dE / AU_KM, 3)} UA</span>` : ""}</div>
      <div class="btnrow"><button id="bFollow" class="${state.follow ? "on" : ""}">Seguir (F)</button><button id="bClose">Fechar</button></div>`;
  } else {
    const k = s.k, c = CLASSES[A.cls[k]];
    const list = approachesOf.get(k) || [];
    const upcoming = list.filter((a) => a.jd >= state.jd - 1).slice(0, 5);                          // próximas 5 a partir da data atual
    const rows = upcoming.map((a, j) => `<tr class="${j === 0 ? "next" : ""}"><td>${fmtDate(a.jd, false)}</td><td>${fmt(a.ld, 2)} LD</td><td><button data-jd="${a.jd}" style="padding:0 6px;font-size:12px">ir</button></td></tr>`).join("");
    const period = 360 / A.n[k];
    info.innerHTML = `<h2>Asteroide</h2><div class="name">${A.name[k]}</div>
      <div class="tags"><span class="tag" style="color:${c.color}">${c.name}</span>
        ${A.pha[k] ? `<span class="tag" style="color:var(--danger)">PHA</span>` : ""}
        ${A.sentry[k] ? `<span class="tag" style="color:var(--gold)">Sentry</span>` : ""}</div>
      <div class="kv">
        <span>Diâmetro estimado</span><span>${A.d_m[k] !== null ? sizeLabel(A.d_m[k]) : "—"}</span>
        <span>Distância ao Sol</span><span class="live">${fmt(r, 3)} UA</span>
        <span>Distância à Terra</span><span class="live">${dE < 1e7 ? fmt(dE) + " km" : fmt(dE / AU_KM, 3) + " UA"}</span>
        <span>&nbsp;</span><span class="live" style="font-size:12px">${fmt(dE / LD_KM, dE / LD_KM < 10 ? 2 : 0)} LD</span>
        <span>MOID</span><span>${A.moid[k] !== null ? fmt(A.moid[k], 4) + " UA" : "—"}</span>
        <span>a · e · i</span><span>${fmt(A.a[k], 3)} UA · ${fmt(A.e[k], 3)} · ${fmt(A.i[k], 1)}°</span>
        <span>Período</span><span>${fmt(period)} dias</span>
        <span>Incerteza da órbita</span><span>${A.unc[k] ?? "—"}</span>
      </div>
      <h3>Próximas aproximações à Terra</h3>
      ${rows ? `<table class="apr">${rows}</table>` : `<div class="count">Nenhuma registada (&lt; ${S.meta.approaches.max_ld} LD, ${S.meta.approaches.years.join("–")})</div>`}
      <div class="btnrow"><button id="bFollow" class="${state.follow ? "on" : ""}">Seguir (F)</button><button id="bClose">Fechar</button>
        <a class="link" href="https://ssd.jpl.nasa.gov/tools/sbdb_lookup.html#/?sstr=${A.id[k]}" target="_blank" rel="noopener">JPL ↗</a></div>`;
    info.querySelectorAll("button[data-jd]").forEach((b) => b.onclick = () => {                     // botão "ir": salta para 12 h antes da passagem, a 1 h/s
      state.jd = +b.dataset.jd - 0.5; state.speedIdx = 0; setPaused(false); state.follow = true; });
  }
  info.querySelector("#bFollow").onclick = () => { state.follow = !state.follow; renderInfo(true); };
  info.querySelector("#bClose").onclick = () => select(null);
}

// =====================================VISITAS GUIADAS=====================================
// Cada visita muda os filtros, a data, a velocidade, a seleção e a câmara para mostrar um resultado do notebook.
// Devolve o índice do primeiro asteroide cujo nome bate certo com a expressão (ou -1)
const findAst = (re) => A.name.findIndex((n) => re.test(n));

// Muda os filtros e atualiza também as checkboxes e os sliders do painel
function setFilters({ classes = [0, 1, 2, 3], pha = false, sentry = false, dMin = 1, moidMax = 0.5 } = {}) {
  document.querySelectorAll("#classes input").forEach((el) => { el.checked = classes.includes(+el.dataset.k); });
  state.filters.classes = new Set(classes);
  document.querySelector("#onlyPha").checked = state.filters.pha = pha;
  document.querySelector("#onlySentry").checked = state.filters.sentry = sentry;
  document.querySelector("#dMin").value = Math.log10(Math.max(1, dMin));
  document.querySelector("#moidMax").value = moidMax;
  onSize(); onMoid();
}
// Muda a data e a velocidade (Eprev é limpo porque é um salto no tempo)
function setTime(jd, speedIdx, paused = false) {
  state.jd = jd; state.speedIdx = speedIdx; state.dir = 1; setPaused(paused); Eprev.fill(NaN);
}
// Devolve a posição de um asteroide na cena, numa data
function astScenePos(k, jd) { const p = asteroidXYZ(k, jd, [0, 0, 0]); return toScene(p[0], p[1], p[2], new THREE.Vector3()); }
// Devolve a passagem registada mais próxima de uma data (até 3 dias de diferença)
function approachNear(k, isoDate) {
  const target = jdFromMs(Date.parse(isoDate));
  return (approachesOf.get(k) || []).reduce((best, a) =>
    Math.abs(a.jd - target) < 3 && (!best || a.ld < best.ld) ? a : best, null);
}

// Transição suave da câmara (posição e ponto para onde olha) durante ~1,4 s
let camAnim = null;
function flyTo(pos, target, dur = 1.4) {
  camAnim = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos.clone(), t1: target.clone(), u: 0, dur };
}
// Avança a transição da câmara, chamado em cada frame
function stepCamera(dt) {
  if (!camAnim) return false;
  camAnim.u = Math.min(1, camAnim.u + dt / camAnim.dur);
  const e = camAnim.u < 0.5 ? 4 * camAnim.u ** 3 : 1 - (-2 * camAnim.u + 2) ** 3 / 2;     // começa e acaba devagar
  camera.position.lerpVectors(camAnim.p0, camAnim.p1, e);
  controls.target.lerpVectors(camAnim.t0, camAnim.t1, e);
  if (camAnim.u >= 1) camAnim = null;
  return true;
}
// Vistas de cima e de perfil, para caber um raio de R UA à volta do Sol
const viewTop = (R) => flyTo(new THREE.Vector3(0, R * AU * 2.2, R * AU * 0.35), new THREE.Vector3());
const viewEdge = (R) => flyTo(new THREE.Vector3(R * AU * 0.15, R * AU * 0.06, R * AU * 2.3), new THREE.Vector3());

// Passagem próxima: começa 12 h antes, a 1 h/s, com a câmara junto do asteroide e a segui-lo
function flyby(k, isoDate, camDist) {
  const apr = approachNear(k, isoDate);
  const jd = (apr ? apr.jd : jdFromMs(Date.parse(isoDate))) - 0.5;
  setTime(jd, 0);
  select({ kind: "ast", k });
  const t = astScenePos(k, jd);
  flyTo(t.clone().add(new THREE.Vector3(0.62, 0.45, 0.9).multiplyScalar(camDist)), t);
  state.follow = true;
  return apr;
}
// Texto com a distância de uma passagem
const kmStr = (apr) => apr ? `${fmt(apr.km)} km do centro da Terra (${fmt(apr.ld, 2)} LD)` : "";

// Lista das 9 visitas. need = nome do asteroide de que a visita precisa;
// run() faz as mudanças e devolve o texto da legenda.
const TOURS = [
  { group: "Encontros próximos", id: "apophis", title: "Apophis · 13 abr 2029", sub: "Um PHA de 650 m mais perto do que os satélites geoestacionários",
    need: /Apophis/, ref: "Notebook · secção 4.2",
    run(k) {
      setFilters(); setExtraOrbits([]);
      const apr = flyby(k, "2029-04-13T21:46:00Z", 0.032);
      return `A 13 de abril de 2029 o Apophis passa a ${kmStr(apr) || "cerca de 38 000 km"}, mais perto do que os satélites geoestacionários (~36 000 km de altitude). A simulação começa 12 h antes, a 1 hora por segundo. O modelo de dois corpos ignora a atração da Terra, por isso a distância calculada difere uns milhares de km da da NASA.`;
    } },
  { group: "Encontros próximos", id: "cn41", title: "2018 CN41 · 7 fev 2018", sub: "A passagem mais próxima dos dados: ~650 km da superfície",
    need: /\(2018 CN41\)/, ref: "Notebook · secção 7.7",
    run(k) {
      setFilters(); setExtraOrbits([]);
      const apr = flyby(k, "2018-02-07T02:35:00Z", 0.012);
      const alt = apr ? ` (cerca de ${fmt(apr.km - 6371)} km de altitude)` : "";
      return `A aproximação mais próxima de todo o conjunto de dados: ${kmStr(apr)}${alt}, mais baixo do que muitos satélites. É um objeto de cerca de 39 m, dos que só são detetados quando passam muito perto: o enviesamento de observação em ação.<br><br><i>Nota:</i> os elementos orbitais são de 2026, depois desta passagem, e uma passagem tão próxima desvia a órbita de um objeto pequeno. O modelo de dois corpos não consegue recuar através dela, por isso a distância calculada na ficha pode ficar longe da registada pela NASA. É uma limitação do modelo, não dos dados.`;
    } },
  { group: "Encontros próximos", id: "wn5", title: "2001 WN5 · 26 jun 2028", sub: "A próxima passagem de um PHA a menos de 1 distância lunar",
    need: /\(2001 WN5\)/, ref: "Notebook · secção 7.6",
    run(k) {
      setFilters(); setExtraOrbits([]);
      const apr = flyby(k, "2028-06-26T05:23:00Z", 0.05);
      return `O 153814 (2001 WN5), com cerca de 950 m, é o único PHA cuja próxima passagem fica a menos de uma distância lunar: ${kmStr(apr) || "cerca de 0,65 LD"}. Das 52 passagens futuras a menos de 1 LD, só 3 são a próxima do respetivo asteroide.`;
    } },
  { group: "A definição de PHA", id: "giants", title: "Gigantes inofensivos", sub: "Ganymed e Eros: enormes, mas nunca perto da Terra",
    need: /^1036 Ganymed/, ref: "Notebook · secções 7.1 e 8.3 · conclusão 2",
    run(k) {
      setFilters({ dMin: 5000 });
      const eros = findAst(/^433 Eros/);
      setExtraOrbits([{ k, color: "#60a5fa", opacity: 0.9 }, ...(eros >= 0 ? [{ k: eros, color: "#60a5fa", opacity: 0.9 }] : []),
        ...visibleIdx().filter((j) => j !== k && j !== eros).map((j) => ({ k: j, color: "#8aa3b3", opacity: 0.18 }))]);
      setTime(jdFromMs(Date.now()), 3);
      select({ kind: "ast", k }); state.follow = false;
      viewTop(3.4);
      return "Só asteroides com mais de 5 km. O Ganymed (o maior NEO conhecido, ~35 km medidos) e o Eros (~34 × 11 × 11 km) são Amors: as órbitas aproximam-se da da Terra mas nunca a cruzam, e o MOID fica acima de 0,05 UA. Por isso não são PHAs. Ser grande não chega: um PHA precisa também de uma órbita próxima.";
    } },
  { group: "A definição de PHA", id: "pha", title: "Só PHAs", sub: "Os potencialmente perigosos a atravessar a órbita da Terra",
    ref: "Notebook · secções 7.1 e 8.3",
    run() {
      setFilters({ pha: true }); select(null);
      setExtraOrbits(largest(visibleIdx(), 30).map((j) => ({ k: j, color: "#f43f5e", opacity: 0.22 })));
      setTime(jdFromMs(Date.now()), 3);
      viewTop(2.2);
      return `${fmt(counts.pha)} PHAs (${fmt(counts.pha / N * 100, 1)}% dos asteroides exportados): pelo menos ~140 m (H ≤ 22) e MOID ≤ 0,05 UA. As linhas são as órbitas dos 30 maiores. Quase todos são Apollos e Atens, as classes que cruzam a órbita da Terra.`;
    } },
  { group: "Classes orbitais", id: "atira", title: "Atiras", sub: "Sempre dentro da órbita da Terra, perto do Sol",
    ref: "Notebook · secção 7.1",
    run() {
      setFilters({ classes: [0] }); select(null);
      setExtraOrbits(visibleIdx().map((j) => ({ k: j, color: "#a78bfa", opacity: 0.4 })));
      setTime(jdFromMs(Date.now()), 3);
      viewTop(1.3);
      return "Os Atiras têm o afélio abaixo de 0,983 UA: a órbita fica toda dentro da da Terra. Vistos da Terra estão sempre perto do Sol, só observáveis ao crepúsculo, por isso só se conhecem cerca de 50, e quase só os grandes (diâmetro mediano ~600 m). Daí os 23% de PHAs: um efeito do enviesamento de observação.";
    } },
  { group: "Classes orbitais", id: "amorapollo", title: "Amor vs. Apollo", sub: "Uns aproximam-se por fora, os outros atravessam",
    ref: "Notebook · secção 8.2",
    run(_, opt = { cls: 3 }) {
      const isAmor = opt.cls === 3;
      setFilters({ classes: [opt.cls] }); select(null);
      const col = isAmor ? "#60a5fa" : "#fb923c";
      setExtraOrbits(largest(visibleIdx(), 40).map((j) => ({ k: j, color: col, opacity: 0.35 })));
      setTime(jdFromMs(Date.now()), 3);
      viewTop(2.6);
      return {
        html: isAmor
          ? "<b>Amors</b>: periélio entre 1,017 e 1,3 UA. As órbitas (as 40 maiores) chegam junto da órbita da Terra mas ficam todas <b>por fora</b>, o que explica a menor percentagem de PHAs (1,1%) e as velocidades de passagem mais baixas."
          : "<b>Apollos</b>: semi-eixo maior acima de 1 UA mas periélio abaixo de 1,017 UA. As órbitas <b>entram</b> dentro da da Terra e cruzam-na. São a maior classe (56%) e têm as passagens mais rápidas.",
        action: { label: isAmor ? "Mostrar Apollos" : "Mostrar Amors", run: () => runTour("amorapollo", { cls: isAmor ? 2 : 3 }) },
      };
    } },
  { group: "Geometria", id: "edge", title: "Vista de perfil", sub: "Um disco fino: a maioria perto do plano da eclíptica",
    ref: "Notebook · secção 6",
    run() {
      setFilters(); select(null); setExtraOrbits([]);
      setTime(jdFromMs(Date.now()), 3);
      grid.visible = true; document.querySelector("#showGrid").checked = true;
      viewEdge(2.4);
      return "Visto de lado, o plano da órbita da Terra é a linha da grelha. A inclinação mediana dos NEOs é de 8,3° e a maior parte fica abaixo de 20°, por isso formam um disco achatado. Os pontos que se afastam muito acima ou abaixo são as órbitas muito inclinadas, que passam pela Terra a maior velocidade.";
    } },
  { group: "Geometria", id: "bz12", title: "2020 BZ12 · o mais rápido", sub: "Passagens a mais de 80 km/s numa órbita muito inclinada",
    need: /\(2020 BZ12\)/, ref: "Notebook · secção 7.7",
    run(k) {
      setFilters(); setExtraOrbits([]);
      setTime(jdFromMs(Date.now()), 3);
      select({ kind: "ast", k }); state.follow = false;
      viewEdge(2.4);
      return `O 2020 BZ12 tem as passagens mais rápidas dos dados (até 83 km/s). A Terra move-se a ~30 km/s; para uma velocidade relativa tão alta a órbita tem de cruzar a da Terra num ângulo muito grande. Na vista de perfil vê-se a inclinação: ${fmt(A.i[k], 0)}°.`;
    } },
];

// Devolve os índices dos asteroides visíveis, e os n maiores por diâmetro
function visibleIdx() { const out = []; for (let k = 0; k < N; k++) if (visAttr.array[k]) out.push(k); return out; }
function largest(idx, n) { return idx.filter((k) => A.d_m[k] !== null).sort((a, b) => A.d_m[b] - A.d_m[a]).slice(0, n); }

const caption = document.querySelector("#caption");
let activeTour = null;
// Fecha a legenda e apaga as órbitas extra
function closeTour() {
  activeTour = null; caption.style.display = "none"; setExtraOrbits([]);
  document.querySelectorAll(".tour").forEach((b) => b.classList.remove("active"));
}
// Corre uma visita e mostra a legenda. Se o asteroide não estiver no scene.js, avisa.
function runTour(id, opt) {
  const t = TOURS.find((x) => x.id === id);
  const k = t.need ? findAst(t.need) : -1;
  if (t.need && k < 0) {
    caption.style.display = "block";
    caption.innerHTML = `<button class="x" aria-label="Fechar">×</button><div class="t">${t.title}</div><p>Este asteroide não está no <code>scene.js</code>. Volta a exportar sem filtros (<code>python export_scene.py</code>).</p>`;
    caption.querySelector(".x").onclick = closeTour; return;
  }
  const out = t.run(k, opt);
  const html = typeof out === "string" ? out : out.html, action = typeof out === "string" ? null : out.action;
  activeTour = id;
  document.querySelectorAll(".tour").forEach((b) => b.classList.toggle("active", b.dataset.id === id));
  caption.style.display = "block";
  caption.innerHTML = `<button class="x" aria-label="Fechar">×</button><div class="t">${t.title}</div><p>${html}</p>
    ${action ? `<div class="actions"><button id="capAction">${action.label}</button></div>` : ""}
    <div class="ref">📓 ${t.ref}</div>`;
  caption.querySelector(".x").onclick = closeTour;
  if (action) caption.querySelector("#capAction").onclick = action.run;
}

// Cria os botões do painel das visitas, agrupados
{
  const list = document.querySelector("#toursList"); let group = "";
  for (const t of TOURS) {
    if (t.group !== group) { group = t.group; list.insertAdjacentHTML("beforeend", `<div class="grp">${group}</div>`); }
    const b = document.createElement("button"); b.className = "tour"; b.dataset.id = t.id;
    b.innerHTML = `<b>${t.title}</b><span>${t.sub}</span>`;
    if (t.need && findAst(t.need) < 0) { b.disabled = true; b.title = "Não está nos dados exportados"; }
    b.onclick = () => runTour(t.id);
    list.appendChild(b);
  }
  const panel = document.querySelector("#tours");
  document.querySelector("#toursHead").onclick = () => {
    panel.classList.toggle("closed");
    document.querySelector("#toursToggle").textContent = panel.classList.contains("closed") ? "▸" : "▾";
  };
}

// ---- escolher com o rato
// Projeta os objetos visíveis no ecrã e escolhe o mais perto do cursor (até 12 px).
// É mais fiável do que o raycaster do three.js para pontos pequenos.
const ndc = new THREE.Vector4(), viewProj = new THREE.Matrix4();
function pick(clientX, clientY, radius = 12) {
  viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  const m = viewProj.elements, w = innerWidth, h = innerHeight, pa = posAttr.array;
  let best = null, bestD = radius * radius;
  const test = (x, y, z, hit) => {
    const cw = m[3] * x + m[7] * y + m[11] * z + m[15]; if (cw <= 0) return;
    const sx = ((m[0] * x + m[4] * y + m[8] * z + m[12]) / cw * 0.5 + 0.5) * w;
    const sy = (-(m[1] * x + m[5] * y + m[9] * z + m[13]) / cw * 0.5 + 0.5) * h;
    const d = (sx - clientX) ** 2 + (sy - clientY) ** 2;
    if (d < bestD) { bestD = d; best = hit; }
  };
  for (const p of PLANETS) test(p.obj.position.x, p.obj.position.y, p.obj.position.z, { kind: "planet", p });
  if (best) bestD = Math.min(bestD, 36);                  // se apanhou um planeta, um asteroide só ganha se estiver mesmo em cima
  for (let k = 0; k < N; k++) if (visAttr.array[k]) test(pa[k * 3], pa[k * 3 + 1], pa[k * 3 + 2], { kind: "ast", k });
  return best;
}
const tip = document.querySelector("#tip");
let downAt = null, hoverPending = null;
renderer.domElement.addEventListener("pointerdown", (e) => { downAt = [e.clientX, e.clientY]; camAnim = null; });   // arrastar a câmara cancela a transição
renderer.domElement.addEventListener("pointerup", (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 4) return;              // só conta como clique se o rato quase não mexeu
  const hit = pick(e.clientX, e.clientY);
  if (hit) select(hit);
});
renderer.domElement.addEventListener("pointermove", (e) => { hoverPending = [e.clientX, e.clientY]; });
renderer.domElement.addEventListener("pointerleave", () => { tip.style.display = "none"; hoverPending = null; });
// Mostra o nome do objeto debaixo do rato (feito no frame, para não pesar no movimento do rato)
function updateHover() {
  if (!hoverPending) return;
  const [x, y] = hoverPending; hoverPending = null;
  const hit = pick(x, y, 9);
  if (!hit) { tip.style.display = "none"; renderer.domElement.style.cursor = ""; return; }
  tip.textContent = hit.kind === "planet" ? hit.p.name : A.name[hit.k] + (A.pha[hit.k] ? "  · PHA" : "");
  tip.style.display = "block"; tip.style.left = x + 14 + "px"; tip.style.top = y + 10 + "px";
  renderer.domElement.style.cursor = "pointer";
}

// Atalhos: Espaço = pausa, F = seguir, Esc = limpar seleção
addEventListener("keydown", (e) => {
  if (e.target.tagName === "INPUT") return;
  if (e.code === "Space") { e.preventDefault(); setPaused(!state.paused); }
  if (e.key === "f" || e.key === "F") { if (state.selected) { state.follow = !state.follow; renderInfo(true); } }
  if (e.key === "Escape") select(null);
});
// Ajusta o tamanho quando a janela muda
addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); labelRenderer.setSize(innerWidth, innerHeight);
});

// =====================================CICLO DE ANIMAÇÃO=====================================
// Calcula as posições dos planetas e dos asteroides visíveis para a data atual
function updatePositions() {
  const jd = state.jd;
  for (const p of PLANETS) { const q = planetXYZ(p, jd); toScene(q[0], q[1], q[2], p.obj.position); }
  const pa = posAttr.array, vis = visAttr.array, sel = state.selected;
  for (let k = 0; k < N; k++) {
    if (!vis[k] && !(sel && sel.kind === "ast" && sel.k === k)) continue;                           // escondidos não se calculam (exceto o selecionado)
    asteroidXYZ(k, jd, tmp);
    pa[k * 3] = tmp[0] * AU; pa[k * 3 + 1] = tmp[2] * AU; pa[k * 3 + 2] = -tmp[1] * AU;
  }
  posAttr.needsUpdate = true;
}
// Avança o relógio da simulação conforme a velocidade e o tempo real que passou
let lastJd = state.jd;
function updateClock(dt) {
  if (!state.paused) state.jd += state.dir * SPEEDS[state.speedIdx].d * dt;
  state.jd = Math.min(Math.max(state.jd, jdFromMs(Date.parse("1900-01-01"))), jdFromMs(Date.parse("2150-12-31")));   // limites 1900–2150
  if (Math.abs(state.jd - lastJd) > 60) Eprev.fill(NaN);   // salto grande no tempo: o Newton recomeça do zero
  lastJd = state.jd;
  elDate.firstChild.textContent = fmtDate(state.jd);
  const y = new Date(msFromJd(state.jd)).getUTCFullYear();
  elWarn.style.display = y < 2000 || y > 2050 ? "block" : "none";                                   // fora de 2000–2050 a precisão é menor
}
// Move o marcador para o objeto selecionado e, se estiver a seguir, puxa a câmara atrás dele
function updateSelection() {
  if (!state.selected) return;
  const p = selectedXYZ(tmp); if (!p) return;
  toScene(p[0], p[1], p[2], marker.position);
  selLabel.position.copy(marker.position);
  if (state.follow && !camAnim) {
    const delta = v3.copy(marker.position).sub(controls.target).multiplyScalar(0.18);               // 18% do caminho por frame: movimento suave
    controls.target.add(delta); camera.position.add(delta);
  }
}

// Um frame: relógio, posições, câmara, tamanhos e desenho. Repete-se ~60 vezes por segundo.
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  updateClock(dt);
  updatePositions();
  updateSelection();
  stepCamera(dt);
  scaleBodies();
  astMat.uniforms.uScale.value = 100 * renderer.getPixelRatio() * (innerHeight / 900);
  controls.update();
  renderer.render(scene, camera);
  labelRenderer.render(scene, camera);
  updateHover();
  renderInfo();
  requestAnimationFrame(frame);
}

// =====================================ARRANQUE=====================================
onSize(); onMoid(); updateTimeUI();                                                                 // aplica o estado inicial aos filtros e à barra do tempo
document.querySelector("#jump").value = new Date().toISOString().slice(0, 10);                      // calendário com a data de hoje
window.NEO = { state, select, applyFilters, camera, controls, updatePositions, runTour, stepCamera, TOURS, render: () => { updateClock(0); updatePositions(); updateSelection(); scaleBodies(); controls.update(); renderer.render(scene, camera); labelRenderer.render(scene, camera); } };   // acesso pela consola do browser (útil para testar)
if (!new URLSearchParams(location.search).has("static")) frame();                                   // com ?static no endereço não arranca a animação (usado nos testes)
