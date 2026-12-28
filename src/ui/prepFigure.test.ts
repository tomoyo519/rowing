import { describe, expect, it } from 'vitest'
import { coreRound, EXTRA_BLOCKS } from '../game/prep'
import { figurePose, FLOOR_Y, footTip, ik, type FigurePose, type Pt } from './prepFigure'

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1])
const points = (f: FigurePose): Pt[] => [f.head, f.neck, f.hip, ...f.arms.flat(), ...f.legs.flat()]
const IDS = ['squat', ...coreRound(1, 1).flatMap(s => (s.kind === 'rest' ? [] : [s.id]))]

describe('준비 운동 동작 그림', () => {
  it('모든 동작(스쿼트 + 코어 한 라운드)에 그림이 있고, 어느 순간에도 상자 안·바닥 위에 있다', () => {
    expect(IDS).toEqual(['squat', 'plank', 'crunch', 'leg-raise', 'twist', 'side-plank-l', 'side-plank-r', 'bird-dog'])
    const standing = JSON.stringify(figurePose(null, 0, 0, 0))
    for (const id of IDS) {
      let moved = false
      for (let i = 0; i <= 40; i++) {
        const f = figurePose(id, i / 40, 3, i * 0.1)
        for (const [x, y] of points(f)) {
          expect(Number.isFinite(x) && Number.isFinite(y), id).toBe(true)
          expect(x, id).toBeGreaterThanOrEqual(2)
          expect(x, id).toBeLessThanOrEqual(98)
          expect(y, id).toBeGreaterThanOrEqual(2)
          expect(y, id).toBeLessThanOrEqual(FLOOR_Y + 0.01)
        }
        if (JSON.stringify(f) !== standing) moved = true
      }
      // 서 있는 기본 자세와 달라야 한다 — id가 빠지면 그냥 서 있게 된다
      expect(moved, id).toBe(true)
    }
  })

  it('스쿼트: 발은 바닥에 붙어 있고, 한 번이 끝나면 선 자세로 돌아오며, 다리·몸통 길이가 늘지 않는다', () => {
    const top = figurePose('squat', 0, 0, 0)
    const bottom = figurePose('squat', 0.5, 0, 0)
    expect(figurePose('squat', 1, 0, 0).hip[1]).toBeCloseTo(top.hip[1], 6)
    expect(bottom.hip[1] - top.hip[1]).toBeGreaterThan(15)   // 엉덩이가 충분히 내려간다
    expect(bottom.hip[0]).toBeLessThan(top.hip[0])            // 뒤로 빠진다
    for (let i = 0; i <= 20; i++) {
      const f = figurePose('squat', i / 20, 0, 0)
      const [knee, foot] = f.legs[0]
      expect(foot[1]).toBe(FLOOR_Y)
      expect(dist(knee, foot)).toBeCloseTo(20, 6)
      expect(dist(f.hip, knee)).toBeCloseTo(20, 6)
      expect(dist(f.neck, f.hip)).toBeCloseTo(26, 6)
    }
  })

  it('사람처럼 움직인다: 천천히 내려가 아래에서 잠깐 머물고 더 빨리 올라온다', () => {
    const drop = (phase: number) => figurePose('squat', phase, 0, 0).hip[1] - figurePose('squat', 0, 0, 0).hip[1]
    const bottom = drop(0.58)
    expect(drop(0.56)).toBeCloseTo(bottom, 6)          // 머문다
    expect(drop(0.6)).toBeCloseTo(bottom, 6)
    expect(drop(0.5)).toBeLessThan(bottom)              // 절반이 지나도 아직 내려가는 중이다
    expect(drop(0.3)).toBeLessThan(drop(0.5))
    expect(drop(0.9)).toBeLessThan(drop(0.1) + 1)       // 올라오는 쪽이 더 빠르다
    expect(drop(1)).toBeCloseTo(0, 6)
  })

  it('발끝은 보는 쪽을 향하고 바닥을 뚫지 않는다', () => {
    const stand = figurePose(null, 0, 0, 0)
    const [knee, ankle] = stand.legs[0]
    expect(footTip(knee, ankle, 1)[0]).toBeGreaterThan(ankle[0] + 4)
    expect(footTip(knee, ankle, -1)[0]).toBeLessThan(ankle[0] - 4)
    for (const id of IDS) for (let i = 0; i <= 10; i++) {
      const f = figurePose(id, i / 10, 1, 0)
      for (const [k, a] of f.legs) expect(footTip(k, a, f.facing ?? 1)[1], id).toBeLessThanOrEqual(FLOOR_Y)
    }
    expect(figurePose('side-plank-r', 0, 0, 0).facing).toBe(-1)
  })

  it('러시안 트위스트는 셀 때마다 반대쪽으로 간다', () => {
    const hand = (count: number) => figurePose('twist', 0, count, 0).arms[0][1][0]
    expect(hand(0)).toBeGreaterThan(hand(1))
    expect(hand(2)).toBeCloseTo(hand(0), 6)
    // 이어지는 동작이다: 한 번의 끝과 다음 번의 처음이 같다
    expect(figurePose('twist', 1, 4, 0).arms[0][1][0]).toBeCloseTo(figurePose('twist', 0, 5, 0).arms[0][1][0], 6)
  })

  it('사이드 플랭크는 좌우가 거울상이고, 버티기는 숨만 쉰다', () => {
    const l = figurePose('side-plank-l', 0, 0, 1)
    const r = figurePose('side-plank-r', 0, 0, 1)
    expect(r.neck[0]).toBeCloseTo(100 - l.neck[0], 6)
    expect(r.neck[1]).toBeCloseTo(l.neck[1], 6)
    const a = figurePose('plank', 0, 0, 0), b = figurePose('plank', 0, 0, 0.7)
    expect(Math.abs(a.neck[1] - b.neck[1])).toBeLessThan(1.5)
    expect(a.legs[0][1]).toEqual(b.legs[0][1])
  })

  it('추가 운동(하체·상체·전신·아령)의 모든 동작에 그림이 있고, 상자 안·바닥 위에 있다', () => {
    const ids = EXTRA_BLOCKS.flatMap(b => b.steps().flatMap(st => (st.kind === 'rest' ? [] : [st.id])))
    expect(ids).toEqual([
      'lunge', 'glute-bridge', 'calf-raise', 'wall-sit', 'push-up', 'superman', 'mountain-climber',
      'jumping-jack', 'burpee', 'db-goblet-squat', 'db-row', 'db-press', 'db-curl', 'db-deadlift',
    ])
    const standing = JSON.stringify(figurePose(null, 0, 0, 0))
    for (const id of ids) {
      let moved = false
      for (const count of [2, 3]) {
        for (let i = 0; i <= 40; i++) {
          const f = figurePose(id, i / 40, count, i * 0.1)
          for (const [x, y] of points(f)) {
            expect(Number.isFinite(x) && Number.isFinite(y), id).toBe(true)
            expect(x, id).toBeGreaterThanOrEqual(2)
            expect(x, id).toBeLessThanOrEqual(98)
            expect(y, id).toBeGreaterThanOrEqual(2)
            expect(y, id).toBeLessThanOrEqual(FLOOR_Y + 0.01)
          }
          if (JSON.stringify(f) !== standing) moved = true
          // 아령은 아령 운동에서만 든다
          expect(f.prop, id).toBe(id.startsWith('db-') ? 'dumbbell' : undefined)
          expect(f.wallX !== undefined, id).toBe(id === 'wall-sit')
        }
      }
      expect(moved, id).toBe(true)
    }
  })

  it('두 마디 관절: 마디 길이를 지키고, 닿지 않는 곳은 곧게 편다', () => {
    const k = ik([0, 0], [20, 10], 20, 20, 1)
    expect(dist([0, 0], k)).toBeCloseTo(20, 5)
    expect(dist(k, [20, 10])).toBeCloseTo(20, 5)
    const far = ik([0, 0], [100, 0], 20, 20, 1)
    expect(far[0]).toBeCloseTo(20, 1)
    expect(Math.abs(far[1])).toBeLessThan(0.5)
  })

  it('런지·마운틴 클라이머는 셀 때마다 다리가 바뀌고, 푸시업은 손발이 바닥에 붙어 있다', () => {
    const a = figurePose('lunge', 0.6, 2, 0), b = figurePose('lunge', 0.6, 3, 0)
    expect(a.legs[0]).toEqual(b.legs[1])
    expect(a.legs[0][1][0]).toBeGreaterThan(a.legs[1][1][0])
    const m0 = figurePose('mountain-climber', 0, 2, 0), m1 = figurePose('mountain-climber', 0, 3, 0)
    expect(m0.legs[0][1][0]).toBeGreaterThan(m0.legs[1][1][0])
    expect(m1.legs[0][1][0]).toBeLessThan(m1.legs[1][1][0])
    const up = figurePose('push-up', 0, 0, 0), down = figurePose('push-up', 0.6, 0, 0)
    expect(down.neck[1]).toBeGreaterThan(up.neck[1] + 8)
    for (const f of [up, down]) {
      expect(f.arms[0][1]).toEqual(up.arms[0][1])
      expect(f.legs[0][1][1]).toBeCloseTo(FLOOR_Y, 5)
    }
  })

  it('버피는 선 자세에서 시작해 엎드렸다가 뛰어오른다', () => {
    const start = figurePose('burpee', 0, 0, 0), plank = figurePose('burpee', 0.45, 0, 0), jump = figurePose('burpee', 0.85, 0, 0)
    const stand = figurePose(null, 0, 0, 0)
    expect(dist(start.hip, stand.hip)).toBeLessThan(0.01)
    expect(dist(start.neck, stand.neck)).toBeLessThan(0.01)
    expect(dist(start.legs[0][0], stand.legs[0][0])).toBeLessThan(0.5)
    expect(plank.neck[1]).toBeGreaterThan(55)
    expect(jump.legs[0][1][1]).toBeLessThan(FLOOR_Y - 2)
    expect(jump.arms[0][1][1]).toBeLessThan(jump.head[1])
  })
})
