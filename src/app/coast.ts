import { SEASON_IDS, type BreakId } from '../sim/surf/breaks.ts';
import { h } from './page.ts';
import { PLACES } from './season/cast.ts';
import type { Progress } from './season/progress.ts';

/** Where each break of the season is on the map, in its own units, 800 by 640. */
const AT: Record<(typeof SEASON_IDS)[number], [number, number]> = { nursery: [212, 508], point: [368, 398], jetty: [486, 286], shelf: [452, 150], widow: [246, 92] };

/** The land, from the south round to the north. The sea is everything left of it. */
const LAND = 'M60 940 L150 660 C170 610 196 590 236 566 C280 540 322 540 350 506 C372 478 356 452 392 432 C424 414 470 424 494 394 C516 366 500 340 530 316 C560 294 588 300 594 262 C600 226 566 214 546 190 C528 168 540 142 512 118 C484 94 440 108 408 82 C386 64 372 40 384 -20 L440 -320 L3000 -320 L3000 940 Z';

const DRAWING = `
  <defs>
    <linearGradient id="sea" x1="0" y1="1" x2="0.4" y2="0"><stop offset="0" stop-color="#1c7a86"/><stop offset="0.55" stop-color="#0f5364"/><stop offset="1" stop-color="#0a2f40"/></linearGradient>
    <linearGradient id="land" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stop-color="#7d8f56"/><stop offset="0.55" stop-color="#56704b"/><stop offset="1" stop-color="#39484a"/></linearGradient>
  </defs>
  <rect x="-1600" y="-600" width="4000" height="1900" fill="url(#sea)"/>
  <g class="swell" fill="none" stroke="#f3efe4" stroke-linecap="round">
    ${Array.from({ length: 9 }, (_, i) => `<path d="M${-60 + i * 44} ${700 - i * 14} C${20 + i * 40} ${520 - i * 22} ${60 + i * 36} ${330 - i * 26} ${-80 + i * 52} ${-20 - i * 8}" stroke-width="${1 + i * 0.16}" opacity="${0.05 + i * 0.022}"/>`).join('')}
  </g>
  <path d="${LAND}" fill="none" stroke="#9fd8d0" stroke-width="34" opacity="0.16"/>
  <path d="${LAND}" fill="none" stroke="#c9ece2" stroke-width="16" opacity="0.28"/>
  <path d="${LAND}" fill="url(#land)" stroke="#e6d2a0" stroke-width="7"/>
  <g fill="#2f4237" opacity="0.5">
    ${[[470, 520], [505, 498], [540, 540], [600, 470], [640, 510], [610, 400], [660, 380], [700, 440], [640, 250], [690, 210], [610, 150], [670, 120], [740, 180], [720, 320], [560, 460]].map(([x, y]) => `<path d="M${x - 13} ${y} L${x} ${y - 24} L${x + 13} ${y} Z"/>`).join('')}
  </g>
  <g fill="#f3efe4" opacity="0.85"><path d="M296 566 l10 -9 10 9 v9 h-20 z M322 572 l8 -7 8 7 v7 h-16 z M344 556 l8 -7 8 7 v7 h-16 z"/></g>
  <path d="M530 316 L462 322" stroke="#d8c39a" stroke-width="7" stroke-linecap="round"/><path d="M530 316 L462 322" stroke="#5a4a35" stroke-width="7" stroke-dasharray="2 9"/>
  <path d="M430 150 q14 -16 30 -8 q18 -6 24 8" fill="none" stroke="#f2b134" stroke-width="2.5" opacity="0.7"/>
  <g fill="#1b2529"><path d="M372 60 l16 -40 18 34 20 -26 14 40 z"/></g>`;

/** The far north doesn't fit on this map, so it has a corner of its own. */
const NORTH = `<svg viewBox="0 0 200 46" aria-hidden="true">
  <path d="M0 46 L14 30 22 35 40 9 50 24 58 17 72 38 82 28 100 5 112 22 121 14 136 36 148 24 160 31 178 12 200 46 Z" fill="#5d6f6c"/>
  <path d="M40 9 L33 19 38 18 42 24 47 19.5 Z M100 5 L91 16 97 15 102 22 109 17.8 Z M178 12 L170 20 176 19 181 24 184 22 Z M58 17 L54 20.5 58 21 62 24 Z M121 14 L117 18 122 18 126 21.5 Z" fill="#f4f8f8"/>
</svg>`;

/** The whole coast, with the breaks on it as buttons. */
export function coastMap(progress: Progress, chosen: BreakId, choose: (place: BreakId) => void): HTMLElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 800 640');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
  const route = SEASON_IDS.map((place, i) => `${i ? 'L' : 'M'}${AT[place].join(' ')}`).join(' ');
  svg.innerHTML = `${DRAWING}<path d="${route}" fill="none" stroke="#f3efe4" stroke-width="2.5" stroke-dasharray="1 9" stroke-linecap="round" opacity="0.7"/>`;
  const map = h('div', { class: 'map' }, h('div', { class: 'chart' }));
  const chart = map.firstElementChild!;
  chart.append(svg);
  SEASON_IDS.forEach((place, i) => {
    const open = progress.isOpen(place);
    const [x, y] = AT[place];
    chart.append(h('button', {
      type: 'button', class: `pin${open ? '' : ' shut'}`, 'aria-pressed': String(place === chosen), 'data-place': place, style: `left:${x / 8}%;top:${y / 6.4}%`,
      'aria-label': open ? `${PLACES[place].name}, ${progress.starsAt(place)} of 9 stars` : `${PLACES[place].name}, not open yet`,
      onclick: () => choose(place),
    }, h('span', { class: 'dot' }, open ? String(i + 1) : '·'), h('span', { class: 'tag' }, open ? PLACES[place].name : 'Not yet', open && h('small', {}, `${progress.starsAt(place)}/9 ★`))));
  });
  const trip = (place: BreakId, text: string) => h('button', {
    type: 'button', 'aria-pressed': String(place === chosen), 'data-place': place, 'aria-label': PLACES[place].name, onclick: () => choose(place),
  }, text);
  const north = h('div', { class: 'north' }, h('b', {}, PLACES.lofoten.name), h('div', {}, trip('lofoten', 'Day'), trip('aurora', 'Night')));
  north.insertAdjacentHTML('afterbegin', NORTH);
  chart.append(north);
  return map;
}
