/**
 * "이 속도는 지켜야 한다" 게이지의 순수 계산.
 *
 * 화면의 막대는 목표를 **가운데**에 둔 양방향 막대다(paceGaugeBar): 느리면 왼쪽으로 붉게,
 * 빠르면 오른쪽으로 초록으로 자란다. 방향과 크기가 한 번에 읽힌다.
 *
 * 눈금은 가운데가 촘촘하지 않고 바깥이 촘촘하다 (asinh). 목표 근처에서는 예전의 곧은 눈금과 똑같이 움직이고
 * (느린 쪽 1초 = 반쪽의 1/25, 빠른 쪽 1초 = 반쪽의 1/15), 멀어질수록 같은 1초가 차지하는 폭이 줄어
 * 왼쪽 끝이 2분 느림, 오른쪽 끝이 1분 빠름이다. 곧은 눈금이던 때엔 25초만 느려져도 막대가 끝에 붙어
 * 그 뒤로는 얼마나 더 느려지든 움직이지 않았다 — 숫자는 +40인데 막대는 +25 그대로였다.
 *
 * 아래의 초는 모두 목표가 2:15 근처일 때의 값이다. 목표가 4:00보다 느린 기기(페이스를 5~10분대로 보내는 콘솔)에서는
 * 눈금 전체를 unit배(2·4·8, game/paceScale.ts의 paceUnit)로 넓힌다 — 목표 8:00이면 ±8초가 '유지'고 양 끝은 8분 느림·4분 빠름이다.
 */
import { SPLIT_DISPLAY_MAX } from './physics'

/** 가운데 기울기 (초). 목표 근처에서 느린 쪽 1초는 반쪽의 1/25, 빠른 쪽 1초는 1/15를 움직인다 — 빠른 쪽은 여유가 작아 더 민감하다 */
export const GAUGE_SLOW_SPAN = 25
export const GAUGE_FAST_SPAN = 15
/**
 * 막대의 양 끝 (초). 여기까지는 느려지거나 빨라질 때마다 막대가 움직인다.
 * 2분 느림은 목표 속도의 절반쯤(2:15 목표에 4:15)이고, 1분 빠름은 2:15 목표에 1:15다 — 저어서 닿는 범위를 덮는다.
 */
export const GAUGE_SLOW_MAX = 120
export const GAUGE_FAST_MAX = 60
/** 이 안이면 '유지 중'으로 본다 (초) */
export const GAUGE_TOLERANCE = 2

export type PaceGaugeState = 'idle' | 'behind' | 'ok' | 'ahead'

export interface PaceGauge {
  /** 지금 스플릿 - 목표 스플릿 (초). +면 느림. 값이 없으면 Infinity */
  delta: number
  state: PaceGaugeState
}

/** @param unit 눈금 배율 (paceUnit). 허용 범위가 그만큼 넓어진다 */
export function paceGaugeState(split: number, targetSplit: number, unit = 1): PaceGauge {
  const valid = isFinite(split) && split > 0 && split <= SPLIT_DISPLAY_MAX && isFinite(targetSplit) && targetSplit > 0
  const delta = valid ? split - targetSplit : Infinity
  const tolerance = GAUGE_TOLERANCE * unit
  const state: PaceGaugeState = !valid
    ? 'idle'
    : delta > tolerance ? 'behind' : delta < -tolerance ? 'ahead' : 'ok'
  return { delta, state }
}

interface Scale {
  /** 곧은 구간의 폭 (초) — 이보다 가까우면 거의 곧게, 멀면 로그처럼 눌린다 */
  width: number
  /** asinh(max / width) — 끝에서의 값 */
  top: number
  max: number
}

/**
 * 가운데 기울기(1/span)와 끝(max)이 정해지면 곧은 구간의 폭 w는 하나로 정해진다: w · asinh(max / w) = span.
 * 좌변은 w가 커질수록 커지므로(w = max일 때 0.88·max) 이분법으로 푼다. span이 0.88·max보다 작아야 풀린다.
 */
function scaleOf(span: number, max: number): Scale {
  let lo = 1e-6, hi = max
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2
    if (mid * Math.asinh(max / mid) < span) lo = mid
    else hi = mid
  }
  const width = (lo + hi) / 2
  return { width, top: Math.asinh(max / width), max }
}

const SLOW = scaleOf(GAUGE_SLOW_SPAN, GAUGE_SLOW_MAX)
const FAST = scaleOf(GAUGE_FAST_SPAN, GAUGE_FAST_MAX)

/**
 * 목표와의 차이가 막대 반쪽에서 차지하는 비율 0..1.
 * @param delta 지금 스플릿 - 목표 스플릿 (초). +면 느림(왼쪽 반쪽), −면 빠름(오른쪽 반쪽)
 */
export function paceGaugeReach(delta: number): number {
  if (!isFinite(delta) || delta === 0) return 0
  const s = delta > 0 ? SLOW : FAST
  const size = Math.min(Math.abs(delta), s.max)
  return Math.asinh(size / s.width) / s.top
}

/** 양방향 막대의 채움 — 양 끝에서 비워 둘 비율(%). 가운데(50%)가 목표다. */
export interface PaceGaugeBar {
  left: number
  right: number
}

/** 느리면(delta > 0) 가운데에서 왼쪽으로, 빠르면 오른쪽으로 자란다. 끝(2분 느림·1분 빠름)까지 계속 움직인다. */
export function paceGaugeBar(delta: number, unit = 1): PaceGaugeBar {
  if (!isFinite(delta)) return { left: 50, right: 50 }
  const w = paceGaugeReach(delta / unit) * 50
  return delta > 0 ? { left: 50 - w, right: 50 } : { left: 50, right: 50 - w }
}

/** 허용 범위(±2초) 띠가 가운데에서 양쪽으로 차지하는 비율(%) */
export function paceGaugeTolerance(): { left: number; right: number } {
  return {
    left: paceGaugeReach(GAUGE_TOLERANCE) * 50,
    right: paceGaugeReach(-GAUGE_TOLERANCE) * 50,
  }
}

export interface PaceGaugeTick {
  /** 막대 왼쪽 끝 기준 위치 (%) */
  pct: number
  /** 목표와의 차이 (초) — 큰 숫자와 같은 부호다: +면 느린 쪽(왼쪽), −면 빠른 쪽(오른쪽) */
  delta: number
}

/** 눈금을 긋는 자리 (초). 눈금이 바깥으로 갈수록 눌리므로 값도 바깥으로 갈수록 성기게 고른다 */
const SLOW_TICKS = [5, 10, 20, 30, 60] as const
const FAST_TICKS = [5, 10, 20, 30] as const

/** 왼쪽부터 차례로. 양 끝과 가운데(목표)에는 긋지 않는다 — 끝은 막대의 가장자리고 가운데는 목표 선이 선다 */
export function paceGaugeTicks(): PaceGaugeTick[] {
  return [
    ...[...SLOW_TICKS].reverse().map(s => ({ pct: 50 - paceGaugeReach(s) * 50, delta: s })),
    ...FAST_TICKS.map(s => ({ pct: 50 + paceGaugeReach(-s) * 50, delta: -s })),
  ]
}

export interface PaceGaugeLabel {
  /** 막대 왼쪽 끝 기준 위치 (%) */
  pct: number
  text: string
  /** start·end는 막대의 양 끝에 붙여 적고, mid는 그 자리를 가운데로 적는다. 좁은 화면에서는 mid를 뺀다 */
  place: 'start' | 'mid' | 'center' | 'end'
}

const spanText = (seconds: number) => (seconds >= 60 && seconds % 60 === 0 ? `${seconds / 60}분` : `${seconds}초`)

/**
 * 눈금 아래 글자. 부호를 쓰지 않고 말로 적는다 — 큰 숫자는 느리면 +, 빠르면 −인데(스플릿의 차이)
 * 막대는 느린 쪽이 왼쪽이라, 눈금에 −25s·+15s라고 적으면 숫자와 눈금의 부호가 서로 반대로 읽힌다.
 */
export function paceGaugeLabels(unit = 1): PaceGaugeLabel[] {
  const slowMid = 30, fastMid = 10
  return [
    { pct: 0, text: `${spanText(GAUGE_SLOW_MAX * unit)} 느림`, place: 'start' },
    { pct: 50 - paceGaugeReach(slowMid) * 50, text: spanText(slowMid * unit), place: 'mid' },
    { pct: 50, text: '목표', place: 'center' },
    { pct: 50 + paceGaugeReach(-fastMid) * 50, text: spanText(fastMid * unit), place: 'mid' },
    { pct: 100, text: `${spanText(GAUGE_FAST_MAX * unit)} 빠름`, place: 'end' },
  ]
}
