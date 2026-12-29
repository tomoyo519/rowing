/**
 * 페이스 눈금 — 로잉머신이 보내는 500m 페이스가 거리와 다른 자로 재질 때.
 *
 * 화면의 500m 페이스는 **기기가 보낸 값 그대로**다. 콘솔에 보이는 숫자와 같아야 하기 때문이다.
 * 그런데 어떤 콘솔은 페이스와 거리를 서로 다른 모델로 계산한다 — EXCIDER ER은 30분에 9.13km를 쌓으면서(거리로는 1:38/500m)
 * 페이스는 5~10분대를 보낸다. 그런 기기에서는 두 가지가 필요하다:
 *
 *  1) 배율 K — 화면 페이스로 1m 간 것이 물 위(기기 거리)로 몇 m인가. 페이스 보트·결승선·상어처럼 '페이스로 정한 속도'를
 *     물 위의 속도로 옮길 때 곱한다. 페이스와 거리가 PACE_SCALE_MISMATCH배 안에서 맞는 기기는 K = 1이다.
 *  2) 초 단위 문턱의 눈금 — '목표보다 2초 안쪽이면 유지' 같은 기준은 2:15 근처에서 정한 것이다. 목표가 8:00이면 같은 2초는
 *     네 배쯤 깐깐하다. 목표가 느릴수록 문턱을 2·4·8배로 넓힌다 (paceUnit).
 */

/** 페이스로 환산한 속도와 거리로 잰 속도가 이 배율보다 더 다르면 다른 자다 (state.ts의 불일치 판정과 같은 값) */
export const PACE_SCALE_MISMATCH = 1.6

/** 배율이 '다른 자'라고 할 만큼 1에서 먼지 */
export function isScaled(k: number): boolean {
  return isFinite(k) && k > 0 && (k > PACE_SCALE_MISMATCH || k < 1 / PACE_SCALE_MISMATCH)
}

/** 두 배율이 같은 자로 볼 만큼 가까운지 — 같은 기기의 기록끼리만 페이스를 견준다 */
export function sameScale(a: number, b: number): boolean {
  if (!(a > 0) || !(b > 0)) return false
  const ratio = a > b ? a / b : b / a
  return ratio <= PACE_SCALE_MISMATCH
}

/**
 * 초 단위 문턱에 곱하는 눈금. 기준 스플릿이 4:00까지는 1(예전 그대로), 그 뒤로 2·4·8배.
 * 경계는 2:15의 2·4·8배(4:30, 9:00, 18:00) 사이사이다 — 4:00 / 6:20 / 12:40.
 */
export function paceUnit(baseSplit: number): number {
  if (!(baseSplit > 240)) return 1
  if (baseSplit <= 380) return 2
  if (baseSplit <= 760) return 4
  return 8
}

/** 초를 사람이 읽는 말로 — 99초까지는 '45초', 그 뒤로는 '2분 35초' */
export function secondsText(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  if (s < 100) return `${s}초`
  const m = Math.floor(s / 60), rest = s - m * 60
  return rest ? `${m}분 ${rest}초` : `${m}분`
}

/** 기록 하나에서 배율을 읽는 데 필요한 값 */
export interface ScaleSource {
  elapsed: number
  distance: number
  avgSplit: number
  paceSplit?: number
}

/**
 * 기록의 페이스 눈금 배율 — 화면 페이스의 평균이 거리로 낸 평균 스플릿의 몇 배인가.
 * 같은 자를 쓰는 기기(와 화면 페이스를 거리로 내던 예전 기록)는 1에 가깝고, 그런 기록은 정확히 1로 돌려준다.
 * 읽을 수 없으면 1.
 */
export function recordScale(r: ScaleSource): number {
  const pace = r.paceSplit ?? r.avgSplit
  if (!(r.elapsed > 0) || !(r.distance > 0) || !isFinite(pace) || !(pace > 0)) return 1
  const k = pace / ((r.elapsed / r.distance) * 500)
  return isScaled(k) ? k : 1
}
