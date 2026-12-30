/**
 * 플레이 모드 — 코스를 "타는" 것 위에 얹는 게임 요소.
 *
 * - 클래식: 페이스 보트를 옆에 두고 코스를 완주한다 (기존 동작).
 * - 상어 추격: 뒤에서 상어가 목표 페이스로 쫓아온다. 가끔 속도를 올려 덮치고, 잡히면 잠깐 물러났다 다시 온다.
 * - 추월 레이스: 앞서가는 라이벌을 따라잡아 추월한다. 추월할 때마다 더 빠른 라이벌이 더 멀리서 나타난다.
 * - 레가타: 세 척과 같은 출발선에서 순위를 겨룬다. 배마다 레이스 운영(초반 돌격·꾸준함·막판 스퍼트)이 다르다.
 * - 스프린트 결투: 도전자가 옆 레인에 나타나 40초 스프린트를 건다. 끝났을 때 앞선 쪽이 이긴다.
 *
 * 모두 **목표 페이스(페이스 보트 속도)를 기준**으로 움직여서, 코스의 구간 강도가 그대로 적용된다 —
 * 회복 구간에선 상어도 느려지고, 라이벌도 함께 쉰다. 상대보다 빠른지 느린지는 결국 목표 대비 내 페이스다.
 * 그래서 세션이 레이스 중에 목표를 내 페이스로 새로 잡으면(맞춤 티어의 자동 맞춤·따라오기, 눈금 지킴) 그때까지 벌어진 거리는
 * 실력 차가 아니다 — 모드마다 regroup()이 상대를 제자리에 다시 세운다 (클래식에서 페이스 보트를 옆으로 데려오는 것과 같다).
 *
 * 순수 로직이라 three·DOM 없이 테스트한다. 3D 배치는 view.ts, 숫자·알림은 raceHud.ts·main.ts가 맡는다.
 */

export type GameModeId = 'classic' | 'shark' | 'chase' | 'regatta' | 'duel'

export interface GameMode {
  id: GameModeId
  label: string
  /** 선택 화면 카드의 한 줄 */
  hint: string
  /** 선택했을 때 아래에 풀어 쓰는 설명 */
  description: string
  /** 카운트다운 뒤 첫 스트로크를 기다리는 동안 */
  waitHint: string
  /** 추적 상대를 부르는 이름 — 차이 칩·피드백 카드의 라벨 */
  actor: string
}

export const GAME_MODES: GameMode[] = [
  {
    id: 'classic', label: '클래식', hint: '페이스 보트와 함께',
    description: '회색 페이스 보트가 옆 레인에서 목표 페이스로 달립니다. 뒤처지지 않게 따라가세요.',
    waitHint: '페이스 보트가 옆에서 기다리는 중', actor: '페이스 보트',
  },
  {
    id: 'shark', label: '상어 추격', hint: '잡히지 마세요',
    description: '뒤에서 상어가 목표 페이스로 쫓아옵니다. 가끔 속도를 올려 덮치니, 경고가 뜨면 몇 스트로크 세게 당기세요. 잡히면 잠깐 물러났다 다시 옵니다.',
    waitHint: '상어가 뒤에서 기다리는 중', actor: '상어',
  },
  {
    id: 'chase', label: '추월 레이스', hint: '라이벌을 따라잡기',
    description: '앞서가는 라이벌을 따라잡아 추월하세요. 목표 페이스보다 빠르게 저어야 거리가 줄고, 추월할 때마다 더 빠른 라이벌이 더 멀리서 나타납니다.',
    waitHint: '라이벌이 앞에서 기다리는 중', actor: '라이벌',
  },
  {
    id: 'regatta', label: '레가타', hint: '네 척의 순위 싸움',
    description: '세 척과 같은 출발선에서 순위를 겨룹니다. 초반에 치고 나가는 배, 꾸준한 배, 막판에 몰아치는 배가 있어요. 목표 페이스를 지키면 중위권, 조금만 더 빠르면 1위로 들어옵니다.',
    waitHint: '세 척이 출발선에서 기다리는 중', actor: '앞 보트',
  },
  {
    id: 'duel', label: '스프린트 결투', hint: '40초 맞대결',
    description: '도전자가 옆 레인에 나타나 40초 스프린트를 겁니다. 끝났을 때 앞서 있으면 승리예요. 결투 사이에는 목표 페이스로 숨을 고르세요. 이기면 다음 도전자는 더 빠르고, 지면 조금 느려집니다.',
    waitHint: '첫 도전자가 몸을 푸는 중', actor: '도전자',
  },
]

export function gameModeById(id: string | null | undefined): GameMode {
  return GAME_MODES.find(m => m.id === id) ?? GAME_MODES[0]!
}

/**
 * 이름 뒤에 붙는 조사만 받침에 맞게 고른다 — '노장' → '이', '번개' → '가'.
 * 이름을 따옴표로 감쌀 때처럼 이름과 조사 사이에 다른 글자가 올 때 쓴다. 한글이 아니면(영문·숫자) 받침 있는 쪽을 쓴다.
 */
export function particle(word: string, withBatchim: string, without: string): string {
  const last = word.charCodeAt(word.length - 1)
  const hangul = last >= 0xac00 && last <= 0xd7a3
  const batchim = !hangul || (last - 0xac00) % 28 !== 0
  return batchim ? withBatchim : without
}

/** 이름 뒤에 조사를 붙인다 — '노장이' / '번개가'. */
export function josa(word: string, withBatchim: string, without: string): string {
  return `${word}${particle(word, withBatchim, without)}`
}

/** 모드가 레이스 중 내보내는 사건. main.ts가 소리·알림으로 바꾼다. */
export type ModeEvent =
  /** 상어가 몇 초 뒤 속도를 올린다 */
  | { kind: 'shark-warn' }
  /** 상어가 지금 속도를 올렸다 */
  | { kind: 'shark-surge' }
  /** 상어에게 잡혔다 (n번째) */
  | { kind: 'shark-bite'; caught: number }
  /** 라이벌이 추월당하지 않으려고 버틴다 */
  | { kind: 'rival-contest'; name: string }
  /** 라이벌을 추월했다. next는 새로 나타난 라이벌 */
  | { kind: 'rival-overtake'; name: string; passed: number; next: string }
  /** 레가타 순위가 바뀌었다. name은 내가 제친 배(순위가 올랐을 때) 또는 나를 앞지른 배 */
  | { kind: 'regatta-rank'; rank: number; previous: number; name: string }
  /** 레가타의 막판 스퍼트형 배가 속도를 올리기 시작했다 */
  | { kind: 'regatta-surge'; name: string }
  /** 도전자가 뒤에서 올라와 옆에 선다 — 몇 초 뒤 결투가 시작된다 */
  | { kind: 'duel-ready'; name: string; round: number }
  /** 결투 시작 */
  | { kind: 'duel-go'; name: string; round: number }
  /** 결투가 끝났다. margin은 내가 앞선 거리 (m, 졌으면 음수). next는 다음 도전자가 이번보다 빠른지 — 배율이 상한·하한에 닿아 있으면 same */
  | { kind: 'duel-result'; name: string; won: boolean; margin: number; wins: number; losses: number; next: 'faster' | 'slower' | 'same' }

// ── 공용 ────────────────────────────────────────────────────

function hashString(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

/** 같은 seed면 같은 순서 — 테스트와 재현을 위해. */
function seededRandom(seed: string) {
  let state = hashString(seed) || 1
  return () => {
    state += 0x6d2b79f5
    let n = state
    n = Math.imul(n ^ (n >>> 15), n | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// ── 상어 ────────────────────────────────────────────────────

/** 출발할 때 상어 코끝이 내 선미에서 떨어져 있는 거리 (m) */
export const SHARK_HEAD_START = 30
/** 상어 코끝이 보트 중심에서 이만큼(m) 뒤에 오면 선미를 문 것이다 — 싱글스컬 반 길이 + 여유 */
export const SHARK_BITE_REACH = 4.5
/** 평소 상어 속도 = 목표 속도 × 1.0. 목표 페이스를 지키면 거리가 유지된다. */
export const SHARK_CRUISE_FACTOR = 1.0
/** 덮칠 때 속도 배율과 길이 (초) */
export const SHARK_SURGE_FACTOR = 1.12
export const SHARK_SURGE_SEC = 8
/** 덮치기 몇 초 전에 경고하는지 */
export const SHARK_WARN_SEC = 3
/** 덮치기 사이 간격 (초, seed로 이 범위에서 고른다). 첫 덮치기는 출발 뒤 최소 이만큼 뒤 */
export const SHARK_SURGE_GAP_MIN = 60
export const SHARK_SURGE_GAP_MAX = 110
export const SHARK_FIRST_SURGE_MIN = 45
/** 물고 나면 이만큼(초) 동안 이 배율로 느려져 뒤로 처진다 */
export const SHARK_RETREAT_SEC = 7
export const SHARK_RETREAT_FACTOR = 0.35
/** 속도가 목표에 붙는 관성 (초) */
export const SHARK_INERTIA_SEC = 1.2
/** 이 거리(m) 안으로 들어오면 위험도가 0에서 1로 오른다 — 출발 거리와 같아서 출발선에선 0이다 */
export const SHARK_DANGER_RANGE = SHARK_HEAD_START
/** 상어를 다시 세운 뒤(regroup) 이만큼(초) 동안은 덮치기를 예고하지 않는다 — 목표를 맞췄다는 알림과 겹치지 않게 */
export const SHARK_REGROUP_QUIET_SEC = 10

export type SharkState = 'cruise' | 'warn' | 'surge' | 'retreat'

export interface SharkView {
  /** 내 선미에서 상어 코끝까지 (m). 0이면 물렸다 */
  gap: number
  /** 0(멀다) ~ 1(코앞) */
  danger: number
  state: SharkState
  /** 지금까지 물린 횟수 */
  caught: number
  /** 이번 세션에서 가장 멀리 떨어뜨린 거리 (m) */
  maxLead: number
  /** 상어의 현재 속도 (m/s) — 3D 꼬리질·항적용 */
  speed: number
}

export class SharkChase {
  /** 코끝의 코스 거리 (m) */
  distance = 0
  speed = 0
  state: SharkState = 'cruise'
  caught = 0
  maxLead = 0
  private nextSurgeAt = Infinity
  private surgeEndsAt = 0
  private retreatEndsAt = 0
  private readonly random: () => number

  constructor(seed = 'shark') {
    this.random = seededRandom(`${seed}:shark`)
  }

  /** 출발선. 상어는 내 뒤 SHARK_HEAD_START에서 함께 기다린다. */
  start(playerDistance = 0) {
    this.distance = playerDistance - SHARK_BITE_REACH - SHARK_HEAD_START
    this.speed = 0
    this.state = 'cruise'
    this.caught = 0
    this.maxLead = 0
    this.nextSurgeAt = SHARK_FIRST_SURGE_MIN + this.random() * (SHARK_SURGE_GAP_MAX - SHARK_FIRST_SURGE_MIN)
  }

  private scheduleNext(elapsed: number) {
    this.nextSurgeAt = elapsed + SHARK_SURGE_GAP_MIN + this.random() * (SHARK_SURGE_GAP_MAX - SHARK_SURGE_GAP_MIN)
  }

  /**
   * 상어를 출발 때의 자리(내 선미 뒤 SHARK_HEAD_START)에 다시 둔다.
   *
   * 레이스 중에 목표 페이스를 내 페이스로 새로 잡았을 때 쓴다 (맞춤 티어의 자동 맞춤·따라오기, 페이스 눈금이 다른 기기의 눈금 지킴).
   * 그때까지 상어는 맞지 않는 목표로 헤엄쳤다 — 목표가 느렸으면 한참 뒤처져 더는 위협이 아니고, 빨랐으면 선미에 붙어 떨어지지 않는다.
   * 어느 쪽이든 새 목표에서는 그 거리가 그대로 굳는다 (상어는 목표 속도로 오니까). 클래식에서 페이스 보트를 옆으로 데려오는 것과 같다.
   * 덮치던 중이면 그만두고 다음 덮치기를 새로 잡는다. 잡힌 횟수와 가장 멀리 떨어뜨린 거리는 그대로 둔다.
   * @param elapsed     세션 시계 (초)
   * @param targetSpeed 새 목표 속도 (m/s). 주면 곧장 그 속도로 헤엄친다 — 관성으로 붙기를 기다리면 그동안 옛 속도만큼 다가오거나 처진다
   */
  regroup(playerDistance: number, elapsed: number, targetSpeed?: number) {
    this.distance = playerDistance - SHARK_BITE_REACH - SHARK_HEAD_START
    if (targetSpeed !== undefined) this.speed = Math.max(0, targetSpeed) * SHARK_CRUISE_FACTOR
    if (this.state !== 'cruise') {
      this.state = 'cruise'
      this.scheduleNext(elapsed)
    } else {
      this.nextSurgeAt = Math.max(this.nextSurgeAt, elapsed + SHARK_REGROUP_QUIET_SEC + SHARK_WARN_SEC)
    }
  }

  /**
   * @param dt           흐른 시간 (초)
   * @param elapsed      세션 시계 (초)
   * @param targetSpeed  지금 코스가 요구하는 속도 (m/s) — 페이스 보트의 목표 속도
   * @param playerDistance 내 보트 중심의 코스 거리 (m)
   */
  update(dt: number, elapsed: number, targetSpeed: number, playerDistance: number): ModeEvent[] {
    const events: ModeEvent[] = []

    // 상태 전이
    if (this.state === 'cruise' && elapsed >= this.nextSurgeAt - SHARK_WARN_SEC) {
      this.state = 'warn'
      events.push({ kind: 'shark-warn' })
    }
    if (this.state === 'warn' && elapsed >= this.nextSurgeAt) {
      this.state = 'surge'
      this.surgeEndsAt = elapsed + SHARK_SURGE_SEC
      events.push({ kind: 'shark-surge' })
    }
    if (this.state === 'surge' && elapsed >= this.surgeEndsAt) {
      this.state = 'cruise'
      this.scheduleNext(elapsed)
    }
    if (this.state === 'retreat' && elapsed >= this.retreatEndsAt) {
      this.state = 'cruise'
      this.scheduleNext(elapsed)
    }

    const factor = this.state === 'surge' ? SHARK_SURGE_FACTOR
      : this.state === 'retreat' ? SHARK_RETREAT_FACTOR
        : SHARK_CRUISE_FACTOR
    const want = Math.max(0, targetSpeed) * factor
    this.speed += (want - this.speed) * (1 - Math.exp(-dt / SHARK_INERTIA_SEC))
    this.distance += this.speed * dt

    const bite = playerDistance - SHARK_BITE_REACH
    if (this.distance >= bite) {
      // 상어는 추격자다 — 보트를 앞지르지 않는다. 물러나는 중엔 선미에 매달려 있을 뿐이다.
      this.distance = bite
      if (this.state !== 'retreat') {
        this.caught++
        this.state = 'retreat'
        this.retreatEndsAt = elapsed + SHARK_RETREAT_SEC
        this.speed = 0
        events.push({ kind: 'shark-bite', caught: this.caught })
      }
    }
    this.maxLead = Math.max(this.maxLead, this.gapTo(playerDistance))
    return events
  }

  /** 내 선미에서 상어 코끝까지 (m) */
  gapTo(playerDistance: number) {
    return Math.max(0, playerDistance - SHARK_BITE_REACH - this.distance)
  }

  view(playerDistance: number): SharkView {
    const gap = this.gapTo(playerDistance)
    return {
      gap,
      danger: clamp(1 - gap / SHARK_DANGER_RANGE, 0, 1),
      state: this.state,
      caught: this.caught,
      maxLead: this.maxLead,
      speed: this.speed,
    }
  }
}

// ── 라이벌 ──────────────────────────────────────────────────

export const RIVAL_NAMES = [
  '강변의 노장', '템스의 번개', '보스반 유령', '새벽 스컬러', '헨리 챔피언',
  '운하의 질주자', '바람의 블레이드', '마지막 라이벌',
]
/** 첫 라이벌이 앞서 있는 거리 (m). 다음 라이벌마다 RIVAL_LEAD_STEP씩 멀어지고 RIVAL_LEAD_MAX에서 멈춘다 */
export const RIVAL_FIRST_LEAD = 50
export const RIVAL_LEAD_STEP = 12
export const RIVAL_LEAD_MAX = 100
/** 라이벌 속도 = 목표 속도 × 배율. 첫 라이벌은 목표보다 6% 느리고, 다음마다 1.5%씩 빨라져 1.04에서 멈춘다 */
export const RIVAL_FIRST_FACTOR = 0.94
export const RIVAL_FACTOR_STEP = 0.015
export const RIVAL_FACTOR_MAX = 1.04
/** 라이벌 속도의 느린 흔들림 — 사람처럼 조금 빨라졌다 느려진다 */
export const RIVAL_WOBBLE = 0.025
/** 이 거리(m) 안으로 따라붙으면 라이벌이 한 번 버틴다 */
export const RIVAL_CONTEST_WITHIN = 15
export const RIVAL_CONTEST_SEC = 10
export const RIVAL_CONTEST_BOOST = 0.05
/** 내 보트 중심이 라이벌 중심을 이만큼(m) 지나야 추월이다 — 뱃머리가 선미를 완전히 빠져나간 뒤 */
export const RIVAL_PASS_MARGIN = 8
/** 추월당한 라이벌은 이 거리(m) 뒤로 멀어지면 더 그리지 않는다 */
export const RIVAL_FADE_BEHIND = 120
export const RIVAL_INERTIA_SEC = 1.0

export interface RivalSpec {
  index: number
  name: string
  lead: number
  factor: number
  wobblePeriod: number
  wobblePhase: number
}

export interface RivalView {
  index: number
  name: string
  /** 내 중심 − 라이벌 중심 (m). 음수면 라이벌이 앞 */
  gap: number
  passed: number
  contesting: boolean
  /** 라이벌 속도 (m/s) */
  speed: number
  /** 방금 추월당해 뒤로 멀어지는 직전 라이벌. 없으면 null */
  previous: { gap: number; speed: number } | null
}

export function rivalSpec(index: number, random: () => number): RivalSpec {
  return {
    index,
    name: RIVAL_NAMES[Math.min(index, RIVAL_NAMES.length - 1)]!,
    lead: Math.min(RIVAL_LEAD_MAX, RIVAL_FIRST_LEAD + index * RIVAL_LEAD_STEP),
    factor: Math.min(RIVAL_FACTOR_MAX, RIVAL_FIRST_FACTOR + index * RIVAL_FACTOR_STEP),
    wobblePeriod: 50 + random() * 40,
    wobblePhase: random() * Math.PI * 2,
  }
}

export class RivalChase {
  spec: RivalSpec
  /** 라이벌 보트 중심의 코스 거리 (m) */
  distance = 0
  speed = 0
  passed = 0
  private contestEndsAt = -1
  private contested = false
  private previous: { distance: number; speed: number } | null = null
  private readonly random: () => number

  constructor(seed = 'rival') {
    this.random = seededRandom(`${seed}:rival`)
    this.spec = rivalSpec(0, this.random)
  }

  start(playerDistance = 0) {
    this.passed = 0
    this.previous = null
    this.spawn(0, playerDistance)
  }

  private spawn(index: number, playerDistance: number) {
    this.spec = rivalSpec(index, this.random)
    this.distance = playerDistance + this.spec.lead
    this.speed = 0
    this.contested = false
    this.contestEndsAt = -1
  }

  get contesting() { return this.contestEndsAt >= 0 }

  /**
   * 라이벌이 제 출발 거리(spec.lead)보다 멀리 달아나 있으면 그 거리 앞에 다시 세운다. 그보다 가까우면 그대로 둔다 — 내가 좁힌 거리다.
   *
   * 레이스 중에 목표 페이스를 내 페이스로 새로 잡았을 때(맞춤 티어의 자동 맞춤·따라오기, 눈금 지킴), 그리고 쉬다 돌아왔을 때(따라오기) 쓴다.
   * 맞지 않는 목표로, 또는 내가 쉬는 동안 벌어진 거리는 같은 페이스로는 끝까지 못 좁힌다 — 남은 레이스가 추월 레이스가 아니게 된다.
   * 추월한 수와 라이벌의 차례(속도 배율), 한 번뿐인 버티기는 그대로다.
   * @param targetSpeed 새 목표 속도 (m/s). 주면 곧장 그 속도(× 제 배율)로 젓는다 — 관성으로 붙기를 기다리면 그동안 옛 속도만큼 달아난다
   * @returns 라이벌을 옮겼는지 (화면에 보이는 m 단위로 달라지지 않으면 옮기지 않는다)
   */
  regroup(playerDistance: number, targetSpeed?: number): boolean {
    if (targetSpeed !== undefined) this.speed = Math.max(0, targetSpeed) * this.spec.factor
    if (this.distance - playerDistance < this.spec.lead + 0.5) return false
    this.distance = playerDistance + this.spec.lead
    return true
  }

  update(dt: number, elapsed: number, targetSpeed: number, playerDistance: number): ModeEvent[] {
    const events: ModeEvent[] = []
    const base = Math.max(0, targetSpeed)
    const gap = playerDistance - this.distance

    if (!this.contested && gap >= -RIVAL_CONTEST_WITHIN) {
      this.contested = true
      this.contestEndsAt = elapsed + RIVAL_CONTEST_SEC
      events.push({ kind: 'rival-contest', name: this.spec.name })
    }
    if (this.contestEndsAt >= 0 && elapsed >= this.contestEndsAt) this.contestEndsAt = -1

    const wobble = 1 + RIVAL_WOBBLE * Math.sin((elapsed / this.spec.wobblePeriod) * Math.PI * 2 + this.spec.wobblePhase)
    const factor = this.spec.factor * wobble + (this.contesting ? RIVAL_CONTEST_BOOST : 0)
    this.speed += (base * factor - this.speed) * (1 - Math.exp(-dt / RIVAL_INERTIA_SEC))
    this.distance += this.speed * dt

    if (this.previous) {
      this.previous.distance += this.previous.speed * dt
      if (playerDistance - this.previous.distance > RIVAL_FADE_BEHIND) this.previous = null
    }

    if (playerDistance - this.distance >= RIVAL_PASS_MARGIN) {
      this.passed++
      const name = this.spec.name
      // 추월당한 라이벌은 제 속도로 계속 저으며 뒤로 멀어진다 — 순간이동하면 눈에 띈다
      this.previous = { distance: this.distance, speed: this.speed }
      this.spawn(this.spec.index + 1, playerDistance)
      events.push({ kind: 'rival-overtake', name, passed: this.passed, next: this.spec.name })
    }
    return events
  }

  view(playerDistance: number): RivalView {
    return {
      index: this.spec.index,
      name: this.spec.name,
      gap: playerDistance - this.distance,
      passed: this.passed,
      contesting: this.contesting,
      speed: this.speed,
      previous: this.previous
        ? { gap: playerDistance - this.previous.distance, speed: this.previous.speed }
        : null,
    }
  }
}

// ── 레가타 ──────────────────────────────────────────────────

export type RegattaStyle = 'steady' | 'starter' | 'closer'

/**
 * 상대 세 척. 순서가 곧 레인이다 — coursePath.ts의 FLEET_LANE_OFFSETS와 같은 차례라
 * 꾸준한 '메트로놈'이 (클래식의 페이스 보트처럼) 바로 옆 레인을 맡는다.
 */
export const REGATTA_BOATS: readonly { name: string; style: RegattaStyle }[] = [
  { name: '메트로놈', style: 'steady' },
  { name: '돌풍', style: 'starter' },
  { name: '추격자', style: 'closer' },
]
/** 나까지 합친 배 수 */
export const REGATTA_SIZE = REGATTA_BOATS.length + 1
/**
 * 기준선(목표 페이스로 간 거리)이 출발해 목표 속도에 붙는 관성 (초) — 배들도 사람처럼 몇 스트로크에 걸쳐 속도를 올린다.
 * 그만큼(목표 속도 × 이 시간, 2:15면 5.5m쯤) 기준선이 출발에서 잃는다. 길게 잡으면 첫 스트로크부터 목표 페이스가 나오는 기기에서
 * 내가 세 척을 모두 앞선 채로 시작해, 레이스가 '앞서다가 따라잡히는' 이야기가 된다 (실기기 흉내로 본 값 — 실기기에서는 재지 못했다).
 */
export const REGATTA_START_INERTIA_SEC = 1.5
/** 초반 돌격형: 코스의 22% 지점에서 기준선보다 이만큼(m) 앞섰다가 끝에는 REGATTA_STARTER_FADE만큼 뒤로 처진다 */
export const REGATTA_STARTER_LEAD = 28
export const REGATTA_STARTER_FADE = 12
export const REGATTA_STARTER_PEAK_AT = 0.22
/** 막판 스퍼트형: 30% 지점까지 이만큼(m) 처져 있다가 70%부터 올려 끝에는 REGATTA_CLOSER_FINISH만큼 앞선다 */
export const REGATTA_CLOSER_DROP = 26
export const REGATTA_CLOSER_FINISH = 16
export const REGATTA_CLOSER_SETTLE_AT = 0.3
export const REGATTA_CLOSER_SURGE_AT = 0.7
/** 꾸준형: 기준선 앞뒤로 이만큼(m) 느리게 오가고(코스 동안 2.5번) 끝에는 평균 REGATTA_STEADY_FINISH만큼 앞선다 */
export const REGATTA_STEADY_WOBBLE = 6
export const REGATTA_STEADY_FINISH = 4
export const REGATTA_STEADY_WAVES = 2.5
/** 배마다 위 거리들에 곱하는 배율의 범위 — seed로 고른다 */
export const REGATTA_SCALE_MIN = 0.85
export const REGATTA_SCALE_MAX = 1.15
/** 순위가 바뀌려면 중심이 이만큼(m) 지나쳐야 한다 — 나란히 갈 때 순위가 떨리지 않게 */
export const REGATTA_RANK_MARGIN = 2
/**
 * 고무줄 (m). 맨 뒤 배는 나보다 이만큼 넘게 앞서지 않고(기다려 준다), 맨 앞 배는 나보다 이만큼 넘게 처지지 않는다(따라붙는다).
 *
 * 배들은 목표 속도로 가므로 물 마시느라 20초 쉬면 70m쯤 멀어지고, 같은 페이스로는 끝까지 못 따라잡는다 — 남은 레이스가 승부가 아니게 된다.
 * 반대로 멀리 달아나 버리면 긴장이 사라진다. 무리 안에서 겨루는 동안(자리 곡선의 맨 앞과 맨 뒤 사이, 그 밖으로 이 거리까지)에는 걸리지 않는다.
 */
export const REGATTA_LEASH_M = 20
/** 출발 뒤 이 시간(초) 동안은 순위 변화를 알리지 않는다 — 출발선에서는 모두가 한 줄이다 */
export const REGATTA_SETTLE_SEC = 20
/**
 * 이 시각(초)부터의 순위만 '가장 높았던 순위'로 친다 — 출발 직후에 잠깐 앞선 것은 빼고.
 * 그 순위는 확실히(REGATTA_RANK_MARGIN 넘게) 제친 배만 뒤로 센다: 출발선에서는 어느 배도 아직 '앞'으로 판정되지 않아
 * 순위가 1위로 시작하므로, 판정된 순위를 그대로 기억하면 한 번도 앞선 적 없는 사람에게 '한때 1위'라고 하게 된다.
 */
export const REGATTA_BEST_FROM_SEC = 60

const smoothstep = (t: number) => {
  const x = clamp(t, 0, 1)
  return x * x * (3 - 2 * x)
}

/**
 * 배가 기준선(목표 페이스로 간 거리)보다 앞(+)·뒤(−)에 있는 거리 (m).
 *
 * 속도 배율이 아니라 **자리**로 레이스 운영을 정한다 — 코스가 20분이든 40분이든 배들의 자리는 기준선 앞 32m·뒤 30m 안이고
 * (배율이 가장 큰 1.15일 때), 목표 페이스를 지키는 사람 가까이에 늘 누군가 있다. 속도는 이 곡선의 기울기만큼만 목표에서 벗어난다
 * (가장 짧은 20분 코스·2:15 목표에서 ±6% 안 — modes.test.ts).
 * @param p     코스 진행률 0~1. 1을 넘으면(연장) 끝의 자리를 지킨다
 * @param scale 거리 배율 (REGATTA_SCALE_MIN~MAX)
 * @param phase 꾸준형의 흔들림 위상 (rad)
 */
export function regattaOffset(style: RegattaStyle, p: number, scale = 1, phase = 0): number {
  const x = clamp(p, 0, 1)
  if (style === 'starter') {
    const lead = REGATTA_STARTER_LEAD, fade = REGATTA_STARTER_FADE, peak = REGATTA_STARTER_PEAK_AT
    return scale * (x < peak ? lead * smoothstep(x / peak) : lead - (lead + fade) * smoothstep((x - peak) / (1 - peak)))
  }
  if (style === 'closer') {
    const drop = REGATTA_CLOSER_DROP, finish = REGATTA_CLOSER_FINISH
    if (x < REGATTA_CLOSER_SETTLE_AT) return scale * -drop * smoothstep(x / REGATTA_CLOSER_SETTLE_AT)
    if (x < REGATTA_CLOSER_SURGE_AT) return scale * -drop
    return scale * (-drop + (drop + finish) * smoothstep((x - REGATTA_CLOSER_SURGE_AT) / (1 - REGATTA_CLOSER_SURGE_AT)))
  }
  // 꾸준형 — 출발선에서는 0이어야 하므로 흔들림을 코스 첫 8%에 걸쳐 연다
  const wave = Math.sin(x * REGATTA_STEADY_WAVES * Math.PI * 2 + phase) * smoothstep(x / 0.08)
  return scale * (REGATTA_STEADY_WOBBLE * wave + REGATTA_STEADY_FINISH * x)
}

export interface RegattaBoatView {
  name: string
  style: RegattaStyle
  /** 내 중심 − 이 배 중심 (m). 음수면 이 배가 앞 */
  gap: number
  /** 순위 판정에서 이 배가 내 앞인지 (REGATTA_RANK_MARGIN만큼 이력이 있다) */
  ahead: boolean
  /** 이 배의 속도 (m/s) */
  speed: number
}

export interface RegattaView {
  /**
   * 내 순위 (1 ~ size). 레이스 중에는 REGATTA_RANK_MARGIN만큼 이력이 있는 값이고,
   * 결승선을 지난 뒤에는 그 순간의 실제 자리(placing)로 굳는다
   */
  rank: number
  size: number
  /** REGATTA_BOATS 순서 그대로 — 레인이 고정이라 순위로 정렬하지 않는다 */
  boats: RegattaBoatView[]
  /**
   * 지금 겨루는 상대: 바로 앞 배. 내가 선두면 바로 뒤 배. ahead는 순위 판정에서 그 배가 내 앞인지.
   * gap은 내 중심 − 그 배 중심 (m)인데 부호를 ahead에 맞춘다 (앞이면 0 이하, 뒤면 0 이상) — 순위에 이력이 있어서
   * 그 폭 안에서는 '뒤 배'가 실제로는 반 뼘 앞일 수 있고, 그대로 쓰면 순위와 거리가 서로 다른 말을 한다
   */
  target: { name: string; gap: number; ahead: boolean }
  /** 출발 1분 뒤부터 가장 높았던 순위 (확실히 제친 배만 뒤로 센다). 아직 1분이 안 됐으면 지금 순위 */
  bestRank: number
  /** 이력 없이 실제 자리로 매긴 순위 — 결승선을 지났으면 그 순간의 값. 완주한 레이스의 요약·기록은 이 값을 쓴다 */
  placing: number
  /** placing으로 본 상대: 바로 앞 배, 내가 선두면 바로 뒤 배. gap은 내 중심 − 그 배 중심 (m, 부호 그대로) */
  placingTarget: { name: string; gap: number }
  /** 결승선(코스의 끝)을 지났는지 — 지난 뒤(연장)에는 순위가 바뀌지 않는다 */
  finished: boolean
}

interface RegattaBoat {
  name: string
  style: RegattaStyle
  scale: number
  phase: number
  distance: number
  speed: number
  ahead: boolean
}

export class RegattaRace {
  readonly boats: RegattaBoat[]
  rank = 1
  /** 목표 페이스로 간 거리 (m) — 배들의 자리는 여기에 regattaOffset을 더한 것이다 */
  private ref = 0
  private refSpeed = 0
  private best = 0
  private surged = false
  /** 마지막으로 받은 코스 진행률 — regroup()이 배들을 그 지점의 자리에 다시 세운다 */
  private progress = 0
  /** 결승선(코스의 끝)을 지난 순간의 결과. 그 뒤(연장)로는 순위를 다시 매기지 않는다 */
  private final: { rank: number; target: { name: string; gap: number } } | null = null

  constructor(seed = 'regatta') {
    const random = seededRandom(`${seed}:regatta`)
    this.boats = REGATTA_BOATS.map(b => ({
      ...b,
      scale: REGATTA_SCALE_MIN + random() * (REGATTA_SCALE_MAX - REGATTA_SCALE_MIN),
      phase: random() * Math.PI * 2,
      distance: 0, speed: 0, ahead: false,
    }))
  }

  /** 출발선. 네 척이 한 줄로 기다린다. */
  start(playerDistance = 0) {
    this.ref = playerDistance
    this.refSpeed = 0
    this.rank = 1
    this.best = 0
    this.surged = false
    this.progress = 0
    this.final = null
    for (const b of this.boats) {
      b.distance = playerDistance
      b.speed = 0
      b.ahead = false
    }
  }

  /**
   * 기준선을 내 자리로 다시 잡고 배들을 그 앞뒤(지금 진행률의 자리)에 다시 세운다.
   *
   * 레이스 중에 목표 페이스를 내 페이스로 새로 잡았을 때(맞춤 티어의 1분 30초 자동 맞춤과 따라오기, 페이스 눈금이 다른 기기의 눈금 지킴) 쓴다 —
   * 그때까지 배들은 맞지 않는 목표로 달렸으니 벌어진 거리는 실력 차가 아니다. 클래식에서 페이스 보트를 옆으로 데려오는 것과 같다.
   * 순위는 조용히 다시 매기고(사건 없음) 그 전의 최고 순위도 버린다. 결승선을 지난 뒤(연장)라면 자리만 다시 잡는다 — 순위는 이미 굳었다.
   * @param targetSpeed 새 목표 속도 (m/s). 주면 기준선이 곧장 그 속도로 간다 — 관성으로 붙기를 기다리면 그동안 옛 속도만큼 무리가 앞서거나 처진다
   */
  regroup(playerDistance: number, targetSpeed?: number) {
    this.ref = playerDistance
    if (targetSpeed !== undefined) this.refSpeed = Math.max(0, targetSpeed)
    for (const b of this.boats) {
      b.distance = this.ref + regattaOffset(b.style, this.progress, b.scale, b.phase)
      b.ahead = playerDistance - b.distance < 0
    }
    if (this.final) return
    this.rank = 1 + this.boats.filter(b => b.ahead).length
    this.best = 0
  }

  /** 이력 없이 실제 자리로 매긴 순위와 그 기준의 상대 (바로 앞 배, 내가 선두면 바로 뒤 배) */
  private placingAt(playerDistance: number): { rank: number; target: { name: string; gap: number } } {
    const gaps = this.boats.map(b => ({ name: b.name, gap: playerDistance - b.distance }))
    const front = gaps.filter(b => b.gap < 0).sort((a, b) => b.gap - a.gap)[0]
    const back = gaps.filter(b => b.gap >= 0).sort((a, b) => a.gap - b.gap)[0]
    const target = front ?? back ?? gaps[0]!
    return { rank: 1 + gaps.filter(b => b.gap < 0).length, target: { name: target.name, gap: target.gap } }
  }

  /**
   * @param targetSpeed    지금 코스가 요구하는 속도 (m/s)
   * @param playerDistance 내 보트 중심의 코스 거리 (m)
   * @param progress       코스 진행률 0~1 (연장 중에는 1)
   */
  update(dt: number, elapsed: number, targetSpeed: number, playerDistance: number, progress: number): ModeEvent[] {
    const events: ModeEvent[] = []
    this.progress = progress
    this.refSpeed += (Math.max(0, targetSpeed) - this.refSpeed) * (1 - Math.exp(-dt / REGATTA_START_INERTIA_SEC))
    this.ref += this.refSpeed * dt

    // 고무줄 — 자리 곡선의 맨 뒤 배가 나보다 REGATTA_LEASH_M 넘게 앞서면 기준선이 기다리고(내가 가는 만큼만 간다),
    // 맨 앞 배가 그만큼 넘게 처지면 기준선이 내 속도로 따라붙는다. 그 사이에서는 목표 속도 그대로다
    let low = Infinity, high = -Infinity
    const offsets = this.boats.map(b => {
      const offset = regattaOffset(b.style, progress, b.scale, b.phase)
      if (offset < low) low = offset
      if (offset > high) high = offset
      return offset
    })
    this.ref = clamp(this.ref, playerDistance - REGATTA_LEASH_M - high, playerDistance + REGATTA_LEASH_M - low)

    let changed: RegattaBoat | null = null
    for (const [i, b] of this.boats.entries()) {
      // 배는 뒤로 가지 않는다 — 기준선이 선 동안(목표 속도 0, 또는 고무줄에 걸려 기다리는 동안) 자리 곡선이 내려가도 제자리에 있다
      const next = Math.max(b.distance, this.ref + offsets[i]!)
      if (dt > 0) b.speed = (next - b.distance) / dt
      b.distance = next
      const gap = playerDistance - b.distance
      if (b.ahead && gap > REGATTA_RANK_MARGIN) { b.ahead = false; changed = b }
      else if (!b.ahead && gap < -REGATTA_RANK_MARGIN) { b.ahead = true; changed = b }
    }

    // 결승선을 지난 뒤(연장)에는 순위를 다시 매기지 않는다 — 배들은 계속 옆에서 가지만 레이스는 끝났다.
    // (쿨다운으로 늦추는 사람에게 '3위로 밀렸어요'라고 하면 안 되고, 기록에 남는 순위와 화면의 순위가 달라져도 안 된다)
    if (!this.final) {
      const rank = 1 + this.boats.filter(b => b.ahead).length
      if (rank !== this.rank) {
        if (changed && elapsed >= REGATTA_SETTLE_SEC) {
          events.push({ kind: 'regatta-rank', rank, previous: this.rank, name: changed.name })
        }
        this.rank = rank
      }
      if (elapsed >= REGATTA_BEST_FROM_SEC) {
        const clear = 1 + this.boats.filter(b => playerDistance - b.distance < REGATTA_RANK_MARGIN).length
        this.best = this.best === 0 ? clear : Math.min(this.best, clear)
      }
      if (progress >= 1) {
        // 결승선: 실제 자리로 순위를 매겨 굳힌다. 레이스 중의 순위는 이력(REGATTA_RANK_MARGIN) 때문에 반 뼘 차 승부에서
        // 실제와 다를 수 있다 — 1m 뒤져 들어온 사람에게 우승이라고 하면 안 된다. 앞뒤 판정도 그 자리에 맞춘다
        this.final = this.placingAt(playerDistance)
        this.rank = this.final.rank
        for (const b of this.boats) b.ahead = playerDistance - b.distance < 0
      }
    }

    if (!this.surged && progress >= REGATTA_CLOSER_SURGE_AT) {
      this.surged = true
      const closer = this.boats.find(b => b.style === 'closer')
      if (closer) events.push({ kind: 'regatta-surge', name: closer.name })
    }
    return events
  }

  view(playerDistance: number): RegattaView {
    const boats = this.boats.map(b => ({
      name: b.name, style: b.style, gap: playerDistance - b.distance, ahead: b.ahead, speed: b.speed,
    }))
    // 앞에 있는 배 가운데 가장 가까운 배(gap이 가장 큰 쪽), 없으면 뒤에서 가장 가까운 배
    const front = boats.filter(b => b.ahead).sort((a, b) => b.gap - a.gap)[0]
    const back = boats.filter(b => !b.ahead).sort((a, b) => a.gap - b.gap)[0]
    const target = front ?? back ?? boats[0]!
    const placed = this.final ?? this.placingAt(playerDistance)
    return {
      rank: this.rank,
      size: REGATTA_SIZE,
      boats,
      target: { name: target.name, gap: target.ahead ? Math.min(target.gap, 0) : Math.max(target.gap, 0), ahead: target.ahead },
      bestRank: this.best === 0 ? this.rank : Math.min(this.best, this.rank),
      placing: placed.rank,
      placingTarget: placed.target,
      finished: this.final !== null,
    }
  }
}

// ── 스프린트 결투 ───────────────────────────────────────────

export const DUEL_NAMES = [
  '새벽 스프린터', '보트하우스 에이스', '강바람', '은빛 블레이드', '운하의 총알', '마지막 승부사',
]
/** 첫 도전자가 나타나는 시각 (초, seed로 이 범위에서 고른다) */
export const DUEL_FIRST_MIN = 50
export const DUEL_FIRST_MAX = 80
/** 도전자가 뒤에서 올라와 옆에 서는 시간 (초) — 그동안 마음을 먹는다 */
export const DUEL_READY_SEC = 6
/** 결투 길이 (초) */
export const DUEL_SEC = 40
/** 결투가 끝나고 다음 도전자가 나타나기까지 (초, seed로 이 범위에서 고른다) */
export const DUEL_REST_MIN = 70
export const DUEL_REST_MAX = 110
/** 도전자 속도 = 목표 속도 × 배율. 첫 도전자는 목표보다 4% 빠르고, 내가 이기면 1.5%씩 빨라지고 지면 1%씩 느려진다 */
export const DUEL_FIRST_FACTOR = 1.04
export const DUEL_FACTOR_WIN_STEP = 0.015
export const DUEL_FACTOR_LOSS_STEP = 0.01
export const DUEL_FACTOR_MIN = 1.02
export const DUEL_FACTOR_MAX = 1.12
/** 도전자는 이만큼(m) 뒤에서 나타나 DUEL_READY_SEC 동안 옆으로 올라온다 */
export const DUEL_ENTRY_BEHIND = 14
/**
 * 결투가 끝난 도전자는 이 배율로 힘을 빼고 뒤로 처지다가 DUEL_FADE_BEHIND(m) 뒤에서 사라진다.
 * 배율은 목표 속도와 내 속도 가운데 느린 쪽에 곱한다 — 목표 속도로만 재면 내가 쉴 때 힘 뺀 도전자가 나를 다시 앞질러 달아난다.
 */
export const DUEL_LEAVE_FACTOR = 0.55
export const DUEL_FADE_BEHIND = 120
/** 도전자 속도가 목표에 붙는 관성 (초) */
export const DUEL_INERTIA_SEC = 1.5
/** 남은 시간이 이보다 짧으면 새 결투를 걸지 않는다 — 올라오는 시간 + 결투 + 여유 */
export const DUEL_MIN_TAIL_SEC = DUEL_READY_SEC + DUEL_SEC + 4
/**
 * 세션이 목표 페이스를 새로 잡으면(자동 맞춤·따라오기) 그 뒤 이만큼(초)이 지나야 도전자가 온다 — 맞췄다는 알림과 겹치지 않게.
 * 코스 끝에서 세션이 늘어날 때도 같다: 남은 시간이 모자라 미뤄 둔 도전자가 '완주' 알림 위로 바로 나타나면 안 된다.
 */
export const DUEL_AFTER_SYNC_SEC = 10

/** rest: 도전자 없음 · ready: 뒤에서 올라오는 중 · go: 결투 중 · leave: 끝나고 뒤로 처지는 중 */
export type DuelState = 'rest' | 'ready' | 'go' | 'leave'

export interface DuelView {
  state: DuelState
  /** 지금(또는 마지막) 도전자의 차례. 아직 아무도 안 왔으면 0 */
  round: number
  name: string
  /** 내 중심 − 도전자 중심 (m). 음수면 도전자가 앞. 도전자가 없으면(rest) 0 */
  gap: number
  /** 도전자 속도 (m/s) */
  speed: number
  /** ready: 출발까지 · go: 끝까지 · rest/leave: 다음 도전자까지 남은 초. 남은 시간이 모자라 더 안 오면 null */
  countdown: number | null
  wins: number
  losses: number
  /** 지금 이어지는 연승 */
  streak: number
  /** 마지막 결투를 이겼는지. 아직 결과가 없으면 null */
  lastWon: boolean | null
  /** 지금(또는 다음) 도전자의 속도 배율 (목표 대비) */
  factor: number
}

export class SprintDuel {
  state: DuelState = 'rest'
  round = 0
  name = ''
  /** 도전자 중심의 코스 거리 (m) */
  distance = 0
  speed = 0
  wins = 0
  losses = 0
  streak = 0
  lastWon: boolean | null = null
  factor = DUEL_FIRST_FACTOR
  private nextReadyAt = Infinity
  private readyEndsAt = 0
  private goEndsAt = 0
  /** 마지막 스프린트가 끝난 시각 (초). 아직 없으면 -Infinity */
  private sprintEndedAt = -Infinity
  private clock = 0
  private remaining = Infinity
  private lastPlayer = 0
  private playerSpeed = 0
  private readonly random: () => number

  constructor(seed = 'duel') {
    this.random = seededRandom(`${seed}:duel`)
  }

  start(playerDistance = 0) {
    this.state = 'rest'
    this.round = 0
    this.name = ''
    this.distance = playerDistance
    this.speed = 0
    this.wins = 0
    this.losses = 0
    this.streak = 0
    this.lastWon = null
    this.factor = DUEL_FIRST_FACTOR
    this.clock = 0
    this.remaining = Infinity
    this.lastPlayer = playerDistance
    this.playerSpeed = 0
    this.sprintEndedAt = -Infinity
    this.nextReadyAt = DUEL_FIRST_MIN + this.random() * (DUEL_FIRST_MAX - DUEL_FIRST_MIN)
  }

  /**
   * 지금 도전자와 겨루는 중이 아니고, 마지막 스프린트가 끝난 지 sec초가 지났는지.
   * 세션이 목표 페이스를 내 최근 페이스로 다시 잡을 때(따라오기) 묻는다 — 스프린트가 섞인 구간을 목표로 삼으면 다음 도전자가 그 스프린트보다 빠르다.
   */
  calmFor(elapsed: number, sec: number): boolean {
    return (this.state === 'rest' || this.state === 'leave') && elapsed - this.sprintEndedAt >= sec
  }

  /**
   * 이 시각(초) 전에는 새 도전자가 오지 않게 미룬다. 세션이 목표 페이스를 아직 재는 중일 때(자동 맞춤) 부른다 —
   * 맞지 않는 목표보다 4% 빠른 상대와는 겨룰 수 없다. 이미 올라오는 중이거나 겨루는 중인 결투는 건드리지 않는다.
   */
  notBefore(elapsedSec: number) {
    if ((this.state === 'rest' || this.state === 'leave') && this.nextReadyAt < elapsedSec) this.nextReadyAt = elapsedSec
  }

  /**
   * 결투 중에 목표 페이스가 새로 잡혔다(눈금 지킴). 그때까지 벌어진 거리는 맞지 않는 목표 탓이니 도전자를 다시 옆에 세운다 —
   * 시계는 그대로 가고, 남은 시간으로 승부를 낸다. 결투 중이 아니면 아무것도 하지 않는다.
   * @param targetSpeed 새 목표 속도 (m/s). 주면 도전자가 곧장 그 속도(× 제 배율)로 젓는다
   * @returns 도전자를 옮겼는지
   */
  regroup(playerDistance: number, targetSpeed?: number): boolean {
    if (this.state !== 'go') return false
    this.distance = playerDistance
    if (targetSpeed !== undefined) this.speed = Math.max(0, targetSpeed) * this.factor
    return true
  }

  /**
   * @param targetSpeed    지금 코스가 요구하는 속도 (m/s)
   * @param playerDistance 내 보트 중심의 코스 거리 (m)
   * @param remainingSec   세션이 끝나기까지 남은 시간 (초). 모자라면 새 결투를 걸지 않는다
   */
  update(dt: number, elapsed: number, targetSpeed: number, playerDistance: number, remainingSec = Infinity): ModeEvent[] {
    const events: ModeEvent[] = []
    this.clock = elapsed
    this.remaining = remainingSec
    const target = Math.max(0, targetSpeed)
    // 내 속도 — 도전자는 올라오는 동안 여기에 맞추고, 결투는 이 속도에서 시작한다 (기준 거리가 튀는 순간은 버린다)
    if (dt > 0) {
      const v = clamp((playerDistance - this.lastPlayer) / dt, 0, 12)
      this.playerSpeed += (v - this.playerSpeed) * (1 - Math.exp(-dt / 0.5))
    }
    this.lastPlayer = playerDistance

    if ((this.state === 'rest' || this.state === 'leave') && elapsed >= this.nextReadyAt && remainingSec >= DUEL_MIN_TAIL_SEC) {
      this.round++
      this.name = DUEL_NAMES[(this.round - 1) % DUEL_NAMES.length]!
      this.state = 'ready'
      this.readyEndsAt = elapsed + DUEL_READY_SEC
      this.distance = playerDistance - DUEL_ENTRY_BEHIND
      this.speed = this.playerSpeed
      events.push({ kind: 'duel-ready', name: this.name, round: this.round })
    }

    if (this.state === 'ready') {
      // 뒤에서 올라와 출발 순간에 정확히 나란히 선다 — 자리는 내 보트에 매여 있다
      const t = 1 - (this.readyEndsAt - elapsed) / DUEL_READY_SEC
      const want = playerDistance - DUEL_ENTRY_BEHIND * (1 - smoothstep(t))
      if (dt > 0) this.speed = Math.max(0, (want - this.distance) / dt)
      this.distance = want
      if (elapsed >= this.readyEndsAt) {
        this.state = 'go'
        this.goEndsAt = elapsed + DUEL_SEC
        this.distance = playerDistance
        this.speed = this.playerSpeed
        events.push({ kind: 'duel-go', name: this.name, round: this.round })
      }
    } else if (this.state === 'go') {
      this.speed += (target * this.factor - this.speed) * (1 - Math.exp(-dt / DUEL_INERTIA_SEC))
      this.distance += this.speed * dt
      if (elapsed >= this.goEndsAt) {
        const margin = playerDistance - this.distance
        const won = margin >= 0
        const before = this.factor
        if (won) {
          this.wins++
          this.streak++
          this.factor = Math.min(DUEL_FACTOR_MAX, this.factor + DUEL_FACTOR_WIN_STEP)
        } else {
          this.losses++
          this.streak = 0
          this.factor = Math.max(DUEL_FACTOR_MIN, this.factor - DUEL_FACTOR_LOSS_STEP)
        }
        // 배율이 상한·하한에 닿아 있으면 다음 도전자는 이번과 같은 빠르기다 — 알림이 '더 빠릅니다'라고 하면 안 된다
        const change = this.factor - before
        const next = change > 1e-9 ? 'faster' : change < -1e-9 ? 'slower' : 'same'
        this.lastWon = won
        this.state = 'leave'
        this.sprintEndedAt = elapsed
        this.nextReadyAt = elapsed + DUEL_REST_MIN + this.random() * (DUEL_REST_MAX - DUEL_REST_MIN)
        events.push({ kind: 'duel-result', name: this.name, won, margin, wins: this.wins, losses: this.losses, next })
      }
    } else if (this.state === 'leave') {
      // 힘을 뺀 도전자는 나보다 빨리 가지 않는다 — 내가 쉬면 함께 느려져 그 자리에 남는다
      const want = Math.min(target, this.playerSpeed) * DUEL_LEAVE_FACTOR
      this.speed += (want - this.speed) * (1 - Math.exp(-dt / DUEL_INERTIA_SEC))
      this.distance += this.speed * dt
      if (playerDistance - this.distance > DUEL_FADE_BEHIND) this.state = 'rest'
    }
    return events
  }

  view(playerDistance: number): DuelView {
    let countdown: number | null
    if (this.state === 'ready') countdown = Math.max(0, this.readyEndsAt - this.clock)
    else if (this.state === 'go') countdown = Math.max(0, this.goEndsAt - this.clock)
    else {
      const wait = Math.max(0, this.nextReadyAt - this.clock)
      countdown = this.remaining - wait >= DUEL_MIN_TAIL_SEC ? wait : null
    }
    return {
      state: this.state,
      round: this.round,
      name: this.name,
      gap: this.state === 'rest' ? 0 : playerDistance - this.distance,
      speed: this.state === 'rest' ? 0 : this.speed,
      countdown,
      wins: this.wins,
      losses: this.losses,
      streak: this.streak,
      lastWon: this.lastWon,
      factor: this.factor,
    }
  }
}
