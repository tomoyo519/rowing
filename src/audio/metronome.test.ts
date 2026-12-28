import { describe, expect, it } from 'vitest'
import { StrokeCueDetector, type StrokeCue } from './metronome'

describe('로잉 동작별 똑·딱 검출', () => {
  const feed = (detector: StrokeCueDetector, phases: number[], active = true) =>
    phases.map(phase => detector.update(phase, 26, 0.36, active))
      .filter((cue): cue is StrokeCue => cue !== null)

  it('당기기 시작과 복귀 시작에 한 번씩 울린다', () => {
    const detector = new StrokeCueDetector()
    const cues = feed(detector, [0.2, 0.35, 0.37, 0.7, 0.96, 0.01, 0.2, 0.37])
    expect(cues).toEqual(['return', 'pull', 'return'])
  })

  it('예상 캐치 직후 늦은 FTMS 보정이 와도 똑 소리는 중복되지 않는다', () => {
    const detector = new StrokeCueDetector()
    const cues = feed(detector, [0.7, 0.96, 0.01, 0.18, 0, 0.2, 0.37])
    expect(cues).toEqual(['pull', 'return'])
  })

  it('실기기의 캐치 보정이 먼저 와도 당기기 소리를 낸다', () => {
    const detector = new StrokeCueDetector()
    expect(feed(detector, [0.7, 0.82, 0])).toEqual(['pull'])
  })

  it('정지·잘못된 레이트·비활성 상태에서는 울리지 않고 재동기화한다', () => {
    const detector = new StrokeCueDetector()
    expect(detector.update(0.9, 26, 0.36, true)).toBeNull()
    expect(detector.update(0.01, 0, 0.36, true)).toBeNull()
    expect(detector.update(0.02, 26, 0.36, true)).toBeNull()
    expect(detector.update(Number.NaN, 26, 0.36, true)).toBeNull()
    expect(detector.update(0.01, 26, 0.36, false)).toBeNull()
  })

  it('reset 뒤 놓친 소리를 몰아서 재생하지 않는다', () => {
    const detector = new StrokeCueDetector()
    detector.update(0.8, 30, 0.36, true)
    detector.reset()
    expect(detector.update(0.4, 30, 0.36, true)).toBeNull()
  })
})

describe('프레임이 길어져도 똑·딱을 놓치지 않는다', () => {
  const feed = (detector: StrokeCueDetector, phases: number[], spm = 26, driveFraction = 0.36) =>
    phases.map(phase => detector.update(phase, spm, driveFraction, true))
      .filter((cue): cue is StrokeCue => cue !== null)

  /**
   * 누적 위상(바퀴 수)을 프레임 순서대로 먹이고, 스트로크 번호별로 난 소리를 모은다.
   * k번째 스트로크는 누적 위상이 k를 지나는 캐치에서 시작한다.
   */
  function cuesPerStroke(turns: number[], spm: number, driveFraction: number) {
    const detector = new StrokeCueDetector()
    const perStroke = new Map<number, StrokeCue[]>()
    for (const at of turns) {
      const cue = detector.update(at % 1, spm, driveFraction, true)
      if (!cue) continue
      // 부동소수점 오차로 k 바로 밑(k - 1e-16)에 떨어진 프레임도 검출기는 캐치로 본다. 같은 스트로크로 센다.
      const stroke = Math.floor(at + 1e-9)
      perStroke.set(stroke, [...(perStroke.get(stroke) ?? []), cue])
    }
    return perStroke
  }

  /**
   * 프레임 시간이 평균의 60~140%로 흔들리는 5분 동안의 누적 위상.
   * Math.random 대신 결정적 LCG를 써서 언제 돌려도 같은 프레임 순서가 나온다.
   */
  function jitteredTurns(spm: number, meanFrameSec: number, seed: number) {
    let rng = seed >>> 0
    const random = () => {
      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0
      return rng / 4294967296
    }
    const turns: number[] = []
    let at = 0.4
    for (let elapsed = 0; elapsed < 300;) {
      const dt = meanFrameSec * (0.6 + 0.8 * random())
      elapsed += dt
      at += (spm / 60) * dt
      turns.push(at)
    }
    return turns
  }

  it('0.3초 프레임(30spm에서 위상 0.15씩)에서도 스트로크마다 똑·딱이 한 번씩 난다', () => {
    // 시작 위상을 바꿔 캐치 뒤 도착 위치가 0.00~0.14를 고루 거치게 한다.
    for (const start of [0.5, 0.51, 0.52, 0.53, 0.54]) {
      const turns = Array.from({ length: 401 }, (_, i) => start + i * 0.15)
      const perStroke = cuesPerStroke(turns, 30, 0.384)
      for (let stroke = 1; stroke <= 59; stroke++) {
        expect(perStroke.get(stroke)).toEqual(['pull', 'return'])
      }
    }
  })

  it('캐치를 지나 드라이브 후반에 도착하면 똑은 건너뛰고 딱은 경계에서 낸다', () => {
    const detector = new StrokeCueDetector()
    // 0.9 → 0.25: 복귀 경계 0.36의 절반(0.18)을 넘겨 도착했다.
    expect(feed(detector, [0.7, 0.9, 0.25, 0.3, 0.37])).toEqual(['return'])
    // 다음 스트로크는 평소대로 울린다.
    expect(feed(detector, [0.7, 0.96, 0.01, 0.2, 0.37])).toEqual(['pull', 'return'])
  })

  it('캐치와 복귀 경계를 한 프레임에 넘으면 딱만 한 번 낸다', () => {
    const detector = new StrokeCueDetector()
    // 0.9 → 0.45: 복귀 경계 0.36은 넘었고 리커버리 중간 0.68에는 못 미쳤다.
    expect(feed(detector, [0.7, 0.9, 0.45, 0.6, 0.8])).toEqual(['return'])
    expect(feed(detector, [0.96, 0.01, 0.2, 0.37])).toEqual(['pull', 'return'])
  })

  it('리커버리 중간까지 넘겨 도착하면 그 스트로크는 조용히 넘기고 다음 캐치부터 다시 울린다', () => {
    const detector = new StrokeCueDetector()
    // 0.95 → 0.75: 캐치와 복귀 경계 0.36을 지나 리커버리 중간 0.68도 넘었다.
    expect(feed(detector, [0.7, 0.95, 0.75, 0.9])).toEqual([])
    expect(feed(detector, [0.02, 0.2, 0.37])).toEqual(['pull', 'return'])
  })

  it('캐치를 지나 곧장 사이클 후반에 도착한 프레임 바로 다음이 캐치여도 그 스트로크는 평소대로 울린다', () => {
    // 0.95 → 0.75와 0.95 → 0.6은 사이클 후반(0.58 이상)을 본 유일한 프레임이다.
    // 이 프레임이 잠금을 풀지 않으면 바로 다음 캐치(0.02)에서 시작하는 스트로크의 똑·딱이 통째로 빠진다.
    expect(feed(new StrokeCueDetector(), [0.7, 0.95, 0.75, 0.02, 0.2, 0.37])).toEqual(['pull', 'return'])
    // 0.6은 리커버리 중간 0.68에 못 미쳤으므로, 지나친 스트로크의 딱이 먼저 한 번 난다.
    expect(feed(new StrokeCueDetector(), [0.7, 0.95, 0.6, 0.02, 0.2, 0.37])).toEqual(['return', 'pull', 'return'])
  })

  // 드라이브 비율은 StrokeEngine.driveFraction의 값이다: 24spm 0.348, 30spm 0.384.
  it.each([
    [24, 200, 0.348],
    [24, 300, 0.348],
    [30, 200, 0.384],
    [30, 300, 0.384],
  ])('%dspm에서 프레임이 평균 %dms로 흔들려도 5분 동안 똑이 거의 빠지지 않고 겹치지도 않는다', (spm, frameMs, driveFraction) => {
    const turns = jitteredTurns(spm, frameMs / 1000, 20261228)
    const perStroke = cuesPerStroke(turns, spm, driveFraction)
    // 마지막 스트로크는 아직 끝나지 않았으므로 세지 않는다.
    const strokes = Math.floor(turns[turns.length - 1]!) - 1
    let pulled = 0
    let returned = 0
    for (let stroke = 1; stroke <= strokes; stroke++) {
      const cues = perStroke.get(stroke) ?? []
      const pulls = cues.filter(cue => cue === 'pull').length
      const returns = cues.filter(cue => cue === 'return').length
      expect(pulls).toBeLessThanOrEqual(1)
      expect(returns).toBeLessThanOrEqual(1)
      pulled += pulls
      returned += returns
    }
    expect(strokes).toBeGreaterThanOrEqual(118)
    expect(pulled / strokes).toBeGreaterThanOrEqual(0.95)
    expect(returned / strokes).toBeGreaterThanOrEqual(0.95)
  })

  it('긴 프레임 탓에 늦게 울린 뒤 FTMS 보정이 위상을 0으로 되돌려도 똑 소리는 중복되지 않는다', () => {
    const detector = new StrokeCueDetector()
    // 0.92 → 0.07에서 똑(프레임 0.3초). 이어지는 0.22 → 0이 늦은 strokeCount 보정이다.
    expect(feed(detector, [0.62, 0.77, 0.92, 0.07, 0.22, 0, 0.15, 0.3, 0.45], 30, 0.384))
      .toEqual(['pull', 'return'])
  })
})

describe('레이트가 변해 복귀 경계가 움직여도 딱은 한 번만 난다', () => {
  it('레이트가 떨어져 경계가 위상 밑으로 내려온 프레임에서도 딱을 놓치지 않는다', () => {
    const detector = new StrokeCueDetector()
    detector.update(0.96, 24.8, 0.3527, true)
    expect(detector.update(0.01, 24.8, 0.3527, true)).toBe('pull')
    // StrokeEngine을 60fps로 돌려 얻은 연속 프레임이다. 위상은 0.35245 → 0.35742로 경계를 넘는데,
    // 그 사이 경계가 0.35249 → 0.35240으로 내려와 직전 위상이 새 경계보다 이미 위에 있다.
    expect(detector.update(0.34814, 24.764, 0.35258, true)).toBeNull()
    expect(detector.update(0.35245, 24.749, 0.35249, true)).toBeNull()
    expect(detector.update(0.35742, 24.733, 0.35240, true)).toBe('return')
    expect(detector.update(0.36154, 24.720, 0.35232, true)).toBeNull()
  })

  it('딱이 난 뒤 경계가 위상 위로 올라갔다가 다시 넘어가도 한 번 더 울리지 않는다', () => {
    const detector = new StrokeCueDetector()
    detector.update(0.96, 26, 0.36, true)
    expect(detector.update(0.01, 26, 0.36, true)).toBe('pull')
    expect(detector.update(0.365, 26, 0.36, true)).toBe('return')
    // 레이트가 올라 경계가 0.38로 밀려났고, 위상이 그 경계를 다시 넘는다.
    expect(detector.update(0.37, 28, 0.38, true)).toBeNull()
    expect(detector.update(0.39, 28, 0.38, true)).toBeNull()
  })
})
