#!/usr/bin/env node
// Contribution Galaxy — turns a GitHub contribution calendar into an animated spiral-galaxy SVG.
// Every day of the last year is a star on one of three spiral arms (oldest at the core, today at the rim).
// Brightness/size follow GitHub's contribution level; the best day collapses into a black hole.
//
// Usage:
//   GITHUB_TOKEN=... node scripts/galaxy.mjs --user youngoat911 --out dist/galaxy.svg
//   node scripts/galaxy.mjs --demo --out dist/galaxy.svg     (random data, no token)

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith('--')) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : true]);
    return acc;
  }, [])
);
const USER = args.user || process.env.GITHUB_REPOSITORY_OWNER || 'youngoat911';
const OUT = args.out || 'dist/galaxy.svg';

// ---------- data ----------
async function fetchDays(login) {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('GITHUB_TOKEN is not set (or pass --demo)');
  const query = `query($login:String!){user(login:$login){contributionsCollection{contributionCalendar{
    totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'contribution-galaxy' },
    body: JSON.stringify({ query, variables: { login } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(JSON.stringify(json.errors || json));
  const cal = json.data.user.contributionsCollection.contributionCalendar;
  const LV = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };
  return cal.weeks.flatMap((w) => w.contributionDays).map((d) => ({ date: d.date, count: d.contributionCount, level: LV[d.contributionLevel] ?? 0 }));
}

function demoDays() {
  const rnd = rng(7);
  const days = [];
  const start = new Date(Date.now() - 370 * 864e5);
  for (let i = 0; i < 371; i++) {
    const d = new Date(start.getTime() + i * 864e5);
    const busy = Math.sin(i / 23) + rnd() * 1.6;
    const count = busy > 0.7 ? Math.floor(rnd() * 18 * busy) : 0;
    days.push({ date: d.toISOString().slice(0, 10), count, level: 0 });
  }
  const max = Math.max(...days.map((d) => d.count));
  for (const d of days) d.level = d.count === 0 ? 0 : Math.min(4, Math.ceil((d.count / max) * 4));
  return days;
}

// ---------- helpers ----------
function rng(seed) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const f = (n) => Number(n.toFixed(1));
const fmtDate = (iso) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

function stats(days) {
  const total = days.reduce((s, d) => s + d.count, 0);
  let longest = 0, run = 0;
  for (const d of days) { run = d.count ? run + 1 : 0; longest = Math.max(longest, run); }
  // current streak: today may still be empty, so start from yesterday in that case
  let i = days.length - 1, current = 0;
  if (days[i] && days[i].count === 0) i--;
  while (i >= 0 && days[i].count > 0) { current++; i--; }
  const best = days.reduce((b, d) => (d.count > b.count ? d : b), days[0]);
  const active = days.filter((d) => d.count > 0).length;
  return { total, longest, current, best, active };
}

// ---------- render ----------
function render(days, user) {
  const W = 1000, H = 600, CX = 500, CY = 318;
  const rnd = rng(911);
  const N = days.length;
  const s = stats(days);
  const bestIdx = days.indexOf(s.best);

  const PALETTE = ['#64748b', '#4f7cff', '#38bdf8', '#c4b5fd', '#fff4d6'];
  const CORE_R = [1, 2, 2.7, 3.5, 4.6];
  const HALO_R = [0, 7, 10, 13, 18];
  const R_MAX = 330, WIND = 2.6 * Math.PI;
  const armAngle = (arm, t) => (arm * 2 * Math.PI) / ARMS + t * WIND;

  const stars = [];
  let blackHole = '';

  // best day = black hole: lensing glow, spinning accretion disk, photon ring, event horizon, infalling matter
  function blackHoleSvg(x, y, appear, title) {
    const infall = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const dur = f(1.6 + (k % 3) * 0.5);
      const begin = f(k * 0.37);
      const color = ['#fde68a', '#fb923c', '#f472b6', '#e0f2fe'][k % 4];
      return `<g transform="rotate(${k * 45})"><g><animateTransform attributeName="transform" type="rotate" from="0" to="300" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
<circle cx="46" cy="0" r="1.4" fill="${color}"><animate attributeName="cx" values="46;9" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="opacity" values="0;1;1;0" keyTimes="0;0.2;0.85;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/><animate attributeName="r" values="0.6;1.8;0.4" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/></circle></g></g>`;
    });
    return `<g transform="translate(${x} ${y}) scale(1.35)" opacity="0">${title}<animate attributeName="opacity" to="1" begin="${appear}s" dur="1.2s" fill="freeze"/>
<circle r="58" fill="url(#lens)"><animate attributeName="r" values="52;64;52" dur="4s" repeatCount="indefinite"/></circle>
<g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="3.2s" repeatCount="indefinite"/>
<circle r="30" fill="none" stroke="url(#disk)" stroke-width="7" stroke-dasharray="40 8 22 12" opacity="0.75"/>
<circle r="21" fill="none" stroke="#fde68a" stroke-width="2.5" stroke-dasharray="18 6 30 10" opacity="0.9"/>
</g>
<g><animateTransform attributeName="transform" type="rotate" from="360" to="0" dur="5s" repeatCount="indefinite"/>
<circle r="38" fill="none" stroke="#f472b6" stroke-width="1" stroke-dasharray="3 10" opacity="0.6"/>
</g>
${infall.join('\n')}
<circle r="13.5" fill="none" stroke="#fff7ed" stroke-width="2"><animate attributeName="stroke-opacity" values="0.6;1;0.6" dur="1.3s" repeatCount="indefinite"/></circle>
<circle r="12.5" fill="#000"/>
</g>`;
  }
  const ARMS = 3;
  for (let i = 0; i < N; i++) {
    const d = days[i];
    const t = i / (N - 1);
    const arm = i % ARMS;
    const r = 34 + Math.pow(t, 0.85) * R_MAX;
    const spread = 4 + t * 14;
    const theta = armAngle(arm, t) + (rnd() - 0.5) * 0.18;
    const jr = (rnd() + rnd() + rnd() - 1.5) * spread;
    const x = f((r + jr) * Math.cos(theta));
    const y = f((r + jr) * Math.sin(theta));
    const lv = d.level;
    const appear = f(0.2 + t * 2.6); // big-bang reveal: core first, rim last
    const tw = f(2 + rnd() * 4);
    const twBegin = f(rnd() * 4);
    const title = `<title>${d.date} · ${d.count} contribution${d.count === 1 ? '' : 's'}</title>`;

    if (lv === 0) {
      stars.push(`<circle cx="${x}" cy="${y}" r="${CORE_R[0]}" fill="${PALETTE[0]}" opacity="0"><animate attributeName="opacity" to="0.45" begin="${appear}s" dur="0.6s" fill="freeze"/>${title}</circle>`);
      continue;
    }
    if (i === bestIdx) {
      blackHole = blackHoleSvg(x, y, appear, title);
      continue;
    }
    stars.push(`<g opacity="0">${title}<animate attributeName="opacity" to="1" begin="${appear}s" dur="0.5s" fill="freeze"/>
<circle cx="${x}" cy="${y}" r="${HALO_R[lv]}" fill="url(#h${lv})"><animate attributeName="opacity" values="0.35;1;0.35" dur="${tw}s" begin="${twBegin}s" repeatCount="indefinite"/></circle>
<circle cx="${x}" cy="${y}" r="${CORE_R[lv]}" fill="${PALETTE[lv]}"/></g>`);
  }

  // today's star: a green pulse on the rim
  const last = N - 1;
  {
    const theta = armAngle(last % ARMS, 1);
    const r = 34 + R_MAX;
    stars.push(`<circle cx="${f(r * Math.cos(theta))}" cy="${f(r * Math.sin(theta))}" r="3" fill="none" stroke="#4ade80" stroke-width="1.5" opacity="0"><animate attributeName="opacity" values="0;1;0" dur="1.8s" begin="3s" repeatCount="indefinite"/><animate attributeName="r" values="3;12" dur="1.8s" begin="3s" repeatCount="indefinite"/></circle>`);
  }

  // nebula dust that traces the spiral arms (decorative)
  const dust = [];
  const DUST_COLORS = ['#3b82f6', '#8b5cf6', '#22d3ee', '#ec4899'];
  for (let k = 0; k < 900; k++) {
    const t = Math.pow(rnd(), 0.8);
    const arm = k % ARMS;
    const r = 30 + Math.pow(t, 0.85) * R_MAX;
    const spread = 6 + t * 26;
    const jr = (rnd() + rnd() + rnd() - 1.5) * spread;
    const theta = armAngle(arm, t) + (rnd() - 0.5) * 0.3;
    dust.push(`<circle cx="${f((r + jr) * Math.cos(theta))}" cy="${f((r + jr) * Math.sin(theta))}" r="${f(0.4 + rnd() * 1.4)}" fill="${DUST_COLORS[Math.floor(rnd() * 4)]}" opacity="${f(0.15 + rnd() * 0.35)}"/>`);
  }

  // distant background stars
  const bg = [];
  for (let i = 0; i < 140; i++) {
    const x = f(rnd() * W), y = f(rnd() * H), r = f(0.3 + rnd() * 0.9);
    bg.push(`<circle cx="${x}" cy="${y}" r="${r}" fill="#cbd5e1"><animate attributeName="opacity" values="0.1;0.8;0.1" dur="${f(3 + rnd() * 5)}s" begin="${f(rnd() * 5)}s" repeatCount="indefinite"/></circle>`);
  }

  // shooting stars
  const meteors = [0, 1, 2].map((k) => {
    const x0 = f(120 + rnd() * 700), y0 = f(20 + rnd() * 160), dur = 9 + k * 4, begin = 2 + k * 3.3;
    return `<g transform="translate(${x0} ${y0}) rotate(28)" opacity="0">
<line x1="-110" y1="0" x2="0" y2="0" stroke="url(#meteor)" stroke-width="1.6" stroke-linecap="round"/>
<circle r="1.6" fill="#fff"/>
<animate attributeName="opacity" values="0;1;0;0" keyTimes="0;0.03;0.09;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
<animateTransform attributeName="transform" type="translate" additive="sum" values="0 0;260 0;260 0" keyTimes="0;0.09;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
</g>`;
  });

  const halos = [1, 2, 3, 4].map(
    (lv) => `<radialGradient id="h${lv}"><stop offset="0" stop-color="${PALETTE[lv]}" stop-opacity="0.8"/><stop offset="0.35" stop-color="${PALETTE[lv]}" stop-opacity="0.25"/><stop offset="1" stop-color="${PALETTE[lv]}" stop-opacity="0"/></radialGradient>`
  );

  const mono = `font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"`;
  const stat = (x, label, value, color) =>
    `<text x="${x}" y="548" ${mono} font-size="12" fill="#94a3b8" letter-spacing="2">${label}</text><text x="${x}" y="576" ${mono} font-size="24" font-weight="700" fill="${color}">${value}</text>`;

  const legend = [0, 1, 2, 3, 4]
    .map((lv, k) => `<circle cx="${838 + k * 26}" cy="${52}" r="${Math.max(1.5, CORE_R[lv] + 0.6)}" fill="${PALETTE[lv]}"/>`)
    .join('');

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Contribution galaxy for ${user}: ${s.total} contributions in the last year">
<title>Contribution Galaxy · @${user}</title>
<defs>
<linearGradient id="sky" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#05060f"/><stop offset="0.55" stop-color="#0b1026"/><stop offset="1" stop-color="#130a26"/></linearGradient>
<radialGradient id="nebula" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="#2563eb" stop-opacity="0.35"/><stop offset="0.5" stop-color="#7c3aed" stop-opacity="0.12"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
<radialGradient id="core"><stop offset="0" stop-color="#fff"/><stop offset="0.15" stop-color="#fde68a" stop-opacity="0.9"/><stop offset="0.45" stop-color="#f472b6" stop-opacity="0.3"/><stop offset="1" stop-color="#7c3aed" stop-opacity="0"/></radialGradient>
<radialGradient id="lens"><stop offset="0.18" stop-color="#000" stop-opacity="0.9"/><stop offset="0.3" stop-color="#fb923c" stop-opacity="0.55"/><stop offset="0.55" stop-color="#a855f7" stop-opacity="0.22"/><stop offset="1" stop-color="#a855f7" stop-opacity="0"/></radialGradient>
<linearGradient id="disk" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff7ed"/><stop offset="0.4" stop-color="#fb923c"/><stop offset="1" stop-color="#be185d" stop-opacity="0.3"/></linearGradient>
<linearGradient id="meteor"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#e0f2fe"/></linearGradient>
${halos.join('\n')}
<clipPath id="frame"><rect width="${W}" height="${H}" rx="18"/></clipPath>
</defs>
<g clip-path="url(#frame)">
<rect width="${W}" height="${H}" fill="url(#sky)"/>
${bg.join('\n')}
<ellipse cx="${CX}" cy="${CY}" rx="440" ry="250" fill="url(#nebula)"><animate attributeName="opacity" values="0.7;1;0.7" dur="8s" repeatCount="indefinite"/></ellipse>
${meteors.join('\n')}
<g transform="translate(${CX} ${CY}) scale(1 0.52)">
<g>
<animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="240s" repeatCount="indefinite"/>
<g opacity="0"><animate attributeName="opacity" to="1" begin="0.2s" dur="2.5s" fill="freeze"/>${dust.join('')}</g>
${stars.join('\n')}
${blackHole}
</g>
<g><animateTransform attributeName="transform" type="rotate" from="360" to="0" dur="14s" repeatCount="indefinite"/>
<circle r="44" fill="none" stroke="#f472b6" stroke-width="2" stroke-dasharray="2 9 18 6" opacity="0.55"/>
<circle r="32" fill="none" stroke="#fde68a" stroke-width="1.2" stroke-dasharray="30 12 4 12" opacity="0.7"/>
</g>
<circle r="70" fill="url(#core)"><animate attributeName="r" values="62;78;62" dur="5s" repeatCount="indefinite"/></circle>
</g>
<text x="40" y="58" ${mono} font-size="13" fill="#64748b" letter-spacing="4">CONTRIBUTION GALAXY</text>
<text x="40" y="84" ${mono} font-size="20" font-weight="700" fill="#e2e8f0">@${user}</text>
<text x="960" y="34" ${mono} font-size="10" fill="#64748b" letter-spacing="2" text-anchor="end">QUIET ··· INTENSE</text>
${legend}
<line x1="40" y1="522" x2="960" y2="522" stroke="#1e293b"/>
${stat(40, 'COMMITS / YEAR', s.total.toLocaleString('en-US'), '#e2e8f0')}
${stat(240, 'ACTIVE DAYS', s.active, '#38bdf8')}
${stat(420, 'LONGEST STREAK', `${s.longest}d`, '#c4b5fd')}
${stat(620, 'CURRENT STREAK', `${s.current}d`, '#4ade80')}
${stat(800, 'EVENT HORIZON', s.best.count ? `${s.best.count} · ${fmtDate(s.best.date)}` : '—', '#fb923c')}
</g>
</svg>
`;
}

const days = args.demo ? demoDays() : await fetchDays(USER);
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, render(days, USER));
console.log(`galaxy written to ${OUT} (${days.length} days)`);
