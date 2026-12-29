/**
 * 운동 로그 — 타는 동안 기기가 보낸 값과 앱이 화면에 보인 값을 나란히 적는다.
 *
 * "수치가 안 맞는다"는 말을 나중에 숫자로 되짚으려면 두 가지가 한 줄에 있어야 한다:
 * 로잉머신이 보낸 날것(페이스·평균 페이스·파워·거리·스트로크)과, 그 순간 앱이 적은 숫자(스플릿·목표·차이·거리·평균).
 * 서버로 보내는 진단 로그(uplink.ts)와 달리 이 로그는 기기에 남고, 요약 화면의 '운동 로그 복사'로 통째로 복사한다.
 *
 * 크기: 처음 1분은 1초마다, 5분까지는 5초마다, 그 뒤는 10초마다 한 줄 — 30분에 260줄, 20KB 안팎이다.
 * 줄 사이에 지나간 값은 그 구간의 가장 빠른·느린 기기 페이스(pmin·pmax)로 남긴다.
 */
import type { RowerData } from '../types'

export const RIDE_LOG_KEY = 'makeRowing.rideLogs.v1'
/** 기기에 남겨 두는 운동 수 */
export const RIDE_LOG_KEEP = 3
/** 사건 줄의 상한 — 넘으면 뒤의 것을 버리고 몇 개 버렸는지 적는다 */
export const RIDE_LOG_EVENTS = 240

export interface RideTick {
  /** 로그를 시작한 뒤 실제로 흐른 시간 (초) — 줄의 간격은 이 시계로 잰다 (세션 시계는 끊기면 멈춘다) */
  wall: number
  /** 세션 시계 (초) */
  t: number
  phase: string
  /** 기기가 마지막으로 보낸 프레임. 아직 없으면 null */
  raw: RowerData | null
  /** 화면에 적힌 값들 */
  split: number
  target: number
  avg: number
  distance: number
  gap: number
  spm: number
  power: number
  hr: number | null
  /** 속도를 어디서 냈는지 (pace·power·distance …) */
  source: string
  /** 페이스 눈금 배율 (같은 자면 1) */
  scale: number
}

const COLUMNS = 'w\tt\tph\tdPace\tdAvgP\tdW\tdAvgW\tdDist\tdSpm\tdCnt\tdRes\tpmin\tpmax\t|\tsplit\ttarget\tavg\tdist\tgap\tspm\tW\thr\tsrc\tK'

const n = (v: number | undefined | null, digits = 0): string =>
  v === undefined || v === null || !isFinite(v) ? '-' : v.toFixed(digits)

/** 줄 간격 (초): 처음 1분은 1초, 5분까지 5초, 그 뒤 10초 */
export function rideLogStep(wall: number): number {
  return wall < 60 ? 1 : wall < 300 ? 5 : 10
}

export class RideLog {
  /** 저장할 때의 이름 — 시작 시각 */
  id = ''
  private head: string[] = []
  private rows: string[] = []
  private events: string[] = []
  private dropped = 0
  private nextAt = 0
  private paceMin = Infinity
  private paceMax = -Infinity

  get active(): boolean { return this.id !== '' }

  start(id: string, head: Record<string, string | number | boolean | null | undefined>) {
    this.id = id
    this.head = Object.entries(head).map(([k, v]) => `${k}=${v ?? '-'}`)
    this.rows = []
    this.events = []
    this.dropped = 0
    this.nextAt = 0
    this.paceMin = Infinity
    this.paceMax = -Infinity
  }

  /** 프레임마다 부른다 — 줄을 적을 때가 됐을 때만 적는다 */
  tick(x: RideTick) {
    if (!this.active) return
    const pace = x.raw?.instantaneousPace
    if (pace !== undefined && isFinite(pace) && pace > 0) {
      this.paceMin = Math.min(this.paceMin, pace)
      this.paceMax = Math.max(this.paceMax, pace)
    }
    if (x.wall < this.nextAt) return
    this.nextAt = Math.floor(x.wall) + rideLogStep(x.wall)
    const r = x.raw
    this.rows.push([
      n(x.wall), n(x.t), x.phase.slice(0, 3),
      n(r?.instantaneousPace), n(r?.averagePace), n(r?.instantaneousPower), n(r?.averagePower), n(r?.totalDistance),
      n(r?.strokeRate ?? r?.avgStrokeRate, 1), n(r?.strokeCount), n(r?.resistanceLevel),
      n(this.paceMin), n(this.paceMax), '|',
      n(x.split, 1), n(x.target, 1), n(x.avg, 1), n(x.distance), n(x.gap), n(x.spm, 1), n(x.power), n(x.hr),
      x.source, x.scale === 1 ? '1' : x.scale.toFixed(2),
    ].join('\t'))
    this.paceMin = Infinity
    this.paceMax = -Infinity
  }

  /** 사건 한 줄 — 페이스 맞춤, 눈금 판정, 끊김, 화면 가림, 소리 상태, 오류 */
  event(wall: number, code: string, message = '') {
    if (!this.active) return
    if (this.events.length >= RIDE_LOG_EVENTS) { this.dropped++; return }
    this.events.push(`${n(wall)}\t${code}\t${message.replace(/\s+/g, ' ').slice(0, 160)}`)
  }

  text(): string {
    if (!this.active) return '(운동 로그 없음)'
    return [
      `ride ${this.id}`,
      ...this.head,
      '--- rows (d*: 로잉머신이 보낸 값 · | 뒤: 앱 화면의 값) ---',
      COLUMNS,
      ...this.rows,
      `--- events (${this.events.length}${this.dropped ? ` +${this.dropped} 버림` : ''}) ---`,
      ...this.events,
    ].join('\n')
  }
}

export interface StoredRideLog { id: string; text: string }

type Store = Pick<Storage, 'getItem' | 'setItem'>

export function loadRideLogs(store: Store): StoredRideLog[] {
  try {
    const v: unknown = JSON.parse(store.getItem(RIDE_LOG_KEY) ?? '[]')
    if (!Array.isArray(v)) return []
    return v.filter((x): x is StoredRideLog => !!x && typeof x.id === 'string' && typeof x.text === 'string')
  } catch { return [] }
}

/**
 * 최근 것부터 RIDE_LOG_KEEP개만 남긴다. 같은 id는 덮어쓴다 (타는 동안 주기적으로 다시 저장한다 — 탭이 죽어도 남게).
 * 저장소가 차면 오래된 것부터 버리고 다시 넣는다. 그래도 안 되면 false.
 */
export function storeRideLog(store: Store, log: StoredRideLog): boolean {
  let all = [log, ...loadRideLogs(store).filter(x => x.id !== log.id)].slice(0, RIDE_LOG_KEEP)
  while (all.length) {
    try { store.setItem(RIDE_LOG_KEY, JSON.stringify(all)); return true } catch { all = all.slice(0, -1) }
  }
  return false
}
