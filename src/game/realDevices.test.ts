import { describe, it, expect } from 'vitest'
import { Session, AUTO_PACE_AT_SEC, PACE_FOLLOW_GAP_M } from './state'
import { COURSES } from './courses'
import { thinCurve } from './history'
import type { RowerSample } from '../types'

/**
 * 실기기 흉내 — 콘솔마다 다른 버릇을 세션 전체(15분)에 걸쳐 흘려 보고, 사용자가 실제로 보는 것을 확인한다:
 * 출발이 되는가, 화면 페이스가 출발 직후부터 끝까지 나오는가(기록이 중간부터 시작하지 않는가), 페이스 보트가 제자리에 있는가.
 *
 * 실기기 로그를 아직 받지 못했으므로(2026-12), 싸구려 콘솔에서 흔한 버릇을 가정으로 돌린다. 여기 없는 버릇이 로그에서 나오면 추가한다.
 */
const steady = COURSES.find(c => c.id === 'henley-steady-30')!
const TARGET = 135                // 2:15
const TRUE_SPEED = 500 / TARGET   // 목표대로 젓는다
const SPM = 24

interface Truth { t: number; speed: number; distance: number; strokes: number; rowing: boolean }
type Console = (truth: Truth, i: number) => Omit<RowerSample, 'at'>

/** 한 스트로크 안에서 드라이브에 빨라지고 리커버리에 처지는 속도 (평균은 mean) */
function strokeSpeed(mean: number, phase: number) {
  return mean * (1 + 0.16 * Math.sin(phase * Math.PI * 2))
}

interface RunResult {
  s: Session
  /** 출발(첫 스트로크) 뒤 세션이 달리기 시작하기까지 (초) */
  launchDelay: number
  truth: Truth
}

/**
 * @param hz      콘솔의 알림 주기
 * @param minutes 젓는 시간 (가운데 20초는 쉰다)
 * @param speed   콘솔이 거리로 드러내는 평균 속도 (m/s). 기본은 목표 2:15 그대로
 * @param spm     스트로크 레이트
 * @param prepare 출발 전에 세션을 손본다 (맞춤 페이스 켜기 등)
 */
function ride(console_: Console, hz = 2, minutes = 15, pause = true, speed = TRUE_SPEED, spm = SPM, prepare?: (s: Session) => void): RunResult {
  const s = new Session(steady, TARGET)
  prepare?.(s)
  const dt = 1 / hz
  const frame = 1 / 60
  const step = () => { for (let k = 0; k < Math.round(dt / frame); k++) s.update(frame) }
  const truth: Truth = { t: 0, speed: 0, distance: 1234, strokes: 500, rowing: false }
  let at = 10_000
  let i = 0
  const emit = () => { s.onSample({ at, ...console_(truth, i++) }); at += dt * 1000; step() }

  // 카운트다운 동안과 그 뒤 3초는 가만히 있는다
  for (let k = 0; k < 4 * hz; k++) emit()
  s.arm()
  for (let k = 0; k < 3 * hz; k++) emit()

  let phase = 0
  let launchedAt: number | null = null
  const total = minutes * 60
  const pauseFrom = total / 2, pauseTo = total / 2 + 20
  for (let k = 0; k < total * hz; k++) {
    truth.t = k * dt
    const resting = pause && truth.t >= pauseFrom && truth.t < pauseTo
    truth.rowing = !resting
    if (resting) {
      truth.speed = Math.max(0, truth.speed - 1.2 * dt)      // 플라이휠이 몇 초 돌다 멈춘다
    } else {
      phase += (spm / 60) * dt
      if (phase >= 1) { phase -= 1; truth.strokes++ }
      truth.speed = strokeSpeed(speed, phase)
    }
    truth.distance += truth.speed * dt
    emit()
    if (launchedAt === null && s.phase === 'running') launchedAt = truth.t
  }
  return { s, launchDelay: launchedAt ?? Infinity, truth }
}

/** 화면 스플릿이 실제(expected)와 tolerance 안에 든 초의 비율 — from초부터, 쉬는 구간 앞뒤 45초는 뺀다 */
function validShare(s: Session, from: number, tolerance = 0.12, minutes = 15, expected = TARGET) {
  const mid = (minutes * 60) / 2
  const rows = s.track.filter(r => r.t >= from && (r.t < mid - 5 || r.t > mid + 65))
  const good = rows.filter(r => isFinite(r.split) && Math.abs(r.split - expected) / expected <= tolerance)
  return { share: rows.length ? good.length / rows.length : 0, rows: rows.length }
}

const base = (truth: Truth) => ({
  strokeRate: truth.rowing ? SPM : 0,
  strokeCount: truth.strokes,
  totalDistance: Math.floor(truth.distance),
})
const paceOf = (speed: number) => speed > 0.3 ? Math.round(500 / speed) : 0

/**
 * pace: 화면 페이스가 어디서 오는지.
 *  - device: 기기 페이스(또는 파워)가 거리와 맞는다
 *  - distance: 페이스·파워가 없어 거리로 잰다
 *  - scaled: 페이스 필드는 오는데 거리와 몇 배 다르다 — 화면에는 기기 값을 그대로 적고(로잉머신 화면과 같은 숫자),
 *    물 위의 보트·결승선만 거리에 맞춘다. 그 숫자가 뜻이 있는지는 앱이 판단하지 않는다
 */
const CONSOLES: Record<string, { make: Console; hz?: number; pace: 'device' | 'distance' | 'scaled'; note: string; launchWithin?: number }> = {
  '표준: 페이스·파워·거리·스트로크를 2Hz로': {
    pace: 'device', note: '기준',
    make: t => ({ ...base(t), instantaneousPace: paceOf(t.speed), instantaneousPower: Math.round(2.8 * t.speed ** 3) }),
  },
  '페이스를 0.1초 단위로 보낸다 (10배)': {
    pace: 'scaled', note: '단위가 틀린 펌웨어',
    make: t => ({ ...base(t), instantaneousPace: paceOf(t.speed) * 10 }),
  },
  '페이스가 늘 0xFFFF, 파워는 0': {
    pace: 'distance', note: '값 없음 센티널',
    make: t => ({ ...base(t), instantaneousPace: 0xffff, instantaneousPower: 0 }),
  },
  '페이스·파워 필드가 아예 없다': {
    pace: 'distance', note: '거리·스트로크만',
    make: t => base(t),
  },
  '페이스 자리에 남은 시간(초)이 들어온다': {
    pace: 'scaled', note: '필드가 밀린 파싱 — 20분에서 줄어든다',
    make: t => ({ ...base(t), instantaneousPace: Math.max(0, Math.round(1200 - t.t)) }),
  },
  '페이스 자리에 경과 시간(초)이 들어온다': {
    pace: 'scaled', note: '필드가 밀린 파싱 — 0에서 늘어난다',
    make: t => ({ ...base(t), instantaneousPace: Math.round(t.t) }),
  },
  '거리를 스트로크마다 한 번만 올린다': {
    pace: 'device', note: '계단 거리',
    make: (() => {
      let shown = 0, lastStrokes = -1
      return (t: Truth) => {
        if (t.strokes !== lastStrokes) { lastStrokes = t.strokes; shown = Math.floor(t.distance) }
        return { ...base(t), totalDistance: shown || Math.floor(t.distance), instantaneousPace: paceOf(TRUE_SPEED * (t.rowing ? 1 : 0)) || (t.rowing ? TARGET : 0) }
      }
    })(),
  },
  '알림을 둘로 쪼갠다 (스트로크·거리 / 페이스·파워)': {
    pace: 'device', note: 'More Data 분할', hz: 4,
    make: (t, i) => i % 2 === 0
      ? { strokeRate: t.rowing ? SPM : 0, strokeCount: t.strokes, totalDistance: Math.floor(t.distance) }
      : { instantaneousPace: paceOf(t.speed), instantaneousPower: Math.round(2.8 * t.speed ** 3) },
  },
  '1Hz, 스트로크 수 없이 레이트만': {
    pace: 'device', note: '느린 알림', hz: 1,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, totalDistance: Math.floor(t.distance), instantaneousPace: paceOf(t.speed) }),
  },
  '스트로크 수가 늘 0이고 페이스도 없다': {
    pace: 'distance', note: '세지 않는 카운터 — 거리 25m 안전망으로 출발', launchWithin: 10,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, strokeCount: 0, totalDistance: Math.floor(t.distance) }),
  },
  '스트로크 수가 늘 0이고 페이스는 0.1초 단위': {
    pace: 'scaled', note: '세지 않는 카운터 + 틀린 단위', launchWithin: 10,
    make: t => ({ strokeRate: t.rowing ? SPM : 0, strokeCount: 0, totalDistance: Math.floor(t.distance), instantaneousPace: paceOf(t.speed) * 10 }),
  },
  '파워만 보낸다 (Concept2 식과 맞는 파워)': {
    pace: 'device', note: '페이스 필드 없음',
    make: t => ({ ...base(t), instantaneousPower: Math.round(2.8 * (t.rowing ? TRUE_SPEED : 0) ** 3) }),
  },
  '멈춰도 마지막 페이스를 붙든다 (PM5식)': {
    pace: 'device', note: '정지 중 값 유지',
    make: (() => {
      let held = TARGET
      return (t: Truth) => {
        if (t.rowing && t.speed > 0.3) held = paceOf(t.speed)
        return { ...base(t), strokeRate: SPM, instantaneousPace: held }
      }
    })(),
  },
}

describe('실기기 흉내: 콘솔 버릇별 15분', () => {
  for (const [name, spec] of Object.entries(CONSOLES)) {
    describe(name, () => {
      const { s, launchDelay, truth } = ride(spec.make, spec.hz ?? 2)
      const m = s.metrics()
      const scaled = spec.pace === 'scaled'

      it('첫 스트로크가 끝나고 몇 초 안에 출발한다', () => {
        expect(launchDelay).toBeLessThan(spec.launchWithin ?? 6)
        expect(s.phase).toBe('running')
      })

      it.runIf(scaled)('페이스가 거리와 다른 자여도 물 위의 보트는 거리대로 간다', () => {
        expect(m.paceScaled).toBe(true)
        expect(m.paceDistrusted).toBe(false)
        expect(Math.abs(m.worldSpeed - TRUE_SPEED) / TRUE_SPEED).toBeLessThan(0.2)
        expect(Math.abs(m.distance - (truth.distance - 1234))).toBeLessThan(30)
        expect(thinCurve(s.track)[0]?.t).toBe(0)
      })

      it.skipIf(scaled)('화면 페이스가 출발 20초 뒤부터 끝까지 실제 페이스로 나온다', () => {
        const v = validShare(s, 20)
        expect(v.rows).toBeGreaterThan(600)
        expect(v.share).toBeGreaterThan(0.95)
      })

      it.skipIf(scaled)('기록 곡선이 첫 1분부터 있다 (중간부터 시작하지 않는다)', () => {
        const curve = thinCurve(s.track)
        expect(curve[0]?.t).toBe(0)
        expect(curve.length).toBeGreaterThanOrEqual(14)
        expect(curve.every(p => Math.abs(p.split - TARGET) / TARGET < 0.12)).toBe(true)
      })

      it.skipIf(scaled)('목표대로 저었으니 페이스 보트는 가까이 있다', () => {
        // 15분 동안 20초 쉬었으니 그만큼(약 74m)은 뒤처진다 — 그 밖의 어긋남은 작아야 한다
        const restLoss = 20 * TRUE_SPEED
        expect(m.gap).toBeGreaterThan(-restLoss - 30)
        expect(m.gap).toBeLessThan(15)
      })

      it(`속도 출처: ${spec.pace === 'distance' ? '거리' : '기기 페이스'} (${spec.note})`, () => {
        if (spec.pace === 'device') expect(['pace', 'power']).toContain(m.speedSource)
        else if (scaled) expect(m.speedSource).toBe('pace')
        else expect(m.speedSource).toBe('distance')
      })
    })
  }
})

/**
 * EXCIDER ER (사용자의 실제 로잉머신) — 2026-12-22 요약 화면 스크린샷에서 읽은 버릇:
 *  - 첫 패킷 16바이트, flags=0x00ff: avgStrokeRate, totalDistance, instantaneousPace, averagePace, instantaneousPower,
 *    averagePower, resistanceLevel. **스트로크 레이트·스트로크 수가 없다** (bit0 = More Data).
 *  - 거리는 30분에 9.13km(평균 1:38.6/500m)로 쌓이는데, 순간 페이스 필드는 5:28~10:00+를 오간다 — 거리와 3~6배 어긋난다.
 * 거리가 스트로크마다 한 덩어리씩 오르는지(횟수 기반 콘솔) 매 패킷 조금씩 오르는지는 아직 모른다 — 둘 다 흘려 본다.
 */
const EXCIDER_SPEED = 9130 / 1800          // 5.07 m/s
const EXCIDER_SPM = 30

/** 순간 페이스 필드: 스크린샷의 곡선처럼 10분+ → 5:28 → 10분+로 천천히 오간다 */
function exciderPace(t: number) {
  return Math.round(470 + 150 * Math.cos((t / 900) * Math.PI))
}

const EXCIDER: Record<string, { make: () => Console; hz: number }> = {
  '거리가 매 패킷 조금씩 오른다': {
    hz: 1,
    make: () => t => ({
      avgStrokeRate: t.rowing ? EXCIDER_SPM : EXCIDER_SPM - 2, totalDistance: Math.floor(t.distance),
      instantaneousPace: t.rowing ? exciderPace(t.t) : 0, averagePace: 480, instantaneousPower: t.rowing ? 62 : 0, averagePower: 58, resistanceLevel: 4,
    }),
  },
  '거리가 스트로크마다 한 덩어리씩 오른다 (횟수 기반)': {
    hz: 1,
    make: () => {
      const perStroke = (EXCIDER_SPEED * 60) / EXCIDER_SPM     // 약 10m
      let base: number | null = null
      return (t: Truth) => {
        base ??= t.strokes
        return {
          avgStrokeRate: EXCIDER_SPM, totalDistance: 1234 + Math.round((t.strokes - base) * perStroke),
          instantaneousPace: t.rowing ? exciderPace(t.t) : 0, averagePace: 480, instantaneousPower: t.rowing ? 62 : 0, averagePower: 58, resistanceLevel: 4,
        }
      }
    },
  },
  '평균 레이트도 0으로만 온다 (레이트 정보가 전혀 없다)': {
    hz: 2,
    make: () => t => ({
      avgStrokeRate: 0, totalDistance: Math.floor(t.distance),
      instantaneousPace: t.rowing ? exciderPace(t.t) : 0, averagePace: 0, instantaneousPower: 0, averagePower: 0, resistanceLevel: 4,
    }),
  },
}

describe('EXCIDER ER 흉내 (스트로크 필드 없음 · 페이스가 거리와 3~6배 어긋남)', () => {
  for (const [name, spec] of Object.entries(EXCIDER)) {
    describe(name, () => {
      const { s, launchDelay, truth } = ride(spec.make(), spec.hz, 15, true, EXCIDER_SPEED, EXCIDER_SPM)
      const m = s.metrics()

      it('젓기 시작하고 8초 안에 출발한다 (스트로크 수가 없어도)', () => {
        expect(launchDelay).toBeLessThan(8)
        expect(s.phase).toBe('running')
      })

      it('화면 페이스는 기기가 보낸 값 그대로다 (5~10분대) — 로잉머신 화면과 같은 숫자', () => {
        expect(m.speedSource).toBe('pace')
        expect(m.paceScaled).toBe(true)
        expect(m.paceDistrusted).toBe(false)
        const rows = s.track.filter(r => r.t >= 25 && (r.t < 445 || r.t > 515))
        const good = rows.filter(r => isFinite(r.split) && Math.abs(r.split - exciderPace(r.t)) / exciderPace(r.t) <= 0.12)
        expect(rows.length).toBeGreaterThan(600)
        expect(good.length / rows.length).toBeGreaterThan(0.93)
        // 평균 스플릿도 같은 자다 (거리로 낸 1:39가 아니다)
        expect(m.avgSplit).toBeGreaterThan(400)
        expect(m.avgSplit).toBeLessThan(520)
      })

      it('기록 곡선이 첫 1분부터 있고 기기 페이스의 범위(5:20~10:20) 안이다', () => {
        const curve = thinCurve(s.track)
        expect(curve[0]?.t).toBe(0)
        expect(curve.length).toBeGreaterThanOrEqual(14)
        expect(curve.every(p => p.split >= 320 && p.split <= 640)).toBe(true)
      })

      it('물 위의 보트는 거리대로 간다 — 화면 페이스(8:00)로 가면 기어간다', () => {
        expect(Math.abs(m.distance - (truth.distance - 1234))).toBeLessThan(40)
        expect(Math.abs(m.worldSpeed - EXCIDER_SPEED) / EXCIDER_SPEED).toBeLessThan(0.2)
        expect(m.paceScale).toBeGreaterThan(3)
        expect(m.paceScale).toBeLessThan(6.5)
      })

      it('스트로크 수를 기기가 안 보내도 센다 (30spm으로 15분, 20초 쉼)', () => {
        expect(m.strokeCount).toBeGreaterThan(390)
        expect(m.strokeCount).toBeLessThan(470)
      })

      it('아바타가 젓는다 — 스트로크 레이트를 어디선가 얻는다', () => {
        const rows = s.track.filter(r => r.t > 30 && (r.t < 440 || r.t > 520))
        const rowing = rows.filter(r => r.spm >= 16 && r.spm <= 40)
        expect(rowing.length / rows.length).toBeGreaterThan(0.95)
      })

      it('고정 티어(2:15)로 출발해도 10초쯤에 목표가 기기 페이스로 옮겨 간다 — 2:15는 이 화면에서 닿을 수 없는 숫자다', () => {
        const early = ride(spec.make(), spec.hz, 1, false, EXCIDER_SPEED, EXCIDER_SPM)
        expect(Math.abs(early.s.baseSplit - exciderPace(10))).toBeLessThan(40)
        expect(early.s.metrics().paceUnit).toBe(4)
        expect(Math.abs(early.s.metrics().gap)).toBeLessThan(40)
      })

      it('맞춤은 따라오기까지 켠다 — 쉬었다 와도 페이스 보트는 한 화면(90m) 안으로 돌아온다', () => {
        const follow = ride(spec.make(), spec.hz, 15, true, EXCIDER_SPEED, EXCIDER_SPM, x => { x.autoPaceAt = AUTO_PACE_AT_SEC; x.followPace = true })
        // 목표는 화면 페이스를 따라온다 (끝날 무렵 기기 페이스는 5:20)
        // 허용 범위(이 목표에선 ±4초) 안에서는 벌어지지 않으니 따라오기도 그만큼 늦게 다시 잰다
        expect(Math.abs(follow.s.baseSplit - exciderPace(890))).toBeLessThan(30)
        const after = follow.s.track.filter(r => r.t >= AUTO_PACE_AT_SEC + 5)
        // 가운데 20초 쉬는 동안만 잠깐 벌어진다 (약 100m) — 다시 젓기 시작하면 10초쯤 뒤 옆으로 온다
        expect(Math.max(...after.map(r => Math.abs(r.gap)))).toBeLessThan(200)
        expect(after.filter(r => Math.abs(r.gap) <= PACE_FOLLOW_GAP_M).length / after.length).toBeGreaterThan(0.95)
        const tail = after.filter(r => r.t >= 15 * 60 / 2 + 60)
        expect(Math.max(...tail.map(r => Math.abs(r.gap)))).toBeLessThan(PACE_FOLLOW_GAP_M)
      })
    })
  }
})
