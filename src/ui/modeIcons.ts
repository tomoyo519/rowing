import { GAME_MODES, type GameModeId } from '../game/modes'

/**
 * 플레이 모드 단추의 작은 그림. 장소 단추(venueIcons.ts)와 같은 크기·짜임이고, 상대가 누구이고 어디에 있는지를 그린다:
 * 클래식=나란히 가는 회색 페이스 보트, 상어 추격=뒤따르는 상어, 추월 레이스=앞서가는 라이벌,
 * 레가타=위에서 본 네 레인, 스프린트 결투=반씩 나눈 두 보트와 초시계.
 * 다섯 그림에서 주황 보트가 늘 나다. 모두 오른쪽으로 간다.
 */
const W = 120, H = 50
const ME = '#ff5a3c'

/** 옆에서 본 보트 — (x, y)가 선체 가운데의 물 높이, s는 크기 */
const boat = (x: number, y: number, s: number, hull: string, shirt = '#f4f7f9') =>
  `<g transform="translate(${x} ${y}) scale(${s})">
    <path d="M-2-5.500L-9 1.500" stroke="#e8d9b8" stroke-width="1.1" stroke-linecap="round"/><path d="M-9 1.500l-3.200 2.200" stroke="${hull}" stroke-width="2.200" stroke-linecap="round"/>
    <path d="M-19-1.200Q0 .2 20-2q-5 4.200-13 4.200H-10q-6 0-9-3.400z" fill="${hull}"/>
    <path d="M-1.500-1.200L4-3.400 7.500-1.200" stroke="#e7b38c" stroke-width="1.700" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M-1-1.500L-2.800-7.500" stroke="${shirt}" stroke-width="3.400" stroke-linecap="round"/>
    <path d="M-2.600-7L2-5" stroke="#e7b38c" stroke-width="1.300" stroke-linecap="round"/>
    <circle cx="-3.200" cy="-11.200" r="2.300" fill="#e7b38c"/><path d="M-5.600-11.300a2.400 2.400 0 0 1 4.800 0z" fill="#17263a"/></g>`

/** 위에서 본 보트 — 노 두 자루를 편 채 */
const topBoat = (x: number, y: number, hull: string) =>
  `<g transform="translate(${x} ${y})"><path d="M-1-4.600V4.600" stroke="#e8d9b8" stroke-width=".9"/>
    <path d="M-2.200-4.600h2.400M-2.200 4.600h2.400" stroke="${hull}" stroke-width="1.500" stroke-linecap="round"/>
    <path d="M-13 0Q-4-2.600 13 0-4 2.600-13 0z" fill="${hull}"/><circle r="1.500" fill="#17263a"/></g>`

const wakes = (rows: readonly (readonly [number, number, number])[], opacity = 0.35) =>
  `<g stroke="#fff" stroke-width=".9" opacity="${opacity}" stroke-linecap="round">${rows.map(([x, y, w]) => `<path d="M${x} ${y}h${w}"/>`).join('')}</g>`

/** 하늘과 물 — [하늘 위, 하늘 아래, 물 위, 물 아래], 수평선 높이 */
const sea = (id: string, c: readonly [string, string, string, string], horizon: number) =>
  `<defs><linearGradient id="ma-sky-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="${c[1]}"/></linearGradient>
    <linearGradient id="ma-sea-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[2]}"/><stop offset="1" stop-color="${c[3]}"/></linearGradient></defs>
    <rect width="${W}" height="${horizon}" fill="url(#ma-sky-${id})"/><rect y="${horizon}" width="${W}" height="${H - horizon}" fill="url(#ma-sea-${id})"/>`

const SCENES: Record<GameModeId, string> = {
  // 옆 레인의 회색 페이스 보트와 나란히
  classic: `${sea('classic', ['#8cc4e6', '#dcecf0', '#4b93b5', '#1f5a7c'], 18)}
    <path d="M0 18v-4q18-5 38-1t42-1 40 1v5z" fill="#4f8a5f"/>
    ${boat(66, 27, 0.8, '#8b98a5', '#c3ccd4')}${boat(58, 41, 1.05, ME)}${wakes([[8, 28, 30], [4, 43, 28], [90, 46, 20]])}`,
  // 선미를 쫓는 상어 — 지느러미와 물 밑의 몸통
  shark: `${sea('shark', ['#2a2140', '#c2573f', '#1c5068', '#07202e'], 18)}
    <circle cx="60" cy="18" r="8" fill="#ffb35c" opacity=".85"/><rect y="18" width="${W}" height="9" fill="#1c5068"/>
    ${boat(88, 26, 0.95, ME)}
    <path d="M4 38l-6-8q9 1 13 6 14-9 33-6 12 2 20 9-9 6-20 7-19 1-33-6-4 5-13 6z" fill="#5a6b7a"/>
    <path d="M13 40q14 7 31 6 11-1 20-7-10 2-22 2z" fill="#c5d0d8"/>
    <path d="M27 31q3-14 15-18-3 9 1 18z" fill="#6d7f8e"/>
    <circle cx="53" cy="35.500" r="1.200" fill="#0b141b"/><path d="M50 42.500l2-2.300 1.800 1.800 1.900-2.300 1.900 1.300" stroke="#fff" stroke-width="1" fill="none" stroke-linejoin="round"/>
    ${wakes([[22, 31.5, 26], [100, 31, 14]], 0.5)}`,
  // 앞서가는 라이벌을 따라잡는다
  chase: `${sea('chase', ['#f3a45f', '#ffe1ad', '#3f7f9b', '#17455f'], 16)}
    <path d="M0 16v-3q30-7 60-2t60-2v7z" fill="#7a5a55"/>
    ${boat(95, 23, 0.72, '#6a4bc4', '#ffd65a')}${boat(32, 39, 1.05, ME)}
    <g stroke="#ffd65a" stroke-width="2.600" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M60 29l5 4.500-5 4.500" opacity=".55"/><path d="M68 27l5 4.500-5 4.500" opacity=".8"/><path d="M76 25l5 4.500-5 4.500"/></g>
    ${wakes([[2, 44, 12], [86, 44, 24]])}`,
  // 위에서 본 네 레인과 결승선
  regatta: `<defs><linearGradient id="ma-sea-regatta" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#1c5b7d"/><stop offset="1" stop-color="#3f93b0"/></linearGradient></defs>
    <rect width="${W}" height="${H}" fill="url(#ma-sea-regatta)"/>
    <g stroke="#ffd65a" stroke-width="1" stroke-dasharray="1.500 4" stroke-linecap="round" opacity=".9"><path d="M2 13H100"/><path d="M2 25H100"/><path d="M2 37H100"/></g>
    <rect x="102" width="9" height="${H}" fill="#fff"/><g fill="#17263a">${Array.from({ length: 12 }, (_, i) => `<rect x="${102 + (i % 2) * 4.5}" y="${(i * 50 / 12).toFixed(2)}" width="4.5" height="4.17"/>`).join('')}</g>
    ${topBoat(62, 7, '#e2476a')}${topBoat(48, 19, '#2fae86')}${topBoat(78, 31, ME)}${topBoat(36, 43, '#8f7bea')}
    ${wakes([[14, 7, 28], [6, 19, 22], [24, 31, 34], [4, 43, 14]])}`,
  // 반씩 나눈 물 위의 두 보트와 초시계
  duel: `<rect width="${W}" height="${H}" fill="#17395c"/><path d="M0 0H${W}L0 ${H}z" fill="#6b2438"/><path d="M${W} 0L0 ${H}" stroke="#fff" stroke-width="1.400" opacity=".7"/>
    ${boat(31, 19, 0.95, '#3fa7e0', '#ffd65a')}${boat(88, 42, 0.95, ME)}
    ${wakes([[4, 24, 9], [58, 46, 10], [106, 46, 12]])}
    <g transform="translate(60 25)"><rect x="-1.800" y="-14.500" width="3.600" height="3.500" rx=".8" fill="#f3f6f8"/><circle r="10.500" fill="#0e1826" stroke="#f3f6f8" stroke-width="2"/>
      <path d="M0 0V-7.500A7.500 7.500 0 1 1-7.130-2.320z" fill="#ffb648"/><circle r="1.300" fill="#0e1826"/></g>`,
}

/** 모드 id의 그림 SVG. 모르는 id는 빈 문자열 */
export function modeIcon(id: string): string {
  const mode = GAME_MODES.find(m => m.id === id)
  if (!mode) return ''
  return `<svg class="venue-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">${SCENES[mode.id]}</svg>`
}
