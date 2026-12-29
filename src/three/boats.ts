import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * 보트 모양 — 레이싱 셸 말고도 나무 스키프·곤돌라·오리배·백조 보트·바이킹선·용선.
 *
 * 사람·시트·발판·리거·노의 자리는 모든 보트가 같다(rig.ts). 여기서는 선체와 장식만 만든다.
 * 셸이 아닌 보트는 속이 빈 U자 단면의 열린 선체다 — 뱃전이 시트보다 높고 바닥은 시트 레일보다 낮다.
 *
 * 좌표계는 rig.ts와 같다: 진행 방향 = +X(뱃머리), 위 = +Y, 좌우 = ±Z, 수면이 y≈0.
 * 지오메트리는 재질별로 세 묶음으로 돌려준다 — hull(고른 선체 색), trim(선체 색에 딸린 밝은 색),
 * detail(부리·눈·나무처럼 색이 정해진 것, 정점 색).
 *
 * 노가 뱃전을 넘는 구간(x ≈ -1.7 ~ 0.1, 높이 0.53m 위)에는 뱃전 위로 솟는 장식을 두지 않는다.
 */
export type BoatShape = 'shell' | 'skiff' | 'gondola' | 'duck' | 'swan' | 'viking' | 'dragon'
export type OpenBoatShape = Exclude<BoatShape, 'shell'>
/** 고르는 화면에 늘어놓는 순서 (값이 오르는 순서 — wallet.ts의 BOATS와 같다) */
export const BOAT_SHAPES: readonly BoatShape[] = ['shell', 'skiff', 'duck', 'swan', 'gondola', 'viking', 'dragon']

export interface HullSpec {
  length: number
  /** 선체 중심의 x — 사람 자리는 고정이라 선체를 앞뒤로 민다 */
  offsetX: number
  /** 가장 넓은 곳의 반폭 */
  beam: number
  /** 선체 가운데의 뱃전 높이, 용골 높이(물속이라 음수), 안쪽 바닥 높이 */
  gunwale: number
  keel: number
  floor: number
  /** 뱃머리·선미에서 뱃전이 들리는 높이 */
  bowRise: number
  sternRise: number
  /** 위에서 본 통통함 — 클수록 끝이 뭉툭하다 */
  fullness: number
  /** 선미가 잘려 평평한 판(트랜섬)일 때 그 폭의 비율. 0이면 선미도 뾰족하다 */
  transom: number
  /** 뱃전 두께 */
  wall: number
}

export const HULL_SPECS: Record<OpenBoatShape, HullSpec> = {
  skiff: { length: 5.4, offsetX: 0.25, beam: 0.44, gunwale: 0.30, keel: -0.09, floor: 0.10, bowRise: 0.24, sternRise: 0.08, fullness: 0.62, transom: 0.62, wall: 0.035 },
  gondola: { length: 8.6, offsetX: 0.1, beam: 0.36, gunwale: 0.25, keel: -0.07, floor: 0.09, bowRise: 0.55, sternRise: 0.5, fullness: 0.55, transom: 0, wall: 0.03 },
  duck: { length: 4.2, offsetX: 0.15, beam: 0.56, gunwale: 0.30, keel: -0.10, floor: 0.10, bowRise: 0.10, sternRise: 0.16, fullness: 0.85, transom: 0, wall: 0.04 },
  swan: { length: 4.8, offsetX: 0.2, beam: 0.50, gunwale: 0.30, keel: -0.10, floor: 0.10, bowRise: 0.14, sternRise: 0.20, fullness: 0.80, transom: 0, wall: 0.04 },
  viking: { length: 7.6, offsetX: 0.1, beam: 0.48, gunwale: 0.30, keel: -0.10, floor: 0.10, bowRise: 0.75, sternRise: 0.36, fullness: 0.60, transom: 0, wall: 0.035 },
  dragon: { length: 8.8, offsetX: 0.1, beam: 0.32, gunwale: 0.25, keel: -0.08, floor: 0.09, bowRise: 0.30, sternRise: 0.30, fullness: 0.50, transom: 0, wall: 0.03 },
}

/** 선체의 선도(線圖) — t는 선미 0 ~ 뱃머리 1 */
export interface HullLine {
  x(t: number): number
  halfWidth(t: number): number
  gunwale(t: number): number
  keel(t: number): number
  floor(t: number): number
  readonly bowX: number
  readonly sternX: number
}

const clamp01 = (v: number) => Math.max(0, Math.min(1, v))

export function hullLine(spec: HullSpec): HullLine {
  /** 0(끝) ~ 1(가운데). 트랜섬이 있으면 선미 쪽은 0까지 줄지 않는다 */
  const station = (t: number, power: number) => {
    const p = Math.pow(Math.sin(clamp01(t) * Math.PI), power)
    return t < 0.5 ? spec.transom + (1 - spec.transom) * p : p
  }
  const gunwale = (t: number) => {
    const s = clamp01(t) * 2 - 1
    return spec.gunwale + (s > 0 ? spec.bowRise : spec.sternRise) * Math.abs(s * s * s)
  }
  // 양 끝으로 갈수록 선체가 얕아져 용골이 들린다
  const keel = (t: number) => gunwale(t) - (spec.gunwale - spec.keel) * (0.25 + 0.75 * station(t, 0.7))
  return {
    x: t => spec.offsetX + (clamp01(t) - 0.5) * spec.length,
    halfWidth: t => 0.012 + spec.beam * station(t, spec.fullness),
    gunwale,
    keel,
    floor: t => Math.min(gunwale(t) - 0.04, Math.max(spec.floor, keel(t) + spec.wall)),
    bowX: spec.offsetX + spec.length / 2,
    sternX: spec.offsetX - spec.length / 2,
  }
}

/** 보트 좌표 x에서의 뱃전 — 리거가 뱃전에서 뻗어 나가도록 rig.ts가 쓴다 */
export function gunwaleAt(spec: HullSpec, x: number) {
  const line = hullLine(spec)
  const t = (x - line.sternX) / spec.length
  return { y: line.gunwale(t), halfWidth: line.halfWidth(t) }
}

/**
 * 추격 카메라(보트 뒤 11.5m, 높이 2.65m)에서 로어의 엉덩이를 잇는 시선의 높이.
 * 선미 장식이 이 선을 넘으면 화면 한가운데의 로어를 가린다 — 선미는 이 아래로만 꾸민다.
 */
export function sternSightline(x: number) {
  return 2.65 - 2.33 * ((x + 11.5) / 11.5)
}

type Part = THREE.BufferGeometry
type P3 = readonly [number, number, number]

const UP = new THREE.Vector3(0, 1, 0)
const _quaternion = new THREE.Quaternion()

/** 합칠 수 있게 비인덱스로 바꾸고 uv를 뗀다 */
function plain(geometry: Part): Part {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  if (g !== geometry) geometry.dispose()
  g.deleteAttribute('uv')
  return g
}

/** 정해진 색을 정점에 굽는다 (detail 묶음) */
function colored(geometry: Part, color: THREE.ColorRepresentation): Part {
  const g = plain(geometry)
  const c = new THREE.Color(color)
  const count = g.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  return g
}

function merged(parts: Part[]): Part | null {
  if (parts.length === 0) return null
  const out = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  if (!out) return null
  out.computeBoundingBox()
  out.computeBoundingSphere()
  return out
}

function tube(from: P3, to: P3, r0: number, r1 = r0, sides = 6): Part {
  const a = new THREE.Vector3(from[0], from[1], from[2])
  const direction = new THREE.Vector3(to[0], to[1], to[2]).sub(a)
  const length = direction.length()
  const g = new THREE.CylinderGeometry(r1, r0, length, sides)
  g.applyQuaternion(_quaternion.setFromUnitVectors(UP, direction.normalize()))
  g.translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2)
  return g
}

/** 점들을 잇는 굽은 관 — 마디마다 공을 넣어 꺾인 틈이 보이지 않는다 (목·꼬리·선수재) */
function chain(points: readonly P3[], r0: number, r1: number, sides = 8): Part[] {
  const parts: Part[] = []
  const n = points.length - 1
  for (let i = 0; i < n; i++) {
    const ra = r0 + (r1 - r0) * (i / n), rb = r0 + (r1 - r0) * ((i + 1) / n)
    parts.push(tube(points[i]!, points[i + 1]!, ra, rb, sides))
    if (i > 0) parts.push(ball(points[i]!, ra))
  }
  return parts
}

function ball(at: P3, r: number, sx = 1, sy = 1, sz = 1): Part {
  const g = new THREE.SphereGeometry(r, 12, 9)
  g.scale(sx, sy, sz)
  g.translate(at[0], at[1], at[2])
  return g
}

function box(w: number, h: number, d: number, at: P3, rz = 0, ry = 0): Part {
  const g = new THREE.BoxGeometry(w, h, d)
  if (rz) g.rotateZ(rz)
  if (ry) g.rotateY(ry)
  g.translate(at[0], at[1], at[2])
  return g
}

function cone(r: number, h: number, at: P3, rz = 0, rx = 0, sides = 8): Part {
  const g = new THREE.ConeGeometry(r, h, sides)
  if (rx) g.rotateX(rx)
  if (rz) g.rotateZ(rz)
  g.translate(at[0], at[1], at[2])
  return g
}

const SECTIONS = 28
/** 바깥 껍질: 한쪽 뱃전 → 용골 → 반대쪽 뱃전 */
const OUTER = 9
const RING = OUTER + 4
/** 단면의 둥글기 — 1보다 작으면 바닥이 평평하고 옆이 선 상자꼴에 가까워진다 */
const BILGE = 0.75

/** 바깥 껍질 위의 한 점. a는 뱃전에서 용골 쪽으로 돈 각(0 = +Z 뱃전, π/2 = 용골, π = -Z 뱃전) */
function skinPoint(line: HullLine, t: number, a: number, out = 0): P3 {
  const w = line.halfWidth(t) + out
  const g = line.gunwale(t), k = line.keel(t)
  return [line.x(t), g - (g - k + out) * Math.pow(Math.sin(a), BILGE), w * Math.cos(a)]
}

/**
 * 속이 빈 열린 선체. 단면은 U자 — 바깥 껍질(뱃전 → 용골 → 뱃전)과 안쪽 벽·바닥이 한 고리를 이룬다.
 * 양 끝은 바깥 윤곽을 채운 판으로 막는다 (트랜섬은 실제로 판이고, 뾰족한 끝은 판이 점에 가깝다).
 */
export function createOpenHullGeometry(spec: HullSpec) {
  const line = hullLine(spec)
  const positions: number[] = []
  const indices: number[] = []
  for (let i = 0; i < SECTIONS; i++) {
    const t = i / (SECTIONS - 1)
    const x = line.x(t), w = line.halfWidth(t), g = line.gunwale(t), f = line.floor(t)
    const inner = Math.max(w * 0.45, w - spec.wall)
    // 고리의 순서: +Z 뱃전 → 안쪽 벽 → 바닥 → -Z 뱃전 → 바깥 껍질을 돌아 +Z 뱃전으로
    positions.push(x, g, w, x, g, inner, x, f, inner * 0.84, x, f, -inner * 0.84, x, g, -inner)
    for (let j = OUTER - 1; j >= 1; j--) positions.push(...skinPoint(line, t, (j / (OUTER - 1)) * Math.PI))
  }
  for (let i = 0; i < SECTIONS - 1; i++) {
    for (let j = 0; j < RING; j++) {
      const next = (j + 1) % RING
      const a = i * RING + j, b = i * RING + next, c = (i + 1) * RING + j, d = (i + 1) * RING + next
      indices.push(a, c, b, b, c, d)
    }
  }
  const loft = new THREE.BufferGeometry()
  loft.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  loft.setIndex(indices)
  loft.computeVertexNormals()
  const parts: Part[] = [plain(loft)]

  // 끝판: 바깥 윤곽(뱃전 → 용골 → 뱃전)을 부채꼴로 채운다. 안팎 양면
  for (const t of [0, 1]) {
    const x = line.x(t)
    const center: P3 = [x, (line.gunwale(t) + line.keel(t)) / 2, 0]
    const cap: number[] = []
    for (let j = 0; j < OUTER - 1; j++) {
      const p = skinPoint(line, t, (j / (OUTER - 1)) * Math.PI)
      const q = skinPoint(line, t, ((j + 1) / (OUTER - 1)) * Math.PI)
      cap.push(...center, ...p, ...q, ...center, ...q, ...p)
    }
    const plate = new THREE.BufferGeometry()
    plate.setAttribute('position', new THREE.Float32BufferAttribute(cap, 3))
    plate.computeVertexNormals()
    parts.push(plate)
  }
  const hull = mergeGeometries(parts, false)!
  for (const part of parts) part.dispose()
  hull.computeBoundingBox()
  hull.computeBoundingSphere()
  return hull
}

/** 뱃전을 따라 도는 테 (양쪽) */
function gunwaleRails(spec: HullSpec, line: HullLine, radius: number): Part[] {
  const parts: Part[] = []
  const STEPS = 26
  for (const side of [1, -1]) {
    const point = (i: number): P3 => {
      const t = 0.015 + (i / STEPS) * 0.97
      return [line.x(t), line.gunwale(t) + 0.004, side * Math.max(0.006, line.halfWidth(t) - spec.wall * 0.5)]
    }
    for (let i = 0; i < STEPS; i++) parts.push(tube(point(i), point(i + 1), radius, radius, 5))
  }
  return parts
}

/** 바깥 껍질을 따라 도는 띠 — 판자를 겹쳐 댄 배의 이음매, 혹은 색 띠. depth는 뱃전에서 용골 쪽으로 내려간 정도(0~1) */
function strakes(line: HullLine, depth: number, radius: number, from = 0.04, to = 0.96): Part[] {
  const parts: Part[] = []
  const STEPS = 22
  for (const side of [1, -1]) {
    const a = side > 0 ? (depth * Math.PI) / 2 : Math.PI - (depth * Math.PI) / 2
    const point = (i: number) => skinPoint(line, from + (i / STEPS) * (to - from), a, radius * 0.4)
    for (let i = 0; i < STEPS; i++) parts.push(tube(point(i), point(i + 1), radius, radius, 4))
  }
  return parts
}

/** 안쪽 바닥에 깐 마루 */
function floorboards(spec: HullSpec, line: HullLine): Part {
  const positions: number[] = []
  const indices: number[] = []
  const STEPS = 18
  for (let i = 0; i <= STEPS; i++) {
    const t = 0.12 + (i / STEPS) * 0.76
    const half = Math.max(0.01, line.halfWidth(t) - spec.wall) * 0.8
    positions.push(line.x(t), line.floor(t) + 0.012, half, line.x(t), line.floor(t) + 0.012, -half)
    if (i < STEPS) {
      const a = i * 2
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

/** 뱃머리(from < to) 또는 선미를 덮는 갑판 — 가운데가 살짝 볼록하다 */
function deck(spec: HullSpec, line: HullLine, from: number, to: number): Part {
  const positions: number[] = []
  const indices: number[] = []
  const STEPS = 8
  for (let i = 0; i <= STEPS; i++) {
    const t = from + (i / STEPS) * (to - from)
    const half = Math.max(0.006, line.halfWidth(t) - spec.wall * 0.4)
    const y = line.gunwale(t) + 0.006
    positions.push(line.x(t), y, half, line.x(t), y + half * 0.16, 0, line.x(t), y, -half)
    if (i < STEPS) {
      const a = i * 3
      indices.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  return g
}

const WOOD = '#8a6a48'
const WOOD_DARK = '#5e452e'
const STEEL = '#cfd6dc'
const GOLD = '#e0b04a'
const BEAK = '#f39a2b'

export interface BoatModel {
  hull: Part
  trim: Part | null
  detail: Part | null
}

/** 셸이 아닌 보트 한 척의 선체와 장식 */
export function createBoatModel(shape: OpenBoatShape): BoatModel {
  const spec = HULL_SPECS[shape]
  const line = hullLine(spec)
  const hull: Part[] = [createOpenHullGeometry(spec)]
  const trim: Part[] = gunwaleRails(spec, line, spec.wall * 0.75).map(plain)
  const detail: Part[] = [colored(floorboards(spec, line), WOOD)]
  const H = (...parts: Part[]) => { for (const part of parts) hull.push(plain(part)) }
  const T = (...parts: Part[]) => { for (const part of parts) trim.push(plain(part)) }
  const D = (color: string, ...parts: Part[]) => { for (const part of parts) detail.push(colored(part, color)) }
  const { bowX, sternX } = line
  const bowY = line.gunwale(1), sternY = line.gunwale(0)
  // 시트 레일을 받치는 단 — 바닥이 레일(y=0.19)보다 낮다
  D(WOOD_DARK, box(0.86, 0.18 - spec.floor, 0.34, [-0.04, (0.18 + spec.floor) / 2, 0]))

  /** 뱃전 위의 한 점 (x에서) */
  const rim = (x: number, side: number, out = 0, up = 0): P3 => {
    const t = (x - sternX) / spec.length
    return [x, line.gunwale(t) + up, side * (line.halfWidth(t) + out)]
  }

  switch (shape) {
    case 'skiff': {
      H(...strakes(line, 0.38, 0.012), ...strakes(line, 0.72, 0.012))
      // 가로 걸친 널(앞·뒤)과 선미판 위의 테
      for (const x of [1.55, -1.85]) {
        const t = (x - sternX) / spec.length
        D(WOOD, box(0.26, 0.03, (line.halfWidth(t) - spec.wall) * 2, [x, line.gunwale(t) - 0.075, 0]))
      }
      T(box(0.05, 0.05, line.halfWidth(0) * 2, [sternX + 0.01, sternY + 0.005, 0]))
      // 뱃머리의 선수재와 밧줄 고리
      T(tube([bowX - 0.03, line.keel(1), 0], [bowX + 0.02, bowY + 0.1, 0], 0.028, 0.022, 6))
      D(STEEL, new THREE.TorusGeometry(0.035, 0.008, 5, 10).translate(bowX - 0.12, bowY + 0.035, 0))
      break
    }
    case 'gondola': {
      T(...strakes(line, 0.3, 0.011))
      // 뱃머리의 쇠 장식(페로): 위가 도끼날처럼 넓고 앞으로 빗살 여섯이 난다
      D(STEEL, box(0.07, 0.66, 0.014, [bowX + 0.02, bowY + 0.3, 0], -0.12))
      D(STEEL, box(0.3, 0.17, 0.014, [bowX + 0.12, bowY + 0.66, 0], -0.2))
      for (let i = 0; i < 6; i++) D(STEEL, box(0.15, 0.03, 0.014, [bowX + 0.11, bowY + 0.1 + i * 0.075, 0]))
      // 선미의 말려 올라간 끝
      T(...chain([[sternX + 0.06, sternY - 0.02, 0], [sternX - 0.08, sternY + 0.14, 0], [sternX - 0.05, sternY + 0.26, 0], [sternX + 0.06, sternY + 0.3, 0]], 0.03, 0.014, 6))
      // 뱃머리와 선미의 덮개 갑판, 그 위의 금빛 장식
      H(deck(spec, line, 0.84, 1), deck(spec, line, 0, 0.12))
      D(GOLD, ball([bowX - 0.75, line.gunwale(0.91) + 0.06, 0], 0.045), ball([sternX + 0.62, line.gunwale(0.07) + 0.06, 0], 0.045))
      break
    }
    case 'duck': {
      H(deck(spec, line, 0.7, 1), deck(spec, line, 0, 0.16))
      // 목과 머리 — 뱃머리 갑판에서 솟는다. 오리는 앞(+X)을 본다
      const head: P3 = [bowX - 0.2, 1.3, 0]
      H(...chain([[bowX - 0.62, bowY - 0.02, 0], [bowX - 0.44, 0.7, 0], [bowX - 0.3, 1.08, 0]], 0.2, 0.15, 10))
      H(ball(head, 0.25, 1.08, 1, 1))
      D(BEAK, ball([head[0] + 0.27, head[1] - 0.05, 0], 0.15, 1.25, 0.4, 0.95))
      for (const side of [1, -1]) {
        D('#ffffff', ball([head[0] + 0.12, head[1] + 0.09, side * 0.18], 0.055))
        D('#15181c', ball([head[0] + 0.155, head[1] + 0.095, side * 0.205], 0.028))
        // 접은 날개 — 선체 옆구리에 붙는다 (노가 넘는 뱃전 위로는 솟지 않는다)
        H(ball([-0.35, 0.19, side * spec.beam], 1, 1.15, 0.2, 0.075).rotateZ(-0.08))
      }
      // 치켜든 꼬리
      H(cone(0.18, 0.4, [sternX + 0.12, sternY + 0.1, 0], 0.75, 0, 10))
      break
    }
    case 'swan': {
      H(deck(spec, line, 0.7, 1), deck(spec, line, 0, 0.2))
      // S자로 굽은 긴 목
      const head: P3 = [bowX - 0.05, 1.56, 0]
      H(...chain([
        [bowX - 0.62, bowY - 0.02, 0], [bowX - 0.28, 0.6, 0], [bowX - 0.2, 0.95, 0], [bowX - 0.42, 1.28, 0],
        [bowX - 0.34, 1.52, 0], [head[0] - 0.08, head[1] + 0.02, 0],
      ], 0.15, 0.085, 10))
      H(ball(head, 0.12, 1.35, 1, 0.95))
      D(BEAK, cone(0.06, 0.26, [head[0] + 0.26, head[1] - 0.06, 0], -Math.PI / 2 - 0.25, 0, 6))
      D('#15181c', ball([head[0] + 0.13, head[1] + 0.03, 0], 0.055, 1.1, 0.8, 1.2))
      for (const side of [1, -1]) {
        D('#15181c', ball([head[0] + 0.06, head[1] + 0.045, side * 0.085], 0.022))
        H(ball([-0.25, 0.2, side * spec.beam], 1, 1.35, 0.2, 0.07).rotateZ(-0.08))
        // 선미 쪽으로 들린 깃 끝 — 노가 지나는 구간 뒤, 카메라 시선 아래에 둔다
        for (const dx of [0, 0.24]) {
          const at = rim(sternX + 0.5 + dx, side, -0.02, 0.08)
          H(cone(0.085, 0.36, at, 0.95, 0, 6))
        }
      }
      H(cone(0.12, 0.36, [sternX + 0.08, sternY + 0.08, 0], 1.0, 0, 8))
      break
    }
    case 'viking': {
      H(...strakes(line, 0.3, 0.013), ...strakes(line, 0.55, 0.013), ...strakes(line, 0.8, 0.013))
      // 높이 솟아 안으로 말린 선수재와 선미재
      H(...chain([
        [bowX - 0.06, bowY - 0.1, 0], [bowX + 0.14, bowY + 0.4, 0], [bowX + 0.12, bowY + 0.78, 0],
        [bowX - 0.06, bowY + 0.94, 0], [bowX - 0.2, bowY + 0.8, 0],
      ], 0.07, 0.035, 8))
      D(GOLD, ball([bowX - 0.2, bowY + 0.78, 0], 0.07, 1.2, 1, 0.8))
      H(...chain([
        [sternX + 0.06, sternY - 0.1, 0], [sternX - 0.1, sternY + 0.12, 0], [sternX - 0.08, sternY + 0.25, 0],
        [sternX + 0.04, sternY + 0.29, 0],
      ], 0.07, 0.035, 8))
      // 뱃전에 건 둥근 방패 — 노가 넘는 구간은 비운다
      const paints = ['#b8322a', '#e8c25a', '#2f5d8a', '#f2efe6']
      ;[0.8, 1.5, 2.2, 2.9, -2.0, -2.7].forEach((x, index) => {
        for (const side of [1, -1]) {
          const at = rim(x, side, 0.035, -0.03)
          const shield = new THREE.CylinderGeometry(0.2, 0.2, 0.035, 14).rotateX(Math.PI / 2).translate(at[0], at[1], at[2])
          D(paints[index % paints.length]!, shield)
          D(STEEL, ball([at[0], at[1], at[2] + side * 0.03], 0.05, 1, 1, 0.6))
        }
      })
      break
    }
    case 'dragon': {
      // 옆구리의 비늘 띠와 뱃전의 등지느러미
      T(...strakes(line, 0.42, 0.016, 0.08, 0.93))
      for (const x of [0.6, 1.1, 1.6, 2.1, 2.6, 3.1, 3.6, -2.0, -2.5, -3.0, -3.5]) {
        for (const side of [1, -1]) {
          const at = rim(x, side, -spec.wall * 0.5, 0.05)
          T(cone(0.05, 0.13, at, 0, 0, 4))
        }
      }
      H(deck(spec, line, 0.88, 1), deck(spec, line, 0, 0.1))
      // 목과 머리 — 입을 벌리고 앞을 본다
      const neck: P3[] = [[bowX - 0.42, bowY - 0.04, 0], [bowX - 0.1, bowY + 0.3, 0], [bowX + 0.12, bowY + 0.58, 0]]
      H(...chain(neck, 0.13, 0.1, 9))
      const hx = bowX + 0.3, hy = bowY + 0.68
      H(ball([hx, hy, 0], 0.17, 1.45, 0.95, 0.95))
      H(box(0.34, 0.11, 0.2, [hx + 0.34, hy - 0.01, 0], 0.06))
      H(box(0.3, 0.05, 0.17, [hx + 0.3, hy - 0.17, 0], -0.28))
      D('#b8322a', box(0.24, 0.03, 0.12, [hx + 0.28, hy - 0.11, 0], -0.12))
      for (const side of [1, -1]) {
        D('#ffffff', ball([hx + 0.1, hy + 0.08, side * 0.14], 0.045))
        D('#15181c', ball([hx + 0.13, hy + 0.085, side * 0.165], 0.022))
        // 뿔과 수염
        D(GOLD, cone(0.035, 0.3, [hx - 0.14, hy + 0.24, side * 0.09], 0.75, 0, 6))
        D(GOLD, tube([hx + 0.46, hy - 0.02, side * 0.1], [hx + 0.72, hy + 0.1, side * 0.2], 0.012, 0.006, 4))
        D('#ffffff', cone(0.018, 0.07, [hx + 0.42, hy - 0.09, side * 0.07], Math.PI, 0, 4))
      }
      // 목덜미의 갈기
      for (let i = 0; i < 3; i++) T(cone(0.06, 0.22, [bowX - 0.34 + i * 0.2, bowY + 0.22 + i * 0.26, 0], 0.9, 0, 4))
      // 치켜든 꼬리와 꼬리지느러미
      H(...chain([[sternX + 0.36, sternY - 0.04, 0], [sternX + 0.04, sternY + 0.16, 0], [sternX - 0.14, sternY + 0.32, 0], [sternX - 0.2, sternY + 0.44, 0]], 0.1, 0.03, 8))
      T(cone(0.1, 0.22, [sternX - 0.21, sternY + 0.52, 0], 0.2, 0, 4).scale(1, 1, 0.35))
      break
    }
  }
  return { hull: merged(hull)!, trim: merged(trim), detail: merged(detail) }
}
