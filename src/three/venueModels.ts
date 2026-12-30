import * as THREE from 'three'
import { FALL_FOOT_Z, at, chunk, cliffProfile, createCliffRibbonGeometry, merge, paint, seeded, type Part } from './biomeModels'

/**
 * 화산·벚꽃·한강 야경·열대 섬의 나무·소품·랜드마크·원경 모델.
 *
 * 빛나는 것(용암·창문·가로등)은 body와 따로 glow 지오메트리로 돌려준다 —
 * world.ts가 glow를 조명을 받지 않는 재질로 그려서 밤에도, 화산재 낀 하늘 아래에서도 밝다.
 * 로컬 좌표는 biomeModels.ts와 같다: +X가 진행 방향, +Z가 강에서 멀어지는 쪽, 원점이 땅.
 */

export interface GlowModel { body: Part; glow: Part }

type P3 = readonly [number, number, number]

const UP = new THREE.Vector3(0, 1, 0)
const _quaternion = new THREE.Quaternion()

const BASALT = '#3a3537'
const BASALT_DARK = '#262224'
const BASALT_LIGHT = '#4d4749'
const LAVA = '#ff5a1f'
const LAVA_HOT = '#ffc04a'
const LAVA_DEEP = '#d8320f'
const VERMILION = '#d9432a'
const VERMILION_DARK = '#a82f1c'
const LACQUER = '#1e1a1a'
const ROOF_TILE = '#3a4149'
const PLASTER = '#f1e9d8'
const DARK_WOOD = '#4a3526'
const STONE = '#a9a79f'
const STONE_DARK = '#85837b'
const WARM_LIGHT = '#ffd98a'
const COOL_LIGHT = '#cfe4ff'

/** from→to를 잇는 가는 원기둥 */
function tube(from: P3, to: P3, r0: number, r1 = r0, sides = 6): Part {
  const a = new THREE.Vector3(from[0], from[1], from[2])
  const direction = new THREE.Vector3(to[0], to[1], to[2]).sub(a)
  const length = direction.length()
  const g = new THREE.CylinderGeometry(r1, r0, length, sides)
  g.applyQuaternion(_quaternion.setFromUnitVectors(UP, direction.normalize()))
  g.translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2)
  return g
}

/** 바닥에 누운 원판 (용암 웅덩이·분화구 바닥) */
function disc(r: number, x: number, y: number, z: number, sx = 1, sz = 1, segments = 14): Part {
  const g = new THREE.CircleGeometry(r, segments)
  g.rotateX(-Math.PI / 2)
  g.scale(sx, 1, sz)
  g.translate(x, y, z)
  return g
}

/** 축 둘레 각도에 따라 면을 번갈아 칠한다 (파라솔 줄무늬) */
function paintStripes(geometry: Part, colors: readonly string[], segments: number, transform?: (g: Part) => void) {
  const g = paint(geometry, colors[0]!)
  const position = g.getAttribute('position') as THREE.BufferAttribute
  const color = g.getAttribute('color') as THREE.BufferAttribute
  const c = new THREE.Color()
  for (let i = 0; i < position.count; i += 3) {
    const cx = (position.getX(i) + position.getX(i + 1) + position.getX(i + 2)) / 3
    const cz = (position.getZ(i) + position.getZ(i + 1) + position.getZ(i + 2)) / 3
    const index = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * segments) % segments
    c.set(colors[index % colors.length]!)
    for (let k = 0; k < 3; k++) color.setXYZ(i + k, c.r, c.g, c.b)
  }
  transform?.(g)
  return g
}

/** 축이 X인 맞배지붕 — 밑면이 y=0, 용마루가 y=height */
function gableRoof(length: number, depth: number, height: number): Part {
  const r = depth / Math.sqrt(3)
  const g = new THREE.CylinderGeometry(r, r, length, 3)
  g.rotateZ(Math.PI / 2)
  g.rotateX(-Math.PI / 2)
  g.scale(1, height / (1.5 * r), 1)
  g.translate(0, height / 3, 0)
  return g
}

// ── 나무 자리에 서는 것 ─────────────────────────────────────

/** 불탄 나무 — 잎 없이 검게 그을린 줄기와 가지 */
export function createCharredTreeGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const h = 3.4 + random() * 2.6
  const lean = (random() - 0.5) * 1.1
  const trunk = (t: number): P3 => [lean * t * t, h * t - 0.1, 0]
  const cuts = [0, 0.35, 0.7, 1]
  for (let i = 0; i < 3; i++) {
    parts.push(paint(
      tube(trunk(cuts[i]!), trunk(cuts[i + 1]!), 0.27 - i * 0.07, 0.2 - i * 0.07, 7),
      i % 2 ? '#2c2625' : '#241f1e',
    ))
  }
  const branches = 3 + Math.floor(random() * 3)
  for (let i = 0; i < branches; i++) {
    const t = 0.4 + random() * 0.5
    const angle = random() * Math.PI * 2
    const length = 0.8 + random() * 1.3
    const from = trunk(t)
    const to: P3 = [
      from[0] + Math.cos(angle) * length,
      from[1] + length * (0.45 + random() * 0.4),
      from[2] + Math.sin(angle) * length,
    ]
    parts.push(paint(tube(from, to, 0.09, 0.045, 5), '#241f1e'))
    if (random() < 0.7) {
      const tip: P3 = [to[0] + Math.cos(angle + 0.7) * 0.5, to[1] + 0.45, to[2] + Math.sin(angle + 0.7) * 0.5]
      parts.push(paint(tube(to, tip, 0.045, 0.02, 4), '#2c2625'))
    }
  }
  // 발치의 재
  parts.push(paint(chunk(0.7, seed), '#4c4748', g => { g.scale(1.5, 0.22, 1.2); g.translate(0.1, 0.02, 0) }))
  return merge(parts)
}

/** 주상절리 — 높이가 다른 육각 현무암 기둥 다발 */
export function createBasaltGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const R = 0.55
  // 이웃한 육각기둥은 면끼리 맞닿는다 — 중심 사이가 √3·R
  const step = R * Math.sqrt(3)
  const spots: [number, number][] = [[0, 0]]
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3
    spots.push([Math.sin(a) * step, Math.cos(a) * step])
  }
  spots.push([Math.sin(Math.PI / 6) * step * 2, Math.cos(Math.PI / 6) * step * 2], [step * 2, 0])
  const count = 5 + Math.floor(random() * 5)
  for (let i = 0; i < count; i++) {
    const [x, z] = spots[i]!
    const h = (i === 0 ? 3.2 : 1.0) + random() * 3.4
    const tint = i % 3 === 0 ? BASALT_LIGHT : i % 3 === 1 ? BASALT : BASALT_DARK
    parts.push(paint(new THREE.CylinderGeometry(R, R, h, 6), tint, at(x, h / 2 - 0.15, z)))
    parts.push(paint(new THREE.CylinderGeometry(R * 0.86, R * 0.86, 0.05, 6), '#5c5658', at(x, h - 0.13, z)))
  }
  return merge(parts)
}

// ── 강둑 소품 ───────────────────────────────────────────────

/** 용암 웅덩이 — 굳은 껍질 사이로 붉게 끓는다 */
export function createLavaPoolGeometry(seed: number): GlowModel {
  const random = seeded(seed)
  const body: Part[] = [], glow: Part[] = []
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2
    const r = 0.45 + random() * 0.35
    body.push(paint(chunk(r, seed + i), i % 2 ? BASALT : BASALT_DARK, g => {
      g.scale(1.3, 0.55, 1.1); g.translate(Math.cos(a) * 2.0, 0.1, Math.sin(a) * 1.5)
    }))
  }
  glow.push(paint(disc(1.55, 0, 0.08, 0, 1.25), LAVA_DEEP))
  glow.push(paint(disc(1.0, 0.1, 0.1, 0.05, 1.3), LAVA))
  glow.push(paint(disc(0.42, -0.3, 0.12, 0.1, 1.4), LAVA_HOT))
  glow.push(paint(disc(0.25, 0.7, 0.12, -0.3, 1.2), LAVA_HOT))
  // 떠 있는 굳은 껍질
  for (let i = 0; i < 3; i++) {
    body.push(paint(
      new THREE.CylinderGeometry(0.3 + random() * 0.2, 0.32, 0.06, 5), BASALT_DARK,
      at((random() - 0.5) * 1.6, 0.13, (random() - 0.5) * 1.2, random() * 3),
    ))
  }
  return { body: merge(body), glow: merge(glow) }
}

/** 분기공 — 작은 분석구 꼭대기가 붉게 달아 있고 김이 오른다 */
export function createVentGeometry(seed: number): GlowModel {
  const random = seeded(seed)
  const body: Part[] = [], glow: Part[] = []
  body.push(paint(new THREE.CylinderGeometry(0.5, 1.6, 1.8, 8), BASALT, at(0, 0.9, 0)))
  for (let i = 0; i < 5; i++) {
    const a = random() * Math.PI * 2
    body.push(paint(chunk(0.35 + random() * 0.3, seed + i), BASALT_DARK, g => {
      g.scale(1.2, 0.6, 1); g.translate(Math.cos(a) * 1.7, 0.12, Math.sin(a) * 1.5)
    }))
  }
  // 김 — 위로 갈수록 커지고 옆으로 밀린다
  for (const [y, r, dx] of [[2.5, 0.42, 0.1], [3.3, 0.6, 0.32], [4.3, 0.5, 0.7]] as const) {
    body.push(paint(new THREE.IcosahedronGeometry(r, 1), '#cfc8c2', at(dx, y, 0.1)))
  }
  glow.push(paint(disc(0.46, 0, 1.81, 0, 1, 1, 8), LAVA_HOT))
  glow.push(paint(new THREE.CylinderGeometry(0.52, 0.6, 0.16, 8, 1, true), LAVA, at(0, 1.74, 0)))
  glow.push(paint(tube([0, 1.7, -0.52], [0.18, 0.1, -1.62], 0.09, 0.06, 4), LAVA))
  glow.push(paint(tube([0.4, 1.7, 0.35], [1.3, 0.1, 1.0], 0.07, 0.05, 4), LAVA_DEEP))
  return { body: merge(body), glow: merge(glow) }
}

/**
 * 도리이 한 채. 기둥은 로컬 X로 벌어져 있다.
 * @param w 기둥 사이 거리  @param h 맨 위 보(시마기) 밑까지의 높이
 */
function toriiParts(w: number, h: number): Part[] {
  const parts: Part[] = []
  const r = w * 0.045 + 0.05
  for (const s of [-1, 1]) {
    // 기둥은 안쪽으로 살짝 기운다
    parts.push(paint(tube([s * (w / 2) * 1.04, 0, 0], [s * (w / 2), h, 0], r * 1.1, r, 10), VERMILION))
    parts.push(paint(new THREE.CylinderGeometry(r * 1.5, r * 1.7, h * 0.07, 10), LACQUER, at(s * (w / 2) * 1.04, h * 0.035, 0)))
  }
  // 누키(아래 가로대)는 기둥 밖으로 조금 나온다
  parts.push(paint(new THREE.BoxGeometry(w * 1.22, h * 0.055, r * 1.3), VERMILION, at(0, h * 0.8, 0)))
  // 가운데 편액
  parts.push(paint(new THREE.BoxGeometry(w * 0.09, h * 0.14, r * 1.5), '#2a2422', at(0, h * 0.9, 0)))
  // 시마기(붉은 보)와 가사기(검은 지붕보) — 양 끝이 들린다
  const SEGMENTS = 8
  const total = w * 1.42
  const lift = (t: number) => t * t * t * t * h * 0.07
  for (let i = 0; i < SEGMENTS; i++) {
    const t0 = (i / SEGMENTS) * 2 - 1, t1 = ((i + 1) / SEGMENTS) * 2 - 1
    const x0 = (t0 * total) / 2, x1 = (t1 * total) / 2
    const y0 = h + lift(t0), y1 = h + lift(t1)
    const length = Math.hypot(x1 - x0, y1 - y0) + 0.02
    const angle = Math.atan2(y1 - y0, x1 - x0)
    const x = (x0 + x1) / 2, y = (y0 + y1) / 2
    parts.push(paint(new THREE.BoxGeometry(length, h * 0.06, r * 1.9), VERMILION, at(x, y + h * 0.03, 0, 0, angle)))
    parts.push(paint(new THREE.BoxGeometry(length, h * 0.045, r * 2.7), LACQUER, at(x, y + h * 0.0825, 0, 0, angle)))
  }
  return parts
}

/** 강가의 작은 도리이 (강과 나란히 선다) */
export function createToriiGeometry() {
  return merge(toriiParts(2.6, 3.0))
}

/** 석등 — 화사석의 창이 노랗게 비친다 */
export function createStoneLanternGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.CylinderGeometry(0.34, 0.42, 0.18, 6), STONE_DARK, at(0, 0.09, 0)))
  parts.push(paint(new THREE.CylinderGeometry(0.11, 0.14, 0.95, 6), STONE, at(0, 0.65, 0)))
  parts.push(paint(new THREE.CylinderGeometry(0.34, 0.2, 0.14, 6), STONE_DARK, at(0, 1.19, 0)))
  parts.push(paint(new THREE.BoxGeometry(0.36, 0.36, 0.36), STONE, at(0, 1.44, 0)))
  parts.push(paint(new THREE.BoxGeometry(0.2, 0.2, 0.38), '#ffe08a', at(0, 1.44, 0)))
  parts.push(paint(new THREE.BoxGeometry(0.38, 0.2, 0.2), '#ffe08a', at(0, 1.44, 0)))
  parts.push(paint(new THREE.ConeGeometry(0.46, 0.32, 6), STONE_DARK, at(0, 1.78, 0)))
  parts.push(paint(new THREE.SphereGeometry(0.08, 6, 5), STONE, at(0, 1.98, 0)))
  return merge(parts)
}

/** 찻집 — 마루를 두른 목조 가옥, 처마가 넓은 기와지붕 */
export function createTeahouseGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.BoxGeometry(5.6, 0.18, 4.4), DARK_WOOD, at(0, 0.55, 0)))
  for (const x of [-2.5, 0, 2.5]) {
    for (const z of [-1.9, 1.9]) parts.push(paint(new THREE.BoxGeometry(0.18, 0.5, 0.18), '#2e221a', at(x, 0.25, z)))
  }
  // 흰 장지문과 나무 기둥
  parts.push(paint(new THREE.BoxGeometry(4.4, 2.0, 3.2), PLASTER, at(0, 1.64, 0.2)))
  for (const x of [-2.2, -1.1, 0, 1.1, 2.2]) parts.push(paint(new THREE.BoxGeometry(0.1, 2.0, 0.06), DARK_WOOD, at(x, 1.64, -1.42)))
  parts.push(paint(new THREE.BoxGeometry(4.4, 0.08, 0.06), DARK_WOOD, at(0, 1.5, -1.42)))
  // 지붕 두 단
  parts.push(paint(new THREE.CylinderGeometry(1.5, 4.5, 1.0, 4, 1), ROOF_TILE, g => {
    g.rotateY(Math.PI / 4); g.scale(1, 1, 0.82); g.translate(0, 3.14, 0.2)
  }))
  parts.push(paint(new THREE.CylinderGeometry(0.15, 1.55, 0.75, 4, 1), '#2c3238', g => {
    g.rotateY(Math.PI / 4); g.scale(1, 1, 0.82); g.translate(0, 4.0, 0.2)
  }))
  // 난간과 등롱
  parts.push(paint(new THREE.BoxGeometry(5.4, 0.07, 0.07), VERMILION, at(0, 1.05, -2.1)))
  for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) parts.push(paint(new THREE.BoxGeometry(0.07, 0.45, 0.07), VERMILION, at(x, 0.85, -2.1)))
  parts.push(paint(new THREE.SphereGeometry(0.2, 8, 6), '#ff8a5a', g => { g.scale(1, 1.25, 1); g.translate(2.0, 2.3, -1.75) }))
  return merge(parts)
}

/** 가로등 — 밤 강변을 따라 선다 */
export function createStreetlightGeometry(): GlowModel {
  const body: Part[] = [], glow: Part[] = []
  body.push(paint(new THREE.CylinderGeometry(0.06, 0.09, 4.6, 6), '#2a2f3a', at(0, 2.3, 0)))
  body.push(paint(new THREE.CylinderGeometry(0.14, 0.16, 0.3, 6), '#20242c', at(0, 0.15, 0)))
  body.push(paint(tube([0, 4.5, 0], [0, 4.82, -0.9], 0.045, 0.04, 5), '#2a2f3a'))
  body.push(paint(new THREE.BoxGeometry(0.34, 0.08, 0.56), '#20242c', at(0, 4.88, -1.0)))
  glow.push(paint(new THREE.BoxGeometry(0.28, 0.08, 0.48), '#fff2c4', at(0, 4.8, -1.0)))
  glow.push(paint(new THREE.SphereGeometry(0.17, 8, 6), WARM_LIGHT, at(0, 4.72, -1.0)))
  return { body: merge(body), glow: merge(glow) }
}

/** 강변 편의점 — 불 켜진 창과 간판, 앞에 놓인 탁자 */
export function createKioskGeometry(): GlowModel {
  const body: Part[] = [], glow: Part[] = []
  body.push(paint(new THREE.BoxGeometry(4.2, 2.5, 2.8), '#39435a', at(0, 1.25, 0.3)))
  body.push(paint(new THREE.BoxGeometry(4.6, 0.16, 3.4), '#262d3e', at(0, 2.58, 0.1)))
  body.push(paint(new THREE.BoxGeometry(4.4, 0.08, 1.1), '#c9382c', at(0, 2.22, -1.6, 0, 0, 0.22)))
  body.push(paint(new THREE.BoxGeometry(4.0, 0.62, 0.12), '#20242c', at(0, 2.98, -1.14)))
  glow.push(paint(new THREE.BoxGeometry(3.4, 1.2, 0.06), '#ffe7a8', at(0, 1.35, -1.12)))
  glow.push(paint(new THREE.BoxGeometry(3.7, 0.4, 0.08), '#5fd0ff', at(0, 2.98, -1.22)))
  for (const x of [-0.85, 0.85]) body.push(paint(new THREE.BoxGeometry(0.07, 1.2, 0.1), '#20242c', at(x, 1.35, -1.15)))
  // 탁자와 의자
  body.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 0.06, 10), '#e8e2d6', at(-1.2, 0.72, -2.8)))
  body.push(paint(new THREE.CylinderGeometry(0.05, 0.05, 0.7, 5), '#8f9aa6', at(-1.2, 0.36, -2.8)))
  for (const dx of [-0.75, 0.75]) body.push(paint(new THREE.BoxGeometry(0.32, 0.42, 0.32), '#4fa3d6', at(-1.2 + dx, 0.21, -2.8)))
  return { body: merge(body), glow: merge(glow) }
}

/** 파라솔과 선베드 둘 */
export function createParasolGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const palettes = [['#ff6b5a', '#fff4e6'], ['#2fb8c6', '#fff4e6'], ['#ffc94a', '#ffffff']] as const
  const palette = palettes[Math.floor(random() * palettes.length)]!
  parts.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 2.3, 5), '#e8e2d6', at(0, 1.15, 0)))
  parts.push(paintStripes(new THREE.ConeGeometry(1.55, 0.55, 8), palette, 8, at(0, 2.35, 0)))
  for (const s of [-1, 1]) {
    parts.push(paint(new THREE.BoxGeometry(0.62, 0.08, 1.7), '#f2ead8', at(s * 0.95, 0.32, -0.2)))
    parts.push(paint(new THREE.BoxGeometry(0.62, 0.08, 0.6), '#f2ead8', at(s * 0.95, 0.52, 0.82, 0, 0, -0.7)))
    parts.push(paint(new THREE.BoxGeometry(0.5, 0.02, 1.2), palette[0], at(s * 0.95, 0.37, -0.3)))
    for (const z of [-0.9, 0.5]) parts.push(paint(new THREE.BoxGeometry(0.56, 0.3, 0.06), '#c9b68c', at(s * 0.95, 0.15, z)))
  }
  return merge(parts)
}

// ── 화산 ────────────────────────────────────────────────────

/**
 * 성층화산 하나를 body·glow에 보탠다. 비탈은 오목하고(위로 갈수록 가파르다) 꼭대기는 잘려 분화구가 된다.
 * streams는 용암 줄기가 흘러내리는 방위(라디안, XZ 평면에서 +X가 0), reach는 줄기가 비탈을 내려가는 비율(0~1).
 */
function volcanoParts(
  body: Part[], glow: Part[], x: number, z: number, base: number, height: number,
  streams: readonly number[], reach: number,
) {
  const top = base * 0.17
  /** t: 0 = 분화구 테, 1 = 발치 */
  const radiusAt = (t: number) => top + (base - top) * Math.pow(t, 1.55)
  const RINGS = 9
  const points: THREE.Vector2[] = []
  for (let i = 0; i <= RINGS; i++) {
    const t = 1 - i / RINGS
    points.push(new THREE.Vector2(radiusAt(t), height * (1 - t)))
  }
  body.push(paint(new THREE.LatheGeometry(points, 22), BASALT, at(x, -1, z)))
  body.push(paint(disc(top, x, height - 1.8, z), '#1a1516'))
  if (streams.length === 0) return
  // 분화구: 테가 달아오르고 용암이 솟는다
  glow.push(paint(
    new THREE.CylinderGeometry(top * 1.02, radiusAt(0.045) * 1.02, height * 0.045, 22, 1, true),
    LAVA, at(x, height * 0.9775 - 1, z),
  ))
  glow.push(paint(new THREE.SphereGeometry(top * 0.8, 12, 8), LAVA_HOT, g => { g.scale(1, 0.55, 1); g.translate(x, height - 1.2, z) }))
  const STEPS = 6
  for (const azimuth of streams) {
    const point = (step: number): P3 => {
      const t = 0.02 + (reach - 0.02) * (step / STEPS)
      // 줄기는 조금씩 굽이친다
      const a = azimuth + Math.sin(step * 1.7 + azimuth * 3) * 0.05
      const r = radiusAt(t) + base * 0.012
      return [x + Math.cos(a) * r, height * (1 - t) - 1, z + Math.sin(a) * r]
    }
    for (let i = 0; i < STEPS; i++) {
      const width = base * (0.034 - 0.018 * (i / STEPS))
      glow.push(paint(tube(point(i), point(i + 1), width, width * 0.85, 5), i < 2 ? LAVA_HOT : LAVA))
    }
  }
}

/** 화산 능선 한 구간 — 봉우리 다섯 가운데 셋이 용암을 흘린다 */
export function createVolcanoSegment(random: () => number, length: number): GlowModel {
  const body: Part[] = [], glow: Part[] = []
  for (let i = 0; i < 5; i++) {
    const x = -length / 2 + (i + 0.2 + random() * 0.6) * (length / 5)
    const height = 30 + random() * 34
    const base = height * (0.95 + random() * 0.35)
    const first = random() * Math.PI * 2
    volcanoParts(
      body, glow, x, (random() - 0.5) * 26, base, height,
      i % 2 === 0 ? [first, first + 2.1, first + 4.0] : [], 0.4 + random() * 0.45,
    )
  }
  // 봉우리 사이를 메우는 낮은 용암 대지
  for (let i = 0; i < 6; i++) {
    const radius = 34 + random() * 26
    const mound = new THREE.SphereGeometry(radius, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2)
    body.push(paint(mound, BASALT, g => {
      g.scale(1.3, (6 + random() * 8) / radius, 0.55)
      g.translate(-length / 2 + (i + random()) * (length / 6), -1, (random() - 0.5) * 20)
    }))
  }
  return { body: merge(body), glow: merge(glow) }
}

/** 강가의 화산 — 강 쪽(-Z)으로 용암이 흘러 물가까지 닿는다. 원점에서 물가까지가 shore(m) */
export function createVolcanoConeGeometry(seed: number, shore: number): GlowModel {
  const random = seeded(seed)
  const body: Part[] = [], glow: Part[] = []
  const toward = -Math.PI / 2
  const middle = toward + 0.1
  volcanoParts(body, glow, 0, 0, 30, 34, [toward - 0.6 + random() * 0.15, middle, toward + 0.75], 0.97)
  // 곁의 기생 화산
  volcanoParts(body, glow, 27, 6, 13, 12, [toward + 0.25], 0.9)
  // 발치에서 물가까지 흐르는 용암 강
  const footX = Math.cos(middle) * 29.4, footZ = Math.sin(middle) * 29.4
  const endZ = -shore + 0.6
  const river = (width: number, y: number, color: string) => {
    const length = Math.hypot(footX - 1.2, footZ - endZ)
    const g = new THREE.PlaneGeometry(width, length + 1.2)
    g.rotateX(-Math.PI / 2)
    g.rotateY(Math.atan2(footX - 1.2, footZ - endZ))
    g.translate((footX + 1.2) / 2, y, (footZ + endZ) / 2)
    return paint(g, color)
  }
  glow.push(river(2.6, 0.2, LAVA), river(1.0, 0.23, LAVA_HOT))
  glow.push(paint(disc(2.4, 1.2, 0.21, endZ + 0.8, 1.5, 0.8), LAVA))
  for (let i = 0; i < 8; i++) {
    body.push(paint(chunk(1.2 + random() * 1.6, seed + i), i % 2 ? BASALT : BASALT_DARK, g => {
      g.scale(1.3, 0.6, 1.1); g.translate((random() - 0.5) * 44, 0.3, -shore + 4 + random() * 9)
    }))
  }
  return { body: merge(body), glow: merge(glow) }
}

/** 용암 폭포 — 현무암 절벽에서 용암 줄기 셋이 바위 겉면을 따라 흘러내려 발치에 고인다 */
export function createLavaFallGeometry(seed: number): GlowModel {
  const random = seeded(seed)
  const rocks: Part[] = [], glow: Part[] = []
  for (let i = 0; i < 6; i++) {
    const r = 5 + random() * 3
    rocks.push(paint(chunk(r, seed + i * 7), i % 2 ? BASALT : BASALT_DARK, g => {
      g.scale(1.25, 1.5 + random() * 0.5, 0.9)
      g.translate(-13 + i * 5.2 + (random() - 0.5) * 2, r * 0.9, 3 + (random() - 0.5) * 2)
    }))
  }
  const body: Part[] = [...rocks]
  // 줄기의 발치 가운데 가장 앞과 가장 뒤 — 웅덩이가 셋을 다 받는다
  let near = Infinity, far = -Infinity
  for (const [x, w] of [[-5.5, 1.6], [0.5, 2.8], [6.2, 1.3]] as const) {
    const profile = cliffProfile(rocks, x, w)
    if (!profile) continue
    const foot = profile[profile.length - 1]!.z
    near = Math.min(near, foot); far = Math.max(far, foot)
    glow.push(paint(createCliffRibbonGeometry(profile, x, w), LAVA))
    glow.push(paint(createCliffRibbonGeometry(profile, x + w * 0.1, w * 0.45, 0.2, 0.15), LAVA_HOT))
    glow.push(paint(new THREE.IcosahedronGeometry(w * 0.9, 1), LAVA_HOT, g => { g.scale(1.3, 0.3, 1); g.translate(x, 0.4, foot - 0.75) }))
  }
  if (near === Infinity) { near = FALL_FOOT_Z; far = FALL_FOOT_Z }
  // 웅덩이: 가장 앞 줄기에서 강 쪽으로 4.3m, 가장 뒤 줄기 뒤로 0.8m. 속의 밝은 웅덩이는 그 안쪽
  glow.push(paint(disc(3, 0.5, 0.2, (near - 4.3 + far + 0.8) / 2, 4.2, (far - near + 5.1) / 6, 18), LAVA_DEEP))
  glow.push(paint(disc(2, 0.8, 0.23, (near + far) / 2 - 1.65, 4.0, (far - near + 2.4) / 4, 18), LAVA))
  // 김
  for (let i = 0; i < 5; i++) {
    body.push(paint(new THREE.IcosahedronGeometry(1.2 + random() * 1.0, 1), '#b9b2ae', g => {
      g.translate(-9 + i * 4.6 + random() * 2, 1.6 + random() * 2.2, near - 2.75 - random() * 1.2)
    }))
  }
  for (const part of [...body, ...glow]) part.translate(0, 0, FALL_FOOT_Z - near)
  return { body: merge(body), glow: merge(glow) }
}

/**
 * 강을 가로지르는 바위 아치. 구멍은 얼음 아치와 같다(반폭 13.5m, 높이 9.2m) —
 * 가장 바깥 레인의 노 끝(z≈11.4)도 지나간다. 화산은 현무암, 열대 섬은 풀이 덮인 석회암.
 */
export function createRockArchGeometry(kind: 'basalt' | 'coral') {
  const HALF = 26, WIDTH = 6.5
  const rock = kind === 'basalt' ? BASALT : '#d8c7a2'
  const dark = kind === 'basalt' ? BASALT_DARK : '#bda97f'
  const shape = new THREE.Shape()
  const top: [number, number][] = [
    [-HALF, 0], [-HALF, 7.5], [-21, 12.4], [-13, 14.6], [-6, 13.4], [1, 15.2], [9, 14.0], [16, 15.6], [22, 11.8], [HALF, 7.0], [HALF, 0],
  ]
  shape.moveTo(top[0]![0], top[0]![1])
  for (const [z, y] of top.slice(1)) shape.lineTo(z, y)
  shape.closePath()
  const hole = new THREE.Path()
  hole.moveTo(-13.5, 0)
  hole.lineTo(-13.5, 1.0)
  hole.absellipse(0, 1.0, 13.5, 8.2, Math.PI, 0, true)
  hole.lineTo(13.5, 0)
  hole.closePath()
  shape.holes.push(hole)
  const arch = new THREE.ExtrudeGeometry(shape, { depth: WIDTH, bevelEnabled: false })
  arch.rotateY(Math.PI / 2)
  arch.translate(-WIDTH / 2, 0, 0)
  const parts: Part[] = [paint(arch, rock)]
  for (const side of [1, -1]) {
    parts.push(paint(chunk(6, 31 + side), dark, g => { g.scale(1.3, 1.1, 1); g.translate(1.5, 2.2, side * 22.5) }))
    parts.push(paint(chunk(4, 43 + side), rock, g => { g.scale(1.2, 1, 1); g.translate(-4, 1.4, side * 18.5) }))
  }
  if (kind === 'coral') {
    // 꼭대기를 덮은 풀과 늘어진 덩굴
    for (const [z, y, r] of [[-17, 12.6, 3.0], [-9, 14.2, 3.4], [-1, 14.6, 3.2], [7, 14.4, 3.0], [15, 15.2, 3.4], [21.5, 11.6, 2.6]] as const) {
      parts.push(paint(new THREE.IcosahedronGeometry(r, 1), z % 2 ? '#3f9a4a' : '#58b05a', g => { g.scale(1.25, 0.42, 1.3); g.translate(0, y + 0.4, z) }))
    }
    for (const z of [-11, -4, 5, 12]) {
      parts.push(paint(new THREE.CylinderGeometry(0.09, 0.05, 2.6, 5), '#2f8040', at(-WIDTH / 2 - 0.1, 11.6 - Math.abs(z) * 0.12, z)))
    }
  }
  return merge(parts)
}

// ── 벚꽃 ────────────────────────────────────────────────────

/**
 * 강을 가로지르는 큰 도리이. 기둥은 물가(z≈±15)에 서고, 누키 밑이 수면에서 9.6m다 —
 * 가장 바깥 레인의 노 끝(z≈11.4)보다 기둥 안쪽 면(z≈13.4)이 바깥이다.
 */
export function createToriiGateGeometry() {
  const parts = toriiParts(29.6, 12.5)
  for (const part of parts) part.rotateY(Math.PI / 2)
  return merge(parts)
}

/** 오층탑 — 층마다 처마가 넓은 기와지붕, 꼭대기에 금빛 상륜 */
export function createPagodaGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.BoxGeometry(11, 1.0, 11), STONE, at(0, 0.5, 0)))
  parts.push(paint(new THREE.BoxGeometry(3.2, 0.5, 1.6), STONE_DARK, at(0, 0.25, -6.2)))
  let y = 1.0
  const FLOORS = 5
  for (let i = 0; i < FLOORS; i++) {
    const w = 7.2 - i * 1.05
    const h = i === 0 ? 3.2 : 2.3
    parts.push(paint(new THREE.BoxGeometry(w, h, w), PLASTER, at(0, y + h / 2, 0)))
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) parts.push(paint(new THREE.BoxGeometry(0.34, h, 0.34), VERMILION, at((sx * w) / 2, y + h / 2, (sz * w) / 2)))
    }
    parts.push(paint(new THREE.BoxGeometry(w + 0.2, 0.3, w + 0.2), VERMILION_DARK, at(0, y + h - 0.15, 0)))
    if (i === 0) parts.push(paint(new THREE.BoxGeometry(1.4, 2.2, 0.1), '#3a2a20', at(0, y + 1.1, -w / 2 - 0.03)))
    y += h
    // 지붕 — 사각뿔대. 맨 위층은 뾰족하게 모인다
    const eave = (w / 2 + 1.9) * Math.SQRT2
    parts.push(paint(
      new THREE.CylinderGeometry(i === FLOORS - 1 ? 0.3 : eave * 0.5, eave, i === FLOORS - 1 ? 2.4 : 1.15, 4, 1),
      ROOF_TILE, at(0, y + (i === FLOORS - 1 ? 1.2 : 0.575), 0, Math.PI / 4),
    ))
    y += i === FLOORS - 1 ? 2.4 : 0.7
  }
  // 상륜
  parts.push(paint(new THREE.CylinderGeometry(0.1, 0.18, 5, 6), '#d9b04a', at(0, y + 2.5, 0)))
  for (let k = 0; k < 5; k++) {
    parts.push(paint(new THREE.TorusGeometry(0.5 - k * 0.06, 0.07, 5, 10), '#d9b04a', at(0, y + 0.9 + k * 0.6, 0, 0, 0, Math.PI / 2)))
  }
  parts.push(paint(new THREE.SphereGeometry(0.2, 8, 6), '#f2d27a', at(0, y + 5.1, 0)))
  return merge(parts)
}

/** 붉은 아치교 — 강을 가로지르는 반달 다리. 노 끝(z≈11.4) 위로 5m가 남는다 */
export function createRedBridgeGeometry() {
  const parts: Part[] = []
  const HALF = 17, PEAK = 7.6, END = 2.2, SEGMENTS = 18
  const yAt = (z: number) => PEAK - (z / HALF) * (z / HALF) * (PEAK - END)
  const zAt = (i: number) => -HALF + (i / SEGMENTS) * HALF * 2
  for (let i = 0; i < SEGMENTS; i++) {
    const z0 = zAt(i), z1 = zAt(i + 1)
    const y0 = yAt(z0), y1 = yAt(z1)
    const length = Math.hypot(z1 - z0, y1 - y0) + 0.1
    const angle = Math.atan2(y1 - y0, z1 - z0)
    const slab = (width: number, thick: number, x: number, dy: number, color: string) => {
      const g = new THREE.BoxGeometry(width, thick, length)
      g.rotateX(-angle)
      g.translate(x, (y0 + y1) / 2 + dy, (z0 + z1) / 2)
      parts.push(paint(g, color))
    }
    slab(3.4, 0.36, 0, 0, i % 2 ? '#8a6444' : '#7a5638')
    for (const x of [-1.78, 1.78]) slab(0.18, 0.8, x, -0.1, VERMILION)
    for (const x of [-1.6, 1.6]) {
      parts.push(paint(tube([x, y0 + 1.25, z0], [x, y1 + 1.25, z1], 0.07, 0.07, 5), VERMILION))
      parts.push(paint(tube([x, y0 + 0.7, z0], [x, y1 + 0.7, z1], 0.05, 0.05, 5), VERMILION_DARK))
    }
  }
  for (let i = 0; i <= SEGMENTS; i++) {
    const z = zAt(i), y = yAt(z)
    for (const x of [-1.6, 1.6]) {
      parts.push(paint(new THREE.BoxGeometry(0.16, 1.3, 0.16), VERMILION, at(x, y + 0.7, z)))
      // 기둥머리 장식 (기보시)
      if (i % 3 === 0) parts.push(paint(new THREE.SphereGeometry(0.16, 6, 5), '#d9b04a', g => { g.scale(1, 1.35, 1); g.translate(x, y + 1.5, z) }))
    }
  }
  for (const z of [-HALF - 0.8, HALF + 0.8]) parts.push(paint(new THREE.BoxGeometry(4.2, 3.2, 2.2), STONE, at(0, 1.2, z)))
  return merge(parts)
}

/** 신사 — 돌 기단 위의 본전, 맞배지붕, 앞마당의 도리이와 석등 */
export function createShrineGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.BoxGeometry(13, 1.2, 9), STONE, at(0, 0.6, 2)))
  for (let i = 0; i < 4; i++) parts.push(paint(new THREE.BoxGeometry(4.2, 0.3, 0.6), STONE_DARK, at(0, 0.15 + i * 0.3, -4.6 + i * 0.6)))
  parts.push(paint(new THREE.BoxGeometry(9.5, 3.6, 5.6), PLASTER, at(0, 3.0, 2.4)))
  for (let i = 0; i < 6; i++) parts.push(paint(new THREE.BoxGeometry(0.34, 3.6, 0.34), VERMILION, at(-4.75 + i * 1.9, 3.0, -0.45)))
  parts.push(paint(new THREE.BoxGeometry(9.9, 0.4, 6.0), VERMILION_DARK, at(0, 4.9, 2.4)))
  parts.push(paint(new THREE.BoxGeometry(1.8, 2.6, 0.1), '#3a2a20', at(0, 2.5, -0.42)))
  parts.push(paint(gableRoof(12.5, 9.0, 3.0), ROOF_TILE, at(0, 5.1, 2.4)))
  parts.push(paint(new THREE.BoxGeometry(12.9, 0.3, 0.5), '#2c3238', at(0, 8.15, 2.4)))
  for (const x of [-6.2, 6.2]) parts.push(paint(new THREE.SphereGeometry(0.3, 8, 6), '#d9b04a', at(x, 8.4, 2.4)))
  // 앞마당
  const gate = toriiParts(3.6, 4.0)
  for (const part of gate) part.translate(0, 0, -7.4)
  parts.push(...gate)
  const lantern = createStoneLanternGeometry()
  for (const x of [-3.2, 3.2]) {
    const g = lantern.clone()
    g.scale(1.3, 1.3, 1.3)
    g.translate(x, 0, -5.6)
    parts.push(g)
  }
  lantern.dispose()
  return merge(parts)
}

// ── 한강 야경 ───────────────────────────────────────────────

/** 불 켜진 창이 층층이 있는 건물 한 채. 창은 강 쪽(-Z)과 양 옆(±X) 면에 낸다 */
function litTower(
  body: Part[], glow: Part[], x: number, z: number, w: number, d: number, h: number,
  wall: string, light: string, random: () => number, lit = 0.6, floor = 2.8,
) {
  body.push(paint(new THREE.BoxGeometry(w, h, d), wall, at(x, h / 2, z)))
  const rows = Math.floor((h - 2.5) / floor)
  const pane = (width: number, cx: number, cy: number, cz: number, yaw: number) => {
    const g = new THREE.PlaneGeometry(width, floor * 0.46)
    g.rotateY(yaw)
    g.translate(cx, cy, cz)
    glow.push(paint(g, light))
  }
  const cols = Math.max(2, Math.round(w / 2.4))
  const side = Math.max(2, Math.round(d / 2.4))
  for (let r = 0; r < rows; r++) {
    const y = 2.2 + r * floor
    for (let c = 0; c < cols; c++) {
      if (random() > lit) continue
      pane((w / cols) * 0.78, x - w / 2 + (c + 0.5) * (w / cols), y, z - d / 2 - 0.05, Math.PI)
    }
    for (let c = 0; c < side; c++) {
      for (const s of [-1, 1]) {
        if (random() > lit) continue
        pane((d / side) * 0.78, x + s * (w / 2 + 0.05), y, z - d / 2 + (c + 0.5) * (d / side), (s * Math.PI) / 2)
      }
    }
  }
}

/** 금빛 유리 타워(63빌딩)와 곁의 건물들 */
export function createSkyscraperGeometry(seed: number): GlowModel {
  const random = seeded(seed)
  const body: Part[] = [], glow: Part[] = []
  litTower(body, glow, 0, 0, 10, 8, 62, '#4a3d22', '#ffcf6a', random, 0.8, 2.4)
  body.push(paint(new THREE.BoxGeometry(8, 2.2, 6), '#3a2f1a', at(0, 63.1, 0)))
  glow.push(paint(new THREE.BoxGeometry(0.4, 0.4, 0.4), '#ff3b30', at(0, 64.5, 0)))
  litTower(body, glow, -13, 2, 9, 9, 24, '#1c2438', '#ffe2a8', random, 0.5)
  litTower(body, glow, 12.5, 3, 8, 8, 34, '#202a40', '#bcd8ff', random, 0.5)
  litTower(body, glow, 22.5, 1.5, 7, 7, 16, '#1a2236', WARM_LIGHT, random, 0.45)
  return { body: merge(body), glow: merge(glow) }
}

/** 초고층 타워 — 위로 갈수록 가늘어지는 팔각 몸통, 모서리의 빛줄, 불 밝힌 꼭대기 */
export function createSupertallGeometry(seed: number): GlowModel {
  const random = seeded(seed)
  const body: Part[] = [], glow: Part[] = []
  const H = 100, BOTTOM = 6.4, TOP = 2.0
  const radiusAt = (y: number) => BOTTOM + (TOP - BOTTOM) * (y / H)
  body.push(paint(new THREE.CylinderGeometry(TOP, BOTTOM, H, 8, 1), '#27304a', at(0, H / 2, 0)))
  glow.push(paint(new THREE.CylinderGeometry(0.4, TOP, 7, 8), '#eaf6ff', at(0, H + 3.5, 0)))
  glow.push(paint(new THREE.BoxGeometry(0.4, 0.4, 0.4), '#ff3b30', at(0, H + 7.3, 0)))
  for (let k = 0; k < 8; k += 2) {
    const a = (k / 8) * Math.PI * 2
    glow.push(paint(tube(
      [Math.sin(a) * (BOTTOM + 0.1), 9, Math.cos(a) * (BOTTOM + 0.1)],
      [Math.sin(a) * (TOP + 0.06), H, Math.cos(a) * (TOP + 0.06)], 0.16, 0.1, 4,
    ), COOL_LIGHT))
  }
  for (let y = 14; y < H; y += 9) {
    glow.push(paint(
      new THREE.CylinderGeometry(radiusAt(y + 0.25) + 0.07, radiusAt(y - 0.25) + 0.07, 0.5, 8, 1, true),
      '#8fb8ff', at(0, y, 0),
    ))
  }
  // 저층부 쇼핑몰
  litTower(body, glow, 0, 1, 24, 15, 9, '#1e2538', '#ffe2a8', random, 0.75, 3)
  return { body: merge(body), glow: merge(glow) }
}

/** 세빛섬 — 빛나는 유리 돔 셋과 잇는 다리 */
export function createFloatingIsleGeometry(): GlowModel {
  const body: Part[] = [], glow: Part[] = []
  const isles: readonly [number, number, number, string][] = [
    [-9.5, 3.5, 5.2, '#ff6fd8'], [1.5, 6, 4.2, '#52e0ff'], [10.5, 3, 3.4, '#9d85ff'],
  ]
  for (const [x, z, r, color] of isles) {
    body.push(paint(new THREE.CylinderGeometry(r * 1.25, r * 1.15, 0.6, 16), '#2a3146', at(x, 0.3, z)))
    glow.push(paint(new THREE.SphereGeometry(r, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), color, g => {
      g.scale(1, 0.72, 1); g.translate(x, 0.6, z)
    }))
    // 돔의 골조 — 꽃잎처럼 여덟 갈래
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2
      const point = (step: number): P3 => {
        const phi = (step / 4) * (Math.PI / 2)
        const rr = r * 1.015
        return [x + Math.cos(a) * rr * Math.sin(phi), 0.6 + rr * 0.72 * Math.cos(phi), z + Math.sin(a) * rr * Math.sin(phi)]
      }
      for (let step = 0; step < 4; step++) body.push(paint(tube(point(step), point(step + 1), 0.07, 0.07, 4), '#1a2030'))
    }
    glow.push(paint(new THREE.CylinderGeometry(r * 1.26, r * 1.26, 0.12, 16, 1, true), WARM_LIGHT, at(x, 0.56, z)))
  }
  for (const [x0, z0, x1, z1] of [[-5, 4, -2.2, 5.4], [5.2, 5.2, 7.6, 3.8]] as const) {
    body.push(paint(tube([x0, 0.45, z0], [x1, 0.45, z1], 0.5, 0.5, 4), '#2a3146'))
  }
  return { body: merge(body), glow: merge(glow) }
}

/**
 * 분수 다리 — 기둥 위의 평평한 다리 옆에서 무지개빛 물줄기가 강으로 떨어진다.
 * 뱃길 위(|z| < 13)는 물줄기를 비워 두고, 가까운 교각의 안쪽 면도 z≈15.4라 노 끝(z≈11.4) 바깥이다.
 */
export function createFountainBridgeGeometry(): GlowModel {
  const body: Part[] = [], glow: Part[] = []
  const HALF = 36, DECK_Y = 11.5, W = 7
  body.push(paint(new THREE.BoxGeometry(W, 1.3, HALF * 2), '#59627a', at(0, DECK_Y, 0)))
  body.push(paint(new THREE.BoxGeometry(W - 1.6, 1.0, HALF * 2), '#454d63', at(0, DECK_Y - 1.1, 0)))
  for (const z of [-30.5, -16.5, 16.5, 30.5]) {
    body.push(paint(new THREE.BoxGeometry(3.4, DECK_Y + 0.4, 2.2), '#4d566c', at(0, (DECK_Y - 1.6) / 2 - 0.5, z)))
    body.push(paint(new THREE.BoxGeometry(5.6, 0.9, 3.0), '#59627a', at(0, DECK_Y - 2.0, z)))
  }
  for (const x of [-W / 2 + 0.2, W / 2 - 0.2]) {
    body.push(paint(new THREE.BoxGeometry(0.2, 0.9, HALF * 2), '#2e3446', at(x, DECK_Y + 1.1, 0)))
    for (let z = -33; z <= 33; z += 6) glow.push(paint(new THREE.BoxGeometry(0.32, 0.32, 0.32), WARM_LIGHT, at(x, DECK_Y + 1.75, z)))
  }
  const rainbow = ['#ff5a6e', '#ff9f43', '#ffd84a', '#5fe08a', '#4fc3ff', '#8f7bff', '#ff7bd0']
  const y0 = DECK_Y - 0.5
  const cuts = [0, 0.2, 0.45, 0.72, 1]
  let index = 0
  for (let z = -34; z <= 34.01; z += 1.6) {
    if (Math.abs(z) < 13) continue
    const color = rainbow[index++ % rainbow.length]!
    for (const s of [-1, 1]) {
      // 포물선: 다리 밖으로 5.6m 나가며 수면까지 떨어진다
      const point = (t: number): P3 => [s * (W / 2 + 0.05 + 5.6 * t), y0 + 3 * t - (y0 + 2.7) * t * t, z]
      for (let i = 0; i < cuts.length - 1; i++) {
        glow.push(paint(tube(point(cuts[i]!), point(cuts[i + 1]!), 0.075, 0.06, 4), color))
      }
    }
  }
  return { body: merge(body), glow: merge(glow) }
}

/**
 * 대관람차. frame은 서 있는 다리, wheel·lights는 원점(축)을 중심으로 XY 평면에 누운 바퀴 —
 * world.ts가 축 높이(HUB_Y)에 올려 로컬 Z축으로 돌린다. 곤돌라는 공 모양이라 돌아도 뒤집혀 보이지 않는다.
 */
export const FERRIS_HUB_Y = 15.5
export function createFerrisWheelGeometry(): { frame: Part; wheel: Part; lights: Part } {
  const R = 13
  const frame: Part[] = [], wheel: Part[] = [], lights: Part[] = []
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      frame.push(paint(tube([sx * 5.6, 0, sz * 1.7], [0, FERRIS_HUB_Y, sz * 1.0], 0.3, 0.2, 6), '#d9dde6'))
    }
    frame.push(paint(tube([-3.2, FERRIS_HUB_Y * 0.42, sz * 1.42], [3.2, FERRIS_HUB_Y * 0.42, sz * 1.42], 0.12, 0.12, 5), '#b9c0cc'))
  }
  frame.push(paint(new THREE.CylinderGeometry(0.5, 0.5, 2.6, 10), '#8f9aa6', at(0, FERRIS_HUB_Y, 0, 0, 0, Math.PI / 2)))
  frame.push(paint(new THREE.BoxGeometry(15, 0.5, 6), '#59627a', at(0, 0.25, 0)))
  frame.push(paint(new THREE.BoxGeometry(2.4, 2.4, 2.0), '#39435a', at(-5.5, 1.7, -1.6)))

  wheel.push(paint(new THREE.TorusGeometry(R, 0.22, 6, 44), '#e8ecf2'))
  wheel.push(paint(new THREE.TorusGeometry(R * 0.56, 0.12, 5, 32), '#c8ced8'))
  const PODS = 16
  const podColors = ['#ff5a6e', '#ffd84a', '#4fc3ff', '#5fe08a']
  for (let i = 0; i < PODS; i++) {
    const a = (i / PODS) * Math.PI * 2
    const x = Math.cos(a) * R, y = Math.sin(a) * R
    wheel.push(paint(tube([0, 0, 0], [x, y, 0], 0.07, 0.07, 4), '#c8ced8'))
    wheel.push(paint(new THREE.SphereGeometry(0.95, 10, 8), podColors[i % podColors.length]!, g => { g.scale(1, 1.1, 0.9); g.translate(x, y, 0) }))
  }
  const lightColors = ['#ff7bd0', '#52e0ff', '#ffe066']
  const LAMPS = 48
  for (let i = 0; i < LAMPS; i++) {
    const a = ((i + 0.5) / LAMPS) * Math.PI * 2
    for (const z of [-0.3, 0.3]) {
      lights.push(paint(new THREE.BoxGeometry(0.3, 0.3, 0.12), lightColors[i % lightColors.length]!, at(Math.cos(a) * (R + 0.05), Math.sin(a) * (R + 0.05), z)))
    }
  }
  for (let i = 0; i < PODS; i += 2) {
    const a = ((i + 0.5) / PODS) * Math.PI * 2
    lights.push(paint(tube([0, 0, 0], [Math.cos(a) * R, Math.sin(a) * R, 0], 0.05, 0.05, 4), COOL_LIGHT))
  }
  lights.push(paint(new THREE.SphereGeometry(0.9, 10, 8), '#fff2c4', g => g.scale(1, 1, 0.5)))
  return { frame: merge(frame), wheel: merge(wheel), lights: merge(lights) }
}

/** 빌딩 숲 능선 한 구간 — 어두운 건물에 불 켜진 창. 조명을 받지 않는 재질로 그린다 */
export function createSkylineSegment(random: () => number, length: number) {
  const parts: Part[] = []
  const walls = ['#10172b', '#141c34', '#1a2140', '#0e1424']
  const lamps = ['#ffd98a', '#ffe9b8', '#bcd8ff', '#ffc46a']
  let x = -length / 2
  while (x < length / 2) {
    const w = 9 + random() * 13
    const d = 10 + random() * 8
    const h = 16 + Math.pow(random(), 1.7) * 62
    const z = (random() - 0.5) * 22
    const cx = x + w / 2
    parts.push(paint(new THREE.BoxGeometry(w, h, d), walls[Math.floor(random() * walls.length)]!, at(cx, h / 2 - 1, z)))
    const cols = Math.max(2, Math.floor(w / 2.6))
    const rows = Math.max(3, Math.floor(h / 3.4))
    const lamp = lamps[Math.floor(random() * lamps.length)]!
    const lit = 0.3 + random() * 0.4
    // 창은 강을 보는 두 면에 — 구간이 어느 쪽 강둑에 놓일지 모른다
    for (const face of [-1, 1]) {
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (random() > lit) continue
          const pane = new THREE.PlaneGeometry((w / cols) * 0.62, ((h - 3) / rows) * 0.5)
          if (face < 0) pane.rotateY(Math.PI)
          pane.translate(cx - w / 2 + (c + 0.5) * (w / cols), 1 + (r + 0.5) * ((h - 3) / rows), z + face * (d / 2 + 0.08))
          parts.push(paint(pane, lamp))
        }
      }
    }
    if (h > 52) {
      parts.push(paint(new THREE.BoxGeometry(0.3, 6, 0.3), '#2a3350', at(cx, h + 2, z)))
      parts.push(paint(new THREE.BoxGeometry(0.9, 0.9, 0.9), '#ff3b30', at(cx, h + 5.2, z)))
    }
    x += w + 1.5 + random() * 6
  }
  return merge(parts)
}

// ── 열대 섬 ─────────────────────────────────────────────────

/** 난파선 — 물가에 기울어 박힌 목선. 돛대는 부러지고 돛은 찢겼다 */
export function createShipwreckGeometry() {
  const parts: Part[] = []
  const hull = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2)
  hull.scale(7.5, 2.6, 2.3)
  const painted = paint(hull, '#6b4a2f')
  // 물에 잠겼던 아랫배는 이끼가 끼었다
  const position = painted.getAttribute('position') as THREE.BufferAttribute
  const color = painted.getAttribute('color') as THREE.BufferAttribute
  const moss = new THREE.Color('#4f6a4a')
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < -1.5) color.setXYZ(i, moss.r, moss.g, moss.b)
  }
  parts.push(painted)
  parts.push(paint(disc(1, 0, -0.02, 0, 7.3, 2.2, 18), '#7a5a3c'))
  parts.push(paint(new THREE.BoxGeometry(3.0, 1.6, 3.4), '#5a3f28', at(-5.2, 0.8, 0)))
  parts.push(paint(new THREE.BoxGeometry(3.3, 0.14, 3.7), '#7a5a3c', at(-5.2, 1.66, 0)))
  parts.push(paint(tube([6.6, 0.1, 0], [10.4, 1.7, 0], 0.14, 0.07, 6), '#4a3320'))
  // 부러진 돛대와 걸린 윗토막
  parts.push(paint(tube([0.5, 0, 0], [0.9, 6.4, 0.3], 0.24, 0.17, 7), '#4a3320'))
  parts.push(paint(tube([0.9, 6.4, 0.3], [3.4, 5.1, 1.5], 0.15, 0.09, 6), '#4a3320'))
  parts.push(paint(tube([0.2, 4.6, -2.3], [1.2, 4.9, 2.3], 0.09, 0.09, 5), '#5a3f28'))
  parts.push(paint(new THREE.BoxGeometry(0.06, 2.5, 3.5), '#d9d2bf', at(0.72, 3.4, 0, 0.21)))
  parts.push(paint(new THREE.BoxGeometry(0.06, 1.0, 1.3), '#c9c0aa', at(0.6, 1.75, -0.9, 0.21)))
  for (const x of [-2.5, 0.5, 3.5]) parts.push(paint(new THREE.SphereGeometry(0.2, 6, 5), '#2a1e14', at(x, -0.75, -2.12)))
  const merged = merge(parts)
  // 강 쪽으로 기울고 뱃머리가 들렸다
  merged.rotateX(-0.3)
  merged.rotateZ(0.09)
  merged.translate(0, 1.15, 0)
  merged.computeBoundingSphere()
  return merged
}

// ── 지평선의 먼 실루엣 ──────────────────────────────────────

/** 해 쪽(뒤-왼쪽 위)에서 받는 빛 — 조명 없는 재질로 그리는 먼 산에 음영을 굽는다 */
const BACKDROP_LIGHT = new THREE.Vector3(-0.88, 0.44, -0.17).normalize()

function bakeShade(
  g: Part, ambient = 0.7,
  colorAt?: (x: number, y: number, z: number, out: THREE.Color) => void,
) {
  const position = g.getAttribute('position') as THREE.BufferAttribute
  const normal = g.getAttribute('normal') as THREE.BufferAttribute
  const existing = g.getAttribute('color') as THREE.BufferAttribute | undefined
  const colors = new Float32Array(position.count * 3)
  const c = new THREE.Color()
  for (let i = 0; i < position.count; i++) {
    if (colorAt) colorAt(position.getX(i), position.getY(i), position.getZ(i), c)
    else if (existing) c.setRGB(existing.getX(i), existing.getY(i), existing.getZ(i))
    const lit = ambient + (1 - ambient) * Math.max(
      0, normal.getX(i) * BACKDROP_LIGHT.x + normal.getY(i) * BACKDROP_LIGHT.y + normal.getZ(i) * BACKDROP_LIGHT.z,
    )
    colors[i * 3] = c.r * lit
    colors[i * 3 + 1] = c.g * lit
    colors[i * 3 + 2] = c.b * lit
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.deleteAttribute('uv')
  return g
}

/** 먼 후지산 — 오목한 능선, 들쭉날쭉한 만년설, 발치의 푸른 산줄기 */
export function createFujiGeometry() {
  const H = 78, BASE = 150, TOP = 10
  const points: THREE.Vector2[] = []
  for (let i = 0; i <= 16; i++) {
    const t = i / 16
    points.push(new THREE.Vector2(TOP + (BASE - TOP) * Math.pow(1 - t, 2.2), H * t))
  }
  const rock = new THREE.Color('#5a7396'), foot = new THREE.Color('#6d8aa8'), snow = new THREE.Color('#f8fbff')
  const cone = bakeShade(new THREE.LatheGeometry(points, 40).toNonIndexed(), 0.74, (x, y, z, out) => {
    const angle = Math.atan2(z, x)
    const line = H * (0.56 + 0.06 * Math.sin(angle * 9) + 0.04 * Math.sin(angle * 23 + 1.3))
    if (y > line) out.copy(snow)
    else out.copy(foot).lerp(rock, Math.min(1, y / (H * 0.4)))
  })
  const parts: Part[] = [cone, bakeShade(paint(disc(TOP, 0, H - 0.4, 0), '#e6edf5'), 0.9)]
  for (const [x, z, r, h] of [[-120, 60, 70, 15], [-60, 130, 80, 18], [70, 120, 90, 14], [-150, -40, 60, 12], [140, 40, 70, 16]] as const) {
    const hill = new THREE.SphereGeometry(r, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed()
    hill.scale(1, h / r, 0.7)
    hill.translate(x, 0, z)
    parts.push(bakeShade(hill, 0.78, (_x, _y, _z, out) => out.set('#4c6a8a')))
  }
  return merge(parts)
}

/** 연기를 뿜는 먼 화산 — 보는 쪽(-X, +Z)으로 용암이 흘러내린다 */
export function createVolcanoBackdropGeometry() {
  const body: Part[] = [], glow: Part[] = []
  const toward = Math.atan2(0.43, -0.9)
  volcanoParts(body, glow, 0, 0, 118, 80, [toward - 0.5, toward + 0.15, toward + 0.95], 0.86)
  // 연기 기둥 — 올라가며 커지고 바람에 밀린다
  for (let i = 0; i < 7; i++) {
    const tint = new THREE.Color('#6a3f30').lerp(new THREE.Color('#5d5560'), Math.min(1, i / 3))
    body.push(paint(new THREE.IcosahedronGeometry(9 + i * 3.4, 1), tint, at(i * i * 1.1, 84 + i * 12, -i * 4)))
  }
  const parts = body.map(part => bakeShade(part, 0.62))
  for (const part of glow) part.deleteAttribute('uv')
  return merge([...parts, ...glow])
}

/** 먼 남산과 타워 — 어두운 산등성이의 산책로 불빛, 불 밝힌 전망대 */
export function createNamsanGeometry() {
  const random = seeded(63)
  const parts: Part[] = []
  const HILL = 24, R = 130
  const hill = new THREE.SphereGeometry(R, 20, 6, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed()
  hill.scale(1, HILL / R, 0.75)
  parts.push(bakeShade(hill, 0.8, (_x, _y, _z, out) => out.set('#101c24')))
  for (const [x, z, r, h] of [[-110, 50, 70, 12], [100, 60, 80, 14]] as const) {
    const ridge = new THREE.SphereGeometry(r, 14, 5, 0, Math.PI * 2, 0, Math.PI / 2).toNonIndexed()
    ridge.scale(1, h / r, 0.7)
    ridge.translate(x, 0, z)
    parts.push(bakeShade(ridge, 0.8, (_x, _y, _z, out) => out.set('#0d1820')))
  }
  // 산책로 불빛 — 보는 쪽 비탈에 흩어진다
  for (let i = 0; i < 46; i++) {
    const a = Math.PI * (0.55 + random() * 0.75)
    const k = 0.25 + random() * 0.7
    const x = Math.cos(a) * R * k, z = Math.sin(a) * R * 0.75 * k
    const y = HILL * Math.sqrt(Math.max(0, 1 - k * k)) + 0.6
    parts.push(paint(new THREE.BoxGeometry(1.1, 1.1, 1.1), i % 5 === 0 ? '#bcd8ff' : WARM_LIGHT, at(x, y, z)))
  }
  // 타워
  parts.push(paint(new THREE.CylinderGeometry(1.5, 2.4, 26, 8), '#c9d2ea', at(0, HILL + 13, 0)))
  parts.push(paint(new THREE.CylinderGeometry(5.0, 3.6, 4.2, 12), '#6fe0ff', at(0, HILL + 28, 0)))
  parts.push(paint(new THREE.CylinderGeometry(5.3, 5.3, 0.7, 12), '#ffffff', at(0, HILL + 30.4, 0)))
  parts.push(paint(new THREE.CylinderGeometry(0.45, 1.1, 18, 6), '#e8ecf8', at(0, HILL + 39.5, 0)))
  for (const y of [34, 40, 46]) parts.push(paint(new THREE.CylinderGeometry(0.9, 0.9, 1.0, 6), '#ff5a4a', at(0, HILL + y, 0)))
  parts.push(paint(new THREE.SphereGeometry(1.1, 8, 6), '#ff3b30', at(0, HILL + 49, 0)))
  return merge(parts)
}
