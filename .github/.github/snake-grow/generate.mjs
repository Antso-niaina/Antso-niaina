#!/usr/bin/env node
// Serpent qui GRANDIT à chaque contribution mangée.
// Usage : node generate.mjs --out=dist        (nécessite GITHUB_TOKEN et GITHUB_USER)
//         node generate.mjs --out=dist --demo (données aléatoires, pour tester sans token)

import { mkdirSync, writeFileSync } from "node:fs";

const LOGIN = process.env.GITHUB_USER || process.env.GITHUB_REPOSITORY_OWNER;
const TOKEN = process.env.GITHUB_TOKEN;
const OUT = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "dist";
const DEMO = process.argv.includes("--demo");

// ---- Réglages ------------------------------------------------------------
const SIZE = 12;   // taille d'une case (px)
const PITCH = 15;  // pas entre deux cases (px)
const L0 = 3;      // longueur initiale du serpent (en cases)
const PAD = 4;     // cases "virtuelles" à gauche d'où le serpent entre
const DT = 0.07;   // secondes par case parcourue
const HOLD = 3;    // pause à la fin (s)
const FADE = 1;    // disparition à la fin (s)

// Couleurs reprises de votre workflow (1re couleur = 0 contribution)
const THEMES = {
  "snake.svg": {
    snake: "#2b2b29",
    head: "#7d6b3f",
    dots: ["#ebe5d6", "#d9cfb3", "#c9b98a", "#a89560", "#7d6b3f"],
  },
  "snake-dark.svg": {
    snake: "#c9b98a",
    head: "#f1ebde",
    dots: ["#2a2824", "#4a4331", "#7d6b3f", "#a89560", "#d4c493"],
  },
};

const LEVELS = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

// ---- Données -------------------------------------------------------------
// Retourne weeks[c][r] = niveau 0..4, ou null si le jour n'existe pas encore.
async function getWeeks() {
  if (DEMO) {
    return Array.from({ length: 53 }, () =>
      Array.from({ length: 7 }, () =>
        Math.random() < 0.45 ? 0 : 1 + Math.floor(Math.random() * 4)
      )
    );
  }
  if (!LOGIN || !TOKEN) throw new Error("GITHUB_USER et GITHUB_TOKEN sont requis");

  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{weeks{contributionDays{contributionLevel weekday}}}}}}`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  const json = await res.json();
  const weeks = json?.data?.user?.contributionsCollection?.contributionCalendar?.weeks;
  if (!weeks) throw new Error("Réponse GitHub invalide : " + JSON.stringify(json).slice(0, 300));

  return weeks.map((w) => {
    const col = Array(7).fill(null);
    for (const d of w.contributionDays) col[d.weekday] = LEVELS[d.contributionLevel] ?? 0;
    return col;
  });
}

// ---- Rendu ---------------------------------------------------------------
const n = (x) => +x.toFixed(2) + 0;

function render(weeks, th) {
  const W = weeks.length;

  // Grille des contributions
  const cells = [];
  for (let c = 0; c < W; c++) {
    for (let r = 0; r < 7; r++) {
      cells.push({ c, r, level: weeks[c][r] ?? 0, exists: weeks[c][r] !== null });
    }
  }
  const cellsByPosition = new Map(cells.map((cell) => [`${cell.c},${cell.r}`, cell]));

  // À chaque étape, le serpent choisit la contribution restante la plus proche.
  const remaining = new Set(cells.filter((cell) => cell.level > 0).map((cell) => `${cell.c},${cell.r}`));
  const route = [];
  let current = { c: -1, r: 0 };

  function findPath(start, target) {
    const keyOf = ({ c, r }) => `${c},${r}`;
    const startKey = keyOf(start);
    const targetKey = keyOf(target);
    const queue = [start];
    const previous = new Map([[startKey, null]]);

    for (let i = 0; i < queue.length && !previous.has(targetKey); i++) {
      const cell = queue[i];
      for (const [dc, dr] of [[1, 0], [0, -1], [0, 1], [-1, 0]]) {
        const next = { c: cell.c + dc, r: cell.r + dr };
        if (next.c < 0 || next.c >= W || next.r < 0 || next.r >= 7) continue;
        const nextKey = keyOf(next);
        if (previous.has(nextKey)) continue;
        previous.set(nextKey, keyOf(cell));
        queue.push(next);
      }
    }

    const path = [];
    for (let key = targetKey; key !== startKey; key = previous.get(key)) {
      path.push(cellsByPosition.get(key));
    }
    return path.reverse();
  }

  while (remaining.size > 0) {
    let target;
    let distance = Infinity;
    for (const key of remaining) {
      const cell = cellsByPosition.get(key);
      const candidateDistance = Math.abs(cell.c - current.c) + Math.abs(cell.r - current.r);
      if (candidateDistance < distance) {
        target = cell;
        distance = candidateDistance;
      }
    }
    for (const cell of findPath(current, target)) {
      route.push(cell);
      remaining.delete(`${cell.c},${cell.r}`);
    }
    current = { c: target.c, r: target.r };
  }
  const C = route.length;

  const X0 = (PAD + 1) * PITCH;
  const Y0 = 15;
  const cx = (c) => X0 + c * PITCH + SIZE / 2;
  const cy = (r) => Y0 + r * PITCH + SIZE / 2;
  const width = X0 + W * PITCH + 15;
  const height = Y0 + 7 * PITCH + 15;

  // Tracé du serpent : PAD points hors grille, puis les cases de son itinéraire
  const pts = [];
  for (let k = -PAD; k < 0; k++) pts.push([cx(k), cy(0)]);
  for (const cell of route) pts.push([cx(cell.c), cy(cell.r)]);
  const d = "M" + pts.map((p) => `${n(p[0])} ${n(p[1])}`).join(" L");
  const pathLength = pts.slice(1).reduce((length, point, i) => {
    const previous = pts[i];
    return length + Math.hypot(point[0] - previous[0], point[1] - previous[1]);
  }, 0);
  const GAP = Math.ceil(pathLength + PITCH * 2);

  // Chronologie : vitesse variable selon les virages, avec une courte pause sur les cases mangées.
  const cumulativeDistances = [0];
  for (let i = 1; i < pts.length; i++) {
    cumulativeDistances[i] =
      cumulativeDistances[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  }

  const states = [];
  const eatenCells = new Set();
  let cumulativeTime = 0;
  let eaten = 0;
  for (let i = PAD - 1; i < pts.length; i++) {
    if (i > PAD - 1) {
      const segmentLength = cumulativeDistances[i] - cumulativeDistances[i - 1];
      let speedFactor = 0.94 + 0.08 * Math.sin(i * 1.618);
      if (i > 1) {
        const previousX = pts[i - 1][0] - pts[i - 2][0];
        const previousY = pts[i - 1][1] - pts[i - 2][1];
        const currentX = pts[i][0] - pts[i - 1][0];
        const currentY = pts[i][1] - pts[i - 1][1];
        const cross = Math.abs(previousX * currentY - previousY * currentX);
        if (cross > 0.01) speedFactor *= 1.32;
        else speedFactor *= 0.88;
      }
      cumulativeTime += (segmentLength / PITCH) * DT * speedFactor;
    }

    let pause = 0;
    if (i >= PAD) {
      const cell = route[i - PAD];
      const key = `${cell.c},${cell.r}`;
      if (cell.level > 0 && !eatenCells.has(key)) {
        eatenCells.add(key);
        eaten++;
        pause = 0.018 + cell.level * 0.012;
      }
    }
    states.push({
      i,
      distance: cumulativeDistances[i],
      elapsed: cumulativeTime,
      pause,
      eaten,
    });
    cumulativeTime += pause;
  }

  const Tmove = cumulativeTime;
  const T = Tmove + HOLD + FADE + 0.5;
  const pct = (t) => ((t / T) * 100).toFixed(3);

  let snakeKf = "";
  let headKf = "";
  const eatKf = new Map(); // position de contribution -> keyframes
  eaten = 0;
  let last = { L: L0 * PITCH, off: 0, s: cumulativeDistances[PAD - 1] };

  for (let j = 0; j < states.length; j++) {
    const state = states[j];
    eaten = state.eaten;
    const distance = state.distance;
    const elapsed = state.elapsed;
    // Le serpent grandit : la queue reste en place quand la tête mange
    const L = (L0 + eaten) * PITCH;
    const s = distance;
    const off = n(-(s - L));
    last = { L, off, s };
    const op = j === 0 ? ";opacity:1" : "";
    const easing = j === 0 ? "" : ";animation-timing-function:ease-in-out";
    snakeKf += `${pct(elapsed)}%{stroke-dasharray:${L} ${GAP};stroke-dashoffset:${off}${op}${easing}}`;
    headKf += `${pct(elapsed)}%{stroke-dashoffset:${n(-s)}${op}${easing}}`;

    if (state.i >= PAD) {
      const cell = route[state.i - PAD];
      const key = `${cell.c},${cell.r}`;
      if (cell.level > 0 && eatenCells.has(key) && !eatKf.has(key)) {
        const pe = (elapsed / T) * 100;
        eatKf.set(key, {
          name: `e${j}`,
          css: `@keyframes e${j}{0%,${pe.toFixed(3)}%{fill:${th.dots[cell.level]}}${(pe + 0.001).toFixed(3)}%,99.900%{fill:${th.dots[0]}}100%{fill:${th.dots[cell.level]}}}`,
        });
      }
    }

    if (state.pause > 0) {
      const pausedElapsed = elapsed + state.pause;
      snakeKf += `${pct(pausedElapsed)}%{stroke-dasharray:${L} ${GAP};stroke-dashoffset:${off}}`;
      headKf += `${pct(pausedElapsed)}%{stroke-dashoffset:${n(-s)}}`;
    }
  }

  const first = { L: L0 * PITCH, off: 0, s: (PAD - 1) * PITCH };
  const tHold = Tmove + HOLD;
  const tFade = Tmove + HOLD + FADE;
  snakeKf +=
    `${pct(tHold)}%{stroke-dasharray:${last.L} ${GAP};stroke-dashoffset:${last.off};opacity:1}` +
    `${pct(tFade)}%{stroke-dasharray:${last.L} ${GAP};stroke-dashoffset:${last.off};opacity:0}` +
    `100%{stroke-dasharray:${first.L} ${GAP};stroke-dashoffset:${first.off};opacity:0}`;
  headKf +=
    `${pct(tHold)}%{stroke-dashoffset:${n(-last.s)};opacity:1}` +
    `${pct(tFade)}%{stroke-dashoffset:${n(-last.s)};opacity:0}` +
    `100%{stroke-dashoffset:${n(-first.s)};opacity:0}`;

  // Cases
  let rects = "";
  cells.forEach((cell) => {
    if (!cell.exists) return;
    const x = n(X0 + cell.c * PITCH);
    const y = n(Y0 + cell.r * PITCH);
    const key = `${cell.c},${cell.r}`;
    const anim = eatKf.has(key) ? ` style="animation:${eatKf.get(key).name} ${n(T)}s linear infinite"` : "";
    rects += `<rect x="${x}" y="${y}" width="${SIZE}" height="${SIZE}" rx="2" fill="${th.dots[cell.level]}"${anim}/>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<style>
.s,.h{fill:none;stroke-linecap:round;stroke-linejoin:round}
.s{stroke:${th.snake};stroke-width:${SIZE - 1};animation:s ${n(T)}s linear infinite}
.h{stroke:${th.head};stroke-width:${SIZE + 1};stroke-dasharray:0.01 ${GAP};animation:h ${n(T)}s linear infinite}
@keyframes s{${snakeKf}}
@keyframes h{${headKf}}
${[...eatKf.values()].map((animation) => animation.css).join("\n")}
@media (prefers-reduced-motion:reduce){.s,.h,rect{animation:none!important}}
</style>
${rects}
<path class="s" d="${d}"/>
<path class="h" d="${d}"/>
</svg>
`;
}

// ---- Main ----------------------------------------------------------------
const weeks = await getWeeks();
mkdirSync(OUT, { recursive: true });
for (const [file, theme] of Object.entries(THEMES)) {
  writeFileSync(`${OUT}/${file}`, render(weeks, theme));
  console.log(`✔ ${OUT}/${file}`);
}
