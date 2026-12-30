import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { COURSES, venueById, type Course } from '../game/courses'
import { BIOMES } from '../game/biome'
import { WeatherSystem, type WeatherSegment } from './weather'
import { World } from './world'

/**
 * 바람 세기가 바뀌는 일정 — 10분째 맑음(0.06)→바람(1), 20분째 →비(0.55), 30분째 →눈(0.35).
 * 예전에는 바람에 밀리는 양이 '시각 × 지금 세기'여서, 세기가 바뀌는 20초 동안 그 곱이 통째로 변했다:
 * 10분째에 꽃잎이 수십 m/s로 쓸려 가고 구름·풍차·깃발이 휙 돌았다. 뒤로 갈수록(시각이 클수록) 더 심했다.
 */
const SCHEDULE: WeatherSegment[] = [
  { kind: 'clear', start: 0, end: 600, transitionSec: 0 },
  { kind: 'wind', start: 600, end: 1200, transitionSec: 20 },
  { kind: 'rain', start: 1200, end: 1800, transitionSec: 20 },
  { kind: 'snow', start: 1800, end: 2400, transitionSec: 20 },
]
const FPS = 30

function systemWith(schedule: WeatherSegment[], ambient = {}) {
  const system = new WeatherSystem('wind-travel', 2400, undefined, undefined, ambient)
  system.schedule.length = 0
  system.schedule.push(...schedule)
  return system
}

const median = (values: number[]) => [...values].sort((a, b) => a - b)[values.length >> 1]!

/** from…to 초를 30fps로 돌리며 프레임마다 입자의 가로 빠르기(m/s) 중앙값을 재고, 그 최댓값을 돌려준다 */
function peakLateralSpeed(system: WeatherSystem, name: string, stride: number, from: number, to: number) {
  const object = system.precipitationRoot.getObjectByName(name) as THREE.Points | THREE.LineSegments
  const position = object.geometry.getAttribute('position') as THREE.BufferAttribute
  const read = () => { const xs: number[] = []; for (let i = 0; i < position.count; i += stride) xs.push(position.getX(i)); return xs }
  system.update(from, from)
  let before = read(), wasVisible = object.visible, peak = 0, frames = 0
  for (let t = from + 1 / FPS; t <= to; t += 1 / FPS) {
    system.update(t, t)
    const after = read()
    // 보이지 않는 동안에는 자리를 갱신하지 않는다 — 둘 다 보이는 프레임끼리만 잰다
    if (object.visible && wasVisible) {
      peak = Math.max(peak, median(after.map((x, i) => Math.abs(x - before[i]!) * FPS)))
      frames++
    }
    before = after; wasVisible = object.visible
  }
  return { peak, frames }
}

describe('바람이 민 양 (WeatherSystem.windTravel)', () => {
  it('바람 세기를 시간으로 적분한다', () => {
    const windy = systemWith([{ kind: 'wind', start: 0, end: 2400, transitionSec: 0 }])
    for (let t = 0; t <= 10.0001; t += 0.1) windy.update(t, t)
    expect(windy.state.windStrength).toBe(1)
    expect(windy.windTravel).toBeCloseTo(10, 6)
    const calm = systemWith([{ kind: 'clear', start: 0, end: 2400, transitionSec: 0 }])
    for (let t = 0; t <= 10.0001; t += 0.1) calm.update(t, t)
    expect(calm.windTravel).toBeCloseTo(10 * calm.state.windStrength, 6)
    expect(calm.windTravel).toBeLessThan(1)
    windy.dispose(); calm.dispose()
  })

  it('시계가 멈추거나 뒤로 가면 늘지 않고, 줄지도 않는다', () => {
    const system = systemWith([{ kind: 'wind', start: 0, end: 2400, transitionSec: 0 }])
    system.update(5, 5)
    const at = system.windTravel
    system.update(5, 5)
    expect(system.windTravel).toBe(at)
    system.update(2, 2)
    expect(system.windTravel).toBe(at)
    system.update(3, 3)
    expect(system.windTravel).toBeCloseTo(at + 1, 6)
    system.dispose()
  })

  it('바람이 바뀌는 동안에도 꽃잎·불티가 휙 쓸려 가지 않는다', () => {
    for (const biome of ['sakura', 'volcanic'] as const) {
      const system = systemWith(SCHEDULE, { fall: BIOMES[biome].fall })
      const calm = peakLateralSpeed(system, 'weather-fall', 1, 560, 598)
      const changing = peakLateralSpeed(system, 'weather-fall', 1, 598, 640)
      expect(calm.frames).toBeGreaterThan(1000)
      // 흔들림 + 바람에 밀리는 빠르기(0.25 + 세기×0.9)
      expect(calm.peak, biome).toBeLessThan(1.2)
      expect(changing.peak, biome).toBeLessThan(2.4)
      system.dispose()
    }
  })

  it('비와 눈도 바람이 바뀌는 동안 옆으로 쓸려 가지 않는다', () => {
    const system = systemWith(SCHEDULE)
    // 20분째 바람→비: 비가 보이기 시작하는 동안 세기가 1에서 0.55로 내려간다
    const rain = peakLateralSpeed(system, 'weather-rain', 2, 1198, 1240)
    expect(rain.frames).toBeGreaterThan(600)
    expect(rain.peak).toBeLessThan(1.8 + 0.01)
    // 30분째 비→눈
    const snow = peakLateralSpeed(system, 'weather-snow', 1, 1798, 1840)
    expect(snow.frames).toBeGreaterThan(600)
    expect(snow.peak).toBeLessThan(0.9)
    system.dispose()
  })

  it('구름·풍차·깃발도 바람이 바뀌는 동안 제 빠르기를 넘지 않는다', () => {
    const course: Course = { ...COURSES[0]!, venue: venueById('bosbaan')! }
    const world = new World(course, 'wind-travel')
    world.weather.schedule.length = 0
    world.weather.schedule.push(...SCHEDULE)
    const inner = world as unknown as {
      clouds: { obj: THREE.Object3D }[]; spinners: THREE.Object3D[]; flagCloths: THREE.Mesh[]
    }
    expect(inner.clouds.length).toBeGreaterThan(3)
    const windmill = inner.spinners.find(s => s.userData.spin === undefined)!
    const cloth = inner.flagCloths[0]!
    expect(windmill).toBeTruthy()
    expect(cloth).toBeTruthy()

    // 깃발의 물결 위상: z = sin(x·2.2 − 위상)·진폭·x 이므로 x가 다른 두 정점에서 위상을 되찾는다
    const flag = cloth.geometry.getAttribute('position') as THREE.BufferAttribute
    let near = -1, far = -1
    for (let i = 0; i < flag.count; i++) {
      if (near < 0 && Math.abs(flag.getX(i) - 1.1) < 1e-3) near = i
      if (far < 0 && Math.abs(flag.getX(i) - 2.2) < 1e-3) far = i
    }
    expect(near).toBeGreaterThanOrEqual(0)
    expect(far).toBeGreaterThanOrEqual(0)
    const phase = () => {
      const amplitude = 0.06 + world.weather.state.windStrength * 0.22
      const s1 = flag.getZ(near) / (amplitude * 1.1), s2 = flag.getZ(far) / (amplitude * 2.2)
      const delta = 1.1 * 2.2
      const c1 = (s2 - s1 * Math.cos(delta)) / Math.sin(delta)
      return 1.1 * 2.2 - Math.atan2(s1, c1)
    }
    const turn = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a)))

    const total = 2000
    let peakCloud = 0, peakSpin = 0, peakFlag = 0
    world.update(596, 596, 500, total, 0)
    let clouds = inner.clouds.map(c => c.obj.position.x), spin = windmill.rotation.z, wave = phase()
    for (let t = 596 + 1 / FPS; t <= 626; t += 1 / FPS) {
      world.update(t, t, 500, total, 0)
      const nextClouds = inner.clouds.map(c => c.obj.position.x)
      peakCloud = Math.max(peakCloud, median(nextClouds.map((x, i) => Math.abs(x - clouds[i]!) * FPS)))
      peakSpin = Math.max(peakSpin, Math.abs(windmill.rotation.z - spin) * FPS)
      const nextWave = phase()
      peakFlag = Math.max(peakFlag, turn(wave, nextWave) * FPS)
      clouds = nextClouds; spin = windmill.rotation.z; wave = nextWave
    }
    // 가장 센 바람에서의 제 빠르기: 구름 0.5 + 2.1 m/s, 풍차 0.35 + 0.9 rad/s, 깃발 4 + 5 rad/s
    expect(peakCloud).toBeLessThan(2.6 + 0.05)
    expect(peakSpin).toBeLessThan(1.25 + 0.02)
    expect(peakFlag).toBeLessThan(9 + 0.2)
    // 바람이 세지면 실제로 빨라지기는 한다
    expect(peakCloud).toBeGreaterThan(2)
    expect(peakSpin).toBeGreaterThan(1)
    world.dispose()
  }, 60000)
})
