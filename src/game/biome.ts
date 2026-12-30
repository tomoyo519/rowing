/**
 * 장소의 기후대 — 강변 풍경(나무·소품·땅·원경)과 날씨 일정, 미니맵 색, 강을 건너는 동물 떼를 바꾼다.
 * 순수 데이터만 둔다. 3D 모델은 src/three/world.ts·biomeModels.ts가 이 값을 읽어 만든다.
 */
export type Biome =
  | 'temperate' | 'desert' | 'antarctic' | 'amazon'
  | 'volcanic' | 'sakura' | 'city' | 'tropical'

/** src/three/weather.ts의 WeatherKind와 같은 이름이다 (game → three 의존을 피하려고 따로 적는다) */
type Weather = 'clear' | 'autumn' | 'sun' | 'wind' | 'rain' | 'snow'

/** '백조 떼 건너기' 사건의 주인공 — 장소마다 다른 동물(또는 오리배)이 강을 건넌다 */
export interface CrossingSpec {
  /** 떼 이름 — 카드·알림·요약에 쓴다 */
  group: string
  /** 한 마리 이름 — "백조 통과!" */
  one: string
  /** 주격 조사까지 — "백조가 먼저 갔어요" */
  subject: string
  /**
   * 미니맵에 찍는 점의 색. 호박색 계열은 쓰지 않는다 — 강도색(구간 경계·파워 구간 선)과 같은 색의 점 넷은
   * 강을 가로지르는 점선으로 읽힌다 (README 'HUD 색 규칙', biomeColors.test.ts).
   */
  dot: string
  /** 통과했을 때 오리 소리를 낼지 — 오리와 닮은 것들만 */
  quack: boolean
}

export interface BiomeSpec {
  /** 이 장소에 올 수 있는 날씨. 사막에 눈, 남극에 단풍은 없다 */
  weather: readonly Weather[]
  /**
   * 날씨 색이 장소 색을 덮는 정도의 배율 (1 = 날씨 색 그대로, 0 = 장소 색 그대로).
   * 온대 강은 날씨가 땅·물색을 거의 정하지만, 모래와 얼음은 날씨가 바뀌어도 모래와 얼음이어야 한다.
   */
  tint: { sky: number; water: number; land: number }
  /**
   * 빛의 배율 — 밤과 화산재 낀 하늘은 날씨가 정한 밝기보다 어둡다. 없으면 전부 1.
   * cloud는 구름 밝기, sunColor는 햇빛(밤에는 달빛)의 색조, night면 해 대신 달과 별이 뜬다.
   */
  light?: { sun: number; hemi: number; ambient: number; cloud: number; sunColor?: string; night?: boolean }
  /**
   * 날씨와 상관없이 늘 날리는 것 — 벚꽃잎, 불티.
   * speed는 떨어지는 빠르기(눈 = 1)이고 음수면 위로 떠오른다.
   */
  fall?: { color: string; size: number; opacity: number; speed: number }
  /** 강둑에 잔디 텍스처를 깐다. 아니면 장소의 땅색 그대로 (모래·눈·현무암) */
  grass: boolean
  /** 물가 비탈의 색 [턱, 물속 바닥] — 잔디가 없는 곳의 정점색 */
  shore: readonly [readonly [number, number, number], readonly [number, number, number]]
  /** 나무 자리에 서는 것과 그 비율 */
  trees: Readonly<Record<string, number>>
  /** 나무 사이 간격 배율 — 사막은 듬성듬성 */
  treeGap: number
  /** 잎 팔레트 6칸(여름색, 단풍색). 없으면 온대 기본값 */
  leaves?: readonly (readonly [string, string])[]
  bushes: boolean
  /** 갈대·풀포기를 심는 비율(0~1)과 색조 */
  tufts: { amount: number; tint: string }
  /** 강둑 소품 — 앞에서부터 하나씩은 꼭 나온다 */
  props: readonly string[]
  /** 물 위에 떠 있는 것: 오리·백조, 얼음 조각, 없음 */
  afloat: 'ducks' | 'floes' | 'none'
  /** 강둑 너머 숲 띠 */
  treeline: boolean
  /** 먼 능선의 모양 */
  ridge: 'hills' | 'dunes' | 'peaks' | 'volcanoes' | 'skyline'
  /** 지평선에 늘 떠 있는 먼 실루엣 — 후지산, 연기 뿜는 화산, 남산 */
  backdrop?: 'fuji' | 'volcano' | 'namsan'
  /** 숲 랜드마크('trees')에 심는 나무 */
  grove: readonly string[]
  /**
   * 미니맵 색 — 강둑 사이의 땅, 강(위쪽 → 아래쪽), 둑선.
   * 강은 어디서나 땅과 구별돼야 한다 (대비 1.5 이상 — biomeColors.test.ts).
   */
  mini: { land: string; river: readonly [string, string]; bank: string }
  crossing: CrossingSpec
}

const TEMPERATE_TREES = { oak: 0.30, birch: 0.17, pine: 0.19, poplar: 0.16, willow: 0, maple: 0.18 }

export const BIOMES: Record<Biome, BiomeSpec> = {
  temperate: {
    weather: ['clear', 'autumn', 'sun', 'wind', 'rain', 'snow'],
    tint: { sky: 1, water: 1, land: 1 },
    grass: true,
    shore: [[0.62, 0.54, 0.44], [0.40, 0.33, 0.27]],
    // 버드나무는 배치하지 않는다 — 늘어진 가지가 어느 각도에서는 이상한 덩어리로 보여 사용자가 빼 달라고 했다.
    trees: TEMPERATE_TREES,
    treeGap: 1,
    bushes: true,
    tufts: { amount: 1, tint: '#ffffff' },
    props: [
      'cottage', 'manor', 'deer', 'sheep', 'heron', 'jetty', 'rowboat', 'tent', 'flag',
      'bench', 'lamp', 'shrub', 'rocks', 'cow', 'boatshed', 'picnic', 'signpost',
    ],
    afloat: 'ducks',
    treeline: true,
    ridge: 'hills',
    grove: ['pine', 'oak', 'pine', 'maple', 'pine', 'oak', 'birch'],
    mini: { land: 'rgba(34,58,44,.75)', river: ['rgba(96,128,152,.55)', 'rgba(150,186,208,.85)'], bank: 'rgba(214,226,214,.4)' },
    crossing: { group: '백조 떼', one: '백조', subject: '백조가', dot: '#ffffff', quack: true },
  },
  desert: {
    weather: ['clear', 'sun', 'wind'],
    tint: { sky: 0.8, water: 0.45, land: 0.1 },
    grass: false,
    shore: [[0.86, 0.80, 0.68], [0.62, 0.55, 0.44]],
    trees: { palm: 0.62, cactus: 0.38 },
    treeGap: 1.7,
    leaves: [
      ['#5d8a3e', '#5d8a3e'], ['#8a8f4a', '#8a8f4a'], ['#4f7a3a', '#4f7a3a'],
      ['#6f9446', '#6f9446'], ['#4c7f4a', '#4c7f4a'], ['#9a955a', '#9a955a'],
    ],
    bushes: true,
    tufts: { amount: 0.3, tint: '#d8c184' },
    props: ['camel', 'tent', 'ruin', 'rocks', 'camel', 'flag', 'jetty', 'rowboat', 'signpost', 'rocks'],
    afloat: 'none',
    treeline: false,
    ridge: 'dunes',
    grove: ['palm', 'palm', 'palm', 'palm', 'palm', 'palm', 'palm'],
    mini: { land: 'rgba(176,140,84,.8)', river: ['rgba(96,176,190,.8)', 'rgba(150,226,230,.95)'], bank: 'rgba(240,222,180,.5)' },
    crossing: { group: '악어 떼', one: '악어', subject: '악어가', dot: '#9fc46a', quack: false },
  },
  antarctic: {
    weather: ['clear', 'sun', 'wind', 'snow'],
    tint: { sky: 0.85, water: 0.4, land: 0.08 },
    grass: false,
    shore: [[0.86, 0.93, 0.98], [0.55, 0.72, 0.84]],
    trees: { icespire: 1 },
    treeGap: 1.25,
    bushes: false,
    tufts: { amount: 0, tint: '#ffffff' },
    props: ['penguins', 'igloo', 'seal', 'penguins', 'tent', 'flag', 'seal', 'penguins', 'signpost', 'rowboat'],
    afloat: 'floes',
    treeline: false,
    ridge: 'peaks',
    grove: [],
    mini: { land: 'rgba(214,228,238,.85)', river: ['rgba(52,96,130,.7)', 'rgba(96,150,190,.95)'], bank: 'rgba(255,255,255,.7)' },
    crossing: { group: '펭귄 떼', one: '펭귄', subject: '펭귄이', dot: '#ffffff', quack: false },
  },
  amazon: {
    weather: ['clear', 'sun', 'rain', 'wind'],
    tint: { sky: 1, water: 0.3, land: 0.55 },
    grass: true,
    shore: [[0.50, 0.40, 0.28], [0.32, 0.25, 0.17]],
    trees: { kapok: 0.3, palm: 0.26, oak: 0.24, maple: 0.2 },
    treeGap: 0.8,
    leaves: [
      ['#2f7a34', '#2f7a34'], ['#3f9a3c', '#3f9a3c'], ['#1f6030', '#1f6030'],
      ['#58a83e', '#58a83e'], ['#236a3a', '#236a3a'], ['#4aa04a', '#4aa04a'],
    ],
    bushes: true,
    tufts: { amount: 1, tint: '#dfffd0' },
    props: ['hut', 'capybara', 'heron', 'jetty', 'rowboat', 'hut', 'shrub', 'rocks', 'capybara', 'flag', 'signpost', 'shrub'],
    afloat: 'ducks',
    treeline: true,
    ridge: 'hills',
    grove: ['kapok', 'palm', 'oak', 'kapok', 'palm', 'maple', 'palm'],
    mini: { land: 'rgba(24,66,36,.85)', river: ['rgba(110,96,60,.65)', 'rgba(160,140,90,.9)'], bank: 'rgba(170,200,150,.4)' },
    crossing: { group: '분홍돌고래 떼', one: '분홍돌고래', subject: '분홍돌고래가', dot: '#ff9fc0', quack: false },
  },
  volcanic: {
    weather: ['clear', 'sun', 'wind', 'rain'],
    tint: { sky: 0.22, water: 0.3, land: 0.05 },
    light: { sun: 0.72, hemi: 0.8, ambient: 1, cloud: 0.5, sunColor: '#ffb98a' },
    fall: { color: '#ff9a3c', size: 0.17, opacity: 0.9, speed: -0.7 },
    grass: false,
    shore: [[0.72, 0.66, 0.64], [0.45, 0.40, 0.40]],
    trees: { charred: 0.6, basalt: 0.4 },
    treeGap: 1.3,
    bushes: false,
    tufts: { amount: 0, tint: '#ffffff' },
    props: ['lavapool', 'vent', 'rocks', 'lavapool', 'tent', 'vent', 'flag', 'signpost', 'rocks', 'rowboat', 'jetty'],
    afloat: 'none',
    treeline: false,
    ridge: 'volcanoes',
    backdrop: 'volcano',
    grove: ['charred', 'charred', 'charred', 'charred', 'charred', 'charred', 'charred'],
    // 둑선을 용암색으로 하면 구간 경계 막대(주황)와 헷갈린다 — 재색으로 둔다
    mini: { land: 'rgba(40,34,36,.9)', river: ['rgba(74,84,102,.7)', 'rgba(124,136,158,.92)'], bank: 'rgba(170,150,150,.5)' },
    crossing: { group: '바다거북 떼', one: '바다거북', subject: '바다거북이', dot: '#7fd69a', quack: false },
  },
  sakura: {
    weather: ['clear', 'sun', 'wind', 'rain'],
    tint: { sky: 0.75, water: 0.7, land: 0.75 },
    fall: { color: '#ffd3e2', size: 0.2, opacity: 0.92, speed: 0.55 },
    grass: true,
    shore: [[0.62, 0.54, 0.44], [0.40, 0.33, 0.27]],
    trees: { cherry: 0.66, pine: 0.2, maple: 0.14 },
    treeGap: 0.9,
    // 0·1·3이 벚꽃(분홍), 2는 새잎, 4는 소나무, 5는 연두 — 덤불(1·5)은 진달래와 새순이 된다
    leaves: [
      ['#f4b3cd', '#f4b3cd'], ['#f8c6da', '#f8c6da'], ['#6aa84f', '#6aa84f'],
      ['#fddbe8', '#fddbe8'], ['#2b5a3a', '#2b5a3a'], ['#a8d68a', '#a8d68a'],
    ],
    bushes: true,
    tufts: { amount: 1, tint: '#ffffff' },
    props: [
      'torii', 'stonelantern', 'teahouse', 'deer', 'picnic', 'bench', 'stonelantern', 'jetty', 'rowboat',
      'shrub', 'rocks', 'heron', 'torii', 'signpost', 'lamp',
    ],
    afloat: 'ducks',
    treeline: true,
    ridge: 'hills',
    backdrop: 'fuji',
    grove: ['cherry', 'cherry', 'cherry', 'pine', 'cherry', 'cherry', 'cherry'],
    mini: { land: 'rgba(70,110,64,.75)', river: ['rgba(96,140,156,.55)', 'rgba(150,196,208,.85)'], bank: 'rgba(255,190,214,.65)' },
    crossing: { group: '원앙 떼', one: '원앙', subject: '원앙이', dot: '#c8a2ff', quack: true },
  },
  city: {
    weather: ['clear', 'wind', 'rain', 'snow'],
    tint: { sky: 0.1, water: 0.15, land: 0.3 },
    light: { sun: 0.26, hemi: 0.5, ambient: 1, cloud: 0.2, sunColor: '#b6c6ff', night: true },
    grass: true,
    shore: [[0.62, 0.54, 0.44], [0.40, 0.33, 0.27]],
    trees: { oak: 0.3, poplar: 0.26, maple: 0.28, pine: 0.16 },
    treeGap: 1.15,
    bushes: true,
    tufts: { amount: 0.6, tint: '#ffffff' },
    props: [
      'streetlight', 'kiosk', 'bench', 'streetlight', 'tent', 'picnic', 'streetlight', 'flag', 'jetty',
      'rowboat', 'streetlight', 'signpost', 'kiosk', 'shrub',
    ],
    afloat: 'ducks',
    treeline: false,
    ridge: 'skyline',
    backdrop: 'namsan',
    grove: ['oak', 'maple', 'poplar', 'oak', 'pine', 'maple', 'poplar'],
    // 둑선은 파워 구간 선(금색)과 겹치지 않게 찬 색으로 둔다
    mini: { land: 'rgba(22,28,44,.9)', river: ['rgba(40,66,120,.8)', 'rgba(60,96,160,.95)'], bank: 'rgba(150,170,225,.5)' },
    crossing: { group: '오리배 떼', one: '오리배', subject: '오리배가', dot: '#ffffff', quack: true },
  },
  tropical: {
    weather: ['clear', 'sun', 'wind', 'rain'],
    tint: { sky: 0.9, water: 0.2, land: 0.06 },
    grass: false,
    shore: [[0.98, 0.95, 0.86], [0.55, 0.88, 0.84]],
    trees: { palm: 1 },
    treeGap: 1.1,
    leaves: [
      ['#3f9a4a', '#3f9a4a'], ['#58b05a', '#58b05a'], ['#2f8040', '#2f8040'],
      ['#6cc06a', '#6cc06a'], ['#2f7a48', '#2f7a48'], ['#7fca70', '#7fca70'],
    ],
    bushes: true,
    tufts: { amount: 0.35, tint: '#e6ffd0' },
    props: ['hut', 'parasol', 'rowboat', 'jetty', 'parasol', 'rocks', 'flag', 'hut', 'signpost', 'heron', 'picnic', 'shrub'],
    afloat: 'none',
    treeline: false,
    ridge: 'dunes',
    grove: ['palm', 'palm', 'palm', 'palm', 'palm', 'palm', 'palm'],
    mini: { land: 'rgba(232,218,180,.85)', river: ['rgba(20,130,150,.8)', 'rgba(24,170,180,.95)'], bank: 'rgba(255,255,255,.6)' },
    crossing: { group: '돌고래 떼', one: '돌고래', subject: '돌고래가', dot: '#bfe9ff', quack: false },
  },
}

export function biomeSpec(biome: Biome | undefined): BiomeSpec {
  return BIOMES[biome ?? 'temperate']
}
