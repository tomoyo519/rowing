import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { COURSES, VENUES, pickVenue, venueById, type Course } from '../game/courses'
import { BIOMES, biomeSpec, type Biome } from '../game/biome'
import { BRIGHT_KINDS, createWeatherSchedule, resolveWeatherAppearance, weatherAt, WeatherSystem, WEATHER_KINDS } from './weather'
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
  it('아홉 장소를 고를 수 있고 템스·보스반 말고는 기후대가 저마다 다르다', () => {
    expect(VENUES.map(v => v.id)).toEqual([
      'henley', 'bosbaan', 'sahara', 'antarctica', 'amazon', 'volcano', 'sakura', 'seoul', 'lagoon',
    ])
    expect(venueById('sahara')!.biome).toBe('desert')
    expect(venueById('antarctica')!.biome).toBe('antarctic')
    expect(venueById('amazon')!.biome).toBe('amazon')
    expect(venueById('volcano')!.biome).toBe('volcanic')
    expect(venueById('sakura')!.biome).toBe('sakura')
    expect(venueById('seoul')!.biome).toBe('city')
    expect(venueById('lagoon')!.biome).toBe('tropical')
    // 기후대 하나에 장소 하나 (온대만 둘)
    const biomes = VENUES.map(v => v.biome).filter(Boolean)
    expect(new Set(biomes).size).toBe(biomes.length)
    expect(new Set(VENUES.map(v => v.label)).size).toBe(VENUES.length)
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
    const kinds = (biome: Biome) => {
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
    for (const biome of ['desert', 'antarctic', 'amazon', 'volcanic', 'sakura', 'city', 'tropical'] as const) {
      expect(kinds(biome).props).toEqual(new Set(BIOMES[biome].props))
      // 나무 비율표에 적은 종류만 선다
      for (const kind of kinds(biome).trees) expect(Object.keys(BIOMES[biome].trees)).toContain(kind)
    }
    const lava = kinds('volcanic')
    expect([...lava.trees].sort()).toEqual(['basalt', 'charred'])
    expect(lava.props.has('lavapool') && lava.props.has('vent')).toBe(true)
    const blossom = kinds('sakura')
    expect(blossom.trees.has('cherry')).toBe(true)
    expect(blossom.props.has('torii') && blossom.props.has('stonelantern') && blossom.props.has('teahouse')).toBe(true)
    expect(kinds('city').props.has('streetlight')).toBe(true)
    expect([...kinds('tropical').trees]).toEqual(['palm'])
    expect(kinds('tropical').props.has('parasol')).toBe(true)
  })

  it('예전 장소의 강변 배치는 새 소품이 생겨도 그대로다', () => {
    // 물가 거리 표에 칸을 보태면 난수 순서가 밀린다 — 새 소품은 따로 본다
    const layout = createSceneryLayout(base.id)
    expect(layout.props.map(p => p.kind).slice(0, 5)).toEqual(['cottage', 'manor', 'deer', 'sheep', 'heron'])
    const again = createSceneryLayout(base.id, 'temperate')
    expect(again.props.map(p => [p.kind, p.z, p.baseX])).toEqual(layout.props.map(p => [p.kind, p.z, p.baseX]))
    for (const prop of layout.props) expect(Math.abs(prop.z)).toBeGreaterThan(12)
  })

  it('장소마다 미니맵 색과 강을 건너는 떼가 정해져 있다', () => {
    const groups = new Set<string>()
    for (const [biome, spec] of Object.entries(BIOMES)) {
      for (const color of [spec.mini.land, spec.mini.bank, ...spec.mini.river]) expect(color, biome).toMatch(/^rgba\(\d+,\d+,\d+,\.\d+\)$/)
      expect(spec.crossing.dot, biome).toMatch(/^#[0-9a-f]{6}$/)
      expect(spec.crossing.group.endsWith(' 떼'), biome).toBe(true)
      expect(spec.crossing.group.startsWith(spec.crossing.one), biome).toBe(true)
      expect(spec.crossing.subject.startsWith(spec.crossing.one), biome).toBe(true)
      expect(/[이가]$/.test(spec.crossing.subject), biome).toBe(true)
      groups.add(spec.crossing.group)
    }
    // 장소마다 다른 떼가 건넌다
    expect(groups.size).toBe(Object.keys(BIOMES).length)
    expect(BIOMES.temperate.crossing.group).toBe('백조 떼')
    expect(BIOMES.antarctic.crossing.group).toBe('펭귄 떼')
    expect(BIOMES.city.crossing.group).toBe('오리배 떼')
  })

  it('밤(한강)은 해 대신 달과 별이 뜨고, 빛이 어둡고, 창과 가로등이 빛난다', () => {
    const night = new World(at('seoul'), 'night:test')
    night.update(10, 10, 40, 6_000, 0)
    expect(night.scene.getObjectByName('scenery:stars')).toBeTruthy()
    const sunOf = (world: World) => {
      let sun: THREE.DirectionalLight | null = null
      world.scene.traverse(node => { if ((node as THREE.DirectionalLight).isDirectionalLight) sun = node as THREE.DirectionalLight })
      return sun as THREE.DirectionalLight | null
    }
    // 같은 날씨 일정이어도 밤의 달빛은 낮 햇빛의 절반에 못 미친다
    const scale = BIOMES.city.light!.sun
    expect(scale).toBeLessThan(0.5)
    expect(sunOf(night)!.intensity).toBeGreaterThan(0)
    expect(sunOf(night)!.intensity).toBeLessThan(2.3 * scale + 1e-6)
    // 해 원반은 숨는다 (weather-fx 아래 둘째 자식이 해 묶음)
    const fx = night.scene.getObjectByName('weather-fx')!
    expect(fx.children.some(child => child.type === 'Group' && child.name === '' && child.visible)).toBe(false)
    // 빛나는 것: 가로등(소품)과 빌딩 숲(능선)
    let glows = 0
    night.scene.traverse(node => { if (node.name === 'glow') glows++ })
    expect(glows).toBeGreaterThan(3)
    expect(night.scene.getObjectByName('scenery:backdrop:namsan')).toBeTruthy()
    night.dispose()
  })

  it('어느 장소든 밝은 날씨가 열에 여섯을 넘는다 — 밝은 날씨가 맑은 밤 하나뿐인 한강도', () => {
    for (const [biome, spec] of Object.entries(BIOMES)) {
      let bright = 0, total = 0
      for (let index = 0; index < 120; index++) {
        const sections = Array.from({ length: 10 }, (_, i) => ({ start: i * 180, end: (i + 1) * 180 }))
        for (const item of createWeatherSchedule(`${biome}-share-${index}`, 1_800, sections, spec.weather)) {
          expect(spec.weather, biome).toContain(item.kind)
          total++
          if (BRIGHT_KINDS.includes(item.kind)) bright++
        }
      }
      expect(bright / total, biome).toBeGreaterThan(0.58)
      expect(bright / total, biome).toBeLessThan(0.8)
    }
  })

  it('하나뿐인 밝은 날씨만 연달아 올 수 있다 — 궂은 날씨는 어디서도 연달아 오지 않는다', () => {
    for (const [biome, spec] of Object.entries(BIOMES)) {
      const brightKinds = spec.weather.filter(kind => BRIGHT_KINDS.includes(kind))
      let repeats = 0
      for (let seed = 0; seed < 40; seed++) {
        const sections = Array.from({ length: 14 }, (_, i) => ({ start: i * 120, end: (i + 1) * 120 }))
        const schedule = createWeatherSchedule(`${biome}-legal-${seed}`, 1_680, sections, spec.weather)
        schedule.forEach((segment, index) => {
          const previous = schedule[index - 1]?.kind
          if (previous === undefined) return
          expect(new Set([previous, segment.kind]), biome).not.toEqual(new Set(['rain', 'snow']))
          if (previous !== segment.kind) return
          repeats++
          expect(brightKinds, biome).toEqual([segment.kind])
        })
      }
      // 한강(맑은 밤 하나)만 같은 날씨가 이어진다
      expect(repeats > 0, biome).toBe(brightKinds.length === 1)
    }
    expect(Object.entries(BIOMES).filter(([, spec]) => spec.weather.filter(kind => BRIGHT_KINDS.includes(kind)).length === 1).map(([biome]) => biome)).toEqual(['city'])
  })

  it('벚꽃잎과 불티는 날씨와 상관없이 늘 날린다 (다른 장소에는 없다)', () => {
    for (const [biome, spec] of Object.entries(BIOMES)) {
      const system = new WeatherSystem(`${biome}:fall`, 600, undefined, spec.weather, { fall: spec.fall })
      const fall = system.precipitationRoot.getObjectByName('weather-fall') as THREE.Points | undefined
      expect(Boolean(fall), biome).toBe(Boolean(spec.fall))
      if (fall) {
        const read = () => Array.from((fall.geometry.getAttribute('position') as THREE.BufferAttribute).array.slice(0, 30))
        system.update(3, 3)
        const before = read()
        system.update(4, 4)
        const after = read()
        expect(after).not.toEqual(before)
        expect(after.every(Number.isFinite)).toBe(true)
        // 비·눈이 없어도 보인다
        expect((fall.material as THREE.PointsMaterial).opacity).toBe(spec.fall!.opacity)
      }
      system.dispose()
    }
    expect(Object.entries(BIOMES).filter(([, spec]) => spec.fall).map(([biome]) => biome).sort()).toEqual(['sakura', 'volcanic'])
    // 꽃잎은 떨어지고 불티는 떠오른다
    const rise = (speed: number) => {
      const system = new WeatherSystem('fall:direction', 600, undefined, ['clear'], { fall: { color: '#fff', size: 0.2, opacity: 1, speed } })
      const fall = system.precipitationRoot.getObjectByName('weather-fall') as THREE.Points
      const y = () => (fall.geometry.getAttribute('position') as THREE.BufferAttribute).getY(0)
      system.update(10, 10)
      const from = y()
      system.update(10.05, 10.05)
      return y() - from
    }
    expect(rise(BIOMES.sakura.fall!.speed)).toBeLessThan(0)
    expect(rise(BIOMES.volcanic.fall!.speed)).toBeGreaterThan(0)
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
      expect(Boolean(world.scene.getObjectByName(`scenery:backdrop:${spec.backdrop}`))).toBe(Boolean(spec.backdrop))
      expect(Boolean(world.scene.getObjectByName('scenery:stars'))).toBe(spec.light?.night === true)
      expect(Boolean(world.weather.precipitationRoot.getObjectByName('weather-fall'))).toBe(Boolean(spec.fall))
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
