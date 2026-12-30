import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

/**
 * 사막·남극·아마존의 소품과 랜드마크 모델.
 * 전부 정점 색을 구운 지오메트리 하나로 돌려준다 — world.ts가 vertexColors 재질 하나로 그린다 (드로 콜 1).
 * 로컬 좌표: +X가 진행 방향, +Z가 강에서 멀어지는 쪽, 원점이 땅.
 */

export type Part = THREE.BufferGeometry

export function paint(geometry: Part, color: THREE.ColorRepresentation, transform?: (g: Part) => void) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry
  if (g !== geometry) geometry.dispose()
  transform?.(g)
  const c = new THREE.Color(color)
  const count = g.getAttribute('position').count
  const colors = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    colors[i * 3] = c.r
    colors[i * 3 + 1] = c.g
    colors[i * 3 + 2] = c.b
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  // 합칠 때 속성 구성이 같아야 한다 — uv는 쓰지 않는다
  g.deleteAttribute('uv')
  return g
}

export function merge(parts: Part[]) {
  const merged = mergeGeometries(parts, false)
  for (const part of parts) part.dispose()
  if (!merged) return new THREE.BufferGeometry()
  merged.computeBoundingSphere()
  return merged
}

export function at(x: number, y: number, z: number, ry = 0, rz = 0, rx = 0) {
  return (g: Part) => {
    if (rx) g.rotateX(rx)
    if (rz) g.rotateZ(rz)
    if (ry) g.rotateY(ry)
    g.translate(x, y, z)
  }
}

/** 이미 칠한 지오메트리를 옮겨 붙인다 (같은 모델을 여러 번 놓을 때) */
export function placed(source: Part, x: number, y: number, z: number, ry = 0, scale = 1) {
  const g = source.clone()
  if (scale !== 1) g.scale(scale, scale, scale)
  if (ry) g.rotateY(ry)
  g.translate(x, y, z)
  return g
}

export function seeded(seed: number) {
  let state = seed >>> 0
  return () => {
    state += 0x6d2b79f5
    let n = state
    n = Math.imul(n ^ (n >>> 15), n | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

/** 각진 덩어리(바위·얼음): 정이십면체의 정점을 불규칙하게 밀고 당긴다 */
export function chunk(radius: number, seed: number, detail = 1) {
  const g = new THREE.IcosahedronGeometry(radius, detail)
  const position = g.getAttribute('position') as THREE.BufferAttribute
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    // 같은 자리의 정점은 같은 값을 받아야 면이 벌어지지 않는다
    const k = 0.78 + 0.44 * Math.abs(Math.sin(x * 12.9898 / radius + y * 78.233 / radius + z * 37.719 / radius + seed) * 43758.5453 % 1)
    position.setXYZ(i, x * k, y * k, z * k)
  }
  g.computeVertexNormals()
  return g
}

/**
 * (x, y)를 강 쪽(-Z)에서 들여다봤을 때 처음 만나는 겉면. z와, 그 삼각형의 첫 정점 번호를 돌려준다.
 * 그 자리에 아무것도 없으면 null. parts는 paint()를 거친(인덱스 없는) 지오메트리여야 한다.
 */
export function frontFace(parts: readonly Part[], x: number, y: number): { z: number; part: number; vertex: number } | null {
  let front: { z: number; part: number; vertex: number } | null = null
  for (let n = 0; n < parts.length; n++) {
    const a = (parts[n]!.getAttribute('position') as THREE.BufferAttribute).array as ArrayLike<number>
    for (let i = 0; i + 8 < a.length; i += 9) {
      const ax = a[i]!, ay = a[i + 1]!, bx = a[i + 3]!, by = a[i + 4]!, cx = a[i + 6]!, cy = a[i + 7]!
      const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
      if (Math.abs(d) < 1e-9) continue
      const u = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d
      const v = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d
      if (u < 0 || v < 0 || u + v > 1) continue
      const z = u * a[i + 2]! + v * a[i + 5]! + (1 - u - v) * a[i + 8]!
      if (!front || z < front.z) front = { z, part: n, vertex: i / 3 }
    }
  }
  return front
}

/** 절벽을 타고 내려오는 줄기의 옆모습: 위에서 아래로 내려가며 높이마다 줄기 앞면이 놓일 z */
export type CliffProfile = { y: number; z: number }[]

const CLIFF_STEP = 0.6
const CLIFF_MAX_TOP = 30
/** 폭포·용암 폭포의 줄기 발치가 놓이는 선 (모델 로컬 z). 절벽이 얼마나 튀어나오든 물가까지의 거리가 같다 */
export const FALL_FOOT_Z = -3.5

/** 다각형(x,y,z 나열)에서 axis 좌표가 bound의 sign 쪽인 부분만 남긴다 (서덜랜드–호지먼) */
function clipPolygon(polygon: number[], axis: 0 | 1, bound: number, sign: 1 | -1): number[] {
  const out: number[] = []
  const count = polygon.length / 3
  for (let i = 0; i < count; i++) {
    const a = i * 3, b = ((i + 1) % count) * 3
    const da = (polygon[a + axis]! - bound) * sign, db = (polygon[b + axis]! - bound) * sign
    if (da >= 0) out.push(polygon[a]!, polygon[a + 1]!, polygon[a + 2]!)
    if ((da >= 0) !== (db >= 0)) {
      const t = da / (da - db)
      for (let k = 0; k < 3; k++) out.push(polygon[a + k]! + (polygon[b + k]! - polygon[a + k]!) * t)
    }
  }
  return out
}

/** left≤x≤right, low≤y≤high 상자 안에 든 겉면 가운데 강 쪽(-Z)으로 가장 튀어나온 곳의 z. 아무것도 없으면 Infinity */
function bandFront(parts: readonly Part[], left: number, right: number, low: number, high: number): number {
  let front = Infinity
  for (const part of parts) {
    const a = (part.getAttribute('position') as THREE.BufferAttribute).array as ArrayLike<number>
    for (let i = 0; i + 8 < a.length; i += 9) {
      if (Math.max(a[i]!, a[i + 3]!, a[i + 6]!) < left || Math.min(a[i]!, a[i + 3]!, a[i + 6]!) > right) continue
      if (Math.max(a[i + 1]!, a[i + 4]!, a[i + 7]!) < low || Math.min(a[i + 1]!, a[i + 4]!, a[i + 7]!) > high) continue
      if (Math.min(a[i + 2]!, a[i + 5]!, a[i + 8]!) >= front) continue
      let polygon = [a[i]!, a[i + 1]!, a[i + 2]!, a[i + 3]!, a[i + 4]!, a[i + 5]!, a[i + 6]!, a[i + 7]!, a[i + 8]!]
      polygon = clipPolygon(polygon, 0, left, 1)
      polygon = clipPolygon(polygon, 0, right, -1)
      polygon = clipPolygon(polygon, 1, low, 1)
      polygon = clipPolygon(polygon, 1, high, -1)
      for (let k = 2; k < polygon.length; k += 3) if (polygon[k]! < front) front = polygon[k]!
    }
  }
  return front
}

/**
 * 절벽(rocks)을 타고 내려오는 줄기(폭포 물줄기·용암 줄기)의 옆모습.
 * 줄기 폭 안의 바위 겉면보다 늘 lift만큼 앞에 있다 — 겉면이 앞으로 나오면 따라 나오고,
 * 안으로 꺼지면(오버행) 그대로 곧게 떨어진다. 평평한 판을 세워 두면 불규칙한 바위 덩어리에 묻힌다.
 * 줄기는 폭 전체가 바위에 닿는 가장 높은 자리에서 시작해(모서리가 허공에 뜨지 않게) 땅(y=0)에서 끝난다.
 * 그런 자리가 없으면 null.
 */
export function cliffProfile(rocks: readonly Part[], x: number, width: number, lift = 0.15): CliffProfile | null {
  const left = x - width / 2, right = x + width / 2
  let top = 0
  for (let row = Math.round(CLIFF_MAX_TOP / CLIFF_STEP); row >= 1 && !top; row--) {
    if ([left, x, right].every(column => frontFace(rocks, column, row * CLIFF_STEP))) top = row
  }
  if (!top) return null
  const profile: CliffProfile = []
  let z = Infinity
  for (let row = top; row >= 0; row--) {
    // 이 줄에서 바로 아랫줄까지의 바위보다 앞에 둔다 — 줄과 줄 사이에서도 바위가 줄기를 뚫고 나오지 않는다
    z = Math.min(z, bandFront(rocks, left, right, Math.max(0, row - 1) * CLIFF_STEP, row * CLIFF_STEP) - lift)
    profile.push({ y: row * CLIFF_STEP, z })
  }
  return profile
}

/**
 * 옆모습(profile)을 따라 내려오는 폭 width, 두께 depth의 띠. forward만큼 강 쪽으로 더 내민다
 * (줄기 가운데의 밝은 속줄기를 겉줄기 앞에 겹칠 때). 앞면·옆면·윗면만 만든다 — 뒷면은 바위 쪽이라 보이지 않는다.
 */
export function createCliffRibbonGeometry(profile: CliffProfile, x: number, width: number, depth = 0.5, forward = 0): Part {
  const positions: number[] = []
  const face = (a: readonly number[], b: readonly number[], c: readonly number[], d: readonly number[], nx: number, ny: number, nz: number) => {
    // 바깥을 보는 쪽으로 감는다
    const ux = b[0]! - a[0]!, uy = b[1]! - a[1]!, uz = b[2]! - a[2]!
    const vx = c[0]! - a[0]!, vy = c[1]! - a[1]!, vz = c[2]! - a[2]!
    const outward = (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz >= 0
    const quad = outward ? [a, b, c, a, c, d] : [a, c, b, a, d, c]
    for (const point of quad) positions.push(point[0]!, point[1]!, point[2]!)
  }
  const left = x - width / 2, right = x + width / 2
  for (let i = 0; i + 1 < profile.length; i++) {
    const high = profile[i]!, low = profile[i + 1]!
    const hz = high.z - forward, lz = low.z - forward
    face([left, high.y, hz], [right, high.y, hz], [right, low.y, lz], [left, low.y, lz], 0, 0, -1)
    face([left, high.y, hz], [left, high.y, hz + depth], [left, low.y, lz + depth], [left, low.y, lz], -1, 0, 0)
    face([right, high.y, hz], [right, high.y, hz + depth], [right, low.y, lz + depth], [right, low.y, lz], 1, 0, 0)
  }
  const top = profile[0]!
  face([left, top.y, top.z - forward], [right, top.y, top.z - forward], [right, top.y, top.z - forward + depth], [left, top.y, top.z - forward + depth], 0, 1, 0)
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3))
  g.computeVertexNormals()
  return g
}

const SAND_STONE = '#d6b780'
const SAND_STONE_DARK = '#b8955e'
const ICE = '#eaf5fb'
const ICE_BLUE = '#a9d6ee'
const ICE_DEEP = '#6fb4dc'
const WOOD = '#7a5a3c'
const WOOD_DARK = '#5a4129'
const THATCH = '#c9a961'

// ── 동물 ────────────────────────────────────────────────────

/** 낙타 — 혹 하나, 긴 목. 로컬 +X가 머리 쪽 */
export function createCamelGeometry() {
  const fur = '#c79a5e', dark = '#9a7444'
  const parts: Part[] = []
  parts.push(paint(new THREE.IcosahedronGeometry(0.7, 1), fur, g => { g.scale(1.55, 0.85, 0.75); g.translate(0, 1.55, 0) }))
  parts.push(paint(new THREE.IcosahedronGeometry(0.42, 1), fur, g => { g.scale(1.0, 1.15, 0.8); g.translate(-0.1, 2.2, 0) }))
  // 목과 머리
  parts.push(paint(new THREE.CylinderGeometry(0.16, 0.24, 1.3, 7), fur, at(1.15, 2.1, 0, 0, -0.5)))
  parts.push(paint(new THREE.IcosahedronGeometry(0.24, 1), fur, g => { g.scale(1.45, 0.9, 0.8); g.translate(1.62, 2.72, 0) }))
  parts.push(paint(new THREE.SphereGeometry(0.07, 6, 5), dark, at(1.92, 2.68, 0)))
  for (const z of [-0.12, 0.12]) parts.push(paint(new THREE.ConeGeometry(0.06, 0.16, 5), dark, at(1.48, 2.94, z)))
  for (const x of [-0.72, 0.72]) {
    for (const z of [-0.26, 0.26]) {
      parts.push(paint(new THREE.CylinderGeometry(0.075, 0.09, 1.2, 6), dark, at(x, 0.6, z)))
    }
  }
  parts.push(paint(new THREE.CylinderGeometry(0.03, 0.02, 0.7, 5), dark, at(-1.12, 1.3, 0, 0, 0.35)))
  // 안장 담요
  parts.push(paint(new THREE.BoxGeometry(0.7, 0.08, 1.2), '#b8322a', at(-0.1, 2.02, 0)))
  return merge(parts)
}

/** 카피바라 — 낮고 통통한 몸, 네모난 주둥이 */
export function createCapybaraGeometry() {
  const fur = '#8a6a44', dark = '#5e4630'
  const parts: Part[] = []
  parts.push(paint(new THREE.IcosahedronGeometry(0.42, 1), fur, g => { g.scale(1.55, 0.9, 0.85); g.translate(0, 0.52, 0) }))
  parts.push(paint(new THREE.BoxGeometry(0.42, 0.32, 0.34), fur, at(0.68, 0.66, 0)))
  parts.push(paint(new THREE.BoxGeometry(0.1, 0.16, 0.3), dark, at(0.9, 0.62, 0)))
  for (const z of [-0.14, 0.14]) parts.push(paint(new THREE.SphereGeometry(0.055, 6, 5), dark, at(0.56, 0.86, z)))
  for (const x of [-0.36, 0.36]) {
    for (const z of [-0.2, 0.2]) parts.push(paint(new THREE.CylinderGeometry(0.06, 0.07, 0.3, 5), dark, at(x, 0.15, z)))
  }
  return merge(parts)
}

/** 펭귄 한 마리 (키 약 1m). 로컬 -Z가 배(강 쪽) */
function penguinParts(x: number, z: number, yaw: number, scale: number): Part[] {
  const parts: Part[] = []
  const put = (g: Part) => { g.scale(scale, scale, scale); g.rotateY(yaw); g.translate(x, 0, z); parts.push(g) }
  put(paint(new THREE.SphereGeometry(0.3, 10, 8), '#1d2530', g => { g.scale(0.95, 1.45, 0.9); g.translate(0, 0.52, 0) }))
  put(paint(new THREE.SphereGeometry(0.25, 10, 8), '#f5f5ef', g => { g.scale(0.82, 1.3, 0.55); g.translate(0, 0.5, -0.14) }))
  put(paint(new THREE.SphereGeometry(0.19, 10, 8), '#1d2530', at(0, 1.02, 0)))
  // 목의 노란 띠 — 황제펭귄
  put(paint(new THREE.SphereGeometry(0.2, 8, 6), '#f2c04a', g => { g.scale(0.9, 0.35, 0.8); g.translate(0, 0.88, -0.04) }))
  put(paint(new THREE.ConeGeometry(0.05, 0.2, 5), '#e9923a', at(0, 1.0, -0.24, 0, 0, -Math.PI / 2)))
  for (const s of [-1, 1]) {
    put(paint(new THREE.SphereGeometry(0.1, 6, 5), '#1d2530', g => { g.scale(0.35, 1.9, 0.9); g.rotateZ(s * 0.22); g.translate(s * 0.3, 0.56, 0) }))
    put(paint(new THREE.BoxGeometry(0.13, 0.04, 0.2), '#e9923a', at(s * 0.1, 0.03, -0.1)))
  }
  return parts
}

/** 펭귄 서너 마리 무리 */
export function createPenguinsGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const count = 3 + Math.floor(random() * 3)
  for (let i = 0; i < count; i++) {
    parts.push(...penguinParts(
      (i - (count - 1) / 2) * 0.75 + (random() - 0.5) * 0.3, (random() - 0.5) * 1.1,
      (random() - 0.5) * 0.9, i === 1 ? 0.6 : 0.85 + random() * 0.25,
    ))
  }
  return merge(parts)
}

/** 바다표범 — 눈 위에 엎드려 고개를 든다 */
export function createSealGeometry() {
  const skin = '#7c8794', dark = '#4d5661'
  const parts: Part[] = []
  parts.push(paint(new THREE.SphereGeometry(0.42, 10, 8), skin, g => { g.scale(2.2, 0.75, 0.95); g.translate(0, 0.3, 0) }))
  parts.push(paint(new THREE.SphereGeometry(0.26, 10, 8), skin, g => { g.scale(1.1, 1, 0.95); g.translate(0.9, 0.62, 0) }))
  parts.push(paint(new THREE.SphereGeometry(0.06, 6, 5), dark, at(1.16, 0.6, 0)))
  for (const s of [-1, 1]) {
    parts.push(paint(new THREE.SphereGeometry(0.2, 6, 5), dark, g => { g.scale(1.3, 0.25, 0.7); g.translate(0.3, 0.1, s * 0.42) }))
    parts.push(paint(new THREE.SphereGeometry(0.2, 6, 5), dark, g => { g.scale(1.5, 0.22, 0.5); g.rotateY(s * 0.4); g.translate(-0.98, 0.14, s * 0.14) }))
  }
  return merge(parts)
}

// ── 소품 ────────────────────────────────────────────────────

/** 이글루 — 눈 벽돌 줄이 보이는 반구와 낮은 입구 */
export function createIglooGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.SphereGeometry(1.9, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), ICE))
  for (const y of [0.55, 1.05, 1.5]) {
    const r = Math.sqrt(1.9 * 1.9 - y * y) + 0.015
    parts.push(paint(new THREE.TorusGeometry(r, 0.025, 4, 22), ICE_BLUE, at(0, y, 0, 0, 0, Math.PI / 2)))
  }
  // 입구 터널 (강 쪽, -Z)
  parts.push(paint(new THREE.CylinderGeometry(0.75, 0.75, 1.2, 10, 1, false, 0, Math.PI), ICE, at(0, 0, -2.1, Math.PI / 2, Math.PI / 2)))
  parts.push(paint(new THREE.CircleGeometry(0.58, 10, 0, Math.PI), '#1c2a36', at(0, 0, -2.72, Math.PI)))
  return merge(parts)
}

/** 무너진 사암 기둥 셋과 걸친 보 */
export function createRuinGeometry() {
  const parts: Part[] = []
  const column = (x: number, h: number) => {
    parts.push(paint(new THREE.CylinderGeometry(0.34, 0.4, h, 9), SAND_STONE, at(x, h / 2, 0)))
    parts.push(paint(new THREE.BoxGeometry(1.0, 0.22, 1.0), SAND_STONE_DARK, at(x, 0.11, 0)))
  }
  column(-1.8, 3.6); column(0, 3.6); column(1.9, 1.7)
  for (const x of [-1.8, 0]) parts.push(paint(new THREE.BoxGeometry(0.95, 0.24, 0.95), SAND_STONE_DARK, at(x, 3.72, 0)))
  parts.push(paint(new THREE.BoxGeometry(3.0, 0.42, 0.8), SAND_STONE, at(-0.9, 4.05, 0)))
  // 쓰러진 기둥 토막
  parts.push(paint(new THREE.CylinderGeometry(0.34, 0.34, 1.6, 9), SAND_STONE_DARK, at(2.9, 0.34, 0.9, 0.5, Math.PI / 2)))
  return merge(parts)
}

/** 수상 가옥 — 기둥 위 마루, 나무 벽, 초가지붕 */
export function createStiltHutGeometry() {
  const parts: Part[] = []
  for (const x of [-1.5, 1.5]) {
    for (const z of [-1.2, 1.2]) parts.push(paint(new THREE.CylinderGeometry(0.09, 0.11, 2.2, 6), WOOD_DARK, at(x, 0.5, z)))
  }
  parts.push(paint(new THREE.BoxGeometry(3.6, 0.16, 3.0), WOOD, at(0, 1.62, 0)))
  parts.push(paint(new THREE.BoxGeometry(3.0, 1.5, 2.3), '#9a7448', at(0, 2.45, 0.15)))
  parts.push(paint(new THREE.BoxGeometry(0.7, 1.1, 0.06), '#2a1e14', at(-0.4, 2.25, -1.02)))
  parts.push(paint(new THREE.BoxGeometry(0.6, 0.5, 0.06), '#2a1e14', at(0.8, 2.6, -1.02)))
  parts.push(paint(new THREE.ConeGeometry(2.75, 1.7, 4), THATCH, at(0, 4.05, 0.15, Math.PI / 4)))
  // 사다리
  for (const x of [-0.62, -0.18]) parts.push(paint(new THREE.CylinderGeometry(0.035, 0.035, 2.0, 5), WOOD_DARK, at(x, 0.85, -1.75, 0, 0, 0.32)))
  for (const y of [0.4, 0.85, 1.3]) parts.push(paint(new THREE.BoxGeometry(0.5, 0.05, 0.05), WOOD_DARK, at(-0.4, y, -1.95 + y * 0.32)))
  return merge(parts)
}

/** 물에 뜬 얼음 조각 — 펭귄 한 마리가 타고 있다 */
export function createFloeGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const sides = 6 + Math.floor(random() * 3)
  parts.push(paint(new THREE.CylinderGeometry(1.25, 1.05, 0.5, sides), ICE, g => { g.scale(1 + random() * 0.5, 1, 0.8 + random() * 0.3); g.translate(0, 0.02, 0) }))
  parts.push(paint(new THREE.CylinderGeometry(1.0, 1.2, 0.18, sides), ICE_BLUE, g => { g.scale(1.25, 1, 0.95); g.translate(0, -0.2, 0) }))
  if (random() < 0.75) parts.push(...penguinParts((random() - 0.5) * 0.6, (random() - 0.5) * 0.4, random() * Math.PI * 2, 0.6).map(g => { g.translate(0, 0.27, 0); return g }))
  return merge(parts)
}

/** 나무 자리에 서는 얼음 기둥·눈 더미 */
export function createIceSpireGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const count = 2 + Math.floor(random() * 3)
  for (let i = 0; i < count; i++) {
    const h = 1.6 + random() * 3.6
    const r = 0.7 + random() * 0.9
    const x = (random() - 0.5) * 2.6, z = (random() - 0.5) * 2.0
    const tint = random() < 0.4 ? ICE_BLUE : ICE
    parts.push(paint(new THREE.ConeGeometry(r, h, 5 + Math.floor(random() * 2), 1), tint, g => {
      g.rotateY(random() * Math.PI)
      g.rotateZ((random() - 0.5) * 0.3)
      g.translate(x, h / 2 - 0.15, z)
    }))
  }
  // 발치의 눈 더미
  parts.push(paint(chunk(1.3, seed), ICE, g => { g.scale(1.5, 0.4, 1.2); g.translate(0, 0.1, 0) }))
  return merge(parts)
}

// ── 랜드마크 ────────────────────────────────────────────────

/** 큰 피라미드와 곁의 작은 피라미드 — 밑변이 강과 나란하다 */
export function createPyramidGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.ConeGeometry(30, 34, 4, 1), SAND_STONE, at(0, 17, 0, Math.PI / 4)))
  parts.push(paint(new THREE.ConeGeometry(4.2, 4.8, 4, 1), '#f0dba6', at(0, 31.7, 0, Math.PI / 4)))
  parts.push(paint(new THREE.ConeGeometry(13, 15, 4, 1), SAND_STONE_DARK, at(34, 7.5, 12, Math.PI / 4)))
  return merge(parts)
}

/** 오벨리스크 한 기 — 받침, 위로 좁아지는 기둥, 금빛 꼭지 */
export function createObeliskGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.BoxGeometry(2.6, 0.9, 2.6), SAND_STONE_DARK, at(0, 0.45, 0)))
  parts.push(paint(new THREE.CylinderGeometry(0.62, 1.0, 13, 4, 1), SAND_STONE, at(0, 7.4, 0, Math.PI / 4)))
  parts.push(paint(new THREE.ConeGeometry(0.88, 1.5, 4, 1), '#e8c25a', at(0, 14.65, 0, Math.PI / 4)))
  return merge(parts)
}

/** 기둥이 늘어선 신전 */
export function createTempleGeometry() {
  const parts: Part[] = []
  parts.push(paint(new THREE.BoxGeometry(22, 0.9, 9), SAND_STONE_DARK, at(0, 0.45, 0)))
  for (let i = 0; i < 7; i++) {
    const x = -9 + i * 3
    parts.push(paint(new THREE.CylinderGeometry(0.62, 0.72, 6.6, 10), SAND_STONE, at(x, 4.2, -3)))
    parts.push(paint(new THREE.BoxGeometry(1.7, 0.4, 1.7), SAND_STONE_DARK, at(x, 7.7, -3)))
  }
  parts.push(paint(new THREE.BoxGeometry(21.5, 1.3, 2.4), SAND_STONE, at(0, 8.55, -3)))
  parts.push(paint(new THREE.BoxGeometry(20, 7.6, 5.2), '#caa76c', at(0, 4.7, 1.2)))
  parts.push(paint(new THREE.BoxGeometry(2.6, 4.6, 0.3), '#2c2318', at(0, 3.2, -1.5)))
  parts.push(paint(new THREE.BoxGeometry(22.4, 0.5, 9.6), SAND_STONE_DARK, at(0, 9.45, -0.4)))
  return merge(parts)
}

/** 대상 야영지 — 줄무늬 천막 셋, 모닥불 자리, 낙타 둘 */
export function createCampGeometry() {
  const parts: Part[] = []
  const tents: [number, number, string][] = [[-6, 2, '#b8322a'], [0, 4.5, '#e8dcc0'], [6.5, 2.4, '#2f6f8f']]
  for (const [x, z, color] of tents) {
    parts.push(paint(new THREE.ConeGeometry(2.6, 2.9, 8), color, at(x, 1.45, z)))
    parts.push(paint(new THREE.ConeGeometry(0.9, 1.0, 8), '#f4ecd8', at(x, 2.85, z)))
    parts.push(paint(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5), WOOD_DARK, at(x, 3.7, z)))
    parts.push(paint(new THREE.BoxGeometry(0.7, 0.38, 0.03), '#e8c25a', at(x + 0.36, 4.2, z)))
  }
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    parts.push(paint(new THREE.IcosahedronGeometry(0.22, 0), '#6b665e', at(Math.cos(a) * 0.7, 0.12, -1.2 + Math.sin(a) * 0.7)))
  }
  parts.push(paint(new THREE.ConeGeometry(0.3, 0.7, 5), '#f08a2c', at(0, 0.4, -1.2)))
  const camel = createCamelGeometry()
  parts.push(placed(camel, -11, 0, 0.5, 0.4), placed(camel, 11.5, 0, 1.5, Math.PI - 0.5))
  camel.dispose()
  return merge(parts)
}

/** 빙산 — 각진 덩어리 몇 개가 겹친 푸른 얼음 산 */
export function createIcebergGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  const lumps = 3 + Math.floor(random() * 2)
  for (let i = 0; i < lumps; i++) {
    const r = 6 + random() * 5
    const h = 1.2 + random() * 1.1
    const tint = i % 3 === 0 ? ICE_BLUE : i % 3 === 1 ? ICE : '#d3ebf7'
    parts.push(paint(chunk(r, seed + i * 17), tint, g => {
      g.scale(1 + random() * 0.4, h, 0.8 + random() * 0.3)
      g.rotateY(random() * Math.PI)
      g.translate((i - (lumps - 1) / 2) * 8 + (random() - 0.5) * 4, r * h * 0.42, (random() - 0.5) * 8)
    }))
  }
  // 물에 잠긴 밑동의 짙은 파랑
  parts.push(paint(new THREE.CylinderGeometry(15, 17, 1.2, 9), ICE_DEEP, at(0, 0.2, 0)))
  return merge(parts)
}

/**
 * 강을 가로지르는 얼음 아치. 가운데 구멍은 돌다리의 중앙 아치보다 조금 넓다(반폭 13.5m, 높이 9m) —
 * 가장 바깥 레인의 노 끝(z≈11.4)도 지나간다.
 */
export function createIceArchGeometry() {
  const HALF = 27, WIDTH = 7
  const shape = new THREE.Shape()
  // 울퉁불퉁한 윗선
  const top: [number, number][] = [
    [-HALF, 0], [-HALF, 9], [-22, 13.5], [-15, 12.2], [-8, 15.8], [0, 14.4], [7, 16.6], [14, 13.0], [21, 14.6], [HALF, 8.5], [HALF, 0],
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
  const body = new THREE.ExtrudeGeometry(shape, { depth: WIDTH, bevelEnabled: false })
  body.rotateY(Math.PI / 2)
  body.translate(-WIDTH / 2, 0, 0)
  const parts: Part[] = [paint(body, ICE)]
  // 양쪽 기슭의 얼음 덩어리가 아치 발치를 감싼다
  for (const side of [1, -1]) {
    parts.push(paint(chunk(6, 11 + side), ICE_BLUE, g => { g.scale(1.3, 1.2, 1); g.translate(1.5, 2.5, side * 23) }))
    parts.push(paint(chunk(4, 23 + side), ICE, g => { g.scale(1.2, 1, 1); g.translate(-4, 1.5, side * 19) }))
  }
  return merge(parts)
}

/** 연구 기지 — 기둥 위의 붉은 모듈 둘, 안테나, 연료통 */
export function createStationGeometry() {
  const parts: Part[] = []
  const module = (x: number, w: number, color: string) => {
    for (const dx of [-w / 2 + 0.6, w / 2 - 0.6]) {
      for (const z of [-1.2, 1.2]) parts.push(paint(new THREE.CylinderGeometry(0.12, 0.12, 1.6, 6), '#5a6570', at(x + dx, 0.8, z)))
    }
    parts.push(paint(new THREE.BoxGeometry(w, 2.6, 3.4), color, at(x, 2.9, 0)))
    parts.push(paint(new THREE.BoxGeometry(w + 0.3, 0.22, 3.7), '#f2f4f6', at(x, 4.3, 0)))
    for (let i = 0; i < Math.floor(w / 1.8); i++) {
      parts.push(paint(new THREE.BoxGeometry(0.8, 0.7, 0.06), '#22384a', at(x - w / 2 + 1.2 + i * 1.8, 3.2, -1.72)))
    }
  }
  module(-4.5, 7.5, '#c9382c')
  module(4.8, 6, '#e0752d')
  parts.push(paint(new THREE.BoxGeometry(2.2, 1.5, 1.6), '#8f9aa6', at(0.3, 2.6, 0)))
  // 안테나와 레이돔
  parts.push(paint(new THREE.CylinderGeometry(0.05, 0.07, 6, 5), '#d6dbe0', at(-6.5, 7.4, 0.8)))
  parts.push(paint(new THREE.BoxGeometry(1.6, 0.05, 0.05), '#d6dbe0', at(-6.5, 9.4, 0.8)))
  parts.push(paint(new THREE.IcosahedronGeometry(1.1, 1), '#f4f6f8', at(5.2, 5.4, 0.4)))
  for (const x of [9.2, 10.4, 11.6]) parts.push(paint(new THREE.CylinderGeometry(0.42, 0.42, 1.1, 8), '#2f6f8f', at(x, 0.55, 1.5)))
  // 깃대
  parts.push(paint(new THREE.CylinderGeometry(0.04, 0.05, 4.4, 5), '#d6dbe0', at(-11, 2.2, -1)))
  parts.push(paint(new THREE.BoxGeometry(1.2, 0.7, 0.03), '#f2c04a', at(-10.38, 4.0, -1)))
  return merge(parts)
}

/** 펭귄 군서지 — 스무 마리 남짓이 강가에 모여 있다 */
export function createColonyGeometry(seed: number) {
  const random = seeded(seed)
  const parts: Part[] = []
  for (let i = 0; i < 22; i++) {
    parts.push(...penguinParts(
      (random() - 0.5) * 22, random() * 7,
      (random() - 0.5) * 1.4, random() < 0.25 ? 0.6 : 0.9 + random() * 0.4,
    ))
  }
  // 둥지 삼은 바위 몇 개
  for (let i = 0; i < 4; i++) {
    parts.push(paint(chunk(0.8 + random() * 0.6, seed + i), '#7f8891', g => {
      g.scale(1.3, 0.6, 1); g.translate((random() - 0.5) * 20, 0.2, 2 + random() * 6)
    }))
  }
  return merge(parts)
}

/** 수상 마을 — 가옥 셋, 잇는 널다리, 매어 둔 카누 */
export function createVillageGeometry() {
  const parts: Part[] = []
  const hut = createStiltHutGeometry()
  parts.push(placed(hut, -8, 0, 2.5, 0.12), placed(hut, 0, 0, 4.2, -0.08, 1.15), placed(hut, 8.5, 0, 2.2, 0.2, 0.9))
  hut.dispose()
  parts.push(paint(new THREE.BoxGeometry(17, 0.12, 1.0), WOOD, at(0.2, 1.55, 0.2)))
  // 강으로 내민 선착장과 카누
  parts.push(paint(new THREE.BoxGeometry(1.4, 0.12, 5), WOOD, at(3.5, 0.95, -2.6)))
  for (const z of [-1, -3, -4.8]) {
    for (const x of [2.9, 4.1]) parts.push(paint(new THREE.CylinderGeometry(0.07, 0.07, 1.8, 5), WOOD_DARK, at(x, 0.2, z)))
  }
  for (const [x, yaw] of [[5.6, 0.1], [1.2, -0.15]] as const) {
    parts.push(paint(new THREE.SphereGeometry(1, 10, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), '#6b4a2b', g => {
      g.scale(2.3, 0.4, 0.42); g.rotateY(yaw); g.translate(x, -0.45, -4.4)
    }))
  }
  return merge(parts)
}

/** 폭포 — 이끼 낀 절벽에서 물줄기 셋이 떨어지고 발치에 물보라가 인다 */
export function createWaterfallGeometry(seed: number) {
  const random = seeded(seed)
  const rocks: Part[] = []
  for (let i = 0; i < 6; i++) {
    const r = 5 + random() * 3
    rocks.push(paint(chunk(r, seed + i * 7), i % 2 ? '#5d6a58' : '#4c5a4a', g => {
      g.scale(1.25, 1.5 + random() * 0.5, 0.9)
      g.translate(-13 + i * 5.2 + (random() - 0.5) * 2, r * 0.9, 3 + (random() - 0.5) * 2)
    }))
  }
  const parts: Part[] = [...rocks]
  // 절벽 위의 수풀
  for (let i = 0; i < 7; i++) {
    parts.push(paint(new THREE.IcosahedronGeometry(2.2 + random() * 1.4, 1), i % 2 ? '#2f7a34' : '#1f6030', g => {
      g.scale(1.3, 0.8, 1.1); g.translate(-13 + i * 4.4, 13.5 + random() * 2.5, 3.5 + random() * 2)
    }))
  }
  // 물줄기 셋 — 바위 겉면을 따라 내려와 발치에서 물보라가 인다
  let near = Infinity
  for (const [x, w] of [[-5.5, 2.2], [0.5, 3.6], [6.2, 1.8]] as const) {
    const profile = cliffProfile(rocks, x, w)
    if (!profile) continue
    const foot = profile[profile.length - 1]!.z
    near = Math.min(near, foot)
    parts.push(paint(createCliffRibbonGeometry(profile, x, w), '#e8f6fb'))
    parts.push(paint(createCliffRibbonGeometry(profile, x + w * 0.1, w * 0.5, 0.2, 0.15), '#bfe4f2'))
    parts.push(paint(new THREE.IcosahedronGeometry(w * 0.8, 1), '#f4fbfd', g => { g.scale(1.2, 0.45, 1); g.translate(x, 0.5, foot - 0.55) }))
  }
  if (near !== Infinity) for (const part of parts) part.translate(0, 0, FALL_FOOT_Z - near)
  return merge(parts)
}

/** 밀림 속 계단식 신전 — 이끼 낀 돌단 다섯, 가운데 계단, 꼭대기 사당 */
export function createZigguratGeometry() {
  const parts: Part[] = []
  const tiers = 5
  for (let i = 0; i < tiers; i++) {
    const w = 24 - i * 4.2
    parts.push(paint(new THREE.BoxGeometry(w, 2.6, w), i % 2 ? '#7f8a72' : '#8f957c', at(0, 1.3 + i * 2.6, 0)))
    // 단마다 가장자리에 낀 이끼
    parts.push(paint(new THREE.BoxGeometry(w + 0.2, 0.25, w + 0.2), '#4f7a3f', at(0, 2.6 + i * 2.6, 0)))
  }
  // 강 쪽(-Z)으로 난 계단
  for (let i = 0; i < tiers; i++) {
    parts.push(paint(new THREE.BoxGeometry(3.4, 2.6, 2.4), '#a7ab94', at(0, 1.3 + i * 2.6, -(24 - i * 4.2) / 2 - 0.4)))
  }
  parts.push(paint(new THREE.BoxGeometry(5, 3.2, 5), '#8f957c', at(0, tiers * 2.6 + 1.6, 0)))
  parts.push(paint(new THREE.BoxGeometry(1.5, 2.2, 0.2), '#1e231c', at(0, tiers * 2.6 + 1.2, -2.55)))
  parts.push(paint(new THREE.BoxGeometry(6, 0.7, 6), '#6f7a64', at(0, tiers * 2.6 + 3.55, 0)))
  return merge(parts)
}

/** 사구 능선 한 구간 — 낮고 길게 누운 모래 언덕 */
export function createDuneSegment(random: () => number, length: number) {
  const parts: Part[] = []
  for (let i = 0; i < 7; i++) {
    const x = -length / 2 + (i + random()) * (length / 7)
    const height = 9 + random() * 13
    const radius = 55 + random() * 40
    const dune = new THREE.SphereGeometry(radius, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2)
    dune.scale(1.25, height / radius, 0.5 + random() * 0.25)
    dune.translate(x, -1, (random() - 0.5) * 26)
    parts.push(dune.toNonIndexed())
    dune.dispose()
  }
  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry()
  for (const part of parts) part.dispose()
  merged.computeBoundingSphere()
  return merged
}

/** 설산 능선 한 구간 — 뾰족한 봉우리가 겹친다 */
export function createPeakSegment(random: () => number, length: number) {
  const parts: Part[] = []
  for (let i = 0; i < 9; i++) {
    const x = -length / 2 + (i + random()) * (length / 9)
    const height = 26 + random() * 34
    const radius = 26 + random() * 22
    const peak = new THREE.ConeGeometry(radius, height, 6, 2)
    // 꼭대기를 한쪽으로 밀어 봉우리마다 기운 방향이 다르게 한다 (꼭짓점은 여러 개가 겹쳐 있어 같은 값으로 옮긴다)
    const lean = (random() - 0.5) * radius * 0.5
    const position = peak.getAttribute('position') as THREE.BufferAttribute
    for (let k = 0; k < position.count; k++) {
      const t = (position.getY(k) + height / 2) / height
      position.setX(k, position.getX(k) + lean * t * t)
    }
    peak.rotateY(random() * Math.PI)
    peak.scale(1, 1, 0.6)
    peak.translate(x, height / 2 - 1, (random() - 0.5) * 30)
    parts.push(peak.toNonIndexed())
    peak.dispose()
  }
  const merged = mergeGeometries(parts, false) ?? new THREE.BufferGeometry()
  for (const part of parts) part.dispose()
  merged.computeVertexNormals()
  merged.computeBoundingSphere()
  return merged
}
