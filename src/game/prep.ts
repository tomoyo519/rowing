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

/** 추가 운동 묶음: 맨몸 하체·상체·전신 */
export type ExtraId = 'legs' | 'upper' | 'cardio'

export interface PrepPlan {
  /** 스쿼트 총 개수. 0이면 하지 않는다 */
  squats: number
  core: CoreLevel
  /** 추가 운동 묶음 — 고른 것을 정해진 순서(EXTRA_BLOCKS)로 한다. 없으면 생략 */
  extras?: ExtraId[]
  /** 스쿼트를 아령을 들고 한다 (스쿼트를 골랐을 때만 뜻이 있다). 무게는 정하지 않는다 */
  dumbbell?: true
}

export type PrepStep =
  /** 횟수 운동 — tempo(분당 횟수)에 맞춰 자동으로 센다 */
  | { kind: 'reps'; id: string; name: string; note: string; reps: number; tempo: number; extra?: true; tempoKey?: string }
  /** 버티기 — 초를 센다 */
  | { kind: 'hold'; id: string; name: string; note: string; seconds: number; extra?: true }
  | { kind: 'rest'; name: string; seconds: number }

/** 선택 화면의 스쿼트 개수 */
export const SQUAT_CHOICES: readonly number[] = [0, 50, 100, 200, 300]
/**
 * 스쿼트는 힙으뜸 '스쿼트 200개 챌린지 (2026 리뉴얼)' 영상(youtube xOEMoCdK6x8)의 짜임을 그대로 따른다 —
 * 20개씩 10세트, 세트 사이 20초 휴식, 6세트(101~120개)는 와이드 스쿼트.
 * 박자는 영상 화면의 휴식 타이머로 잰 세트 길이(초)에서 구했다: 49.0·51.2·54.8·59.8·46.4·54.8·49.4·49.4·44.0·43.8.
 */
export const SQUAT_SET_MAX = 20
/** 세트 사이 휴식 (초) */
export const SQUAT_REST_SEC = 20
export interface SquatSetStyle { tempo: number; note: string; wide?: true; /** 아령을 들었을 때의 안내 — 손 모양을 말하는 세트만 따로 둔다 */ dbNote?: string }
/** 영상의 세트별 박자(분당 횟수)와 안내. 200개를 넘으면 처음부터 다시 돈다 */
export const SQUAT_VIDEO_SETS: readonly SquatSetStyle[] = [
  { tempo: 24, note: '워밍업 — 하프 스쿼트로 가볍게' },
  { tempo: 23, note: '조금 더 깊게, 일어나서는 골반까지 완전히 폅니다' },
  { tempo: 22, note: '마시며 앉고 내쉬며 일어납니다' },
  { tempo: 20, note: '내려가서 1초, 일어나서 1초 멈춥니다' },
  { tempo: 26, note: '손을 가슴 앞에 모으고 조금 빠르게', dbNote: '조금 빠르게' },
  { tempo: 22, note: '다리를 넓게, 무릎은 발끝 방향 · 팔은 앞으로 뻗습니다', wide: true, dbNote: '다리를 넓게, 무릎은 발끝 방향' },
  { tempo: 24, note: '리듬 그대로, 멈추지 말고' },
  { tempo: 24, note: '자세를 더 바르게 — 아래에서 잠깐 멈춥니다' },
  { tempo: 27, note: '조금 더 빠르게, 속으로 개수를 셉니다' },
  { tempo: 27, note: '마지막 — 일어날 때 폭발적으로' },
]
/** 스쿼트 기본 박자 (분당 횟수) — 영상 1세트 */
export const SQUAT_TEMPO = SQUAT_VIDEO_SETS[0]!.tempo
/** 스쿼트 세트인지 (와이드 포함) — 개수는 스쿼트로 센다 */
export const isSquatId = (id: string): boolean => id === 'squat' || id === 'wide-squat' || isDumbbellSquatId(id)
/** 아령을 들고 하는 스쿼트 세트인지 */
export const isDumbbellSquatId = (id: string): boolean => id === 'db-squat' || id === 'db-wide-squat'
/** 시작 전 준비 시간 (초) — 시작을 누르고 자리에 설 틈 */
export const PREP_LEAD_SEC = 5
/** 추가 운동의 동작 사이 휴식 (초) */
export const CORE_REST_SEC = 15
/** 코어 한 동작의 길이 (초) — 영상은 모든 동작을 30초씩 한다 */
export const CORE_MOVE_SEC = 30
/** 코어 두 동작마다 휴식 (초) */
export const CORE_PAIR_REST_SEC = 10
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

/** 총 개수를 세트로 나눈다 — 영상처럼 20개씩, 남는 개수는 마지막 세트 (50 → 20·20·10) */
export function squatSets(total: number): number[] {
  const n = Math.max(0, Math.floor(total))
  const sets: number[] = []
  for (let left = n; left > 0; left -= SQUAT_SET_MAX) sets.push(Math.min(SQUAT_SET_MAX, left))
  return sets
}

/**
 * 코어는 힙으뜸 '짧고 굵게 복근만들기 2주 챌린지' 영상(youtube QSZ0mUGO_CA)의 짜임을 그대로 따른다 —
 * 15가지 동작을 30초씩, 두 동작을 하고 10초 휴식. 한 라운드 8분 40초.
 * 전부 시간으로 하는 동작이라 횟수는 세지 않는다. 이름·순서는 영상 화면의 목록, 안내는 영상 자막에서 옮겼다.
 */
export const CORE_VIDEO_MOVES: readonly { id: string; name: string; note: string }[] = [
  { id: 'single-leg-raise', name: '싱글 레그 레이즈', note: '상체를 들고 한 다리씩 내렸다 올립니다 · 목이 힘들면 머리를 내려놓고' },
  { id: 'reverse-crunch', name: '리버스 크런치', note: '아랫배 힘으로 엉덩이를 살짝 들었다 천천히 내립니다' },
  { id: 'plank-toe-tap', name: '플랭크 토 탭', note: '한 발씩 골반 아래를 찍고 뒤로 · 엉덩이와 몸통은 그대로' },
  { id: 'cross-climber', name: '크로스 바디 마운틴 클라이머', note: '무릎을 반대쪽 팔꿈치로 · 엉덩이는 틀지 않습니다' },
  { id: 'twist', name: '러시안 트위스트', note: '꼬리뼈를 살짝 말고 천천히 좌우로 · 돌릴 때마다 내쉽니다' },
  { id: 'in-out', name: '인 앤 아웃', note: '손은 엉덩이 뒤 · 다리를 멀리 보냈다 당기며 내쉽니다' },
  { id: 'hundred', name: '헌드레드', note: '다섯 번 마시고 다섯 번 내쉽니다 · 처음이면 다리는 90도' },
  { id: 'crunch', name: '크런치', note: '턱을 당기고 가슴을 접어 올립니다 · 엉덩이는 바닥에' },
  { id: 'core-climber', name: '마운틴 클라이머', note: '무릎을 같은 쪽 팔꿈치로 · 엉덩이 높이를 지킵니다' },
  { id: 'plank', name: '플랭크', note: '팔꿈치를 대고 뒤꿈치부터 정수리까지 일직선' },
  { id: 'scissor', name: '시저', note: '상체를 든 채 한 다리씩 가볍게 당깁니다 · 상체는 그대로' },
  { id: 'bicycle-crunch', name: '바이시클 크런치', note: '팔꿈치와 반대쪽 무릎을 교차 · 허리는 뜨지 않게' },
  { id: 'double-leg-stretch', name: '더블 레그 스트레치', note: '마시며 팔다리를 멀리, 내쉬며 팔로 원을 그려 다리를 안습니다' },
  { id: 'straight-leg-pulse', name: '스트레이트 레그 펄스', note: '상체를 든 채 짧게 열 번, 잠시 누웠다 다시' },
  { id: 'up-down-plank', name: '업 앤 다운 플랭크', note: '팔꿈치와 손을 번갈아 짚습니다 · 버거우면 플랭크로' },
]

/** 코어 한 라운드 — 영상의 15동작을 30초씩, 두 동작마다 10초 휴식 */
export function coreRound(round: number, rounds: number): PrepStep[] {
  const tag = rounds > 1 ? ` · ${round}/${rounds}라운드` : ''
  return CORE_VIDEO_MOVES.flatMap((m, i): PrepStep[] => {
    const step: PrepStep = { kind: 'hold', id: m.id, name: m.name, note: `${m.note}${tag}`, seconds: CORE_MOVE_SEC }
    return i > 0 && i % 2 === 0 ? [{ kind: 'rest', name: '휴식', seconds: CORE_PAIR_REST_SEC }, step] : [step]
  })
}

/**
 * 추가 운동 묶음 — 스쿼트·코어만으로는 단조롭다. 맨몸 세 가지(하체·상체·전신).
 * 여러 개를 골라도 되고, 이 순서대로 한다. (아령은 묶음이 아니라 스쿼트를 들고 하는 선택이다 — PrepPlan.dumbbell)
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
    const slot = i % SQUAT_VIDEO_SETS.length
    const style = SQUAT_VIDEO_SETS[slot]!
    // 아령을 들면 가슴 앞에 든 채로 같은 세트를 한다 — 박자·세트 짜임은 그대로
    const db = plan.dumbbell === true
    const note = db ? `아령을 가슴 앞에 들고 · ${style.dbNote ?? style.note}` : style.note
    steps.push({
      kind: 'reps', id: `${db ? 'db-' : ''}${style.wide ? 'wide-squat' : 'squat'}`, name: `${db ? '아령 ' : ''}${style.wide ? '와이드 스쿼트' : '스쿼트'}`,
      note: sets.length > 1 ? `${i + 1}세트 / ${sets.length}세트 · ${note}` : note,
      // 박자를 바꾸면 그 세트에만 남는다 — 세트마다 빠르기가 다르다
      reps, tempo: style.tempo, tempoKey: `squat-set-${slot + 1}`,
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
  if (plan.squats > 0) parts.push(`${plan.dumbbell ? '아령 ' : ''}스쿼트 ${plan.squats}개`)
  if (plan.core === 'one') parts.push('코어 1라운드')
  if (plan.core === 'two') parts.push('코어 2라운드')
  for (const block of extrasOf(plan)) parts.push(block.label)
  return parts.join(' · ')
}

/** 저장한 박자를 찾는 열쇠 — 보통은 동작 id, 스쿼트는 세트마다 따로 */
export const tempoKeyOf = (step: PrepStep & { kind: 'reps' }): string => step.tempoKey ?? step.id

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
  /** 추가 운동(하체·상체·전신) 횟수의 합. 하지 않았으면 없다 */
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

function summaryLabel(squats: number, coreReps: number, holdSeconds: number, extraReps = 0, dumbbell = false): string {
  const parts: string[] = []
  if (squats > 0) parts.push(`${dumbbell ? '아령 ' : ''}스쿼트 ${squats}개`)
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
    return this.tempos[tempoKeyOf(step)] ?? step.tempo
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
      if (isSquatId(s.id)) this.squats += this.count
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
    this.tempos[tempoKeyOf(s)] = clamped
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
      if (isSquatId(s.id)) this.squats += this.count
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
      label: summaryLabel(this.squats, this.coreReps, this.holdSeconds, this.extraReps, this.steps.some(s => s.kind === 'reps' && isDumbbellSquatId(s.id))),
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
    // 예전에는 아령이 추가 운동 묶음이었다 — 그렇게 저장된 값은 '아령 들고 스쿼트'로 읽는다
    const dumbbell = p.dumbbell === true || (Array.isArray(p.extras) && (p.extras as unknown[]).includes('dumbbell'))
    return { squats, core, ...(extras.length ? { extras } : {}), ...(dumbbell ? { dumbbell: true as const } : {}) }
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
