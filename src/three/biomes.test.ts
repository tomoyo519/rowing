import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { COURSES, VENUES, pickVenue, venueById, type Course } from '../game/courses'
import { BIOMES, biomeSpec } from '../game/biome'
import { createWeatherSchedule, resolveWeatherAppearance, weatherAt, WEATHER_KINDS } from './weather'
import { createSceneryLayout, World } from './world'

const base = COURSES[0]!
const at = (venueId: string): Course => ({ ...base, venue: venueById(venueId)! })

function drawables(world: World) {
  const list: THREE.Object3D[] = []
  world.scene.traverse(node => {
    const mesh = node as THREE.Mesh
    if (mesh.isMesh || (node as THREE.Points).isPoints || (node as THREE.LineSegments).isLineSegments) list.push(node)
  })
  return list
}

describe('장소(기후대)', () => {
  it('템스·보스반·사막·남극·아마존을 고를 수 있고 사막·남극·아마존은 기후대가 다르다', () => {
    expect(VENUES.map(v => v.id)).toEqual(['henley', 'bosbaan', 'sahara', 'antarctica', 'amazon'])
    expect(venueById('sahara')!.biome).toBe('desert')
    expect(venueById('antarctica')!.biome).toBe('antarctic')
    expect(venueById('amazon')!.biome).toBe('amazon')
    expect(venueById('nowhere')).toBeNull()
    for (const v of VENUES) {
      const ats = v.landmarks.map(l => l.at)
      expect([...ats].sort((a, b) => a - b)).toEqual(ats)
      expect(ats.every(a => a > 0 && a < 1)).toBe(true)
    }
  })

  it("'자동'은 직전에 탄 장소를 빼고 고른다", () => {
    for (const last of VENUES) {
      for (let i = 0; i < 20; i++) expect(pickVenue(i / 20, last.id).id).not.toBe(last.id)
    }
    expect(new Set(Array.from({ length: 50 }, (_, i) => pickVenue(i / 50, null).id)).size).toBe(VENUES.length)
    expect(pickVenue(0.9999999, 'henley')).toBeDefined()
  })

  it('장소에 없는 날씨는 오지 않는다 — 사막에 눈·비, 남극에 비·단풍, 아마존에 눈', () => {
    for (const [biome, spec] of Object.entries(BIOMES)) {
      const seen = new Set<string>()
      for (let seed = 0; seed < 40; seed++) {
        for (const segment of createWeatherSchedule(`${biome}:${seed}`, 40 * 60, undefined, spec.weather)) seen.add(segment.kind)
      }
      for (const kind of seen) expect(spec.weather).toContain(kind)
      // 허락된 날씨는 모두 나온다
      expect(seen.size).toBe(spec.weather.length)
    }
    expect(BIOMES.desert.weather).not.toContain('snow')
    expect(BIOMES.antarctic.weather).not.toContain('rain')
    expect(BIOMES.amazon.weather).not.toContain('snow')
  })

  it('허락된 날씨가 셋뿐이어도 같은 날씨가 연달아 오지 않는다', () => {
    const schedule = createWeatherSchedule('desert:x', 60 * 60, undefined, BIOMES.desert.weather)
    for (let i = 1; i < schedule.length; i++) expect(schedule[i]!.kind).not.toBe(schedule[i - 1]!.kind)
  })

  it('모래와 눈은 날씨가 바뀌어도 제 색을 지킨다 (온대 강은 날씨 색을 따른다)', () => {
    const palette = (id: string) => {
      const p = venueById(id)!.palette
      return {
        skyTop: new THREE.Color(p.skyTop), skyBottom: new THREE.Color(p.skyBottom),
        water: new THREE.Color(p.water), waterDeep: new THREE.Color(p.waterDeep), land: new THREE.Color(p.land),
      }
    }
    const clear = weatherAt(createWeatherSchedule('x', 60, [{ start: 0, end: 60 }], ['clear']), 10)
    const sand = resolveWeatherAppearance(palette('sahara'), clear, undefined, BIOMES.desert.tint).land
    // 모래는 붉은 기가 초록보다 세다. 날씨 색(초록 풀밭)을 그대로 입히면 뒤집힌다
    expect(sand.r).toBeGreaterThan(sand.g)
    expect(sand.g).toBeGreaterThan(sand.b)
    const snow = resolveWeatherAppearance(palette('antarctica'), clear, undefined, BIOMES.antarctic.tint).land
    expect(Math.min(snow.r, snow.g, snow.b)).toBeGreaterThan(0.6)
    const meadow = resolveWeatherAppearance(palette('henley'), clear).land
    expect(meadow.g).toBeGreaterThan(meadow.r)
  })

  it('기후대마다 나무와 소품이 다르다', () => {
    const kinds = (biome: 'temperate' | 'desert' | 'antarctic' | 'amazon') => {
      const layout = createSceneryLayout(base.id, biome)
      return { trees: new Set(layout.trees.map(t => t.kind)), props: new Set(layout.props.map(p => p.kind)) }
    }
    expect(kinds('temperate')).toEqual({
      trees: new Set(createSceneryLayout(base.id).trees.map(t => t.kind)),
      props: new Set(createSceneryLayout(base.id).props.map(p => p.kind)),
    })
    const desert = kinds('desert')
    expect([...desert.trees].sort()).toEqual(['cactus', 'palm'])
    expect(desert.props.has('camel')).toBe(true)
    expect(desert.props.has('cow')).toBe(false)
    const ice = kinds('antarctic')
    expect([...ice.trees]).toEqual(['icespire'])
    expect(ice.props.has('penguins') && ice.props.has('igloo') && ice.props.has('seal')).toBe(true)
    const jungle = kinds('amazon')
    expect(jungle.trees.has('kapok') && jungle.trees.has('palm')).toBe(true)
    expect(jungle.props.has('hut') && jungle.props.has('capybara')).toBe(true)
    // 모든 소품 종류가 한 번은 나온다
    for (const biome of ['desert', 'antarctic', 'amazon'] as const) {
      expect(kinds(biome).props).toEqual(new Set(BIOMES[biome].props))
    }
  })

  for (const venue of VENUES) {
    it(`${venue.label}: 월드가 만들어지고 프레임이 돌며 드로 수가 예산 안이다`, () => {
      const course = at(venue.id)
      const world = new World(course, `${course.id}:test`)
      const total = 6_000
      for (const [t, d] of [[0, 0], [30, 120], [600, 2_400], [1_700, 5_900]] as const) {
        world.update(t, t, d, total, 0)
      }
      const list = drawables(world)
      expect(list.length).toBeLessThan(430)
      // 랜드마크는 장소에 적은 수만큼, 이름과 함께 생긴다
      expect(venue.landmarks.every(l => world.scene.getObjectByName(`landmark:${l.kind}`))).toBe(true)
      // 모든 메시의 정점이 유한하다 (NaN 좌표는 화면 전체를 깨뜨린다)
      for (const node of list) {
        const position = (node as THREE.Mesh).geometry?.getAttribute('position') as THREE.BufferAttribute | undefined
        if (!position) continue
        for (let i = 0; i < position.count; i += Math.max(1, Math.floor(position.count / 50))) {
          expect(Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i))).toBe(true)
        }
      }
      const spec = biomeSpec(venue.biome)
      expect(Boolean(world.scene.getObjectByName('scenery:treeline'))).toBe(spec.treeline)
      expect(Boolean(world.scene.getObjectByName('scenery:bushes'))).toBe(spec.bushes)
      expect(Boolean(world.scene.getObjectByName('scenery:floe'))).toBe(spec.afloat === 'floes')
      expect(Boolean(world.scene.getObjectByName('scenery:duck'))).toBe(spec.afloat === 'ducks')
      // 얼음 조각은 오리 소리를 내지 않는다
      if (spec.afloat !== 'ducks') expect(world.getAmbientPresence().duck.distance).toBe(Number.POSITIVE_INFINITY)
      for (const segment of world.weather.schedule) expect(spec.weather).toContain(segment.kind)
      world.dispose()
    })
  }

  it('여섯 날씨 이름은 기후대 표와 같은 철자다', () => {
    for (const spec of Object.values(BIOMES)) for (const kind of spec.weather) expect(WEATHER_KINDS).toContain(kind)
  })
})
