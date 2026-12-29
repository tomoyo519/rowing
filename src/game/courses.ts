import { splitToSpeed } from './physics'
import type { Biome } from './biome'
import { meanIntensity, profileOscillation, profileRange, type PaceProfile } from './profile'

export interface Landmark {
  /** 코스 시작점으로부터의 거리 비율 0~1 */
  at: number
  name: string
  kind: 'bridge' | 'tower' | 'boathouse' | 'trees' | 'buoy' | 'castle' | 'windmill'
    | 'church' | 'townhouses' | 'footbridge' | 'suspension' | 'grandstand' | 'lighthouse'
    // 사막
    | 'pyramid' | 'obelisk' | 'temple' | 'camp'
    // 남극
    | 'iceberg' | 'icearch' | 'station' | 'colony'
    // 아마존
    | 'village' | 'waterfall' | 'ziggurat' | 'bigtree'
    // 화산
    | 'volcano' | 'lavafall' | 'rockarch'
    // 벚꽃
    | 'toriigate' | 'pagoda' | 'redbridge' | 'shrine'
    // 한강 야경
    | 'fountainbridge' | 'skyscraper' | 'supertall' | 'floatingisle' | 'ferris'
    // 열대 섬
    | 'shipwreck'
}

export interface Venue {
  id: string
  /** 장소 고르기 단추에 쓰는 짧은 이름 */
  label: string
  /** 기후대 — 강변 풍경과 날씨를 정한다 (src/game/biome.ts). 없으면 온대 강 */
  biome?: Biome
  location: string
  palette: {
    skyTop: string
    skyBottom: string
    water: string
    waterDeep: string
    land: string
    landmark: string
  }
  landmarks: Landmark[]
}

export interface Course {
  id: string
  name: string
  /** 코스 유형 라벨 */
  type: '스테디' | '웨이브' | '인터벌' | '피라미드' | '스프린트' | '쓰레숄드' | '레이스'
      | '빌드' | '블록' | '테스트'
  /** 난이도. 고강도는 별도 그룹으로 묶는다 */
  level: '기본' | '고강도'
  durationSec: number
  venue: Venue
  profile: PaceProfile
  description: string
}

// ── 장소 ────────────────────────────────────────────────────
const HENLEY: Venue = {
  id: 'henley', label: '템스강',
  location: 'River Thames, Henley',
  palette: {
    skyTop: '#1b3a5c', skyBottom: '#e8a765', water: '#2d5a7a',
    waterDeep: '#16344a', land: '#1e3d2f', landmark: '#d9c9a3',
  },
  landmarks: [
    { at: 0.06, name: 'Temple Island', kind: 'trees' },
    { at: 0.13, name: 'Medmenham Castle', kind: 'castle' },
    { at: 0.21, name: 'Hambleden Footbridge', kind: 'footbridge' },
    { at: 0.30, name: 'Henley Bridge', kind: 'bridge' },
    { at: 0.37, name: 'Henley Town', kind: 'townhouses' },
    { at: 0.44, name: 'Remenham Club', kind: 'boathouse' },
    { at: 0.52, name: "St Mary's Church", kind: 'church' },
    { at: 0.58, name: 'Barrier Buoys', kind: 'buoy' },
    { at: 0.66, name: 'Upper Thames RC', kind: 'boathouse' },
    { at: 0.76, name: 'Marlow Suspension Bridge', kind: 'suspension' },
    { at: 0.84, name: 'Riverside Manor', kind: 'townhouses' },
    { at: 0.92, name: 'Fawley Court Tower', kind: 'tower' },
  ],
}

const BOSBAAN: Venue = {
  id: 'bosbaan', label: '보스반',
  location: 'Bosbaan, Amsterdam',
  palette: {
    skyTop: '#132b45', skyBottom: '#7fa8c4', water: '#27506b',
    waterDeep: '#132f42', land: '#22402c', landmark: '#c2d3dd',
  },
  landmarks: [
    { at: 0.06, name: 'Start Tower', kind: 'tower' },
    { at: 0.14, name: 'De Molen', kind: 'windmill' },
    { at: 0.22, name: 'Muiderslot', kind: 'castle' },
    { at: 0.30, name: 'Amstel Footbridge', kind: 'footbridge' },
    { at: 0.38, name: 'Forest Bridge', kind: 'bridge' },
    { at: 0.46, name: 'Bosbaan Forest', kind: 'trees' },
    { at: 0.54, name: 'Canal Houses', kind: 'townhouses' },
    { at: 0.62, name: 'Grandstand', kind: 'grandstand' },
    { at: 0.70, name: '1000m Marker', kind: 'buoy' },
    { at: 0.78, name: 'IJ Suspension Bridge', kind: 'suspension' },
    { at: 0.86, name: 'Harbour Lighthouse', kind: 'lighthouse' },
    { at: 0.92, name: 'Boathouse Row', kind: 'boathouse' },
    { at: 0.97, name: 'Finish Tower', kind: 'tower' },
  ],
}

const SAHARA: Venue = {
  id: 'sahara', label: '사막', biome: 'desert',
  location: 'Nile, Sahara',
  palette: {
    skyTop: '#2f7fd0', skyBottom: '#f3d9a6', water: '#2f7f86',
    waterDeep: '#17494f', land: '#d9b578', landmark: '#d8bd8a',
  },
  landmarks: [
    { at: 0.06, name: 'Palm Oasis', kind: 'trees' },
    { at: 0.14, name: 'Twin Obelisks', kind: 'obelisk' },
    { at: 0.23, name: 'Great Pyramid', kind: 'pyramid' },
    { at: 0.32, name: 'Caravan Camp', kind: 'camp' },
    { at: 0.41, name: 'Sandstone Bridge', kind: 'bridge' },
    { at: 0.50, name: 'Sun Temple', kind: 'temple' },
    { at: 0.59, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.67, name: 'Date Palm Grove', kind: 'trees' },
    { at: 0.76, name: 'Pyramid of the Dunes', kind: 'pyramid' },
    { at: 0.85, name: 'Nomad Camp', kind: 'camp' },
    { at: 0.93, name: 'Gate Obelisks', kind: 'obelisk' },
  ],
}

const ANTARCTICA: Venue = {
  id: 'antarctica', label: '남극', biome: 'antarctic',
  location: 'Ice Channel, Antarctica',
  palette: {
    skyTop: '#4f8fc9', skyBottom: '#dcecf5', water: '#1f4f6e',
    waterDeep: '#0d2c42', land: '#dfe9f1', landmark: '#e6eff5',
  },
  landmarks: [
    { at: 0.06, name: 'Penguin Colony', kind: 'colony' },
    { at: 0.15, name: 'Blue Iceberg', kind: 'iceberg' },
    { at: 0.24, name: 'Research Station', kind: 'station' },
    { at: 0.33, name: 'Ice Arch', kind: 'icearch' },
    { at: 0.42, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.51, name: 'Emperor Rookery', kind: 'colony' },
    { at: 0.60, name: 'Twin Icebergs', kind: 'iceberg' },
    { at: 0.69, name: 'Glacier Gate', kind: 'icearch' },
    { at: 0.78, name: 'Field Camp', kind: 'station' },
    { at: 0.87, name: 'Cathedral Iceberg', kind: 'iceberg' },
    { at: 0.95, name: 'Last Colony', kind: 'colony' },
  ],
}

const AMAZON: Venue = {
  id: 'amazon', label: '아마존', biome: 'amazon',
  location: 'Rio Negro, Amazon',
  palette: {
    skyTop: '#2c6fb0', skyBottom: '#cfe6c8', water: '#5a5230',
    waterDeep: '#2c2a18', land: '#1f4a2a', landmark: '#9aa08a',
  },
  landmarks: [
    { at: 0.06, name: 'Jungle Wall', kind: 'trees' },
    { at: 0.14, name: 'Stilt Village', kind: 'village' },
    { at: 0.23, name: 'Giant Kapok', kind: 'bigtree' },
    { at: 0.32, name: 'Hidden Falls', kind: 'waterfall' },
    { at: 0.41, name: 'Vine Footbridge', kind: 'footbridge' },
    { at: 0.50, name: 'Lost Temple', kind: 'ziggurat' },
    { at: 0.59, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.67, name: 'Fishing Village', kind: 'village' },
    { at: 0.76, name: 'Mist Falls', kind: 'waterfall' },
    { at: 0.85, name: 'Elder Kapok', kind: 'bigtree' },
    { at: 0.93, name: 'Canopy Grove', kind: 'trees' },
  ],
}

const VOLCANO: Venue = {
  id: 'volcano', label: '화산', biome: 'volcanic',
  location: 'Kilauea, Hawaii',
  palette: {
    skyTop: '#3b2f3c', skyBottom: '#e2763a', water: '#3c4350',
    waterDeep: '#14151b', land: '#2b2627', landmark: '#4a4040',
  },
  landmarks: [
    { at: 0.06, name: 'Burnt Forest', kind: 'trees' },
    { at: 0.15, name: 'Lava Falls', kind: 'lavafall' },
    { at: 0.24, name: 'Basalt Arch', kind: 'rockarch' },
    { at: 0.33, name: 'Fire Mountain', kind: 'volcano' },
    { at: 0.42, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.51, name: 'Volcano Observatory', kind: 'station' },
    { at: 0.60, name: 'Molten Cascade', kind: 'lavafall' },
    { at: 0.69, name: 'Ember Cone', kind: 'volcano' },
    { at: 0.78, name: 'Obsidian Gate', kind: 'rockarch' },
    { at: 0.87, name: 'Ash Grove', kind: 'trees' },
    { at: 0.95, name: 'Last Crater', kind: 'volcano' },
  ],
}

const KYOTO: Venue = {
  id: 'sakura', label: '벚꽃', biome: 'sakura',
  location: 'Sakura River, Kyoto',
  palette: {
    skyTop: '#5fa3e0', skyBottom: '#fbe3ea', water: '#4f8f9f',
    waterDeep: '#244c5c', land: '#4f8a45', landmark: '#d9d2c4',
  },
  landmarks: [
    { at: 0.06, name: 'Cherry Tunnel', kind: 'trees' },
    { at: 0.14, name: 'Vermilion Torii', kind: 'toriigate' },
    { at: 0.23, name: 'Riverside Shrine', kind: 'shrine' },
    { at: 0.32, name: 'Moon Bridge', kind: 'redbridge' },
    { at: 0.41, name: 'Five-Storied Pagoda', kind: 'pagoda' },
    { at: 0.50, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.59, name: 'Blossom Grove', kind: 'trees' },
    { at: 0.67, name: 'Hillside Shrine', kind: 'shrine' },
    { at: 0.76, name: 'Drum Bridge', kind: 'redbridge' },
    { at: 0.85, name: 'Golden Pagoda', kind: 'pagoda' },
    { at: 0.93, name: 'Sunset Torii', kind: 'toriigate' },
  ],
}

const SEOUL: Venue = {
  id: 'seoul', label: '한강 야경', biome: 'city',
  location: 'Han River, Seoul',
  palette: {
    skyTop: '#0a1230', skyBottom: '#3b3158', water: '#0f1f3a',
    waterDeep: '#060b18', land: '#1f2b24', landmark: '#7f8a99',
  },
  landmarks: [
    { at: 0.06, name: 'Yeouido Park', kind: 'trees' },
    { at: 0.14, name: '63 Building', kind: 'skyscraper' },
    { at: 0.23, name: 'Banpo Bridge', kind: 'fountainbridge' },
    { at: 0.32, name: 'Sebitseom', kind: 'floatingisle' },
    { at: 0.41, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.50, name: 'Riverside Ferris Wheel', kind: 'ferris' },
    { at: 0.59, name: 'Olympic Bridge', kind: 'suspension' },
    { at: 0.68, name: 'Jamsil Stadium', kind: 'grandstand' },
    { at: 0.77, name: 'Lotte World Tower', kind: 'supertall' },
    { at: 0.86, name: 'Jamsil Bridge', kind: 'fountainbridge' },
    { at: 0.94, name: 'Ttukseom Park', kind: 'trees' },
  ],
}

const LAGOON: Venue = {
  id: 'lagoon', label: '열대 섬', biome: 'tropical',
  location: 'Blue Lagoon, Maldives',
  palette: {
    skyTop: '#2f8fe0', skyBottom: '#cfefff', water: '#19b5b0',
    waterDeep: '#0b6f86', land: '#f0e4c2', landmark: '#e8dcc0',
  },
  landmarks: [
    { at: 0.06, name: 'Palm Beach', kind: 'trees' },
    { at: 0.15, name: 'Water Villas', kind: 'village' },
    { at: 0.24, name: 'Coral Arch', kind: 'rockarch' },
    { at: 0.33, name: 'Old Shipwreck', kind: 'shipwreck' },
    { at: 0.42, name: 'Marker Buoys', kind: 'buoy' },
    { at: 0.51, name: 'Island Lighthouse', kind: 'lighthouse' },
    { at: 0.60, name: 'Coconut Grove', kind: 'trees' },
    { at: 0.69, name: 'Lagoon Bridge', kind: 'footbridge' },
    { at: 0.78, name: 'Fishing Village', kind: 'village' },
    { at: 0.87, name: 'Pirate Wreck', kind: 'shipwreck' },
    { at: 0.95, name: 'Sunset Arch', kind: 'rockarch' },
  ],
}

/** 고를 수 있는 장소. 코스(운동 구성)와 따로 고른다 — 같은 코스를 사막에서도 남극에서도 탄다 */
export const VENUES: readonly Venue[] = [HENLEY, BOSBAAN, SAHARA, ANTARCTICA, AMAZON, VOLCANO, KYOTO, SEOUL, LAGOON]

export function venueById(id: string | null | undefined): Venue | null {
  return VENUES.find(v => v.id === id) ?? null
}

/**
 * '자동'일 때 이번에 탈 장소: 직전에 탄 곳을 빼고 고른다 (roll은 0 이상 1 미만).
 */
export function pickVenue(roll: number, lastId: string | null): Venue {
  const pool = VENUES.filter(v => v.id !== lastId)
  return pool[Math.min(pool.length - 1, Math.floor(roll * pool.length))]!
}

// ── 코스 ────────────────────────────────────────────────────
export const COURSES: Course[] = [
  // 30분
  {
    id: 'henley-steady-30',
    name: '헨리 스테디',
    type: '스테디',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: { kind: 'steady' },
    description: '처음부터 끝까지 같은 페이스. 기준 기록을 잡을 때 쓰세요.',
  },
  {
    id: 'henley-wave-30',
    name: '템스 웨이브',
    type: '웨이브',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: { kind: 'wave', periodSec: 330, amplitude: 0.06 },
    description: '5분 30초 주기로 완만하게 빨라졌다 느려집니다. 페이스 감각을 익히기 좋습니다.',
  },
  {
    id: 'henley-interval-30',
    name: '헨리 인터벌',
    type: '인터벌',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: {
      kind: 'intervals',
      pattern: [
        { sec: 180, intensity: 1.10, label: '푸시' },
        { sec: 120, intensity: 0.90, label: '회복' },
      ],
    },
    description: '3분 강하게 / 2분 회복을 6세트. 강약 대비가 뚜렷합니다.',
  },

  // 40분
  {
    id: 'bosbaan-steady-40',
    name: '보스반 스테디',
    type: '스테디',
    level: '기본',
    durationSec: 40 * 60,
    venue: BOSBAAN,
    profile: { kind: 'steady' },
    description: '흔들림 없는 40분. 지구력의 기준선입니다.',
  },
  {
    id: 'bosbaan-wave-40',
    name: '보스반 웨이브',
    type: '웨이브',
    level: '기본',
    durationSec: 40 * 60,
    venue: BOSBAAN,
    profile: { kind: 'wave', periodSec: 480, amplitude: 0.08 },
    description: '8분 주기로 길게 밀고 길게 쉽니다. 파도 타듯 이어집니다.',
  },
  {
    id: 'bosbaan-pyramid-40',
    name: '보스반 피라미드',
    type: '피라미드',
    level: '기본',
    durationSec: 40 * 60,
    venue: BOSBAAN,
    profile: {
      kind: 'intervals',
      pattern: [
        { sec: 300, intensity: 0.94, label: '워밍업' },
        { sec: 300, intensity: 0.98, label: '빌드 1' },
        { sec: 300, intensity: 1.02, label: '빌드 2' },
        { sec: 300, intensity: 1.06, label: '빌드 3' },
        { sec: 300, intensity: 1.10, label: '정상' },
        { sec: 300, intensity: 1.06, label: '하강 1' },
        { sec: 300, intensity: 1.00, label: '하강 2' },
        { sec: 300, intensity: 0.94, label: '쿨다운' },
      ],
    },
    description: '5분마다 한 계단씩 올라갔다 내려옵니다. 정확히 40분에 떨어집니다.',
  },

  // ── 변화가 거의 없는 코스 ────────────────────────────────
  {
    id: 'thames-easy-20',
    name: '템스 이지',
    type: '스테디',
    level: '기본',
    durationSec: 20 * 60,
    venue: HENLEY,
    profile: { kind: 'steady' },
    description: '가볍게 20분. 회복일이나 몸 푸는 날에 맞습니다.',
  },
  {
    id: 'thames-ripple-30',
    name: '템스 잔물결',
    type: '웨이브',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: { kind: 'wave', periodSec: 600, amplitude: 0.035 },
    description: '10분 주기로 아주 살짝만 흔들립니다. 거의 스테디에 가깝습니다.',
  },
  {
    id: 'henley-build-30',
    name: '헨리 롱 빌드',
    type: '빌드',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: { kind: 'ramp', from: 0.94, to: 1.06, overSec: 30 * 60 },
    description: '30분에 걸쳐 아주 천천히 빨라지기만 합니다. 오르내림이 없습니다.',
  },
  {
    id: 'bosbaan-negative-40',
    name: '보스반 네거티브',
    type: '빌드',
    level: '기본',
    durationSec: 40 * 60,
    venue: BOSBAAN,
    profile: { kind: 'ramp', from: 0.95, to: 1.08, overSec: 40 * 60 },
    description: '후반이 더 빠른 네거티브 스플릿. 한 방향으로만 올라갑니다.',
  },
  {
    id: 'bosbaan-blocks-40',
    name: '보스반 롱 블록',
    type: '블록',
    level: '기본',
    durationSec: 40 * 60,
    venue: BOSBAAN,
    profile: {
      kind: 'intervals',
      rampSec: 40,
      pattern: [
        { sec: 600, intensity: 0.96, label: '1블록' },
        { sec: 600, intensity: 1.02, label: '2블록' },
        { sec: 600, intensity: 1.06, label: '3블록' },
        { sec: 600, intensity: 0.98, label: '마무리' },
      ],
    },
    description: '10분짜리 블록 4개. 계단이 낮고 전환이 40초에 걸쳐 천천히 넘어갑니다.',
  },
  {
    id: 'henley-cruise-30',
    name: '헨리 크루즈',
    type: '인터벌',
    level: '기본',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: {
      kind: 'intervals',
      rampSec: 25,
      pattern: [
        { sec: 300, intensity: 1.06, label: '크루즈' },
        { sec: 60, intensity: 0.95, label: '이지' },
      ],
    },
    description: '5분 크루즈 / 1분 이지를 5세트. 인터벌이지만 대비를 낮춰 부드럽게 갑니다.',
  },

  // ── 고강도 ──────────────────────────────────────────────
  // 기본 코스가 편해졌을 때. 짧고 강하게 — 20분 이상 고강도는 회복이 안 된다.
  {
    id: 'thames-sprint-20',
    name: '템스 스프린트',
    type: '스프린트',
    level: '고강도',
    durationSec: 20 * 60,
    venue: HENLEY,
    profile: {
      kind: 'intervals',
      pattern: [
        { sec: 40, intensity: 1.28, label: '전력' },
        { sec: 80, intensity: 0.84, label: '회복' },
      ],
    },
    description: '40초 전력 / 80초 회복을 10세트. 무산소 구간까지 올라갑니다.',
  },
  {
    id: 'bosbaan-threshold-20',
    name: '보스반 쓰레숄드',
    type: '쓰레숄드',
    level: '고강도',
    durationSec: 20 * 60,
    venue: BOSBAAN,
    profile: {
      kind: 'intervals',
      pattern: [
        { sec: 240, intensity: 1.15, label: '쓰레숄드' },
        { sec: 60, intensity: 0.86, label: '회복' },
      ],
    },
    description: '4분 쓰레숄드 / 1분 회복을 4세트. 젖산 역치를 밀어올립니다.',
  },
  {
    id: 'henley-race-30',
    name: '헨리 레이스 시뮬',
    type: '레이스',
    level: '고강도',
    durationSec: 30 * 60,
    venue: HENLEY,
    profile: {
      kind: 'intervals',
      pattern: [
        { sec: 180, intensity: 0.90, label: '워밍업' },
        { sec: 30,  intensity: 1.32, label: '스타트' },
        { sec: 150, intensity: 1.12, label: '본 페이스' },
        { sec: 60,  intensity: 1.24, label: '스퍼트' },
        { sec: 180, intensity: 0.88, label: '회복' },
      ],
    },
    description: '스타트 폭발 → 본 페이스 → 마지막 스퍼트. 2000m 레이스 리듬을 5세트.',
  },
  {
    id: 'henley-test-20',
    name: '헨리 20분 테스트',
    type: '테스트',
    level: '고강도',
    durationSec: 20 * 60,
    venue: HENLEY,
    profile: { kind: 'ramp', from: 1.12, to: 1.12, overSec: 1 },
    description: '20분 내내 한 페이스로 밀어붙이는 벤치마크. 강도는 높지만 오르내림은 없습니다.',
  },
]

export function courseById(id: string): Course {
  return COURSES.find(c => c.id === id) ?? COURSES[0]!
}

/**
 * 오르내림이 이 이하면 '완만'으로 친다.
 * 범위(max-min)가 아니라 방향이 뒤집힐 때의 낙차 기준이라,
 * 한 방향으로만 변하는 빌드 코스는 범위가 넓어도 여기 들어온다.
 *
 * 0.115인 이유: 10포인트짜리 블록 전환(롱 블록)과 11포인트짜리 크루즈 인터벌은
 * 전환이 느긋해서 체감상 완만한데, 0.10으로 자르면 부동소수점 오차까지 겹쳐
 * 둘 다 '변화 있음'으로 밀려난다. 12포인트인 웨이브와는 사이가 벌어진다.
 */
const GENTLE_OSCILLATION = 0.115

export interface CourseGroup {
  label: string
  note: string
  tone: 'gentle' | 'varied' | 'hard'
  courses: Course[]
}

/**
 * 선택 화면 그룹핑.
 *
 * 길이가 아니라 **페이스가 얼마나 오르내리는지**로 묶는다.
 * 코스가 많아지면 "30분짜리가 뭐가 있나"보다 "얼마나 흔들리나"가 고르는 기준이 되기 때문.
 * 길이는 카드에 붙어 있다.
 */
export function courseGroups(): CourseGroup[] {
  const byDuration = (a: Course, b: Course) => a.durationSec - b.durationSec
  const base = COURSES.filter(c => c.level === '기본')

  const gentle = base
    .filter(c => profileOscillation(c.profile, c.durationSec) <= GENTLE_OSCILLATION)
    .sort(byDuration)
  const varied = base
    .filter(c => profileOscillation(c.profile, c.durationSec) > GENTLE_OSCILLATION)
    .sort(byDuration)
  const hard = COURSES.filter(c => c.level === '고강도').sort(byDuration)

  const groups: CourseGroup[] = []
  if (gentle.length) groups.push({
    label: '완만', tone: 'gentle',
    note: '페이스가 거의 일정하거나 한 방향으로만 천천히 변합니다.',
    courses: gentle,
  })
  if (varied.length) groups.push({
    label: '변화 있음', tone: 'varied',
    note: '구간마다 강약이 오갑니다. 전환은 천천히 넘어갑니다.',
    courses: varied,
  })
  if (hard.length) groups.push({
    label: '고강도', tone: 'hard',
    note: '기본 코스가 편해졌을 때. 짧고 강하게 갑니다.',
    courses: hard,
  })
  return groups
}

/** 카드에 표시할 강도 범위 — "94~106%" */
export function courseRangeLabel(c: Course): string {
  const { min, max } = profileRange(c.profile, c.durationSec)
  const lo = Math.round(min * 100), hi = Math.round(max * 100)
  return lo === hi ? `${lo}% 고정` : `${lo}~${hi}%`
}

export function projectedDistance(course: Course, targetSplit: number): number {
  const mean = meanIntensity(course.profile, course.durationSec)
  return splitToSpeed(targetSplit) * mean * course.durationSec
}

export interface PaceTier {
  id: string
  label: string
  split: number
  hint: string
}

/**
 * 페이스 보트가 달리는 기준 스플릿.
 * 페이스 보트는 "최소한 이 속도는 타야 한다"는 기준선이라, 실제 로어가 따라붙어야 할 만큼
 * 빠르게 잡았다. 예전 값(2:45~1:58)은 조금만 저어도 페이스 보트가 뒤로 사라져 기준이 되지 못했다.
 */
export const PACE_TIERS: PaceTier[] = [
  { id: 'easy',   label: '가볍게', split: 150, hint: '2:30 · 대화가 가능한 강도' },
  { id: 'steady', label: '스테디', split: 135, hint: '2:15 · 유산소 지구력 구간' },
  { id: 'strong', label: '강하게', split: 125, hint: '2:05 · 호흡이 가빠지는 구간' },
  { id: 'race',   label: '레이스', split: 115, hint: '1:55 · 대회 페이스' },
  { id: 'max',    label: '전력',   split: 105, hint: '1:45 · 한계까지 밀어붙이는 구간' },
]
