import { describe, it, expect, beforeEach } from 'vitest'
import {
  EXTRA_BLOCKS, buildPrepSteps, coreRound, emptyPlan, extrasOf, hasPrep, loadPrepLog, loadPrepPlan, loadPrepTempos, prepCoins, prepEstimateSec,
  prepLabel, PrepRunner, prepTotals, savePrepEntry, savePrepPlan, savePrepTempos, squatSets,
  BLOCK_REST_SEC, PREP_LEAD_SEC, PREP_PLAN_KEY, SQUAT_REST_SEC, SQUAT_TEMPO, TEMPO_MAX, TEMPO_MIN,
  type PrepEvent, type PrepStep,
} from './prep'

/** dt씩 seconds초 굴리며 사건을 모은다 */
function run(r: PrepRunner, seconds: number, dt = 0.1): PrepEvent[] {
  const out: PrepEvent[] = []
  for (let i = 0; i < Math.round(seconds / dt); i++) out.push(...r.update(dt))
  return out
}

function memoryStorage() {
  const map = new Map<string, string>()
  const storage = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v) },
    removeItem: (k: string) => { map.delete(k) },
    clear: () => map.clear(),
    key: () => null,
    get length() { return map.size },
  }
  ;(globalThis as unknown as { localStorage: Storage }).localStorage = storage as unknown as Storage
  return map
}

describe('스쿼트 세트 나누기', () => {
  it('한 세트는 50개까지고 세트끼리 고르게 나눈다', () => {
    expect(squatSets(200)).toEqual([50, 50, 50, 50])
    expect(squatSets(100)).toEqual([50, 50])
    expect(squatSets(50)).toEqual([50])
    expect(squatSets(300)).toHaveLength(6)
    expect(squatSets(120)).toEqual([40, 40, 40])
    expect(squatSets(101)).toEqual([34, 34, 33])
    expect(squatSets(0)).toEqual([])
  })

  it('나눈 세트의 합은 언제나 총 개수다', () => {
    for (const n of [1, 49, 51, 99, 150, 199, 201, 333]) {
      const sets = squatSets(n)
      expect(sets.reduce((a, b) => a + b, 0)).toBe(n)
      expect(Math.max(...sets)).toBeLessThanOrEqual(50)
    }
  })
})

describe('계획 → 단계', () => {
  it('아무것도 안 고르면 단계가 없다', () => {
    expect(hasPrep(emptyPlan())).toBe(false)
    expect(buildPrepSteps(emptyPlan())).toEqual([])
    expect(prepLabel(emptyPlan())).toBe('')
  })

  it('스쿼트 200개: 준비 → 50개 4세트, 세트 사이 30초 휴식', () => {
    const steps = buildPrepSteps({ squats: 200, core: 'none' })
    expect(steps[0]).toEqual({ kind: 'rest', name: '준비', seconds: PREP_LEAD_SEC })
    const squats = steps.filter(s => s.kind === 'reps')
    expect(squats).toHaveLength(4)
    expect(squats.every(s => s.kind === 'reps' && s.id === 'squat' && s.reps === 50 && s.tempo === SQUAT_TEMPO)).toBe(true)
    const rests = steps.slice(1).filter(s => s.kind === 'rest')
    expect(rests).toHaveLength(3)
    expect(rests.every(s => s.seconds === SQUAT_REST_SEC)).toBe(true)
    expect(steps[steps.length - 1]!.kind).toBe('reps')
    // 분당 30개로 200개 = 400초 + 휴식 90초 + 준비 5초
    expect(prepEstimateSec(steps)).toBeCloseTo(400 + 90 + PREP_LEAD_SEC, 6)
  })

  it('코어 한 라운드는 약 6분이고 휴식으로 끝나지 않는다', () => {
    const round = coreRound(1, 1)
    expect(round[round.length - 1]!.kind).not.toBe('rest')
    expect(round.filter(s => s.kind === 'hold').map(s => s.name)).toEqual(['플랭크', '사이드 플랭크 (왼쪽)', '사이드 플랭크 (오른쪽)'])
    const sec = prepEstimateSec(round)
    expect(sec).toBeGreaterThan(5 * 60)
    expect(sec).toBeLessThan(7 * 60)
  })

  it('스쿼트 뒤 코어로 넘어갈 때와 라운드 사이에 30초를 쉰다', () => {
    const steps = buildPrepSteps({ squats: 50, core: 'two' })
    const names = steps.map(s => s.kind === 'rest' ? `rest:${s.name}:${s.seconds}` : s.name)
    expect(names[0]).toBe(`rest:준비:${PREP_LEAD_SEC}`)
    expect(names[1]).toBe('스쿼트')
    expect(names[2]).toBe(`rest:매트로 이동:${BLOCK_REST_SEC}`)
    expect(names.filter(n => n === '플랭크')).toHaveLength(2)
    expect(names.filter(n => n === `rest:휴식:${BLOCK_REST_SEC}`)).toHaveLength(1)
    expect(prepLabel({ squats: 50, core: 'two' })).toBe('스쿼트 50개 · 코어 2라운드')
  })
})

describe('진행 (PrepRunner)', () => {
  const squat50: PrepStep[] = buildPrepSteps({ squats: 50, core: 'none' })

  it('준비 5초 뒤 박자에 맞춰 센다 — 분당 30개면 2초에 하나', () => {
    const r = new PrepRunner(squat50)
    const lead = run(r, PREP_LEAD_SEC)
    expect(lead[0]).toMatchObject({ kind: 'step', index: 0 })
    expect(lead.filter(e => e.kind === 'countdown').map(e => e.kind === 'countdown' ? e.seconds : 0)).toEqual([3, 2, 1])
    expect(lead[lead.length - 1]).toMatchObject({ kind: 'step', index: 1 })
    const first10s = run(r, 10)
    expect(first10s.filter(e => e.kind === 'rep')).toHaveLength(5)
    expect(r.count).toBe(5)
    expect(r.progress).toBeCloseTo(0.1, 6)
  })

  it('다 채우면 끝나고 요약에 개수와 시간이 남는다', () => {
    const r = new PrepRunner(squat50)
    const events = run(r, PREP_LEAD_SEC + 100 + 1)
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.done).toBe(true)
    const s = r.summary()
    expect(s).toMatchObject({ squats: 50, coreReps: 0, holdSeconds: 0, completed: true, label: '스쿼트 50개' })
    expect(s.seconds).toBe(PREP_LEAD_SEC + 100)
    expect(prepCoins(s)).toBe(5)
  })

  it('일시정지 중에는 시간도 횟수도 가지 않는다', () => {
    const r = new PrepRunner(squat50)
    run(r, PREP_LEAD_SEC + 4)
    expect(r.count).toBe(2)
    r.pause()
    run(r, 30)
    expect(r.count).toBe(2)
    expect(r.totalElapsed).toBeCloseTo(PREP_LEAD_SEC + 4, 6)
    r.resume()
    run(r, 2)
    expect(r.count).toBe(3)
  })

  it('박자를 바꾸면 그때부터 새 박자로 세고, 범위를 벗어나면 잘라낸다', () => {
    const r = new PrepRunner(squat50)
    run(r, PREP_LEAD_SEC)
    expect(r.tempo).toBe(SQUAT_TEMPO)
    expect(r.setTempo(60)).toBe(60)
    run(r, 10)
    expect(r.count).toBe(10)
    expect(r.setTempo(999)).toBe(TEMPO_MAX)
    expect(r.setTempo(1)).toBe(TEMPO_MIN)
    expect(r.tempoOverrides).toEqual({ squat: TEMPO_MIN })
  })

  it('저장해 둔 박자로 시작한다', () => {
    const r = new PrepRunner(squat50, { squat: 60 })
    run(r, PREP_LEAD_SEC + 10)
    expect(r.count).toBe(10)
  })

  it('횟수 보정: 자동 카운트가 어긋나면 ±로 고치고, 다 채우면 넘어간다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    run(r, PREP_LEAD_SEC + 4)
    r.adjust(-1)
    expect(r.count).toBe(1)
    r.adjust(-10)
    expect(r.count).toBe(0)
    const events = r.adjust(+50)
    expect(events[0]).toMatchObject({ kind: 'step', index: 2 })
    expect(r.step).toMatchObject({ kind: 'rest', seconds: SQUAT_REST_SEC })
    // 휴식 중엔 보정이 먹지 않는다
    expect(r.adjust(+1)).toEqual([])
  })

  it('휴식을 건너뛰는 건 완주로 치고, 운동을 건너뛰면 한 만큼만 남는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    r.update(0.1)
    r.skip()                     // 준비 건너뛰기
    run(r, 100)                  // 1세트 50개
    expect(r.step?.kind).toBe('rest')
    r.skip()                     // 휴식 건너뛰기
    run(r, 20)                   // 2세트 10개
    expect(r.count).toBe(10)
    const events = r.skip()      // 운동 건너뛰기
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.summary()).toMatchObject({ squats: 60, completed: false })
  })

  it('여기서 끝내기: 지금까지 한 만큼 기록하고 끝난다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 200, core: 'one' }))
    run(r, PREP_LEAD_SEC + 30)
    expect(r.finishNow()).toEqual([{ kind: 'done' }])
    expect(r.done).toBe(true)
    expect(r.summary()).toMatchObject({ squats: 15, completed: false, label: '스쿼트 15개' })
    expect(r.finishNow()).toEqual([])
    expect(r.update(1)).toEqual([])
  })

  it('코어: 버티기는 초를 세고 끝나기 3·2·1초 전에 알린다', () => {
    const r = new PrepRunner(coreRound(1, 1))
    const events = run(r, 40)
    expect(events[0]).toMatchObject({ kind: 'step', index: 0 })
    expect(events.filter(e => e.kind === 'countdown').map(e => e.kind === 'countdown' ? e.seconds : 0)).toEqual([3, 2, 1])
    expect(r.step).toMatchObject({ kind: 'rest' })
    expect(r.remaining).toBeCloseTo(15, 6)
    // 끝까지
    run(r, 7 * 60)
    const s = r.summary()
    expect(r.done).toBe(true)
    expect(s).toMatchObject({ squats: 0, coreReps: 85, holdSeconds: 100, completed: true })
    expect(s.label).toBe('코어 85회 · 버티기 1분 40초')
    expect(prepCoins(s)).toBe(8 + 5)
  })

  it('프레임이 크게 밀려도(한 번에 10분) 단계와 횟수가 어긋나지 않는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    const events = r.update(600)
    expect(events.filter(e => e.kind === 'rep')).toHaveLength(100)
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.summary()).toMatchObject({ squats: 100, completed: true })
    expect(r.summary().seconds).toBe(PREP_LEAD_SEC + 200 + SQUAT_REST_SEC)
  })

  it('단계가 없으면 처음부터 끝난 상태다', () => {
    const r = new PrepRunner([])
    expect(r.done).toBe(true)
    expect(r.update(1)).toEqual([])
    expect(r.step).toBeNull()
  })
})

describe('저장', () => {
  beforeEach(() => { memoryStorage() })

  it('계획: 저장한 값을 읽고, 손상된 값은 기본으로 돌아간다', () => {
    expect(loadPrepPlan()).toEqual(emptyPlan())
    savePrepPlan({ squats: 200, core: 'one' })
    expect(loadPrepPlan()).toEqual({ squats: 200, core: 'one' })
    localStorage.setItem(PREP_PLAN_KEY, '{"squats":-5,"core":"bogus"}')
    expect(loadPrepPlan()).toEqual(emptyPlan())
    localStorage.setItem(PREP_PLAN_KEY, 'not json')
    expect(loadPrepPlan()).toEqual(emptyPlan())
  })

  it('박자: 범위 안의 숫자만 되살린다', () => {
    savePrepTempos({ squat: 40, crunch: 999 })
    expect(loadPrepTempos()).toEqual({ squat: 40 })
  })

  it('기록: 최신이 앞에 쌓이고 합계가 나온다', () => {
    savePrepEntry({ squats: 200, coreReps: 0, holdSeconds: 0, seconds: 495, completed: true, label: '스쿼트 200개' }, '2026-12-20T10:00:00.000Z')
    savePrepEntry({ squats: 100, coreReps: 85, holdSeconds: 100, seconds: 700, completed: true, label: '스쿼트 100개 · 코어 85회' }, '2026-12-21T10:00:00.000Z')
    const log = loadPrepLog()
    expect(log.map(e => e.at)).toEqual(['2026-12-21T10:00:00.000Z', '2026-12-20T10:00:00.000Z'])
    expect(prepTotals(log)).toEqual({ sessions: 2, squats: 300, coreReps: 85, extraReps: 0, holdSeconds: 100, seconds: 1195 })
  })
})

describe('추가 운동 (하체·상체·전신·아령)', () => {
  it('고른 묶음만, 누른 순서와 상관없이 정해진 순서로 붙는다', () => {
    expect(hasPrep({ squats: 0, core: 'none', extras: ['dumbbell'] })).toBe(true)
    expect(hasPrep({ squats: 0, core: 'none', extras: [] })).toBe(false)
    expect(extrasOf({ squats: 0, core: 'none', extras: ['dumbbell', 'legs'] }).map(b => b.id)).toEqual(['legs', 'dumbbell'])
    expect(prepLabel({ squats: 50, core: 'one', extras: ['dumbbell', 'legs'] })).toBe('스쿼트 50개 · 코어 1라운드 · 하체 · 아령')
    const steps = buildPrepSteps({ squats: 0, core: 'none', extras: ['upper'] })
    expect(steps[0]).toEqual({ kind: 'rest', name: '준비', seconds: 5 })
    expect(steps.filter(s => s.kind !== 'rest').map(s => (s as { id: string }).id)).toEqual(['push-up', 'superman', 'mountain-climber'])
    // 동작 사이마다 휴식
    expect(steps.map(s => s.kind)).toEqual(['rest', 'reps', 'rest', 'reps', 'rest', 'reps'])
  })

  it('묶음 사이에는 다음 묶음 이름을 알려 주는 휴식이 들어간다', () => {
    const steps = buildPrepSteps({ squats: 50, core: 'none', extras: ['cardio', 'dumbbell'] })
    const rests = steps.filter(s => s.kind === 'rest').map(s => s.name)
    expect(rests).toContain('다음: 전신')
    expect(rests).toContain('다음: 아령')
  })

  it('동작 id는 서로, 그리고 스쿼트·코어와 겹치지 않는다', () => {
    const ids = EXTRA_BLOCKS.flatMap(b => b.steps().flatMap(s => (s.kind === 'rest' ? [] : [s.id])))
    const base = ['squat', ...coreRound(1, 1).flatMap(s => (s.kind === 'rest' ? [] : [s.id]))]
    expect(new Set([...ids, ...base]).size).toBe(ids.length + base.length)
  })

  it('횟수는 추가 운동으로 따로 세고, 버티기(월 싯)는 버티기 시간에 더한다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 0, core: 'none', extras: ['legs'] }))
    for (let i = 0; i < 60 * 60 * 20 && !r.done; i++) r.update(1 / 60)
    const s = r.summary()
    expect(s.completed).toBe(true)
    expect(s.squats).toBe(0)
    expect(s.coreReps).toBe(0)
    expect(s.extraReps).toBe(65)
    expect(s.holdSeconds).toBe(40)
    expect(s.label).toBe('추가 운동 65회 · 버티기 40초')
    expect(prepCoins(s)).toBe(6 + 2)
  })

  it('스쿼트·코어만 하면 요약에 추가 운동 칸이 생기지 않는다 (옛 기록과 같은 모양)', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 50, core: 'none' }))
    for (let i = 0; i < 60 * 60 * 5 && !r.done; i++) r.update(1 / 60)
    expect('extraReps' in r.summary()).toBe(false)
  })

  it('저장: 아는 묶음만 정해진 순서로 되살리고, 옛 저장값(추가 운동 없음)은 그대로 읽는다', () => {
    savePrepPlan({ squats: 100, core: 'one', extras: ['dumbbell', 'legs'] })
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one', extras: ['legs', 'dumbbell'] })
    localStorage.setItem('makeRowing.prepPlan.v1', JSON.stringify({ squats: 100, core: 'one', extras: ['yoga', 'upper', 3] }))
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one', extras: ['upper'] })
    localStorage.setItem('makeRowing.prepPlan.v1', JSON.stringify({ squats: 200, core: 'two' }))
    expect(loadPrepPlan()).toEqual({ squats: 200, core: 'two' })
  })
})
