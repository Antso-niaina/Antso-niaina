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

  // Parcours en zigzag, colonne par colonne
  const cells = [];
  for (let c = 0; c < W; c++) {
    const rows = [0, 1, 2, 3, 4, 5, 6];
    if (c % 2) rows.reverse();
    for (const r of rows) cells.push({ c, r, level: weeks[c][r] ?? 0, exists: weeks[c][r] !== null });
  }
  const C = cells.length;

  const X0 = (PAD + 1) * PITCH;
  const Y0 = 15;
  const cx = (c) => X0 + c * PITCH + SIZE / 2;
  const cy = (r) => Y0 + r * PITCH + SIZE / 2;
  const width = X0 + W * PITCH + 15;
  const height = Y0 + 7 * PITCH + 15;

  // Tracé du serpent : PAD points hors grille, puis toutes les cases
  const pts = [];
  for (let k = -PAD; k < 0; k++) pts.push([cx(k), cy(0)]);
  for (const cell of cells) pts.push([cx(cell.c), cy(cell.r)]);
  const d = "M" + pts.map((p) => `${n(p[0])} ${n(p[1])}`).join(" L");
  const GAP = Math.ceil(pts.length * PITCH * 2);

  // Chronologie
  const Tmove = C * DT;
  const T = Tmove + HOLD + FADE + 0.5;
  const pct = (t) => ((t / T) * 100).toFixed(3);

  let snakeKf = "";
  let headKf = "";
  const eatKf = new Map(); // index de case -> keyframes
  let eaten = 0;
  let last = { L: 0, off: 0, s: 0 };

  for (let j = 0; j <= C; j++) {
    if (j > 0) {
      const cell = cells[j - 1];
      if (cell.level > 0) {
        eaten++;
        const pe = (j * DT) / T * 100;
        eatKf.set(
          j,
          `@keyframes e${j}{0%,${pe.toFixed(3)}%{fill:${th.dots[cell.level]}}${(pe + 0.001).toFixed(3)}%,99.900%{fill:${th.dots[0]}}100%{fill:${th.dots[cell.level]}}}`
        );
      }
    }
    // Le serpent grandit : la queue reste en place quand la tête mange
    const L = (L0 + eaten) * PITCH;
    const s = (PAD - 1 + j) * PITCH; // position de la tête le long du tracé
    const off = n(-(s - L));
    last = { L, off, s };
    const op = j === 0 ? ";opacity:1" : "";
    snakeKf += `${pct(j * DT)}%{stroke-dasharray:${L} ${GAP};stroke-dashoffset:${off}${op}}`;
    headKf += `${pct(j * DT)}%{stroke-dashoffset:${n(-s)}${op}}`;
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
  cells.forEach((cell, i) => {
    if (!cell.exists) return;
    const x = n(X0 + cell.c * PITCH);
    const y = n(Y0 + cell.r * PITCH);
    const j = i + 1;
    const anim = eatKf.has(j) ? ` style="animation:e${j} ${n(T)}s linear infinite"` : "";
    rects += `<rect x="${x}" y="${y}" width="${SIZE}" height="${SIZE}" rx="2" fill="${th.dots[cell.level]}"${anim}/>`;
  });

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
<style>
.s,.h{fill:none;stroke-linecap:round;stroke-linejoin:round}
.s{stroke:${th.snake};stroke-width:${SIZE - 1};animation:s ${n(T)}s linear infinite}
.h{stroke:${th.head};stroke-width:${SIZE + 1};stroke-dasharray:0.01 ${GAP};animation:h ${n(T)}s linear infinite}
@keyframes s{${snakeKf}}
@keyframes h{${headKf}}
${[...eatKf.values()].join("\n")}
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
