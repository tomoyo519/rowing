/**
 * 로잉 전 운동 — 스쿼트·코어를 하고 나서 로잉머신에 앉는 사람을 위한 안내.
 *
 * 코스 선택 화면에서 스쿼트 개수와 코어 라운드를 고르면, 시작을 눌렀을 때 운동 안내가 먼저 나오고 끝나면 로잉으로 넘어간다.
 * 횟수 운동은 박자(분당 횟수)에 맞춰 자동으로 세고 — 스쿼트 200개를 하면서 화면을 누를 수는 없다 — 박자는 운동 중에 바꿀 수 있다.
 * 버티기 운동(플랭크)과 휴식은 초를 센다.
 *
 * 순수 로직이라 DOM·오디오 없이 테스트한다. 화면은 ui/prepScreen.ts, 소리는 audio/prepCues.ts.
 */

export type CoreLevel = 'none' | 'one' | 'two'

/** 추가 운동 묶음: 맨몸 하체·상체·전신, 아령 */
export type ExtraId = 'legs' | 'upper' | 'cardio' | 'dumbbell'

export interface PrepPlan {
  /** 스쿼트 총 개수. 0이면 하지 않는다 */
  squats: number
  core: CoreLevel
  /** 추가 운동 묶음 — 고른 것을 정해진 순서(EXTRA_BLOCKS)로 한다. 없으면 생략 */
  extras?: ExtraId[]
}

export type PrepStep =
  /** 횟수 운동 — tempo(분당 횟수)에 맞춰 자동으로 센다 */
  | { kind: 'reps'; id: string; name: string; note: string; reps: number; tempo: number; extra?: true }
  /** 버티기 — 초를 센다 */
  | { kind: 'hold'; id: string; name: string; note: string; seconds: number; extra?: true }
  | { kind: 'rest'; name: string; seconds: number }

/** 선택 화면의 스쿼트 개수 */
export const SQUAT_CHOICES: readonly number[] = [0, 50, 100, 200, 300]
/** 한 세트의 최대 개수 — 200개는 50개씩 4세트 */
export const SQUAT_SET_MAX = 50
/** 세트 사이 휴식 (초) */
export const SQUAT_REST_SEC = 30
/** 스쿼트 기본 박자 (분당 횟수) — 2초에 하나 */
export const SQUAT_TEMPO = 30
/** 시작 전 준비 시간 (초) — 시작을 누르고 자리에 설 틈 */
export const PREP_LEAD_SEC = 5
/** 코어 동작 사이 휴식 (초) */
export const CORE_REST_SEC = 15
/** 스쿼트를 마치고 코어로 넘어갈 때, 코어 라운드 사이 (초) */
export const BLOCK_REST_SEC = 30
/** 박자 조절 범위와 폭 (분당 횟수) */
export const TEMPO_MIN = 10
export const TEMPO_MAX = 80
export const TEMPO_STEP = 2

export const CORE_CHOICES: readonly { id: CoreLevel; label: string }[] = [
  { id: 'none', label: '없음' },
  { id: 'one', label: '1라운드' },
  { id: 'two', label: '2라운드' },
]

export const PREP_PLAN_KEY = 'makeRowing.prepPlan.v1'
export const PREP_TEMPO_KEY = 'makeRowing.prepTempo.v1'
export const PREP_LOG_KEY = 'makeRowing.prepLog.v1'
const PREP_LOG_MAX = 300

export function emptyPlan(): PrepPlan { return { squats: 0, core: 'none' } }

export function hasPrep(plan: PrepPlan): boolean {
  return plan.squats > 0 || plan.core !== 'none' || (plan.extras?.length ?? 0) > 0
}

/** 총 개수를 세트로 나눈다 — 한 세트는 50개까지, 세트끼리는 고르게 (120 → 40·40·40) */
export function squatSets(total: number): number[] {
  const n = Math.max(0, Math.floor(total))
  if (n === 0) return []
  const sets = Math.ceil(n / SQUAT_SET_MAX)
  const base = Math.floor(n / sets)
  const extra = n - base * sets
  return Array.from({ length: sets }, (_, i) => base + (i < extra ? 1 : 0))
}

/** 코어 한 라운드 — 플랭크·크런치·레그 레이즈·러시안 트위스트·사이드 플랭크(좌우)·버드독. 약 6분 */
export function coreRound(round: number, rounds: number): PrepStep[] {
  const tag = rounds > 1 ? ` · ${round}/${rounds}라운드` : ''
  const rest = (seconds = CORE_REST_SEC, name = '휴식'): PrepStep => ({ kind: 'rest', name, seconds })
  return [
    { kind: 'hold', id: 'plank', name: '플랭크', note: `팔꿈치는 어깨 아래, 머리부터 발끝까지 일직선${tag}`, seconds: 40 },
    rest(),
    { kind: 'reps', id: 'crunch', name: '크런치', note: `턱을 당기고 어깨만 들어 올립니다${tag}`, reps: 20, tempo: 30 },
    rest(),
    { kind: 'reps', id: 'leg-raise', name: '레그 레이즈', note: `허리를 바닥에 붙이고 천천히 내립니다${tag}`, reps: 15, tempo: 20 },
    rest(),
    { kind: 'reps', id: 'twist', name: '러시안 트위스트', note: `좌우 한 번씩 셉니다${tag}`, reps: 30, tempo: 50 },
    rest(),
    { kind: 'hold', id: 'side-plank-l', name: '사이드 플랭크 (왼쪽)', note: `골반이 처지지 않게${tag}`, seconds: 30 },
    rest(5, '방향 바꾸기'),
    { kind: 'hold', id: 'side-plank-r', name: '사이드 플랭크 (오른쪽)', note: `골반이 처지지 않게${tag}`, seconds: 30 },
    rest(),
    { kind: 'reps', id: 'bird-dog', name: '버드독', note: `반대쪽 팔과 다리를 길게, 좌우 번갈아${tag}`, reps: 20, tempo: 20 },
  ]
}

/**
 * 추가 운동 묶음 — 스쿼트·코어만으로는 단조롭다. 맨몸 세 가지(하체·상체·전신)와 집에 있는 아령으로 하는 한 가지.
 * 여러 개를 골라도 되고, 이 순서대로 한다. 아령 무게는 정하지 않는다 — 15회를 자세가 무너지지 않고 할 수 있는 무게로.
 */
export interface ExtraBlock { id: ExtraId; label: string; hint: string; steps: () => PrepStep[] }
const move = (id: string, name: string, note: string, reps: number, tempo: number): PrepStep => ({ kind: 'reps', id, name, note, reps, tempo, extra: true })
const holdFor = (id: string, name: string, note: string, seconds: number): PrepStep => ({ kind: 'hold', id, name, note, seconds, extra: true })
/** 동작 사이에 휴식을 끼운다 */
const circuit = (moves: PrepStep[]): PrepStep[] =>
  moves.flatMap((m, i) => (i > 0 ? [{ kind: 'rest', name: '휴식', seconds: CORE_REST_SEC } as PrepStep, m] : [m]))

export const EXTRA_BLOCKS: readonly ExtraBlock[] = [
  {
    id: 'legs', label: '하체', hint: '런지·브리지·카프 레이즈·월 싯',
    steps: () => circuit([
      move('lunge', '런지', '좌우 번갈아 한 번씩 셉니다 · 앞 무릎이 발끝을 넘지 않게', 20, 24),
      move('glute-bridge', '글루트 브리지', '엉덩이를 조이며 들어 올리고 위에서 1초', 20, 30),
      move('calf-raise', '카프 레이즈', '뒤꿈치를 끝까지 들었다 천천히 내립니다', 25, 40),
      holdFor('wall-sit', '월 싯', '벽에 등을 대고 무릎 90도로 버팁니다', 40),
    ]),
  },
  {
    id: 'upper', label: '상체', hint: '푸시업·슈퍼맨·마운틴 클라이머',
    steps: () => circuit([
      move('push-up', '푸시업', '몸을 일직선으로 · 힘들면 무릎을 대고', 15, 24),
      move('superman', '슈퍼맨', '엎드려 팔다리를 함께 들고 위에서 1초', 15, 24),
      move('mountain-climber', '마운틴 클라이머', '무릎을 번갈아 가슴으로 · 한 발에 한 번', 30, 70),
    ]),
  },
  {
    id: 'cardio', label: '전신', hint: '점핑잭·버피',
    steps: () => circuit([
      move('jumping-jack', '점핑잭', '팔과 다리를 함께 벌렸다 모읍니다', 40, 60),
      move('burpee', '버피', '앉고 · 다리 뻗고 · 당기고 · 뛰기', 10, 12),
    ]),
  },
  {
    id: 'dumbbell', label: '아령', hint: '고블릿 스쿼트·로우·프레스·컬·데드리프트',
    steps: () => circuit([
      move('db-goblet-squat', '고블릿 스쿼트', '아령 하나를 가슴 앞에 세워 들고 앉습니다', 15, 24),
      move('db-row', '아령 로우', '허리를 펴고 숙인 채 팔꿈치를 뒤로 당깁니다', 15, 30),
      move('db-press', '숄더 프레스', '어깨 높이에서 머리 위로 밀어 올립니다', 15, 30),
      move('db-curl', '아령 컬', '팔꿈치를 옆구리에 붙이고 들어 올립니다', 15, 30),
      move('db-deadlift', '아령 데드리프트', '허리는 펴고 엉덩이를 뒤로 빼며 숙입니다', 15, 24),
    ]),
  },
]

/** 고른 추가 운동을 정해진 순서로 (모르는 id·중복은 버린다) */
export function extrasOf(plan: PrepPlan): ExtraBlock[] {
  const picked = new Set(plan.extras ?? [])
  return EXTRA_BLOCKS.filter(b => picked.has(b.id))
}

/** 선택한 계획을 단계 목록으로 푼다. 맨 앞에 준비 시간이 붙는다 */
export function buildPrepSteps(plan: PrepPlan): PrepStep[] {
  const steps: PrepStep[] = []
  const sets = squatSets(plan.squats)
  sets.forEach((reps, i) => {
    if (i > 0) steps.push({ kind: 'rest', name: '휴식', seconds: SQUAT_REST_SEC })
    steps.push({
      kind: 'reps', id: 'squat', name: '스쿼트',
      note: sets.length > 1 ? `${i + 1}세트 / ${sets.length}세트 · 무릎은 발끝 방향, 엉덩이를 뒤로` : '무릎은 발끝 방향, 엉덩이를 뒤로',
      reps, tempo: SQUAT_TEMPO,
    })
  })
  const rounds = plan.core === 'two' ? 2 : plan.core === 'one' ? 1 : 0
  for (let r = 1; r <= rounds; r++) {
    if (steps.length) steps.push({ kind: 'rest', name: r === 1 ? '매트로 이동' : '휴식', seconds: BLOCK_REST_SEC })
    steps.push(...coreRound(r, rounds))
  }
  for (const block of extrasOf(plan)) {
    if (steps.length) steps.push({ kind: 'rest', name: `다음: ${block.label}`, seconds: BLOCK_REST_SEC })
    steps.push(...block.steps())
  }
  if (steps.length) steps.unshift({ kind: 'rest', name: '준비', seconds: PREP_LEAD_SEC })
  return steps
}

/** 예상 시간 (초). 횟수 운동은 박자로 환산한다 */
export function prepEstimateSec(steps: readonly PrepStep[], tempoOf: (step: PrepStep & { kind: 'reps' }) => number = s => s.tempo): number {
  return steps.reduce((sum, s) => sum + (s.kind === 'reps' ? (s.reps / Math.max(1, tempoOf(s))) * 60 : s.seconds), 0)
}

/** '스쿼트 200개 · 코어 1라운드'. 아무것도 없으면 빈 문자열 */
export function prepLabel(plan: PrepPlan): string {
  const parts: string[] = []
  if (plan.squats > 0) parts.push(`스쿼트 ${plan.squats}개`)
  if (plan.core === 'one') parts.push('코어 1라운드')
  if (plan.core === 'two') parts.push('코어 2라운드')
  for (const block of extrasOf(plan)) parts.push(block.label)
  return parts.join(' · ')
}

export type PrepEvent =
  /** 새 단계가 시작됐다 */
  | { kind: 'step'; index: number; step: PrepStep }
  /** 횟수 하나 */
  | { kind: 'rep'; count: number; total: number }
  /** 버티기·휴식이 끝나기 3·2·1초 전 */
  | { kind: 'countdown'; seconds: number }
  | { kind: 'done' }

export interface PrepSummary {
  /** 실제로 한 스쿼트 개수 */
  squats: number
  /** 코어 횟수 운동의 합 */
  coreReps: number
  /** 버티기 시간의 합 (초) */
  holdSeconds: number
  /** 추가 운동(하체·상체·전신·아령) 횟수의 합. 하지 않았으면 없다 */
  extraReps?: number
  /** 시작부터 끝까지 (초, 일시정지 제외) */
  seconds: number
  /** 건너뛰지 않고 끝까지 했는지 */
  completed: boolean
  /** '스쿼트 200개 · 코어 85회 · 버티기 1분 40초' */
  label: string
}

/** 준비 운동 코인: 횟수 10개당 1, 버티기 20초당 1 */
export function prepCoins(s: Pick<PrepSummary, 'squats' | 'coreReps' | 'holdSeconds' | 'extraReps'>): number {
  return Math.floor((s.squats + s.coreReps + (s.extraReps ?? 0)) / 10) + Math.floor(s.holdSeconds / 20)
}

function summaryLabel(squats: number, coreReps: number, holdSeconds: number, extraReps = 0): string {
  const parts: string[] = []
  if (squats > 0) parts.push(`스쿼트 ${squats}개`)
  if (coreReps > 0) parts.push(`코어 ${coreReps}회`)
  if (extraReps > 0) parts.push(`추가 운동 ${extraReps}회`)
  if (holdSeconds >= 1) {
    const s = Math.round(holdSeconds)
    parts.push(`버티기 ${s >= 60 ? `${Math.floor(s / 60)}분 ` : ''}${s % 60 ? `${s % 60}초` : ''}`.trim())
  }
  return parts.join(' · ')
}

export class PrepRunner {
  index = 0
  /** 지금 단계에서 흐른 시간 (초, 일시정지 제외) */
  stepElapsed = 0
  /** 횟수 단계의 지금 횟수 */
  count = 0
  paused = false
  done = false
  /** 전체 경과 (초, 일시정지 제외) */
  totalElapsed = 0
  private repAcc = 0
  private started = false
  private skipped = false
  private squats = 0
  private coreReps = 0
  private extraReps = 0
  private holdSeconds = 0
  private lastCountdown = 0
  /** 운동별 박자 (분당 횟수). 사용자가 바꾼 값이 기본값보다 우선한다 */
  private readonly tempos: Record<string, number>

  constructor(readonly steps: readonly PrepStep[], tempos: Record<string, number> = {}) {
    this.tempos = { ...tempos }
    if (steps.length === 0) this.done = true
  }

  get step(): PrepStep | null { return this.done ? null : this.steps[this.index] ?? null }
  get next(): PrepStep | null { return this.steps[this.index + 1] ?? null }
  /** 횟수 운동에서 지금 하는 한 번의 진행 (0~1) — 화면의 동작 그림이 박자에 맞춰 움직인다 */
  get repPhase(): number { return Math.max(0, Math.min(1, this.repAcc)) }

  /** 지금 단계의 박자 (분당 횟수). 횟수 단계가 아니면 0 */
  get tempo(): number {
    const s = this.step
    return s?.kind === 'reps' ? this.tempoOf(s) : 0
  }

  tempoOf(step: PrepStep & { kind: 'reps' }): number {
    return this.tempos[step.id] ?? step.tempo
  }

  /** 바꾼 박자들 — 저장해 두었다 다음에 쓴다 */
  get tempoOverrides(): Readonly<Record<string, number>> { return this.tempos }

  /** 지금 단계의 진행도 0..1 */
  get progress(): number {
    const s = this.step
    if (!s) return 1
    return s.kind === 'reps' ? this.count / s.reps : Math.min(1, this.stepElapsed / s.seconds)
  }

  /** 버티기·휴식의 남은 시간 (초). 횟수 단계면 0 */
  get remaining(): number {
    const s = this.step
    return s && s.kind !== 'reps' ? Math.max(0, s.seconds - this.stepElapsed) : 0
  }

  update(dt: number): PrepEvent[] {
    const events: PrepEvent[] = []
    if (this.done) return events
    if (!this.started) {
      this.started = true
      events.push({ kind: 'step', index: this.index, step: this.steps[this.index]! })
    }
    if (this.paused || !(dt > 0)) return events
    let left = dt
    // 한 번의 update가 단계 경계를 넘을 수 있다 (프레임이 밀렸을 때) — 남은 시간을 다음 단계로 넘긴다
    while (left > 1e-9 && !this.done) {
      const s = this.steps[this.index]!
      if (s.kind === 'reps') {
        const perSec = this.tempoOf(s) / 60
        const need = (s.reps - this.count - this.repAcc) / perSec
        const use = Math.min(left, Math.max(0, need))
        this.stepElapsed += use
        this.totalElapsed += use
        this.repAcc += use * perSec
        left -= use
        while (this.repAcc >= 1 - 1e-9 && this.count < s.reps) {
          this.repAcc -= 1
          this.count++
          events.push({ kind: 'rep', count: this.count, total: s.reps })
        }
        if (this.count >= s.reps) this.advance(events)
        else break
      } else {
        const need = s.seconds - this.stepElapsed
        const use = Math.min(left, Math.max(0, need))
        this.stepElapsed += use
        this.totalElapsed += use
        left -= use
        const remaining = s.seconds - this.stepElapsed
        const whole = Math.ceil(remaining - 1e-9)
        if (whole >= 1 && whole <= 3 && whole !== this.lastCountdown && s.seconds > 3) {
          this.lastCountdown = whole
          events.push({ kind: 'countdown', seconds: whole })
        }
        if (remaining <= 1e-9) this.advance(events)
        else break
      }
    }
    return events
  }

  /** 지금 단계를 기록에 넣고 다음으로 넘어간다 */
  private advance(events: PrepEvent[]) {
    const s = this.steps[this.index]!
    if (s.kind === 'reps') {
      if (s.id === 'squat') this.squats += this.count
      else if (s.extra) this.extraReps += this.count
      else this.coreReps += this.count
    } else if (s.kind === 'hold') {
      this.holdSeconds += Math.min(s.seconds, this.stepElapsed)
    }
    this.index++
    this.stepElapsed = 0
    this.count = 0
    this.repAcc = 0
    this.lastCountdown = 0
    if (this.index >= this.steps.length) {
      this.done = true
      events.push({ kind: 'done' })
    } else {
      events.push({ kind: 'step', index: this.index, step: this.steps[this.index]! })
    }
  }

  /** 지금 단계를 건너뛴다 — 한 만큼만 기록된다. 휴식을 건너뛰는 건 '건너뜀'으로 치지 않는다 */
  skip(): PrepEvent[] {
    const events: PrepEvent[] = []
    const s = this.step
    if (!s) return events
    if (s.kind !== 'rest') this.skipped = true
    this.advance(events)
    return events
  }

  /** 횟수를 고친다 (자동 카운트가 실제와 어긋났을 때). 다 채우면 다음 단계로 넘어간다 */
  adjust(delta: number): PrepEvent[] {
    const events: PrepEvent[] = []
    const s = this.step
    if (!s || s.kind !== 'reps') return events
    this.count = Math.max(0, Math.min(s.reps, this.count + Math.trunc(delta)))
    this.repAcc = 0
    if (this.count >= s.reps) this.advance(events)
    return events
  }

  /** 지금 단계의 박자를 바꾼다 (분당 횟수). 실제 적용된 값을 돌려준다 */
  setTempo(perMin: number): number {
    const s = this.step
    if (!s || s.kind !== 'reps') return 0
    const clamped = Math.max(TEMPO_MIN, Math.min(TEMPO_MAX, Math.round(perMin)))
    this.tempos[s.id] = clamped
    return clamped
  }

  pause() { this.paused = true }
  resume() { this.paused = false }

  /** 여기서 끝낸다 — 지금 단계에서 한 만큼까지 기록하고 종료한다 */
  finishNow(): PrepEvent[] {
    const events: PrepEvent[] = []
    if (this.done) return events
    const s = this.steps[this.index]!
    if (s.kind === 'reps') {
      if (s.id === 'squat') this.squats += this.count
      else if (s.extra) this.extraReps += this.count
      else this.coreReps += this.count
    } else if (s.kind === 'hold') {
      this.holdSeconds += Math.min(s.seconds, this.stepElapsed)
    }
    // 남은 단계 중 운동이 있으면 끝까지 한 게 아니다
    if (this.steps.slice(this.index).some(x => x.kind !== 'rest')) this.skipped = true
    this.done = true
    events.push({ kind: 'done' })
    return events
  }

  summary(): PrepSummary {
    return {
      squats: this.squats,
      coreReps: this.coreReps,
      holdSeconds: Math.round(this.holdSeconds),
      ...(this.extraReps > 0 ? { extraReps: this.extraReps } : {}),
      seconds: Math.round(this.totalElapsed),
      completed: this.done && !this.skipped,
      label: summaryLabel(this.squats, this.coreReps, this.holdSeconds, this.extraReps),
    }
  }
}

// ── 저장 (localStorage) ────────────────────────────────────

export function loadPrepPlan(): PrepPlan {
  try {
    const raw = localStorage.getItem(PREP_PLAN_KEY)
    if (!raw) return emptyPlan()
    const p = JSON.parse(raw) as Partial<PrepPlan>
    const squats = Number.isFinite(p.squats) ? Math.max(0, Math.min(1000, Math.floor(p.squats!))) : 0
    const core: CoreLevel = p.core === 'one' || p.core === 'two' ? p.core : 'none'
    const extras = Array.isArray(p.extras) ? EXTRA_BLOCKS.map(b => b.id).filter(id => (p.extras as unknown[]).includes(id)) : []
    return extras.length ? { squats, core, extras } : { squats, core }
  } catch { return emptyPlan() }
}

export function savePrepPlan(plan: PrepPlan) {
  try { localStorage.setItem(PREP_PLAN_KEY, JSON.stringify(plan)) } catch { /* 저장소 미지원 */ }
}

export function loadPrepTempos(): Record<string, number> {
  try {
    const parsed = JSON.parse(localStorage.getItem(PREP_TEMPO_KEY) ?? '{}') as Record<string, unknown>
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'number' && v >= TEMPO_MIN && v <= TEMPO_MAX) out[k] = Math.round(v)
    }
    return out
  } catch { return {} }
}

export function savePrepTempos(tempos: Readonly<Record<string, number>>) {
  try { localStorage.setItem(PREP_TEMPO_KEY, JSON.stringify(tempos)) } catch { /* 저장소 미지원 */ }
}

export interface PrepLogEntry extends PrepSummary {
  /** ISO 8601 */
  at: string
}

export function loadPrepLog(): PrepLogEntry[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(PREP_LOG_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is PrepLogEntry => !!x && typeof x === 'object' && typeof (x as PrepLogEntry).at === 'string')
  } catch { return [] }
}

export function savePrepEntry(summary: PrepSummary, at = new Date().toISOString()) {
  try {
    const all = [{ ...summary, at }, ...loadPrepLog()].slice(0, PREP_LOG_MAX)
    localStorage.setItem(PREP_LOG_KEY, JSON.stringify(all))
  } catch { /* 저장 실패가 운동을 막으면 안 된다 */ }
}

/** 지금까지의 합 — 기록 화면 */
export function prepTotals(log: readonly PrepLogEntry[] = loadPrepLog()) {
  return {
    sessions: log.length,
    squats: log.reduce((a, e) => a + (e.squats || 0), 0),
    coreReps: log.reduce((a, e) => a + (e.coreReps || 0), 0),
    extraReps: log.reduce((a, e) => a + (e.extraReps || 0), 0),
    holdSeconds: log.reduce((a, e) => a + (e.holdSeconds || 0), 0),
    seconds: log.reduce((a, e) => a + (e.seconds || 0), 0),
  }
}
