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
  it('영상처럼 20개씩 나누고 남는 개수는 마지막 세트가 된다', () => {
    expect(squatSets(200)).toEqual(Array(10).fill(20))
    expect(squatSets(100)).toEqual([20, 20, 20, 20, 20])
    expect(squatSets(50)).toEqual([20, 20, 10])
    expect(squatSets(300)).toHaveLength(15)
    expect(squatSets(20)).toEqual([20])
    expect(squatSets(101)).toEqual([20, 20, 20, 20, 20, 1])
    expect(squatSets(0)).toEqual([])
  })

  it('나눈 세트의 합은 언제나 총 개수다', () => {
    for (const n of [1, 49, 51, 99, 150, 199, 201, 333]) {
      const sets = squatSets(n)
      expect(sets.reduce((a, b) => a + b, 0)).toBe(n)
      expect(Math.max(...sets)).toBeLessThanOrEqual(20)
    }
  })
})

describe('계획 → 단계', () => {
  it('아무것도 안 고르면 단계가 없다', () => {
    expect(hasPrep(emptyPlan())).toBe(false)
    expect(buildPrepSteps(emptyPlan())).toEqual([])
    expect(prepLabel(emptyPlan())).toBe('')
  })

  it('스쿼트 200개: 영상(힙으뜸 200개 챌린지)과 같은 짜임 — 20개 10세트, 휴식 20초, 6세트는 와이드', () => {
    const steps = buildPrepSteps({ squats: 200, core: 'none' })
    expect(steps[0]).toEqual({ kind: 'rest', name: '준비', seconds: PREP_LEAD_SEC })
    const squats = steps.filter((s): s is PrepStep & { kind: 'reps' } => s.kind === 'reps')
    expect(squats).toHaveLength(10)
    expect(squats.every(s => s.reps === 20)).toBe(true)
    expect(squats.map(s => s.id)).toEqual(['squat', 'squat', 'squat', 'squat', 'squat', 'wide-squat', 'squat', 'squat', 'squat', 'squat'])
    expect(squats[5]!.name).toBe('와이드 스쿼트')
    expect(squats.map(s => s.tempo)).toEqual([24, 23, 22, 20, 26, 22, 24, 24, 27, 27])
    expect(SQUAT_REST_SEC).toBe(20)
    const rests = steps.slice(1).filter(s => s.kind === 'rest')
    expect(rests).toHaveLength(9)
    expect(rests.every(s => s.seconds === SQUAT_REST_SEC)).toBe(true)
    expect(steps[steps.length - 1]!.kind).toBe('reps')
    // 영상에서 잰 세트 길이(초)와 세트마다 1.5초 안, 전체로는 5초 안에서 맞는다
    const measured = [49.0, 51.2, 54.8, 59.8, 46.4, 54.8, 49.4, 49.4, 44.0, 43.8]
    squats.forEach((s, i) => expect(Math.abs((s.reps / s.tempo) * 60 - measured[i]!), `${i + 1}세트`).toBeLessThan(1.5))
    const total = measured.reduce((a, b) => a + b, 0) + 9 * 20 + PREP_LEAD_SEC
    expect(Math.abs(prepEstimateSec(steps) - total)).toBeLessThan(5)
  })

  it('200개를 넘으면 영상의 세트 순서를 처음부터 다시 돈다 (11세트 = 1세트 박자)', () => {
    const squats = buildPrepSteps({ squats: 300, core: 'none' }).filter((s): s is PrepStep & { kind: 'reps' } => s.kind === 'reps')
    expect(squats).toHaveLength(15)
    expect(squats.flatMap((s, i) => (s.id === 'wide-squat' ? [i + 1] : []))).toEqual([6])
    expect(squats[10]!.tempo).toBe(squats[0]!.tempo)
  })

  it('와이드 스쿼트도 스쿼트 개수로 세고, 박자를 바꾸면 그 세트에만 남는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 200, core: 'none' }), { squat: 60 })
    // 옛 저장값(세트 구분 없는 squat 박자)은 영상 박자를 덮지 않는다
    r.update(PREP_LEAD_SEC)
    expect(r.tempo).toBe(24)
    r.setTempo(30)
    expect(r.tempoOverrides).toMatchObject({ 'squat-set-1': 30 })
    r.update(40 + SQUAT_REST_SEC)
    expect(r.tempo).toBe(23)
    for (let i = 0; i < 60 * 20 && !r.done; i++) r.update(1)
    expect(r.summary()).toMatchObject({ squats: 200, completed: true, label: '스쿼트 200개' })
  })

  it('코어 한 라운드는 영상대로 15동작 30초씩, 두 동작마다 10초 휴식 — 8분 40초', () => {
    const round = coreRound(1, 1)
    expect(round[round.length - 1]!.kind).not.toBe('rest')
    const moves = round.filter(s => s.kind !== 'rest')
    expect(moves.map(s => s.name)).toEqual([
      '싱글 레그 레이즈', '리버스 크런치', '플랭크 토 탭', '크로스 바디 마운틴 클라이머', '러시안 트위스트', '인 앤 아웃', '헌드레드', '크런치',
      '마운틴 클라이머', '플랭크', '시저', '바이시클 크런치', '더블 레그 스트레치', '스트레이트 레그 펄스', '업 앤 다운 플랭크',
    ])
    expect(moves.every(s => s.kind === 'hold' && s.seconds === 30)).toBe(true)
    // 동작 둘 → 휴식 → 동작 둘 → … → 마지막 동작 하나
    expect(round.map(s => s.kind === 'rest' ? `r${s.seconds}` : 'm').join(' ')).toBe('m m r10 m m r10 m m r10 m m r10 m m r10 m m r10 m m r10 m')
    expect(prepEstimateSec(round)).toBe(15 * 30 + 7 * 10)
    expect(coreRound(2, 2)[0]).toMatchObject({ note: expect.stringContaining('2/2라운드') })
  })

  it('스쿼트 뒤 코어로 넘어갈 때와 라운드 사이에 30초를 쉰다', () => {
    const steps = buildPrepSteps({ squats: 20, core: 'two' })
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
  /** 50개 = 20·20·10: 준비 + 20개(분당 24) + 휴식 + 20개(분당 23) + 휴식 + 10개(분당 22) */
  const SQUAT50_SEC = PREP_LEAD_SEC + (20 / 24) * 60 + SQUAT_REST_SEC + (20 / 23) * 60 + SQUAT_REST_SEC + (10 / 22) * 60

  it('준비 5초 뒤 박자에 맞춰 센다 — 분당 24개면 2.5초에 하나', () => {
    const r = new PrepRunner(squat50)
    const lead = run(r, PREP_LEAD_SEC)
    expect(lead[0]).toMatchObject({ kind: 'step', index: 0 })
    expect(lead.filter(e => e.kind === 'countdown').map(e => e.kind === 'countdown' ? e.seconds : 0)).toEqual([3, 2, 1])
    expect(lead[lead.length - 1]).toMatchObject({ kind: 'step', index: 1 })
    const first10s = run(r, 10)
    expect(first10s.filter(e => e.kind === 'rep')).toHaveLength(4)
    expect(r.count).toBe(4)
    expect(r.progress).toBeCloseTo(0.2, 6)
  })

  it('다 채우면 끝나고 요약에 개수와 시간이 남는다', () => {
    const r = new PrepRunner(squat50)
    const events = run(r, SQUAT50_SEC + 1)
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.done).toBe(true)
    const s = r.summary()
    expect(s).toMatchObject({ squats: 50, coreReps: 0, holdSeconds: 0, completed: true, label: '스쿼트 50개' })
    expect(s.seconds).toBe(Math.round(SQUAT50_SEC))
    expect(prepCoins(s)).toBe(5)
  })

  it('일시정지 중에는 시간도 횟수도 가지 않는다', () => {
    const r = new PrepRunner(squat50)
    run(r, PREP_LEAD_SEC + 5)
    expect(r.count).toBe(2)
    r.pause()
    run(r, 30)
    expect(r.count).toBe(2)
    expect(r.totalElapsed).toBeCloseTo(PREP_LEAD_SEC + 5, 6)
    r.resume()
    run(r, 2.5)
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
    expect(r.tempoOverrides).toEqual({ 'squat-set-1': TEMPO_MIN })
  })

  it('저장해 둔 박자로 시작한다', () => {
    const r = new PrepRunner(squat50, { 'squat-set-1': 60 })
    run(r, PREP_LEAD_SEC + 10)
    expect(r.count).toBe(10)
  })

  it('횟수 보정: 자동 카운트가 어긋나면 ±로 고치고, 다 채우면 넘어간다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    run(r, PREP_LEAD_SEC + 5)
    r.adjust(-1)
    expect(r.count).toBe(1)
    r.adjust(-10)
    expect(r.count).toBe(0)
    const events = r.adjust(+20)
    expect(events[0]).toMatchObject({ kind: 'step', index: 2 })
    expect(r.step).toMatchObject({ kind: 'rest', seconds: SQUAT_REST_SEC })
    // 휴식 중엔 보정이 먹지 않는다
    expect(r.adjust(+1)).toEqual([])
  })

  it('휴식을 건너뛰는 건 완주로 치고, 운동을 건너뛰면 한 만큼만 남는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    r.update(0.1)
    r.skip()                     // 준비 건너뛰기
    run(r, 50)                   // 1세트 20개 (분당 24)
    expect(r.step?.kind).toBe('rest')
    r.skip()                     // 휴식 건너뛰기
    run(r, 27)                   // 2세트 10개 (분당 23)
    expect(r.count).toBe(10)
    r.skip()                     // 운동 건너뛰기 — 한 만큼만 남고 다음 휴식으로
    expect(r.step?.kind).toBe('rest')
    const events = r.finishNow()
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.summary()).toMatchObject({ squats: 30, completed: false })
  })

  it('여기서 끝내기: 지금까지 한 만큼 기록하고 끝난다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 200, core: 'one' }))
    run(r, PREP_LEAD_SEC + 30)
    expect(r.finishNow()).toEqual([{ kind: 'done' }])
    expect(r.done).toBe(true)
    expect(r.summary()).toMatchObject({ squats: 12, completed: false, label: '스쿼트 12개' })
    expect(r.finishNow()).toEqual([])
    expect(r.update(1)).toEqual([])
  })

  it('코어: 동작마다 30초를 세고 끝나기 3·2·1초 전에 알리며, 짝 동작은 쉬지 않고 이어진다', () => {
    const r = new PrepRunner(coreRound(1, 1))
    const events = run(r, 40)
    expect(events[0]).toMatchObject({ kind: 'step', index: 0 })
    expect(events.filter(e => e.kind === 'countdown').map(e => e.kind === 'countdown' ? e.seconds : 0)).toEqual([3, 2, 1])
    expect(r.step).toMatchObject({ kind: 'hold', id: 'reverse-crunch' })
    expect(r.remaining).toBeCloseTo(20, 6)
    run(r, 20)
    expect(r.step).toMatchObject({ kind: 'rest', seconds: 10 })
    // 끝까지
    run(r, 9 * 60)
    const s = r.summary()
    expect(r.done).toBe(true)
    expect(s).toMatchObject({ squats: 0, coreReps: 0, holdSeconds: 450, seconds: 520, completed: true })
    expect(s.label).toBe('버티기 7분 30초')
    expect(prepCoins(s)).toBe(22)
  })

  it('프레임이 크게 밀려도(한 번에 10분) 단계와 횟수가 어긋나지 않는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 100, core: 'none' }))
    const events = r.update(600)
    expect(events.filter(e => e.kind === 'rep')).toHaveLength(100)
    expect(events[events.length - 1]).toEqual({ kind: 'done' })
    expect(r.summary()).toMatchObject({ squats: 100, completed: true })
    const reps = [24, 23, 22, 20, 26].reduce((a, tempo) => a + (20 / tempo) * 60, 0)
    expect(r.summary().seconds).toBe(Math.round(PREP_LEAD_SEC + reps + 4 * SQUAT_REST_SEC))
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

describe('추가 운동 (하체·상체·전신)', () => {
  it('고른 묶음만, 누른 순서와 상관없이 정해진 순서로 붙는다', () => {
    expect(hasPrep({ squats: 0, core: 'none', extras: ['cardio'] })).toBe(true)
    expect(hasPrep({ squats: 0, core: 'none', extras: [] })).toBe(false)
    expect(extrasOf({ squats: 0, core: 'none', extras: ['cardio', 'legs'] }).map(b => b.id)).toEqual(['legs', 'cardio'])
    expect(prepLabel({ squats: 50, core: 'one', extras: ['cardio', 'legs'] })).toBe('스쿼트 50개 · 코어 1라운드 · 하체 · 전신')
    const steps = buildPrepSteps({ squats: 0, core: 'none', extras: ['upper'] })
    expect(steps[0]).toEqual({ kind: 'rest', name: '준비', seconds: 5 })
    expect(steps.filter(s => s.kind !== 'rest').map(s => (s as { id: string }).id)).toEqual(['push-up', 'superman', 'mountain-climber'])
    // 동작 사이마다 휴식
    expect(steps.map(s => s.kind)).toEqual(['rest', 'reps', 'rest', 'reps', 'rest', 'reps'])
  })

  it('묶음 사이에는 다음 묶음 이름을 알려 주는 휴식이 들어간다', () => {
    const steps = buildPrepSteps({ squats: 50, core: 'none', extras: ['cardio', 'upper'] })
    const rests = steps.filter(s => s.kind === 'rest').map(s => s.name)
    expect(rests).toContain('다음: 상체')
    expect(rests).toContain('다음: 전신')
  })

  it('동작 id는 서로, 그리고 스쿼트·코어와 겹치지 않는다', () => {
    const ids = EXTRA_BLOCKS.flatMap(b => b.steps().flatMap(s => (s.kind === 'rest' ? [] : [s.id])))
    const base = ['squat', 'wide-squat', ...coreRound(1, 1).flatMap(s => (s.kind === 'rest' ? [] : [s.id]))]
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
    savePrepPlan({ squats: 100, core: 'one', extras: ['cardio', 'legs'] })
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one', extras: ['legs', 'cardio'] })
    localStorage.setItem('makeRowing.prepPlan.v1', JSON.stringify({ squats: 100, core: 'one', extras: ['yoga', 'upper', 3] }))
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one', extras: ['upper'] })
    localStorage.setItem('makeRowing.prepPlan.v1', JSON.stringify({ squats: 200, core: 'two' }))
    expect(loadPrepPlan()).toEqual({ squats: 200, core: 'two' })
  })
})

describe('아령 들고 스쿼트', () => {
  beforeEach(() => { memoryStorage() })

  it('켜면 같은 세트·박자·휴식을 아령을 든 채로 한다 — 6세트는 아령 와이드 스쿼트', () => {
    const plain = buildPrepSteps({ squats: 200, core: 'none' })
    const db = buildPrepSteps({ squats: 200, core: 'none', dumbbell: true })
    expect(db).toHaveLength(plain.length)
    expect(prepEstimateSec(db)).toBe(prepEstimateSec(plain))
    const sets = db.filter(s => s.kind === 'reps')
    expect(sets.map(s => s.kind === 'reps' ? s.id : '')).toEqual(['db-squat', 'db-squat', 'db-squat', 'db-squat', 'db-squat', 'db-wide-squat', 'db-squat', 'db-squat', 'db-squat', 'db-squat'])
    expect(sets[0]).toMatchObject({ name: '아령 스쿼트', reps: 20, tempoKey: 'squat-set-1' })
    expect(sets[5]).toMatchObject({ name: '아령 와이드 스쿼트', tempoKey: 'squat-set-6' })
    expect(sets.every(s => s.kind === 'reps' && s.note.includes('아령을 가슴 앞에 들고'))).toBe(true)
    // 손 모양을 말하는 안내는 아령을 들면 뺀다
    expect(sets.some(s => s.kind === 'reps' && /손을 가슴 앞에 모으고|팔은 앞으로/.test(s.note))).toBe(false)
    expect(prepLabel({ squats: 200, core: 'one', dumbbell: true })).toBe('아령 스쿼트 200개 · 코어 1라운드')
  })

  it('스쿼트가 없으면 아무 일도 없다', () => {
    expect(hasPrep({ squats: 0, core: 'none', dumbbell: true })).toBe(false)
    expect(buildPrepSteps({ squats: 0, core: 'none', dumbbell: true })).toEqual([])
    expect(prepLabel({ squats: 0, core: 'one', dumbbell: true })).toBe('코어 1라운드')
  })

  it('개수는 스쿼트로 세고 기록에는 아령 스쿼트로 남는다', () => {
    const r = new PrepRunner(buildPrepSteps({ squats: 50, core: 'none', dumbbell: true }))
    for (let i = 0; i < 60 * 60 * 5 && !r.done; i++) r.update(1 / 60)
    const s = r.summary()
    expect(s).toMatchObject({ squats: 50, coreReps: 0, completed: true, label: '아령 스쿼트 50개' })
    expect('extraReps' in s).toBe(false)
  })

  it('저장: 선택을 되살리고, 예전에 추가 운동으로 골라 둔 아령은 아령 들고 스쿼트로 읽는다', () => {
    savePrepPlan({ squats: 100, core: 'none', dumbbell: true })
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'none', dumbbell: true })
    localStorage.setItem(PREP_PLAN_KEY, JSON.stringify({ squats: 100, core: 'one', extras: ['dumbbell', 'legs'] }))
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one', extras: ['legs'], dumbbell: true })
    localStorage.setItem(PREP_PLAN_KEY, JSON.stringify({ squats: 100, core: 'one', dumbbell: 'yes' }))
    expect(loadPrepPlan()).toEqual({ squats: 100, core: 'one' })
  })
})
