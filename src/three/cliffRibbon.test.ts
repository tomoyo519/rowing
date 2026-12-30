import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  FALL_FOOT_Z, cliffProfile, createCliffRibbonGeometry, createWaterfallGeometry, frontFace, paint, type Part,
} from './biomeModels'
import { createLavaFallGeometry } from './venueModels'

/** 앞면이 z=front에 있는 바위 상자 */
const rock = (x0: number, x1: number, y0: number, y1: number, front: number, depth = 4): Part =>
  paint(new THREE.BoxGeometry(x1 - x0, y1 - y0, depth), '#000000', g => g.translate((x0 + x1) / 2, (y0 + y1) / 2, front + depth / 2))

const sameColor = (g: Part, vertex: number, color: string) => {
  const c = new THREE.Color(color)
  const a = g.getAttribute('color')
  return Math.abs(a.getX(vertex) - c.r) < 1e-4 && Math.abs(a.getY(vertex) - c.g) < 1e-4 && Math.abs(a.getZ(vertex) - c.b) < 1e-4
}

/** 폭포·용암 폭포의 줄기 셋: 가운데 x */
const WATER_STREAMS = [[-5.5, 2.2], [0.5, 3.6], [6.2, 1.8]] as const
const LAVA_STREAMS = [[-5.5, 1.6], [0.5, 2.8], [6.2, 1.3]] as const
const SEEDS = Array.from({ length: 40 }, (_, i) => 1 + i * 7919)

describe('절벽을 타고 내려오는 줄기', () => {
  it('강 쪽에서 들여다봤을 때 처음 만나는 겉면을 찾는다', () => {
    const back = rock(-2, 2, 0, 10, 2)
    const front = rock(-1, 1, 0, 4, -1)
    expect(frontFace([back], 0, 5)!.z).toBeCloseTo(2, 6)
    expect(frontFace([back, front], 0, 2)!.z).toBeCloseTo(-1, 6)
    expect(frontFace([back, front], 0, 2)!.part).toBe(1)
    expect(frontFace([back, front], 0, 7)!.z).toBeCloseTo(2, 6)
    expect(frontFace([back, front], 5, 5)).toBeNull()
    expect(frontFace([back, front], 0, 12)).toBeNull()
  })

  it('튀어나온 턱은 따라 나오고, 줄기는 다시 바위 속으로 들어가지 않는다', () => {
    // 위는 뒤로 물러나 있고(z=2) 아래 6m는 2m 튀어나온 턱(z=0)
    const profile = cliffProfile([rock(-3, 3, 0, 12, 2), rock(-3, 3, 0, 6, 0)], 0, 2, 0.15)!
    expect(profile[0]!.y).toBeCloseTo(12, 6)
    expect(profile[profile.length - 1]!.y).toBe(0)
    expect(profile.find(p => Math.abs(p.y - 9) < 0.01)!.z).toBeCloseTo(2 - 0.15, 6)
    expect(profile.find(p => Math.abs(p.y - 3) < 0.01)!.z).toBeCloseTo(0 - 0.15, 6)
    for (let i = 1; i < profile.length; i++) expect(profile[i]!.z).toBeLessThanOrEqual(profile[i - 1]!.z)
  })

  it('바위가 안으로 꺼지면(오버행) 곧게 떨어진다', () => {
    // 위 6m가 튀어나와 있고(z=0) 아래는 2m 들어가 있다(z=2)
    const profile = cliffProfile([rock(-3, 3, 6, 12, 0), rock(-3, 3, 0, 12, 2)], 0, 2, 0.15)!
    for (const p of profile) expect(p.z).toBeCloseTo(-0.15, 6)
  })

  it('줄기 폭 한쪽에만 솟은 바위에서는 시작하지 않는다 — 모서리가 허공에 뜨지 않는다', () => {
    // 넓은 바위는 8m, 왼쪽 기둥만 14m
    const rocks = [rock(-3, 3, 0, 8, 1), rock(-3, -0.5, 0, 14, 1)]
    const profile = cliffProfile(rocks, 0, 4)!
    expect(profile[0]!.y).toBeLessThanOrEqual(8)
    expect(profile[0]!.y).toBeGreaterThan(8 - 0.61)
    // 바위가 없는 자리
    expect(cliffProfile(rocks, 10, 2)).toBeNull()
  })

  it('줄기 폭 안에서 가장 튀어나온 곳을 기준으로 삼는다 — 기둥 사이의 돌기도 뚫고 나오지 않는다', () => {
    // 줄기 폭(−2…2) 안, 표본 기둥 사이(x 0.4…1.2)에만 있는 작은 돌기(z=−1.5, y 4…4.4)
    const rocks = [rock(-3, 3, 0, 12, 1), rock(0.4, 1.2, 4, 4.4, -1.5, 3)]
    const profile = cliffProfile(rocks, 0, 4, 0.15)!
    expect(profile.find(p => p.y > 4.4 + 0.61)!.z).toBeCloseTo(1 - 0.15, 6)
    for (const p of profile) if (p.y <= 4.4) expect(p.z).toBeCloseTo(-1.5 - 0.15, 6)
  })

  it('띠는 옆모습을 따라 내려오고 면이 바깥을 본다', () => {
    const profile = [{ y: 6, z: 2 }, { y: 3, z: 1 }, { y: 0, z: 1 }]
    const g = createCliffRibbonGeometry(profile, 4, 2, 0.5)
    const position = g.getAttribute('position'), normal = g.getAttribute('normal')
    // 두 구간 × (앞면·왼쪽·오른쪽) + 윗면 = 7면, 면마다 삼각형 둘
    expect(position.count).toBe(7 * 6)
    g.computeBoundingBox()
    expect(g.boundingBox!.min.toArray().map(v => +v.toFixed(6))).toEqual([3, 0, 1])
    expect(g.boundingBox!.max.toArray().map(v => +v.toFixed(6))).toEqual([5, 6, 2.5])
    for (let face = 0; face < 7; face++) {
      const i = face * 6
      const expected = face === 6 ? [0, 1, 0] : face % 3 === 0 ? [0, 0, -1] : face % 3 === 1 ? [-1, 0, 0] : [1, 0, 0]
      const dot = normal.getX(i) * expected[0]! + normal.getY(i) * expected[1]! + normal.getZ(i) * expected[2]!
      expect(dot).toBeGreaterThan(0.3)
    }
    // 속줄기: 겉줄기보다 강 쪽으로 내민다
    const core = createCliffRibbonGeometry(profile, 4, 1, 0.2, 0.15)
    core.computeBoundingBox()
    expect(core.boundingBox!.min.z).toBeCloseTo(1 - 0.15, 6)
  })
})

describe('폭포와 용암 폭포', () => {
  it('폭포: 물줄기가 바위에 묻히지 않는다 — 강에서 보면 줄기 자리에 늘 물이 보인다', () => {
    const water = ['#e8f6fb', '#bfe4f2', '#f4fbfd']
    for (const seed of SEEDS) {
      const g = createWaterfallGeometry(seed)
      for (const [x, w] of WATER_STREAMS) {
        for (let y = 0.9; y <= 9; y += 0.45) {
          for (const dx of [-0.42 * w, 0, 0.42 * w]) {
            const hit = frontFace([g], x + dx, y)
            expect(hit, `seed ${seed} x ${x + dx} y ${y}`).not.toBeNull()
            expect(water.some(c => sameColor(g, hit!.vertex, c)), `seed ${seed} x ${(x + dx).toFixed(2)} y ${y.toFixed(2)}`).toBe(true)
          }
        }
      }
      g.dispose()
    }
  })

  it('용암 폭포: 용암 줄기가 현무암 앞에 있다', () => {
    for (const seed of SEEDS) {
      const { body, glow } = createLavaFallGeometry(seed)
      for (const [x, w] of LAVA_STREAMS) {
        // 김(발치의 수증기)은 6m 아래에 있다 — 그 위에서 잰다
        for (let y = 6.3; y <= 9.5; y += 0.4) {
          for (const dx of [-0.42 * w, 0, 0.42 * w]) {
            const lava = frontFace([glow], x + dx, y), stone = frontFace([body], x + dx, y)
            expect(lava, `seed ${seed} x ${x + dx} y ${y}`).not.toBeNull()
            expect(stone).not.toBeNull()
            expect(lava!.z, `seed ${seed} x ${(x + dx).toFixed(2)} y ${y.toFixed(2)}`).toBeLessThan(stone!.z)
          }
        }
      }
      body.dispose(); glow.dispose()
    }
  })

  it('줄기는 절벽 꼭대기 가까이에서 시작한다 — 10m보다 높다', () => {
    for (const seed of SEEDS) {
      const { glow } = createLavaFallGeometry(seed)
      for (const [x] of LAVA_STREAMS) {
        let top = 0
        for (let y = 30; y > 0 && !top; y -= 0.3) if (frontFace([glow], x, y)) top = y
        expect(top, `seed ${seed} x ${x}`).toBeGreaterThan(10)
      }
      glow.dispose()
    }
  })

  it('발치는 절벽이 얼마나 튀어나왔든 같은 선에 놓인다', () => {
    const footLine = (g: Part, color: string) => {
      const position = g.getAttribute('position')
      let front = Infinity
      for (let i = 0; i < position.count; i++) {
        if (Math.abs(position.getY(i)) < 1e-6 && sameColor(g, i, color)) front = Math.min(front, position.getZ(i))
      }
      return front
    }
    for (const seed of SEEDS) {
      const fall = createWaterfallGeometry(seed)
      expect(footLine(fall, '#e8f6fb'), `waterfall seed ${seed}`).toBeCloseTo(FALL_FOOT_Z, 4)
      const { body, glow } = createLavaFallGeometry(seed)
      expect(footLine(glow, '#ff5a1f'), `lava seed ${seed}`).toBeCloseTo(FALL_FOOT_Z, 4)
      // 웅덩이와 김까지 강둑 위에 있다: 물가는 모델에서 z ≈ −11.2 (world.ts: 랜드마크 z = BANK_Z + 10, 물가 13.78)
      glow.computeBoundingBox(); body.computeBoundingBox()
      expect(glow.boundingBox!.min.z).toBeGreaterThan(-11.2)
      expect(body.boundingBox!.min.z).toBeGreaterThan(-11.2)
      fall.dispose(); body.dispose(); glow.dispose()
    }
  })

  it('시드가 같으면 모양이 같다', () => {
    const a = createLavaFallGeometry(4242), b = createLavaFallGeometry(4242)
    expect(Array.from(a.glow.getAttribute('position').array)).toEqual(Array.from(b.glow.getAttribute('position').array))
    const c = createWaterfallGeometry(4242), d = createWaterfallGeometry(4242)
    expect(Array.from(c.getAttribute('position').array)).toEqual(Array.from(d.getAttribute('position').array))
  })
})
