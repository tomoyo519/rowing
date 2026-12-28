import { kstDateKey } from './daily'
import { totalDistance, totalSeconds, type SessionRecord } from './history'
import type { PrepLogEntry } from './prep'

/**
 * 운동 일지 — 날마다 무엇을 했는지와 느낀 점.
 *
 * 로잉 기록(history)과 로잉 전 운동(prepLog)은 이미 저장돼 있으니 날짜별로 모으기만 하고,
 * 여기에는 사람이 직접 적는 것만 둔다: 느낀 점, 컨디션, 앱 밖에서 한 운동(직접 추가).
 * 날짜는 한국 시간 기준 YYYY-MM-DD. 이 브라우저(localStorage)에만 저장하고 서버로 보내지 않는다 — 느낀 점은 개인 기록이다.
 *
 * 순수 함수라 DOM 없이 테스트한다. 화면은 ui/journalScreen.ts.
 */
export const JOURNAL_KEY = 'makeRowing.journal.v1'
/** 느낀 점 최대 길이 (글자) */
export const NOTE_MAX = 2000
/** 직접 추가하는 운동 한 줄의 최대 길이와 하루 최대 개수 */
export const EXTRA_MAX = 60
export const EXTRAS_PER_DAY = 20

/** 컨디션 1(많이 힘듦) ~ 5(최고) */
export type Feel = 1 | 2 | 3 | 4 | 5
export const FEELS: readonly { value: Feel; label: string }[] = [
  { value: 1, label: '많이 힘듦' },
  { value: 2, label: '무거움' },
  { value: 3, label: '보통' },
  { value: 4, label: '가벼움' },
  { value: 5, label: '최고' },
]

export interface JournalExtra {
  id: string
  /** '달리기 3km', '스쿼트 100개'처럼 자유롭게 적은 한 줄 */
  text: string
}

export interface JournalDay {
  note: string
  feel: Feel | null
  extras: JournalExtra[]
  /** ISO 8601 */
  updatedAt: string
}

/** 날짜(YYYY-MM-DD) → 그날 적은 것 */
export type Journal = Record<string, JournalDay>

export function emptyDay(): JournalDay {
  return { note: '', feel: null, extras: [], updatedAt: '' }
}

function isDateKey(s: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(s)
}

/** ISO 시각 → 한국 날짜. 읽을 수 없으면 빈 문자열 */
export function dateKeyOf(iso: string): string {
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? kstDateKey(ms) : ''
}

/** 날짜에 n일을 더한다 (음수면 뺀다) */
export function addDays(dateKey: string, n: number): string {
  const d = new Date(`${dateKey}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

/** '12월 22일 (화)' */
export function dayTitle(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00Z`)
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEKDAYS[d.getUTCDay()]})`
}

// ── 저장 ────────────────────────────────────────────────────

function cleanDay(x: unknown): JournalDay | null {
  if (!x || typeof x !== 'object') return null
  const d = x as Partial<JournalDay>
  const feel = typeof d.feel === 'number' && d.feel >= 1 && d.feel <= 5 ? Math.round(d.feel) as Feel : null
  const extras = Array.isArray(d.extras)
    ? d.extras
      .filter((e): e is JournalExtra => !!e && typeof e === 'object' && typeof (e as JournalExtra).id === 'string' && typeof (e as JournalExtra).text === 'string')
      .map(e => ({ id: e.id, text: e.text.slice(0, EXTRA_MAX) }))
      .slice(0, EXTRAS_PER_DAY)
    : []
  return {
    note: typeof d.note === 'string' ? d.note.slice(0, NOTE_MAX) : '',
    feel, extras,
    updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : '',
  }
}

export function loadJournal(): Journal {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(JOURNAL_KEY) ?? '{}')
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {}
    const out: Journal = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      const day = isDateKey(key) ? cleanDay(value) : null
      if (day && !isBlank(day)) out[key] = day
    }
    return out
  } catch {
    return {}   // 손상된 데이터 때문에 앱이 죽지 않게
  }
}

export function saveJournal(journal: Journal): boolean {
  try {
    localStorage.setItem(JOURNAL_KEY, JSON.stringify(journal))
    return true
  } catch {
    return false   // 저장 공간 초과 등
  }
}

function isBlank(day: JournalDay): boolean {
  return day.note.trim() === '' && day.feel === null && day.extras.length === 0
}

/** 하루를 고친 새 일지를 돌려준다. 다 비면 그 날짜를 지운다 */
function withDay(journal: Journal, dateKey: string, change: (day: JournalDay) => JournalDay, now = new Date().toISOString()): Journal {
  if (!isDateKey(dateKey)) return journal
  const next = { ...change({ ...emptyDay(), ...journal[dateKey], extras: [...(journal[dateKey]?.extras ?? [])] }), updatedAt: now }
  const out = { ...journal }
  if (isBlank(next)) delete out[dateKey]
  else out[dateKey] = next
  return out
}

export function setNote(journal: Journal, dateKey: string, note: string, now?: string): Journal {
  return withDay(journal, dateKey, day => ({ ...day, note: note.slice(0, NOTE_MAX) }), now)
}

/** 같은 값을 다시 고르면 지운다 (칩을 한 번 더 누르면 해제) */
export function setFeel(journal: Journal, dateKey: string, feel: Feel | null, now?: string): Journal {
  return withDay(journal, dateKey, day => ({ ...day, feel: feel !== null && day.feel === feel ? null : feel }), now)
}

/** 앱 밖에서 한 운동을 한 줄 추가한다. 빈 줄이거나 하루 한도를 넘으면 그대로 돌려준다 */
export function addExtra(journal: Journal, dateKey: string, text: string, id = `x${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`, now?: string): Journal {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, EXTRA_MAX)
  if (!clean) return journal
  if ((journal[dateKey]?.extras.length ?? 0) >= EXTRAS_PER_DAY) return journal
  return withDay(journal, dateKey, day => ({ ...day, extras: [...day.extras, { id, text: clean }] }), now)
}

export function removeExtra(journal: Journal, dateKey: string, id: string, now?: string): Journal {
  if (!journal[dateKey]) return journal
  return withDay(journal, dateKey, day => ({ ...day, extras: day.extras.filter(e => e.id !== id) }), now)
}

// ── 하루 모아 보기 ──────────────────────────────────────────

export interface DayTotals {
  sessions: number
  /** 로잉 거리 (m)·시간 (초) */
  rowMeters: number
  rowSeconds: number
  squats: number
  coreReps: number
  /** 추가 운동(하체·상체·전신·아령) 횟수 */
  extraReps: number
  holdSeconds: number
}

export interface DayView {
  date: string
  /** 그날의 로잉 (이른 순) */
  sessions: SessionRecord[]
  /** 그날의 로잉 전 운동 (이른 순) */
  preps: PrepLogEntry[]
  day: JournalDay
  totals: DayTotals
  /** 운동을 했는지 — 로잉·준비 운동·직접 추가 중 하나라도 */
  active: boolean
}

export function dayView(dateKey: string, history: readonly SessionRecord[], prepLog: readonly PrepLogEntry[], journal: Journal): DayView {
  const sessions = history.filter(r => dateKeyOf(r.at) === dateKey).sort((a, b) => a.at.localeCompare(b.at))
  const preps = prepLog.filter(p => dateKeyOf(p.at) === dateKey).sort((a, b) => a.at.localeCompare(b.at))
  const day = journal[dateKey] ?? emptyDay()
  return {
    date: dateKey, sessions, preps, day,
    totals: {
      sessions: sessions.length,
      rowMeters: sessions.reduce((a, r) => a + totalDistance(r), 0),
      rowSeconds: sessions.reduce((a, r) => a + totalSeconds(r), 0),
      squats: preps.reduce((a, p) => a + (p.squats || 0), 0),
      coreReps: preps.reduce((a, p) => a + (p.coreReps || 0), 0),
      extraReps: preps.reduce((a, p) => a + (p.extraReps || 0), 0),
      holdSeconds: preps.reduce((a, p) => a + (p.holdSeconds || 0), 0),
    },
    active: sessions.length > 0 || preps.length > 0 || day.extras.length > 0,
  }
}

/** '로잉 2회 · 8.42 km · 41분 · 스쿼트 200개'. 아무것도 없으면 빈 문자열 */
export function totalsLine(t: DayTotals): string {
  const parts: string[] = []
  if (t.sessions > 0) {
    parts.push(`로잉 ${t.sessions}회`, `${(t.rowMeters / 1000).toFixed(2)} km`, `${Math.max(1, Math.round(t.rowSeconds / 60))}분`)
  }
  if (t.squats > 0) parts.push(`스쿼트 ${t.squats.toLocaleString('ko-KR')}개`)
  if (t.coreReps > 0) parts.push(`코어 ${t.coreReps}회`)
  if (t.extraReps > 0) parts.push(`추가 운동 ${t.extraReps}회`)
  if (t.holdSeconds > 0) parts.push(`버티기 ${Math.round(t.holdSeconds / 60) >= 1 ? `${Math.round(t.holdSeconds / 60)}분` : `${t.holdSeconds}초`}`)
  return parts.join(' · ')
}

/** 달력에 찍을 표시 */
export interface DayMarks {
  row: boolean
  prep: boolean
  extra: boolean
  note: boolean
}

/** 날짜 → 표시. 아무 표시도 없는 날은 들어 있지 않다 */
export function dayMarks(history: readonly SessionRecord[], prepLog: readonly PrepLogEntry[], journal: Journal): Map<string, DayMarks> {
  const marks = new Map<string, DayMarks>()
  const at = (key: string) => {
    let m = marks.get(key)
    if (!m) { m = { row: false, prep: false, extra: false, note: false }; marks.set(key, m) }
    return m
  }
  for (const r of history) { const k = dateKeyOf(r.at); if (k) at(k).row = true }
  for (const p of prepLog) { const k = dateKeyOf(p.at); if (k) at(k).prep = true }
  for (const [k, d] of Object.entries(journal)) {
    if (d.extras.length > 0) at(k).extra = true
    if (d.note.trim() !== '' || d.feel !== null) at(k).note = true
  }
  return marks
}

/** 운동한 날인지 — 느낀 점만 적은 날은 운동한 날이 아니다 */
export function isActive(m: DayMarks | undefined): boolean {
  return !!m && (m.row || m.prep || m.extra)
}

/**
 * 연속 운동 일수. 오늘 했으면 오늘까지, 아직 안 했으면 어제까지 이어진 날을 센다
 * (아침에 열었다고 어제까지의 연속이 0으로 보이면 안 된다).
 */
export function streak(marks: ReadonlyMap<string, DayMarks>, today: string): number {
  let day = isActive(marks.get(today)) ? today : addDays(today, -1)
  let n = 0
  while (isActive(marks.get(day))) {
    n++
    day = addDays(day, -1)
  }
  return n
}

/**
 * 한 달을 주 단위로 나눈 칸. 일요일부터 시작하고, 그 달이 아닌 칸은 null.
 * @param month 1~12
 */
export function monthCells(year: number, month: number): (string | null)[][] {
  const first = new Date(Date.UTC(year, month - 1, 1))
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate()
  const cells: (string | null)[] = Array.from({ length: first.getUTCDay() }, () => null)
  for (let d = 1; d <= days; d++) {
    cells.push(`${year}-${String(month).padStart(2, '0')}-${String(d).padStart(2, '0')}`)
  }
  while (cells.length % 7 !== 0) cells.push(null)
  const weeks: (string | null)[][] = []
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7))
  return weeks
}

/** 달을 앞뒤로 옮긴다 */
export function shiftMonth(year: number, month: number, delta: number): { year: number; month: number } {
  const d = new Date(Date.UTC(year, month - 1 + delta, 1))
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1 }
}

/** 한 달 합계 — 달력 위 한 줄 */
export function monthTotals(year: number, month: number, history: readonly SessionRecord[], prepLog: readonly PrepLogEntry[], journal: Journal) {
  const prefix = `${year}-${String(month).padStart(2, '0')}-`
  const marks = dayMarks(history, prepLog, journal)
  let activeDays = 0
  for (const [k, m] of marks) if (k.startsWith(prefix) && isActive(m)) activeDays++
  const sessions = history.filter(r => dateKeyOf(r.at).startsWith(prefix))
  const preps = prepLog.filter(p => dateKeyOf(p.at).startsWith(prefix))
  return {
    activeDays,
    sessions: sessions.length,
    rowMeters: sessions.reduce((a, r) => a + totalDistance(r), 0),
    squats: preps.reduce((a, p) => a + (p.squats || 0), 0),
  }
}
