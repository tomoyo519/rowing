/**
 * 세션 기록 저장소 (localStorage).
 *
 * 서버가 없으므로 브라우저에 남긴다. Bluefy에서도 동일하게 동작하지만,
 * 브라우저 데이터를 지우면 같이 지워진다는 점은 UI에서 알려준다.
 */

import type { GameModeId } from './modes'
import { SPLIT_DISPLAY_MAX } from './physics'

const KEY = 'makeRowing.history.v1'
const MAX = 200
/** 누적 합계 — 기록 목록은 최근 MAX개만 남기므로 레벨·누적 거리는 여기에 따로 센다 */
export const LIFETIME_KEY = 'makeRowing.lifetime.v1'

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
  /**
   * 화면에 적힌 평균 스플릿 (초/500m). 2026-12-29부터는 화면 페이스(기기가 보낸 페이스)의 평균이고, 그 전 기록은 거리로 낸 값이다.
   * 페이스와 거리를 다른 자로 재는 기기(EXCIDER ER)에서는 둘이 몇 배 다르다 — 견줄 때는 paceScale.recordScale로 같은 자끼리만.
   */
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
  /** 모드 점수 — 상어: 잡힌 횟수, 추월: 추월한 수, 레가타: 들어온 순위(1~4), 결투: 이긴 횟수 */
  modeScore?: number
  /** 이 세션에서 번 코인 (재미 요소). 없으면 코인이 생기기 전 기록 */
  coins?: number
  /** 최장 리듬 콤보 */
  comboBest?: number
  /** 이 로잉 직전에 한 준비 운동 (스쿼트·코어). 없으면 하지 않았다 */
  prep?: { label: string; seconds: number; squats: number }
  /**
   * 화면 페이스의 평균 (초/500m) — 화면에 보인 속도를 적분한 거리로 낸 스플릿.
   * 기기 페이스를 그대로 믿는 콘솔에서는 거리로 낸 avgSplit과 10~20% 어긋날 수 있다. 페이스 보트는 화면 페이스와 견주므로
   * 맞춤 페이스(personalPace.ts)는 이 값을 쓴다. 없으면 이 값이 생기기 전 기록
   */
  paceSplit?: number
  /** 탄 기기의 이름 (Bluetooth 이름 또는 시뮬레이터). 다음에 같은 기기로 탈 때 페이스 눈금 배율을 물려준다 */
  device?: string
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
  // 레가타의 점수는 순위(1~4)다 — 순위가 안 남은 기록은 모드 이름만 적는다
  if (r.mode === 'regatta') return r.modeScore ? `레가타 ${r.modeScore}위` : '레가타'
  if (r.mode === 'duel') return `결투 ${r.modeScore ?? 0}승`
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
    const prev = loadHistory()
    const life = lifetimeTotals(prev)
    const all = [rec, ...prev].slice(0, MAX)
    localStorage.setItem(KEY, JSON.stringify(all))
    writeLifetime({
      sessions: life.sessions + 1,
      distance: life.distance + totalDistance(rec),
      seconds: life.seconds + totalSeconds(rec),
    })
  } catch {
    // 저장 공간 초과 등 — 기록 실패가 세션을 망치면 안 된다
  }
}

export function deleteRecord(id: string): void {
  try {
    const prev = loadHistory()
    const gone = prev.find(r => r.id === id)
    localStorage.setItem(KEY, JSON.stringify(prev.filter(r => r.id !== id)))
    if (gone) {
      // 지운 기록은 누적에서도 뺀다 — 기록 화면의 합계와 레벨이 서로 다른 말을 하지 않게
      const life = lifetimeTotals(prev)
      writeLifetime({
        sessions: Math.max(0, life.sessions - 1),
        distance: Math.max(0, life.distance - totalDistance(gone)),
        seconds: Math.max(0, life.seconds - totalSeconds(gone)),
      })
    }
  } catch { /* 무시 */ }
}

export function clearHistory(): void {
  try { localStorage.removeItem(KEY); localStorage.removeItem(LIFETIME_KEY) } catch { /* 무시 */ }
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

export interface Lifetime {
  sessions: number
  /** 연장까지 합친 거리 (m)·시간 (초) */
  distance: number
  seconds: number
}

function readLifetime(): Lifetime | null {
  try {
    const p = JSON.parse(localStorage.getItem(LIFETIME_KEY) ?? 'null') as Partial<Lifetime> | null
    if (!p || typeof p !== 'object') return null
    const n = (v: unknown) => (typeof v === 'number' && isFinite(v) && v > 0 ? v : 0)
    return { sessions: Math.floor(n(p.sessions)), distance: n(p.distance), seconds: n(p.seconds) }
  } catch {
    return null
  }
}

function writeLifetime(l: Lifetime): void {
  try { localStorage.setItem(LIFETIME_KEY, JSON.stringify(l)) } catch { /* 저장소 미지원 */ }
}

/**
 * 지금까지의 누적 (세션 수·거리·시간). 목록에서 밀려난 오래된 기록까지 센다.
 * 누적을 세기 전부터 있던 기록은 목록 합계가 대신한다 — 둘 중 큰 쪽이 누적이다.
 */
export function lifetimeTotals(history = loadHistory()): Lifetime {
  const list = totals(history)
  const stored = readLifetime()
  return {
    sessions: Math.max(stored?.sessions ?? 0, list.sessions),
    distance: Math.max(stored?.distance ?? 0, list.distance),
    seconds: Math.max(stored?.seconds ?? 0, list.seconds),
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
    if (isFinite(row.split) && row.split > 0 && row.split <= SPLIT_DISPLAY_MAX) bucket.push(row.split)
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
