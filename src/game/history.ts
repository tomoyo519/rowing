/**
 * 세션 기록 저장소 (localStorage).
 *
 * 서버가 없으므로 브라우저에 남긴다. Bluefy에서도 동일하게 동작하지만,
 * 브라우저 데이터를 지우면 같이 지워진다는 점은 UI에서 알려준다.
 */

import type { GameModeId } from './modes'

const KEY = 'makeRowing.history.v1'
const MAX = 200

export interface SessionRecord {
  id: string
  /** ISO 8601 */
  at: string
  courseId: string
  courseName: string
  courseType: string
  venue: string
  /** 코스 목표 시간 (초) */
  durationSec: number
  /** 기준 스플릿 (초/500m) */
  baseSplit: string | number
  /** 실제 기록 */
  elapsed: number
  distance: number
  avgSplit: number
  avgSpm: number
  avgPower: number
  strokeCount: number
  /** 페이스 보트 대비 최종 거리차 (m) */
  gap: number
  /** 완주 여부 */
  completed: boolean
  /** 1분 간격으로 솎아낸 스플릿 곡선 — 상세 화면 그래프용 */
  curve: { t: number; split: number }[]
  /** 플레이 모드. 없으면 클래식 (모드가 생기기 전 기록) */
  mode?: GameModeId
  /** 모드 점수 — 상어: 잡힌 횟수, 추월: 추월한 수 */
  modeScore?: number
  /** 이 세션에서 번 코인 (재미 요소). 없으면 코인이 생기기 전 기록 */
  coins?: number
  /** 최장 리듬 콤보 */
  comboBest?: number
  /** 이 로잉 직전에 한 준비 운동 (스쿼트·코어). 없으면 하지 않았다 */
  prep?: { label: string; seconds: number; squats: number }
  /**
   * 코스를 완주한 뒤 이어서 더 탄 만큼 ("10분 더"). 위의 distance·elapsed·avgSplit·curve는 코스 완주 시점의 값 그대로라
   * 개인 최고·고스트 비교가 연장과 섞이지 않는다.
   */
  extra?: { seconds: number; distance: number }
}

/** 기록 행에 붙이는 모드 꼬리표. 클래식이면 빈 문자열 */
export function modeTag(r: Pick<SessionRecord, 'mode' | 'modeScore'>): string {
  if (r.mode === 'shark') return `상어 · 잡힘 ${r.modeScore ?? 0}회`
  if (r.mode === 'chase') return `추월 ${r.modeScore ?? 0}명`
  return ''
}

export function loadHistory(): SessionRecord[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    // 최신순
    return parsed.filter(isRecord).sort((a, b) => b.at.localeCompare(a.at))
  } catch {
    return []   // 손상된 데이터 때문에 앱이 죽지 않게
  }
}

export function saveRecord(rec: SessionRecord): void {
  try {
    const all = [rec, ...loadHistory()].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(all))
  } catch {
    // 저장 공간 초과 등 — 기록 실패가 세션을 망치면 안 된다
  }
}

export function deleteRecord(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(loadHistory().filter(r => r.id !== id)))
  } catch { /* 무시 */ }
}

export function clearHistory(): void {
  try { localStorage.removeItem(KEY) } catch { /* 무시 */ }
}

/** 같은 코스의 개인 최고 기록(거리 기준). 완주한 세션만 센다. */
export function personalBest(courseId: string, history = loadHistory()): SessionRecord | null {
  const done = history.filter(r => r.courseId === courseId && r.completed)
  if (!done.length) return null
  return done.reduce((a, b) => (b.distance > a.distance ? b : a))
}

/** 연장("10분 더")까지 합친 거리 (m)·시간 (초) */
export function totalDistance(r: Pick<SessionRecord, 'distance' | 'extra'>): number {
  return r.distance + (r.extra?.distance ?? 0)
}
export function totalSeconds(r: Pick<SessionRecord, 'elapsed' | 'extra'>): number {
  return r.elapsed + (r.extra?.seconds ?? 0)
}

/** 전체 요약 — 히스토리 화면 상단. 연장한 만큼도 센다 */
export function totals(history = loadHistory()) {
  return {
    sessions: history.length,
    distance: history.reduce((a, r) => a + totalDistance(r), 0),
    seconds: history.reduce((a, r) => a + totalSeconds(r), 0),
    strokes: history.reduce((a, r) => a + r.strokeCount, 0),
  }
}

function isRecord(x: unknown): x is SessionRecord {
  return !!x && typeof x === 'object'
    && typeof (x as SessionRecord).id === 'string'
    && typeof (x as SessionRecord).at === 'string'
    && typeof (x as SessionRecord).distance === 'number'
}

/** 초 단위 트랙을 1분 간격으로 솎아낸다 (저장 용량 절약) */
export function thinCurve(
  track: { t: number; split: number }[], everySec = 60,
): { t: number; split: number }[] {
  const out: { t: number; split: number }[] = []
  let bucket: number[] = []
  let bucketStart = 0
  for (const row of track) {
    if (row.t >= bucketStart + everySec) {
      if (bucket.length) {
        out.push({ t: bucketStart, split: round1(median(bucket)) })
      }
      bucketStart = Math.floor(row.t / everySec) * everySec
      bucket = []
    }
    if (isFinite(row.split) && row.split > 0 && row.split < 600) bucket.push(row.split)
  }
  if (bucket.length) out.push({ t: bucketStart, split: round1(median(bucket)) })
  return out
}

/** 평균 대신 중앙값 — 출발 직후의 비정상적으로 큰 스플릿에 끌려가지 않는다 */
function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = s.length >> 1
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2
}
function round1(v: number) { return Math.round(v * 10) / 10 }
