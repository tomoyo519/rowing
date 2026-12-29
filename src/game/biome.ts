/**
 * 장소의 기후대 — 강변 풍경(나무·소품·땅·원경)과 날씨 일정을 바꾼다.
 * 순수 데이터만 둔다. 3D 모델은 src/three/world.ts·biomeModels.ts가 이 값을 읽어 만든다.
 */
export type Biome = 'temperate' | 'desert' | 'antarctic' | 'amazon'

/** src/three/weather.ts의 WeatherKind와 같은 이름이다 (game → three 의존을 피하려고 따로 적는다) */
type Weather = 'clear' | 'autumn' | 'sun' | 'wind' | 'rain' | 'snow'

export interface BiomeSpec {
  /** 이 장소에 올 수 있는 날씨. 사막에 눈, 남극에 단풍은 없다 */
  weather: readonly Weather[]
  /**
   * 날씨 색이 장소 색을 덮는 정도의 배율 (1 = 날씨 색 그대로, 0 = 장소 색 그대로).
   * 온대 강은 날씨가 땅·물색을 거의 정하지만, 모래와 얼음은 날씨가 바뀌어도 모래와 얼음이어야 한다.
   */
  tint: { sky: number; water: number; land: number }
  /** 강둑에 잔디 텍스처를 깐다. 아니면 장소의 땅색 그대로 (모래·눈) */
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
  ridge: 'hills' | 'dunes' | 'peaks'
  /** 숲 랜드마크('trees')에 심는 나무 */
  grove: readonly string[]
}

export const BIOMES: Record<Biome, BiomeSpec> = {
  temperate: {
    weather: ['clear', 'autumn', 'sun', 'wind', 'rain', 'snow'],
    tint: { sky: 1, water: 1, land: 1 },
    grass: true,
    shore: [[0.62, 0.54, 0.44], [0.40, 0.33, 0.27]],
    // 버드나무는 배치하지 않는다 — 늘어진 가지가 어느 각도에서는 이상한 덩어리로 보여 사용자가 빼 달라고 했다.
    trees: { oak: 0.30, birch: 0.17, pine: 0.19, poplar: 0.16, willow: 0, maple: 0.18 },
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
  },
}

export function biomeSpec(biome: Biome | undefined): BiomeSpec {
  return BIOMES[biome ?? 'temperate']
}
