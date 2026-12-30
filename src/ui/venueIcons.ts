import { VENUES } from '../game/courses'

/**
 * 장소 고르기 단추의 작은 풍경 그림. 이름만으로는 "보스반"이 어떤 곳인지 알 수 없어서,
 * 그 장소의 하늘·물 색(courses.ts의 palette) 위에 한눈에 구분되는 것 하나씩을 그린다:
 * 템스강=돌다리와 노을, 보스반=직선 레인과 출발탑, 사막=피라미드, 남극=빙산과 펭귄, 아마존=밀림,
 * 화산=용암, 벚꽃=분홍 나무와 도리이, 한강 야경=불 켜진 빌딩, 열대 섬=야자수.
 * 화면 안 3D 풍경과 똑같지는 않다 — 단추에서 느낌을 알아보는 용도다.
 */
const W = 120, H = 50, HORIZON = 32

/** 야자수 — (x, y)가 밑동 */
const palm = (x: number, y: number, h: number, leaf: string) => {
  const tx = x + h * 0.22, ty = y - h
  const frond = (dx: number, dy: number) => `<path d="M${tx} ${ty}q${dx * 0.5} ${dy - 3} ${dx} ${dy}" />`
  return `<path d="M${x} ${y}Q${x + h * 0.02} ${y - h * 0.6} ${tx} ${ty}" stroke="#6b4a2c" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
    + `<g stroke="${leaf}" stroke-width="1.7" fill="none" stroke-linecap="round">${frond(-8, 3)}${frond(-5, -2.5)}${frond(5, -2.5)}${frond(8, 3)}${frond(-3, 5)}${frond(3.5, 5)}</g>`
}

/** 둥근 나무 줄 */
const blobs = (xs: number[], y: number, r: number, fill: string) =>
  xs.map((x, i) => `<circle cx="${x}" cy="${y - (i % 2) * 1.2}" r="${r + (i % 3) * 0.6}" fill="${fill}"/>`).join('')

const SCENES: Record<string, string> = {
  // 노을 진 강과 아치 돌다리
  henley: `<circle cx="98" cy="23" r="6" fill="#ffe0ac" opacity=".9"/>
    <path d="M0 32V25q14-7 30-2t30 0 32-3 28 2v10z" fill="#1e3d2f"/>
    ${blobs([8, 15, 104, 112], 25, 4, '#17301f')}
    <path d="M30 32V24.500H90V32h-4.500a7 7 0 0 0-14 0h-4.500a7 7 0 0 0-14 0h-4.500a7 7 0 0 0-14 0z" fill="#d9c9a3"/>
    <path d="M28 24.500H92" stroke="#f1e6c8" stroke-width="1.4"/>`,
  // 숲 사이 곧은 인공 수로 — 레인 부표와 출발탑
  bosbaan: `<path d="M0 32V24h120v8z" fill="#22402c"/>
    ${blobs([5, 13, 21, 29, 37, 83, 91, 99, 107, 115], 24, 4.2, '#2c5538')}
    <rect x="55" y="14" width="10" height="18" fill="#e8eef2"/><rect x="53" y="11.5" width="14" height="3.5" fill="#c2d3dd"/>
    <rect x="57" y="18" width="6" height="3" fill="#27506b"/>
    <g stroke="#ffd65a" stroke-width="1.1" stroke-dasharray="1.6 2.6" stroke-linecap="round">
      <path d="M60 33L14 50"/><path d="M60 33L44 50"/><path d="M60 33L76 50"/><path d="M60 33L106 50"/></g>`,
  // 모래 언덕과 피라미드, 뜨거운 해
  sahara: `<circle cx="96" cy="11" r="6.5" fill="#fff3c4"/>
    <path d="M0 32V26q20-7 42-1t40-2 38 1v8z" fill="#e6c98f"/>
    <path d="M44 32L63 9l19 23z" fill="#d2a55e"/><path d="M63 9l19 23H66z" fill="#a97f41"/>
    <path d="M80 32l10-12 10 12z" fill="#c99a55"/><path d="M90 20l10 12h-7z" fill="#a17a3f"/>
    <path d="M0 32V28q18-4 34 0t30 4z" fill="#d9b578"/>
    ${palm(18, 30, 13, '#3f7d3a')}`,
  // 빙산과 얼음 위 펭귄
  antarctica: `<path d="M6 32L16 15l7 7 6-11 9 21z" fill="#f4f9fc"/><path d="M29 11l9 21H27z" fill="#bcd6e8"/>
    <path d="M70 32l8-13 6 5 7-9 13 17z" fill="#f4f9fc"/><path d="M91 15l13 17H90z" fill="#bcd6e8"/>
    <path d="M40 36h26l-3 3H43z" fill="#e9f3f9"/>
    <ellipse cx="52" cy="31" rx="3" ry="4.6" fill="#1b2430"/><ellipse cx="52.5" cy="32" rx="1.7" ry="3.2" fill="#f4f9fc"/>
    <path d="M54.3 28.400l2.6.7-2.6.600z" fill="#f2a33a"/><circle cx="52" cy="26.8" r="2.2" fill="#1b2430"/>`,
  // 강을 덮는 밀림과 흙빛 물
  amazon: `<path d="M0 32V10q8-6 16-2t14-3 16 2 14-3 16 3 14-2 16 2 14 1v24z" fill="#1f4a2a"/>
    ${blobs([6, 18, 30, 44, 58, 72, 86, 100, 114], 15, 7, '#2f6b38')}
    ${blobs([12, 26, 40, 54, 68, 82, 96, 110], 23, 6, '#3f8744')}
    <g stroke="#17351f" stroke-width="1.3"><path d="M22 20v12"/><path d="M50 22v10"/><path d="M78 20v12"/><path d="M104 22v10"/></g>
    <g stroke="#6fae4e" stroke-width=".9" fill="none"><path d="M36 14q2 8-1 14"/><path d="M64 12q-2 9 1 16"/><path d="M92 14q2 7-1 13"/></g>
    <circle cx="64" cy="19" r="1.8" fill="#ff7a2a"/><circle cx="65.8" cy="18.6" r=".9" fill="#ffd23a"/>`,
  // 용암이 흐르는 분화구
  volcano: `<circle cx="60" cy="9" r="12" fill="#ff8a3a" opacity=".35"/>
    <path d="M52 8q-6-6 2-8 10 1 6 6 8 0 4 6z" fill="#6a5560" opacity=".8"/>
    <path d="M22 32L52 9h16l30 23z" fill="#2b2627"/>
    <path d="M52 9h16l-3 3h-10z" fill="#ffb03a"/>
    <path d="M59 11q-3 8 1 12t-3 9h5q5-6 1-10t0-11z" fill="#ff5a24"/>
    <path d="M0 32V28q10-3 22 0t10 4z" fill="#1c191a"/><path d="M88 32q8-6 32-4v4z" fill="#1c191a"/>
    <g fill="#ffb03a"><circle cx="46" cy="6" r=".9"/><circle cx="73" cy="5" r=".8"/><circle cx="68" cy="2.5" r=".7"/></g>`,
  // 벚꽃 터널과 붉은 도리이
  sakura: `<path d="M0 32V26h120v6z" fill="#4f8a45"/>
    <g stroke="#6b4a3a" stroke-width="1.5"><path d="M14 31V20"/><path d="M34 31V21"/><path d="M90 31V21"/><path d="M108 31V20"/></g>
    ${blobs([9, 15, 20, 30, 36, 40, 85, 91, 96, 104, 110, 114], 17, 5.4, '#f6b6cf')}
    ${blobs([12, 18, 33, 38, 88, 94, 107, 112], 13, 4.4, '#fbd3e1')}
    <g fill="#d8452e"><rect x="52" y="16" width="2.4" height="16"/><rect x="65.6" y="16" width="2.4" height="16"/>
      <path d="M47 13.500q13 2.5 26 0l-.6 3q-12.4 2-24.8 0z"/><rect x="50" y="19.5" width="20" height="1.8"/></g>
    <g fill="#fbd3e1"><circle cx="24" cy="38" r=".9"/><circle cx="47" cy="43" r=".9"/><circle cx="76" cy="37" r=".9"/><circle cx="98" cy="44" r=".9"/><circle cx="62" cy="40" r=".7"/></g>`,
  // 밤의 빌딩 숲과 다리 불빛
  seoul: `<circle cx="100" cy="9" r="4" fill="#f4ecc8"/>
    <path d="M0 32V27q12-9 26-3v8z" fill="#141d2a"/><path d="M12 22V9" stroke="#8b96a8" stroke-width="1.1"/><rect x="10.6" y="12" width="2.8" height="2.4" fill="#c9d3e0"/><circle cx="12" cy="8.6" r=".8" fill="#ff5a5a"/>
    <g fill="#131b38"><rect x="30" y="18" width="9" height="14"/><rect x="41" y="12" width="8" height="20"/><rect x="51" y="20" width="10" height="12"/>
      <rect x="63" y="8" width="7" height="24"/><rect x="72" y="16" width="10" height="16"/><rect x="84" y="21" width="8" height="11"/><rect x="94" y="14" width="9" height="18"/><rect x="105" y="22" width="11" height="10"/></g>
    <g fill="#ffd97a">${[[32, 21], [35, 25], [43, 15], [46, 19], [43, 24], [54, 23], [57, 27], [65, 11], [65, 17], [67, 23], [75, 19], [78, 24], [86, 24], [96, 17], [99, 22], [96, 27], [108, 25], [112, 28]]
      .map(([x, y]) => `<rect x="${x}" y="${y}" width="1.4" height="1.4"/>`).join('')}</g>
    <path d="M0 33.500H120" stroke="#3b3158" stroke-width="1.6"/>
    <g fill="#ffd97a" opacity=".75">${[8, 24, 40, 56, 72, 88, 104].map(x => `<rect x="${x}" y="35" width="1.2" height="${5 + (x % 3)}"/>`).join('')}</g>`,
  // 옥빛 석호와 야자수 섬
  lagoon: `<circle cx="22" cy="10" r="6" fill="#fff6cf"/>
    <path d="M0 32V30q14-2 26 2z" fill="#3f9a5a" opacity=".8"/>
    <path d="M50 33q20-9 46 0z" fill="#f0e4c2"/>
    ${palm(66, 30, 16, '#2f9a4a')}${palm(78, 30.5, 11, '#3fae5a')}
    <path d="M40 40q20-5 66 0" stroke="#8ff0e4" stroke-width="1.2" fill="none" opacity=".8"/>`,
}

/** 자동 — 여러 장소가 번갈아 나온다는 뜻으로 네 장소의 색 조각과 섞기 화살표 */
const AUTO = `<rect width="30" height="50" fill="#e8a765"/><rect x="30" width="30" height="50" fill="#dcecf5"/>
  <rect x="60" width="30" height="50" fill="#2f6b38"/><rect x="90" width="30" height="50" fill="#0a1230"/>
  <rect y="32" width="30" height="18" fill="#2d5a7a"/><rect x="30" y="32" width="30" height="18" fill="#1f4f6e"/>
  <rect x="60" y="32" width="30" height="18" fill="#5a5230"/><rect x="90" y="32" width="30" height="18" fill="#0f1f3a"/>
  <circle cx="60" cy="25" r="13" fill="#0e1826" opacity=".82"/>
  <g stroke="#f3f6f8" stroke-width="1.8" fill="none" stroke-linecap="round" stroke-linejoin="round">
    <path d="M52 21h3.500q3 0 4.5 4t4.5 4H68"/><path d="M52 29h3.500q1.6 0 2.6-1.200M62 22.200q1-1.2 2.5-1.200H68"/>
    <path d="M65.5 18.500L68 21l-2.5 2.500M65.5 26.500L68 29l-2.5 2.5"/></g>`

/** 장소 id(또는 'auto')의 풍경 그림 SVG. 모르는 id는 빈 문자열 */
export function venueIcon(id: string): string {
  const open = `<svg class="venue-art" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">`
  if (id === 'auto') return `${open}${AUTO}</svg>`
  const venue = VENUES.find(v => v.id === id)
  const scene = SCENES[id]
  if (!venue || scene === undefined) return ''
  const p = venue.palette
  return `${open}<defs>
    <linearGradient id="va-sky-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.skyTop}"/><stop offset="1" stop-color="${p.skyBottom}"/></linearGradient>
    <linearGradient id="va-water-${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${p.water}"/><stop offset="1" stop-color="${p.waterDeep}"/></linearGradient></defs>
    <rect width="${W}" height="${HORIZON}" fill="url(#va-sky-${id})"/>
    <rect y="${HORIZON}" width="${W}" height="${H - HORIZON}" fill="url(#va-water-${id})"/>
    ${scene}
    <g stroke="#fff" stroke-width=".7" opacity=".22" stroke-linecap="round"><path d="M10 44h16"/><path d="M84 46h20"/><path d="M34 37h10"/></g>
  </svg>`
}
