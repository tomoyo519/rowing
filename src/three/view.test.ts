import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { COURSES } from '../game/courses'
import { createCoursePath, localPathPoint, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET, type CoursePath } from '../game/coursePath'
import { StrokeEngine } from '../game/stroke'
import { COLORS_PACE, COLORS_PLAYER, COLORS_RIVALS, Rig } from './rig'
import {
  CAMERAS, FRAME_M, PACE_LANE_Z, framePull, frameShiftWeight, paceFramePull, paceStrokeRate, placeCamera, turnEffects, turnStrengthAt,
} from './view'
import { PACE_FOLLOW_GAP_M } from '../game/state'
import { World } from './world'

describe('페이스메이커 레이스 배치', () => {
  it('동률이어도 서로 다른 모든 스트로크 위상에서 두 리그가 겹치지 않는다', () => {
    const player = new Rig(COLORS_PLAYER)
    const pace = new Rig(COLORS_PACE, 0.75)
    pace.group.position.z = PACE_LANE_Z
    const engine = new StrokeEngine()
    engine.spm = 26
    const playerBounds = new THREE.Box3().makeEmpty()
    const paceBounds = new THREE.Box3().makeEmpty()

    for (let i = 0; i < 60; i++) {
      engine.phase = i / 60
      player.apply(engine.pose(), 1 / 60, 4)
      playerBounds.union(new THREE.Box3().setFromObject(player.group))

      engine.phase = i / 60
      pace.apply(engine.pose(), 1 / 60, 4)
      paceBounds.union(new THREE.Box3().setFromObject(pace.group))
    }

    expect(playerBounds.intersectsBox(paceBounds)).toBe(false)
    expect(playerBounds.min.z - paceBounds.max.z).toBeGreaterThan(0.25)
  })

  it('구간 강도에 따라 페이스메이커 레이트가 오르되 안전 범위를 지킨다', () => {
    expect(paceStrokeRate(0.8)).toBe(18)
    expect(paceStrokeRate(1)).toBe(24)
    expect(paceStrokeRate(1.4)).toBe(38)
  })

  it('기준 스플릿이 빠를수록 페이스메이커가 더 높은 레이트로 젓는다', () => {
    expect(paceStrokeRate(1, 135)).toBeCloseTo(26, 6)
    expect(paceStrokeRate(1, 105)).toBeCloseTo(32, 6)
    expect(paceStrokeRate(1.3, 105)).toBe(38)
    expect(paceStrokeRate(1, 150)).toBeCloseTo(23, 6)
  })

  it('멀리 앞선 보트를 좇아 카메라를 밀지 않는다 — 굽은 강에서도 내 보트가 화면에 남는다', () => {
    const D = Math.abs(CAMERAS[0]!.pos[0])   // 추격 카메라: 내 보트까지 11.5m
    // 나란하면 두 보트의 한가운데 (예전과 같다)
    expect(frameShiftWeight(D, D)).toBe(1)
    // 80m 앞, 굽이 때문에 옆으로 17.2m 떨어진 페이스 보트 (실제로 잰 값): 카메라가 미는 양은 2m도 안 된다
    const shift = (-17.2 * frameShiftWeight(D, D + 80)) / 2
    expect(Math.abs(shift)).toBeLessThan(2)
    // 멀수록 덜 민다 (단조 감소)
    let prev = 1
    for (const along of [5, 10, 20, 40, 80, 160, 320]) {
      const w = frameShiftWeight(D, D + along)
      expect(w).toBeLessThan(prev)
      expect(w).toBeGreaterThan(0)
      prev = w
    }
    // 살짝 뒤로 처진 보트는 아직 화면에 있다 — 예전처럼 한가운데를 잡는다
    expect(frameShiftWeight(D, D - 3)).toBe(1)
    expect(frameShiftWeight(D, D / 2)).toBe(1)
    // 화면을 벗어난 뒤로는 줄어들다가 카메라 평면에서 0 — 카메라 뒤의 보트는 좇지 않는다 (뒤 보기 창이 맡는다)
    expect(frameShiftWeight(D, D / 4)).toBeCloseTo(0.5, 10)
    expect(frameShiftWeight(D, 0)).toBe(0)
    expect(frameShiftWeight(D, -50)).toBe(0)
    // 뒤를 돌아보는 정면 카메라도 같은 식이다 (깊이만 넣으면 된다)
    const F = Math.abs(CAMERAS[2]!.pos[0])
    expect(frameShiftWeight(F, F)).toBe(1)
    expect(frameShiftWeight(F, F + 80)).toBeLessThan(0.3)
  })

  it('모든 코스·모든 자리에서 내 보트는 화면 안에 남고, 옆이나 앞의 페이스 보트도 함께 보인다', () => {
    // 아이패드 11인치 가로 화면. 예전 식(90m 안이면 거리와 상관없이 두 보트의 한가운데)은 굽이에서 내 보트가 화면 밖(|x| 2.1)까지 밀렸다
    const aspect = 1194 / 790
    const point = new THREE.Vector3()
    for (const cam of CAMERAS) {
      const camera = new THREE.PerspectiveCamera(cam.fov, aspect, 0.1, 700)
      let playerWorst = 0
      let paceWorst = 0
      for (const course of COURSES) {
        const path = createCoursePath(course.id)
        for (let distance = 0; distance <= 9_000; distance += 25) {
          const turn = turnEffects(turnStrengthAt(path, distance))
          for (let along = -FRAME_M + 1; along < FRAME_M; along += 3) {
            const pace = localPathPoint(path, distance, along, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
            // 자리를 잡은 뒤의 카메라 — 0(내 보트)과 페이스 보트가 당기는 양의 가운데
            placeCamera(camera, cam, framePull(cam, along, pace.z) / 2, turn, 0.7, 0)
            playerWorst = Math.max(playerWorst, Math.abs(point.set(0, 0.6, 0).project(camera).x))
            // 추격 카메라에서 바로 옆(뒤 보기 창이 켜지기 전)부터 앞쪽 끝까지
            if (cam === CAMERAS[0] && along >= -3) {
              paceWorst = Math.max(paceWorst, Math.abs(point.set(pace.x, 0.6, pace.z).project(camera).x))
            }
          }
        }
      }
      // 화면 끝이 1. 나란히 달릴 때 굽이에서 0.67쯤이 가장 치우친 자리다 (예전에도 같았다)
      expect(playerWorst, cam.name).toBeLessThan(0.75)
      expect(paceWorst, cam.name).toBeLessThan(0.9)
    }
  })

  it('출발 전에는 카운트다운 중에 미리 저어도 나란히 선 구도를 지킨다 — 출발하면서 카메라가 미끄러지지 않는다', () => {
    for (const cam of CAMERAS) {
      const alongside = framePull(cam, 0, PACE_LANE_Z)
      expect(alongside, cam.name).toBe(PACE_LANE_Z)
      // 카운트다운 중에 16m 앞서 나갔다 (미리 젓는 사용자·시뮬레이터): 출발하면 다시 나란히 서므로 구도는 그대로
      expect(paceFramePull(cam, false, 16, PACE_LANE_Z), cam.name).toBe(alongside)
      expect(paceFramePull(cam, false, -200, -40), cam.name).toBe(alongside)
      // 출발한 뒤: 나란하면 그대로, 프레임 범위(90m) 밖이면 당기지 않는다
      expect(paceFramePull(cam, true, 0, PACE_LANE_Z), cam.name).toBe(alongside)
      expect(paceFramePull(cam, true, -FRAME_M, -20), cam.name).toBe(0)
      expect(paceFramePull(cam, true, FRAME_M, -20), cam.name).toBe(0)
    }
    // 출발한 뒤 추격 카메라(내 보트 11.5m 뒤)에서 16m 뒤처진 페이스 보트는 카메라 뒤다 — 좇지 않는다 (뒤 보기 창이 맡는다)
    expect(paceFramePull(CAMERAS[0]!, true, 16, PACE_LANE_Z)).toBeCloseTo(0, 10)
  })

  it('따라오기는 페이스 보트가 카메라 프레임을 벗어나는 거리에서 일어난다', () => {
    // state.ts는 three를 모르므로 숫자를 따로 갖는다 — 둘이 어긋나면 페이스 보트가 화면 밖에서 머물거나 너무 일찍 돌아온다
    expect(PACE_FOLLOW_GAP_M).toBe(FRAME_M)
  })

  it('보트가 가장 많은 추월 모드(나 + 라이벌 둘)와 날씨를 합쳐도 iPad용 drawable 예산을 넘지 않는다', () => {
    const world = new World(COURSES[0]!)
    const player = new Rig(COLORS_PLAYER)
    const rivals = COLORS_RIVALS.slice(0, 2).map(colors => new Rig(colors))
    world.scene.add(player.group, ...rivals.map(r => r.group))

    const drawables: THREE.Object3D[] = []
    world.scene.traverse(node => {
      if (
        node instanceof THREE.Mesh
        || node instanceof THREE.Points
        || node instanceof THREE.LineSegments
      ) drawables.push(node)
    })
    // 나무마다 잎사귀 카드 메시가 하나씩 더 붙어 예전(430)보다 늘었다 — 대부분은 절두체 밖이라 그려지지 않는다
    expect(drawables.length).toBeLessThan(480)
    world.dispose()
  })
})

describe('커브 체감', () => {
  it('앞쪽 굽이를 양방향 -1..1 강도로 안정적으로 읽는다', () => {
    const path = createCoursePath('curve-feel-test')
    const strengths = Array.from({ length: 101 }, (_, i) => turnStrengthAt(path, i * 12))
    expect(strengths.every(Number.isFinite)).toBe(true)
    expect(strengths.every(value => Math.abs(value) <= 1)).toBe(true)
    expect(strengths.some(value => value > 0.15)).toBe(true)
    expect(strengths.some(value => value < -0.15)).toBe(true)
  })

  it('좌우 커브 효과가 같은 크기와 반대 방향이다', () => {
    const left = turnEffects(0.72)
    const right = turnEffects(-0.72)
    for (const key of Object.keys(left) as (keyof typeof left)[]) {
      expect(left[key]).toBeCloseTo(-right[key], 10)
    }
    expect(Math.abs(turnEffects(99).cameraBank)).toBeLessThanOrEqual(Math.PI / 45)
  })

  it('직선 코스에서는 보트와 카메라를 기울이지 않는다', () => {
    const straight: CoursePath = {
      primaryAmplitude: 0, primaryWavelength: 500, primaryPhase: 0,
      secondaryAmplitude: 0, secondaryWavelength: 300, secondaryPhase: 0,
    }
    expect(turnStrengthAt(straight, 800)).toBeCloseTo(0, 12)
    expect(Object.values(turnEffects(0)).every(value => value === 0)).toBe(true)
  })

  it('기본 카메라는 첨부 레퍼런스와 같은 중앙 추격 시점이다', () => {
    expect(CAMERAS[0]!.name).toBe('추격')
    expect(CAMERAS[0]!.pos[2]).toBe(0)
  })
})
