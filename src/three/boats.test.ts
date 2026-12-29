import * as THREE from 'three'
import { describe, it, expect } from 'vitest'
import {
  BOAT_SHAPES, HULL_SPECS, createBoatModel, createOpenHullGeometry, gunwaleAt, hullLine, sternSightline,
  type BoatModel, type OpenBoatShape,
} from './boats'
import { DIMS } from './rig'

const OPEN = BOAT_SHAPES.filter((s): s is OpenBoatShape => s !== 'shell')

/** 모델의 모든 정점 (선체·테·장식) */
function vertices(model: BoatModel) {
  const out: THREE.Vector3[] = []
  for (const g of [model.hull, model.trim, model.detail]) {
    if (!g) continue
    const p = g.getAttribute('position')
    for (let i = 0; i < p.count; i++) out.push(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)))
  }
  return out
}

const models = new Map(OPEN.map(shape => [shape, createBoatModel(shape)]))

describe('보트 모양 목록', () => {
  it('레이싱 셸이 기본이고, 나머지 여섯은 저마다 선체 치수가 있다', () => {
    expect(BOAT_SHAPES[0]).toBe('shell')
    expect(new Set(BOAT_SHAPES).size).toBe(BOAT_SHAPES.length)
    expect(Object.keys(HULL_SPECS).sort()).toEqual([...OPEN].sort())
    // 치수가 같은 보트가 없다 — 길이·폭만으로도 서로 다르다
    const dims = OPEN.map(s => `${HULL_SPECS[s].length}x${HULL_SPECS[s].beam}`)
    expect(new Set(dims).size).toBe(OPEN.length)
  })
})

describe('열린 선체', () => {
  it.each(OPEN)('%s: 선체는 치수대로이고 값이 모두 유한하다', shape => {
    const spec = HULL_SPECS[shape]
    const line = hullLine(spec)
    const hull = createOpenHullGeometry(spec)
    const box = hull.boundingBox!
    expect(box.min.x).toBeCloseTo(line.sternX, 5)
    expect(box.max.x).toBeCloseTo(line.bowX, 5)
    expect(box.max.z).toBeCloseTo(spec.beam + 0.012, 2)
    expect(box.min.z).toBeCloseTo(-(spec.beam + 0.012), 2)
    for (const name of ['position', 'normal']) {
      const a = hull.getAttribute(name)
      for (let i = 0; i < a.array.length; i++) expect(Number.isFinite(a.array[i])).toBe(true)
    }
    hull.dispose()
  })

  it.each(OPEN)('%s: 용골은 물에 잠기고 안쪽 바닥은 수면 위라 배 안에 물이 보이지 않는다', shape => {
    const spec = HULL_SPECS[shape]
    const line = hullLine(spec)
    let keel = Infinity
    let floor = Infinity
    for (let i = 0; i <= 100; i++) {
      keel = Math.min(keel, line.keel(i / 100))
      floor = Math.min(floor, line.floor(i / 100))
      // 바닥은 늘 용골 위, 뱃전 아래
      expect(line.floor(i / 100)).toBeGreaterThan(line.keel(i / 100))
      expect(line.floor(i / 100)).toBeLessThan(line.gunwale(i / 100))
    }
    expect(keel).toBeLessThan(-0.03)
    expect(keel).toBeGreaterThan(-0.15)
    expect(floor).toBeGreaterThan(0.05)
  })

  it.each(OPEN)('%s: 로어가 앉는 자리는 넉넉하다 — 골반보다 넓고, 바닥은 시트 레일보다 낮고, 뱃전은 노받이보다 낮다', shape => {
    const spec = HULL_SPECS[shape]
    const line = hullLine(spec)
    for (let x = -0.75; x <= 0.6; x += 0.05) {
      const t = (x - line.sternX) / spec.length
      expect(line.halfWidth(t) - spec.wall).toBeGreaterThan(0.25)
      expect(line.floor(t)).toBeLessThan(0.17)
    }
    // 노가 뱃전을 넘는 구간
    for (let x = -1.2; x <= 0.6; x += 0.05) {
      expect(gunwaleAt(spec, x).y).toBeLessThan(DIMS.lockY - 0.1)
      // 리거가 뱃전에서 바깥으로 뻗는다 — 노받이는 뱃전 밖에 있다
      expect(gunwaleAt(spec, x).halfWidth).toBeLessThan(0.85 - 0.2)
    }
  })
})

describe('보트 모델', () => {
  it.each(OPEN)('%s: 선체·테·장식 세 묶음 — 장식만 정점 색을 갖는다', shape => {
    const model = models.get(shape)!
    expect(model.hull.getAttribute('position').count).toBeGreaterThan(500)
    expect(model.hull.getAttribute('color')).toBeUndefined()
    expect(model.trim).not.toBeNull()
    expect(model.trim!.getAttribute('color')).toBeUndefined()
    expect(model.detail).not.toBeNull()
    expect(model.detail!.getAttribute('color').count).toBe(model.detail!.getAttribute('position').count)
    for (const v of vertices(model)) {
      expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)).toBe(true)
    }
    // 폴리곤 예산: 한 척이 2만 삼각형을 넘지 않는다 (레가타는 네 척을 그린다)
    const triangles = [model.hull, model.trim!, model.detail!].reduce((n, g) => n + g.getAttribute('position').count / 3, 0)
    expect(triangles).toBeLessThan(20_000)
  })

  it.each(OPEN)('%s: 노가 지나는 자리와 로어의 자리에는 장식이 없다', shape => {
    for (const v of vertices(models.get(shape)!)) {
      // 노의 안쪽 자루는 노받이(높이 0.47)에서 손잡이로 올라간다 — 그 아래로만 꾸민다
      if (v.x > -1.15 && v.x < 0.55 && Math.abs(v.z) >= 0.2) expect(v.y).toBeLessThan(DIMS.lockY - 0.01)
      // 시트·다리가 움직이는 가운데 통로는 레일 받침(0.18)까지만
      if (v.x > -0.75 && v.x < 0.6 && Math.abs(v.z) < 0.2) expect(v.y).toBeLessThan(0.19)
    }
  })

  it.each(OPEN)('%s: 선미 장식은 추격 카메라와 로어 사이를 가리지 않는다', shape => {
    for (const v of vertices(models.get(shape)!)) {
      if (v.x < -1.0) expect(v.y).toBeLessThan(sternSightline(v.x))
    }
  })

  it('뱃머리 장식은 로어의 머리 위로 솟아 뒤에서도 보인다 — 오리·백조·용·바이킹', () => {
    // 추격 카메라에서 로어의 정수리(높이 1.25)를 스치는 시선보다 높아야 보인다
    const overHead = (x: number) => 2.65 - (2.65 - 1.25) * ((x + 11.5) / 11.7)
    for (const shape of ['duck', 'swan', 'dragon', 'viking'] as const) {
      const top = vertices(models.get(shape)!).filter(v => v.x > 1).reduce((best, v) => (v.y > best.y ? v : best))
      expect(top.y).toBeGreaterThan(overHead(top.x) + 0.15)
    }
  })

  it('실루엣이 서로 다르다 — 높이와 길이가 겹치는 보트가 없다', () => {
    const sizes = OPEN.map(shape => {
      const box = new THREE.Box3().setFromPoints(vertices(models.get(shape)!))
      return `${(box.max.x - box.min.x).toFixed(1)}x${box.max.y.toFixed(1)}`
    })
    expect(new Set(sizes).size).toBe(OPEN.length)
  })
})
