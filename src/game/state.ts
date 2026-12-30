import { BoatTracker, powerToSpeed, speedToSplit, splitToSpeed } from './physics'
import { StrokeEngine } from './stroke'
import { intensityAt, stepAt, nextStepAt, meanIntensityBetween, type StepInfo, type NextStepInfo } from './profile'
import type { WindowStats } from './feedback'
import type { Course } from './courses'
import type { RowerSample } from '../types'
import type { GhostTrack } from './ghost'
import { isScaled, paceUnit } from './paceScale'
import { GAUGE_TOLERANCE } from './paceGauge'
import {
  DUEL_AFTER_SYNC_SEC, RegattaRace, RivalChase, SharkChase, SprintDuel,
  type DuelView, type GameModeId, type ModeEvent, type RegattaView, type RivalView, type SharkView,
} from './modes'

/**
 * idle → (카운트다운) → armed → (첫 스트로크) → running → finished
 *
 * armed는 카운트다운이 끝났지만 아직 사용자가 젓지 않은 상태다. 시계·페이스 보트·고스트가
 * 모두 기다린다. 페이스 보트가 먼저 출발해 버리면 "따라잡아라"가 아니라 "이미 늦었다"가 된다.
 */
export type Phase = 'idle' | 'armed' | 'running' | 'finished'

/**
 * 출발 판정.
 *
 * 실기기는 사용자가 가만히 있어도 조용하지 않다. 플라이휠은 5~10초 동안 관성으로 돌며
 * 거리를 더하고 페이스를 서서히 늦추며, PM5 같은 콘솔은 다음 스트로크까지 마지막 값을
 * 그대로 붙들고 보낸다. 그래서 "값이 있다"로는 출발을 판정할 수 없고,
 * "스트로크가 새로 완료됐다" 또는 "속도가 직전보다 빨라졌다"만 출발로 본다.
 * 관성은 느려지기만 하고, 붙든 값은 변하지 않는다.
 */
/** 출발 대기 중 속도로 출발을 인정하려면 최소 이 속도(m/s) 이상이어야 한다 (8:20/500m). */
export const START_SPEED = 1.0
/** ...그리고 직전 샘플보다 이만큼(m/s) 빨라져야 한다. */
export const START_ACCEL = 0.3
/**
 * 카운트다운 마지막 이 시간(ms) 안에 스트로크가 **둘** 완료됐으면 리듬을 타고 있는 것이니 arm 즉시 출발한다.
 * 하나만으로는 안 된다 — "손잡이를 잡으라"는 안내에 시험 삼아 한 번 당겨 보는 사람이 있다.
 */
export const RECENT_STROKE_MS = 4500
/**
 * 출발 대기 중 기기 거리가 이만큼(m) 늘면, 다른 신호가 없어도 출발한 것으로 본다.
 * 스트로크 수를 싣기는 하는데 올리지 않고(늘 0) 페이스도 못 믿을 값인 콘솔의 안전망 — 이게 없으면 그런 기기는 영영 출발하지 못한다.
 * 시험 삼아 한 번 당긴 뒤 플라이휠이 관성으로 더하는 거리(대개 10m 안쪽)보다는 길어야 한다.
 */
export const ARMED_DISTANCE_FALLBACK = 15
/**
 * 거리가 '계단식'으로 오르는 콘솔 — 스트로크마다(또는 2초에 한 번씩) 몇 m를 한꺼번에 올린다.
 * 최근 거리 변화들의 간격 중앙값이 이보다 길고(ms) 한 번에 오르는 양의 중앙값이 이보다 크면(m) 계단식으로 본다.
 * 계단식이면 3초 창으로 재면 안 된다: 창에 계단이 하나 들어오느냐 둘 들어오느냐로 속도가 두 배씩 튄다.
 * 계단의 모서리끼리(거리가 바뀐 시각끼리) 재면 정확하다.
 */
export const STEP_MIN_INTERVAL_MS = 1200
export const STEP_MIN_METERS = 3
/** 계단식일 때 속도를 재는 구간: 최근 모서리 이만큼 (계단 4개 = 스트로크 4번) */
const STEP_SPEED_EDGES = 4
/** 스트로크 레이트·횟수를 전혀 안 주는 기기에서, 이만큼 샘플을 본 뒤부터 대신할 레이트를 만들어 쓴다 */
const STROKE_FALLBACK_AFTER_SAMPLES = 4
/** 출발 대기 중 이만큼(초) 아무 패킷도 없으면 안내를 바꾼다. 가만히 있을 때 조용한 콘솔이 있어 달릴 때(8초)보다 길다. */
export const ARMED_QUIET_AFTER = 20
/**
 * 페이스 보트의 관성 (초). 구간 강도가 바뀔 때 속도가 뚝 끊기지 않게 하는 용도다.
 * 출발에는 쓰지 않는다 — 페이스 보트는 출발선에서 곧바로 목표 속도로 나간다.
 * (관성으로 0에서 가속시키면 τ·v ≈ 3m를 영영 잃어, 기기 거리를 그대로 쫓는 플레이어가
 * 첫 스트로크부터 한 척 앞서 버린다.)
 */
export const PACE_INERTIA_SEC = 0.9
/**
 * 멈춤 판정은 샘플 수가 아니라 시간으로 한다. 알림 주기가 1~5Hz로 제각각이고,
 * 실시간 파워를 재는 콘솔은 리커버리(최대 2.5초) 동안 정당하게 0을 보낸다.
 */
/** 페이스·파워가 0인 채로 이만큼(ms) 지나면 멈춘 것으로 본다. */
export const STOP_AFTER_ZERO_MS = 2500
/**
 * 거리가 이만큼(ms) 동안 안 늘면, 값을 붙들고 있는 기기(PM5)라도 멈춘 것으로 본다.
 * 스트로크마다 한 번만 거리를 갱신하는 콘솔이 있어, 실제 창은 스트로크 주기의 1.5배까지 늘어난다.
 */
export const STAGNANT_DISTANCE_MS = 4000
/**
 * 그럴듯한 값의 범위. 벗어나면 잘못 파싱된 패킷으로 보고 무시한다.
 * flags 비트를 반대로 해석하는 펌웨어가 있어 거리 바이트가 페이스로 읽히는 일이 실제로 있다.
 */
const PACE_MIN = 60          // 1:00/500m — 세계 기록보다 20초 빠르다
const PACE_MAX = 3000        // 50:00/500m — 이보다 느리면 정보가 아니다 (0xFFFF 센티널 포함)
const POWER_MAX = 1500       // W — 스프린트 피크도 1200을 넘지 않는다
/** 심박 필드가 이 시간보다 오래 빠지면 벨트가 끊긴 것으로 보고 숨긴다. */
const HEART_RATE_STALE_MS = 10_000
/**
 * 거리로 잰 속도의 창 (ms). 정수 미터·2Hz 패킷은 한 쌍만 보면 ±50% 떨리므로 여러 패킷에 걸쳐 평균한다.
 * 스트로크마다 한 번만 거리를 갱신하는 콘솔(저레이트 3.3초 주기)도 창 안에 한 번은 들어오게 잡았다.
 */
export const DISTANCE_WINDOW_MS = 3000
/** 창이 최소 이만큼(ms)은 쌓여야 거리 속도를 쓴다. 그 전엔 직전 두 패킷으로 잰다. */
const DISTANCE_WINDOW_MIN_MS = 1500
/**
 * 기기가 보고한 페이스(또는 파워로 환산한 속도)와 거리로 잰 속도가 이 배율보다 더 어긋나면 그 샘플은 '불일치'다.
 * 한 스트로크 안의 순간 페이스 흔들림은 3초 평균과 1.3배 안에서 놀고, 단위가 틀린 펌웨어(0.1초 단위, 1km 기준 등)는 2배 넘게 어긋난다.
 */
export const PACE_MISMATCH_RATIO = 1.6
/**
 * 불일치가 (비교할 수 있었던 시간으로) 이만큼(ms) 이어지면 페이스·파워 필드를 버리고 거리로 잰 속도를 쓴다.
 * 출발 가속은 창이 따라붙는 데 2~3초가 걸리므로 그보다 길어야 한다. 단위가 틀린 기기는 100% 어긋나서 금방 넘는다.
 */
export const PACE_DISTRUST_AFTER_MS = 6000
/**
 * 한번 버린 페이스를 다시 믿는 조건은 훨씬 까다롭다: 평활한 기기 속도가 거리 속도와 이 배율 안에서 이만큼(ms) 이어져야 한다.
 * 제대로 된 페이스 필드는 거리와 몇 % 안에서 붙어 다니지만, 엉뚱한 값(자리가 밀려 읽힌 경과 시간 등)은 실제 페이스 근처를
 * 잠깐 스쳐 지나갈 뿐이다 — 느슨하게(1.6배·6초) 되돌리면 그 스치는 동안 다시 믿어 버려 한참 틀린 숫자를 보여 준다.
 */
export const PACE_RETRUST_RATIO = 1.1
export const PACE_RETRUST_AFTER_MS = 60_000
/** 다시 믿을지 볼 때 기기 속도를 평활하는 시간 상수 (ms) — 스트로크 안의 출렁임을 누른다 */
const PACE_RETRUST_SMOOTH_MS = 1_500
/** 창 안에서 최소 이만큼(m, m/s)은 움직였을 때만 비교한다 — 관성으로 도는 플라이휠과 정지는 비교 대상이 아니다. */
const PACE_CHECK_MIN_METERS = 4
const PACE_CHECK_MIN_SPEED = 1.0
/*
 * 페이스 보트와의 차이(gap)는 **화면에 보이는 페이스와 목표 페이스의 차이를 적분한 것**이다.
 *
 * 예전엔 gap = 기기 거리 − 목표 속도 × 시간이었다. 저가 콘솔은 순간 페이스와 거리를 서로 다른 모델로 계산해
 * 10~20%씩 어긋나므로, 사용자가 콘솔과 화면이 말하는 페이스를 정확히 지켜도 페이스 보트가 앞뒤로 멀어졌다
 * ("속도대로 가는데 그림자가 안 맞는다"). 이제는 화면 페이스(기기가 보고한 값 그대로, 콘솔과 같은 숫자)가
 * 목표와 같으면 페이스 보트는 옆에 있다 — 정의상 그렇다. 기기 거리는 기록(거리·평균 스플릿)에만 쓴다.
 * 상어·라이벌도 같은 '속도 적분 거리'(speedDistance)를 기준으로 쫓고 달아난다.
 */
/**
 * 레이스 중 바꿀 수 있는 기준 스플릿의 범위 (초/500m).
 * 하한이 1:30이던 때엔 거리를 후하게 치는 콘솔(EXCIDER ER: 30분 평균 1:38.6)에서 센 구간의 목표를 따라갈 여유가 없었다.
 */
export const BASE_SPLIT_MIN = 70
/** 15:00 — 페이스를 5~10분대로 보내는 콘솔(EXCIDER ER)의 목표도 담는다. 예전 상한은 4:00이었다 */
export const BASE_SPLIT_MAX = 900
/** 레이스 중 목표 페이스를 한 번에 옮기는 폭 (초/500m). 목표가 느린 기기에서는 paceUnit을 곱한다 */
export const BASE_SPLIT_STEP = 5
/**
 * 페이스 눈금이 거리와 다른 기기에서, 목표가 내 화면 페이스와 터무니없이 다른지 보는 시각 (초).
 * 고정 티어(2:15)나 예전 기록에서 온 목표는 그런 기기의 눈금(8:00)과 맞지 않는다 — 그대로 두면 게이지가 끝에 붙고 페이스 보트가 사라진다.
 */
export const SCALE_GUARD_AFTER_SEC = 10
/** 그때 돌아보는 시간 (초) */
const SCALE_GUARD_WINDOW_SEC = 6
/** 물려받은 배율의 무게 — 화면 페이스로 이만큼(m) 저은 것과 같게 친다 */
const SCALE_PRIOR_METERS = 60
/** 판정 순간의 배율(한 번 잰 값)의 무게 (m) */
const SCALE_SEED_METERS = 5
/*
 * 페이스 보트를 내 페이스에 맞추기 (syncPace).
 *
 * 콘솔마다 같은 힘에 찍는 페이스가 다르다 — 어떤 콘솔은 1:38을, 어떤 콘솔은 2:20을 보인다. 고정된 티어(2:30~1:45)만으로는
 * 페이스 보트가 출발 몇 분 만에 시야 밖으로 밀려나 기준 구실을 못 한다("권장 속도대로 가는데 그림자가 안 보인다").
 * 그래서 내가 실제로 낸 화면 페이스를 기준 스플릿으로 삼고, 페이스 보트를 내 옆으로 다시 데려온다.
 */
/** 맞출 때 돌아보는 시간 (초) */
export const PACE_SYNC_WINDOW_SEC = 60
/**
 * 돌아본 구간을 이만큼(초)씩 잘라 토막마다 속도를 재고, 젓고 있던 토막(PACE_SYNC_MIN_SPEED m/s 이상)의 중앙값을 내 페이스로 본다.
 * 통째로 평균 내면 쉬던 시간이 섞여 엉뚱하게 느린 기준이 잡힌다. 토막이 둘 미만이거나 젓던 토막이 PACE_SYNC_ROWING_SHARE에 못 미치면 맞추지 않는다.
 */
const PACE_SYNC_BUCKET_SEC = 10
const PACE_SYNC_MIN_SPEED = 1.2
const PACE_SYNC_ROWING_SHARE = 0.8
/** 자동 맞춤이 건너뛰는 출발 직후 구간 (초) — 플라이휠을 돌려 올리는 동안은 페이스가 아니다 */
const AUTO_PACE_SKIP_SEC = 30
/** 자동 맞춤을 처음 시도하는 시각 (초). 그때 젓고 있지 않았으면 AUTO_PACE_RETRY_SEC마다 다시 보고, AUTO_PACE_GIVE_UP_SEC를 넘기면 그만둔다 */
export const AUTO_PACE_AT_SEC = 90
const AUTO_PACE_RETRY_SEC = 30
const AUTO_PACE_GIVE_UP_SEC = 300
/*
 * 따라오기 (맞춤 티어): 페이스 보트가 화면에서 벗어날 만큼 벌어지면 내 페이스에 다시 맞춰 옆으로 데려온다.
 * 젓는 동안에는 손이 손잡이에 있어 화면의 단추("내 페이스로 맞추기")를 누를 수 없다 — 맞춤을 골랐다면 페이스 보트가 스스로 따라와야 한다
 * ("그림자가 나를 안 따라온다").
 */
/** 이만큼(m) 벌어지면 다시 맞춘다 — 카메라가 두 보트를 한 화면에 잡는 범위(view.ts FRAME_M)와 같다 */
export const PACE_FOLLOW_GAP_M = 90
/** 맞추려 했는데 그때 젓고 있지 않았으면 이만큼(초) 뒤에 다시 본다 */
const PACE_FOLLOW_RETRY_SEC = 10
/** 끝나기 직전(초)에는 다시 맞추지 않는다 — 결승선이 코앞에서 옮겨지면 헷갈린다 */
const PACE_FOLLOW_QUIET_END_SEC = 30

/**
 * 왜 맞췄는지: calibrate = 출발 직후의 자동 맞춤, follow = 따라오기(벌어져서), manual = 사람이 단추를 눌러서,
 * scale = 기기의 페이스 눈금이 목표와 달라서 (곧 calibrate로 한 번 더 맞춘다)
 */
export type PaceSyncKind = 'calibrate' | 'follow' | 'manual' | 'scale'

/** syncPace의 결과 */
export interface PaceSync {
  /** 새 기준 스플릿 (초/500m, 강도 1.0 기준) */
  base: number
  /** 돌아본 구간의 내 화면 페이스 (초/500m). 그 구간에 쉬어서 못 쟀으면 null — 목표는 그대로 두고 자리만 옮긴 것이다 */
  split: number | null
  kind: PaceSyncKind
  /** 맞추기 직전의 차이 (m). +면 내가 앞서 있었다 */
  gap: number
  /**
   * 모드의 상대를 다시 세웠는지 (regroupModes) — 상어를 출발 거리 뒤에, 달아난 라이벌을 제 출발 거리 앞에,
   * 레가타의 배들을 내 앞뒤 자리에, 결투 중인 도전자를 옆에. 클래식이거나 옮길 것이 없었으면 false
   */
  regrouped: boolean
}

/** 지금 속도를 어디서 얻었는지. 'distance'면 기기 페이스가 없거나 믿을 수 없어 거리 증가분으로 잰 것이다. */
export type SpeedSource = 'pace' | 'power' | 'distance' | 'none'

export interface Metrics {
  distance: number
  /** 화면 페이스의 속도 (m/s) — 기기가 보낸 페이스를 관성으로 다듬은 값 */
  speed: number
  /** 물 위를 가는 속도 (m/s) — 물보라·카메라·백조처럼 화면의 움직임에 쓴다. 페이스 눈금이 같은 기기에서는 speed와 같다 */
  worldSpeed: number
  elapsed: number
  remaining: number
  /** 화면 페이스 (초/500m) — 기기가 보낸 값 */
  split: number
  /** 화면 페이스의 평균 (초/500m) — 화면 속도를 적분한 거리로 낸다. 거리로 낸 값이 아니다 */
  avgSplit: number
  spm: number
  power: number
  strokeCount: number
  heartRate?: number
  calories?: number
  /** 페이스 보트 대비 거리차 (m). +면 앞서는 중. 화면의 페이스 보트 자리다 — 다시 맞추면 0으로 돌아간다 */
  gap: number
  /**
   * 세션 전체의 페이스 보트 대비 (m) — 다시 맞출 때마다 그때까지의 차이를 더해 둔 값 + 지금 차이.
   * 요약·기록은 이 값을 쓴다. 다시 맞춘 적이 없으면 gap과 같다.
   */
  gapTotal: number
  /** 따라오기가 켜져 있는지 — 켜져 있으면 "내 페이스로 맞추기" 단추는 필요 없다 */
  paceFollows: boolean
  /** 페이스 보트가 물 위를 가는 속도 (m/s) */
  paceSpeed: number
  progress: number
  /** 지금 이 순간 코스가 요구하는 스플릿 (초/500m) */
  targetSplit: number
  /** 기준 스플릿 (초/500m, 강도 1.0) */
  baseSplit: number
  /** 초 단위 문턱에 곱하는 눈금 (game/paceScale.ts) — 목표가 4:00보다 느린 기기에서 2·4·8 */
  paceUnit: number
  /** 페이스 눈금 배율 — 화면 페이스로 1m가 물 위로 몇 m인지. 같은 자면 1 */
  paceScale: number
  /** 기기의 페이스가 거리와 다른 자인지 (배율이 1이 아니다) */
  paceScaled: boolean
  /** 현재 구간 이름 + 남은 시간 */
  step: StepInfo
  /** 다음 구간. 없으면 null */
  nextStep: NextStepInfo | null
  /** 다음 구간의 목표 스플릿 (초/500m). 다음 구간이 없으면 null */
  nextTargetSplit: number | null
  /**
   * 구간 경계선이 내 보트 기준 몇 m 앞에 있는지. 페이스 보트가 구간이 바뀌는 순간 지나갈 자리다.
   * 구간 경계가 없으면 null.
   */
  boundaryAlong: number | null
  /** 현재 구간 강도 배율 (1.0 = 기준) */
  intensity: number
  /** 데이터가 안 들어와 세션이 멈춘 상태인지 */
  stalled: boolean
  /** 멈춘 이유 — 배너 문구에 쓴다 */
  stallReason: StallReason
  /** 고스트(지난 최고 기록)가 가 있는 거리 (m). 기록이 없으면 null */
  ghostDistance: number | null
  /** 고스트 대비 거리차 (m). +면 앞서는 중. 기록이 없으면 null */
  ghostGap: number | null
  /** 마지막으로 속도를 새로 얻은 출처 */
  speedSource: SpeedSource
  /** 페이스 필드 없이 파워로 환산한 속도가 거리와 계속 어긋나 버리고 있는지 — 그때는 거리로 잰 속도를 쓴다 */
  paceDistrusted: boolean
  /** 플레이 모드 */
  mode: GameModeId
  /** 상어 추격 모드의 상어. 다른 모드면 null */
  shark: SharkView | null
  /** 추월 레이스 모드의 라이벌. 다른 모드면 null */
  rival: RivalView | null
  /** 레가타 모드의 순위와 상대 세 척. 다른 모드면 null */
  regatta: RegattaView | null
  /** 스프린트 결투 모드의 도전자와 전적. 다른 모드면 null */
  duel: DuelView | null
}

export type StallReason = null | 'link' | 'nodata'

/** 이 시간(초) 동안 데이터가 없으면 멈춘 것으로 본다 */
export const STALL_AFTER = 8

export class Session {
  phase: Phase = 'idle'
  readonly boat = new BoatTracker()
  readonly stroke = new StrokeEngine()
  /** 한 운동 안에서는 재현 가능하고, 새 운동을 시작할 때만 달라지는 날씨 seed. */
  readonly weatherSeed: string

  paceDistance = 0
  elapsed = 0
  /** 이 세션의 길이 (초). 코스 길이에서 시작하고 "10분 더"를 고르면 늘어난다 */
  durationSec: number
  /** 연장한 횟수 */
  extensions = 0
  /**
   * true면 끝에 닿아도 스스로 끝내지 않고 reachedEnd만 세운 채 계속 달린다 — 바깥(main.ts)이 완주를 알리고
   * extend()를 부른다. 그 사이에도 사용자는 젓고 있으므로 시계·보트는 멈추지 않는다.
   */
  holdAtEnd = false
  /** 끝에 닿아 바깥의 결정을 기다리는 중 */
  reachedEnd = false
  /**
   * 자동 맞춤(맞춤 티어인데 참고할 지난 기록이 없을 때): 이 시각(초)에 그동안의 내 페이스로 기준 스플릿을 잡고
   * 페이스 보트를 옆에 둔다. null이면 하지 않는다. 한 번 맞추면 null로 돌아간다.
   */
  autoPaceAt: number | null = null
  /**
   * 따라오기 (맞춤 티어): 켜면 페이스 보트가 PACE_FOLLOW_GAP_M 넘게 벌어질 때마다 내 페이스에 다시 맞춰 옆으로 데려온다.
   * 첫 자동 맞춤(autoPaceAt)이 걸려 있으면 그게 끝난 뒤부터 본다.
   * 클래식 밖의 모드에는 페이스 보트가 보이지 않지만 같은 차이를 재고 있다 — 그만큼 벌어지면 목표가 내 페이스와 어긋난 것이니
   * 목표를 다시 잡고 상어·라이벌·배들·도전자가 그 페이스에서 겨루게 한다 (regroupModes).
   */
  followPace = false
  /** 따라오기를 다시 시도할 수 있는 시각 (초) */
  private nextFollowAt = 0
  /** 방금 자동으로 맞춘 결과 — 바깥(HUD)이 takePaceSync()로 한 번 가져가 알린다 */
  private pendingPaceSync: PaceSync | null = null

  private lastPower = 0
  private lastSample: RowerSample | null = null
  /** More Data 분할 알림에서 심박 필드가 빠져도 HUD가 깜빡이지 않게 마지막 값을 보관한다. */
  private lastHeartRate: number | undefined
  private lastHeartRateAt: number | undefined
  private startStrokeCount: number | null = null
  /** 초마다 한 줄. d는 기기 거리, sd는 화면 속도를 적분한 거리, gap은 페이스 보트 대비, hr은 심박(없으면 0) */
  readonly track: { t: number; d: number; sd: number; split: number; spm: number; power: number; gap: number; hr: number }[] = []
  /** 진단용: 세션이 받은 샘플 수와 필드별 횟수. 어떤 기기가 무엇을 얼마나 자주 보내는지 로그로 남긴다 */
  private sampleCount = 0
  private firstSampleAt: number | null = null
  private lastSampleAt: number | null = null
  private readonly fieldCounts = { pace: 0, power: 0, dist: 0, strokeCount: 0, strokeRate: 0, hr: 0 }
  private lastTrackAt = -1

  /** 마지막 샘플 이후 흐른 시간 (초) */
  private sinceSample = 0
  /** BLE 연결이 끊긴 상태인지 — 바깥에서 알려준다 */
  private linkDown = false
  /** 페이스·파워가 0인 샘플이 이어지기 시작한 시각 (샘플 at, ms). null이면 지금 0이 아니다 */
  private zeroSince: number | null = null
  /** 직전 샘플이 보고한 속도 (m/s). 정보가 없던 샘플이면 null */
  private lastReportedSpeed: number | null = null
  /** 최근 두 번 strokeCount가 늘어난 샘플의 시각 (ms). [직전, 그 전] */
  private strokeAdvanceTimes: number[] = []
  /**
   * 마지막으로 본 strokeCount / totalDistance.
   * 직전 샘플이 아니라 "그 필드를 실은 마지막 샘플"과 비교해야 한다 — FTMS는 필드가 많으면
   * 알림을 둘로 쪼개 보내서(More Data) 스트로크 필드와 거리 필드가 번갈아 오는 콘솔이 있다.
   */
  private lastStrokeCountSeen: number | null = null
  private lastDistanceChangeAt = 0
  private lastDistanceValue: number | null = null
  /** 속도 계산용 거리 기준. 5Hz 근처의 짧은 지터는 여러 패킷에 걸쳐 누적한다. */
  private distanceSpeedAt: number | null = null
  private distanceSpeedValue: number | null = null
  /** arm() 시점의 기준값. 이보다 늘어야 출발이다 */
  private armStrokeCount: number | null = null
  private armDistance: number | null = null
  /** 페이스 보트의 현재 속도 (m/s) — 목표 속도로 관성을 갖고 수렴한다 */
  paceSpeed = 0
  /** 거리가 멈춰 정지로 확정된 뒤, 새 이동 증거가 올 때까지 붙든 페이스 값을 무시한다. */
  private stoppedForStagnation = false
  /** 최근 DISTANCE_WINDOW_MS 동안 거리를 실은 샘플. 거리 속도와 페이스 검증에 쓴다. */
  private distanceLog: { at: number; d: number }[] = []
  /** 거리를 가로지른 창 속도 — 이번 샘플 기준. 거리를 안 주거나 창이 짧으면 null */
  private windowSpeed: number | null = null
  /** 비교할 수 있었던 샘플들 사이에서만 쌓는 불일치/일치 누적 시간 (ms) */
  private paceMismatchMs = 0
  private paceAgreeMs = 0
  private lastPaceCheckAt: number | null = null
  /** 평활한 기기 속도 (m/s) — 버린 페이스를 다시 믿을지 볼 때 쓴다 */
  private reportedSmooth: number | null = null
  private reportedSmoothAt: number | null = null
  /** 기기 거리가 바뀐 순간들 (최근 8개) — 계단식 거리의 속도와 스트로크 박자를 여기서 읽는다 */
  private distanceEdges: { at: number; d: number }[] = []
  /** 계단식 거리에서 모서리끼리 잰 속도 (m/s). 계단식이 아니거나 아직 못 쟀으면 null */
  private edgeSpeed: number | null = null
  /** 스트로크 필드가 없는 기기에서 거리 계단을 스트로크로 센 수 */
  private syntheticStrokes = 0
  /** 파워로 환산한 속도를 버렸는지 (페이스 필드가 없는 기기) */
  private paceDistrusted = false
  /** 기기의 페이스가 거리와 다른 자인지 — 화면 페이스는 그대로 두고 배율만 잰다 */
  private scaled = false
  /** 지금 배율 K (scaled일 때만 쓴다) */
  private scaleValue = 1
  /** 배율의 출발값과 그 무게 (화면 페이스로 저은 m) — 앞선 기록에서 물려받았거나 판정 순간에 잰 값 */
  private scaleSeed: { k: number; weight: number } | null = null
  /** 눈금 지킴을 이번 세션에서 이미 봤는지 */
  private scaleGuarded = false
  /** 이번 샘플의 속도가 어디서 왔는지 */
  private reportedKind: 'pace' | 'power' | null = null
  /** 출발할 때의 스트로크 위상 횟수 — 스트로크 수를 안 보내는 기기의 기준 */
  private startCycles = 0
  /** 출발 뒤 화면 속도에 배율을 곱해 적분한 거리 (m) — 상어·라이벌이 쫓는 물 위의 거리. 같은 자면 speedDistance와 같다 */
  private chaseDistance = 0
  private speedSource: SpeedSource = 'none'
  /** 로잉머신과 별개로 연결한 심박 센서의 마지막 값. 기기 FTMS 심박보다 우선한다. */
  private externalHeartRate: { bpm: number; at: number } | null = null
  /** 출발 뒤 화면 속도(boat.speed)를 적분한 거리 (m). 페이스 보트·상어·라이벌과의 차이는 이 거리 기준이다 */
  speedDistance = 0
  /** 페이스 보트 대비 리드 (m) = ∫(내 화면 속도 − 페이스 보트 속도). +면 앞 */
  private lead = 0
  /** 페이스 보트를 옆으로 데려올 때마다 그때까지의 리드를 여기 쌓는다 (출발 직후의 자동 맞춤은 빼고) — metrics().gapTotal */
  private leadBanked = 0
  /** 상어 추격 모드의 상어. 목표 속도로 쫓아오며 가끔 덮친다 */
  readonly shark: SharkChase | null
  /** 추월 레이스 모드의 라이벌 */
  readonly rival: RivalChase | null
  /** 레가타 모드의 상대 세 척 — 목표 페이스 기준선 앞뒤에서 저마다의 운영으로 달린다 */
  readonly regatta: RegattaRace | null
  /** 스프린트 결투 모드의 도전자 */
  readonly duel: SprintDuel | null
  /** 모드가 내보낸 사건. main.ts가 프레임마다 가져가 소리·알림으로 바꾼다 */
  private modeEvents: ModeEvent[] = []

  constructor(
    public course: Course,
    /** 기준 500m 스플릿 (초). 구간 강도가 여기에 곱해진다. */
    public baseSplit: number,
    /** 이 코스의 지난 최고 기록. 없으면 null. */
    public ghost: GhostTrack | null = null,
    /** 개발용: 날씨 seed를 고정한다. 없으면 매 운동 달라진다. */
    weatherSeed?: string,
    /** 플레이 모드. 기본은 페이스 보트만 있는 클래식 */
    readonly mode: GameModeId = 'classic',
  ) {
    this.durationSec = course.durationSec
    this.weatherSeed = weatherSeed ?? `${course.id}:${Date.now()}:${Math.random()}`
    // 상어의 덮치는 시각과 라이벌의 버릇은 날씨 seed에서 나온다 — 같은 seed면 같은 레이스가 재현된다
    this.shark = mode === 'shark' ? new SharkChase(this.weatherSeed) : null
    this.rival = mode === 'chase' ? new RivalChase(this.weatherSeed) : null
    this.regatta = mode === 'regatta' ? new RegattaRace(this.weatherSeed) : null
    this.duel = mode === 'duel' ? new SprintDuel(this.weatherSeed) : null
  }

  start() {
    this.phase = 'running'
    this.elapsed = 0
    this.durationSec = this.course.durationSec
    this.extensions = 0
    this.reachedEnd = false
    this.paceDistance = 0
    this.lastPower = 0
    this.startStrokeCount = null
    this.track.length = 0
    this.lastTrackAt = -1
    this.boat.reset()
    this.stroke.reset()
    this.sinceSample = 0
    this.zeroSince = null
    this.armStrokeCount = null
    this.armDistance = null
    // 출발선에서 곧바로 목표 속도. 대기(armed) 중에는 update()가 거리를 쌓지 않으니 미리 둬도 된다.
    this.paceSpeed = this.paceTarget()
    this.speedDistance = 0
    this.chaseDistance = 0
    this.scaleGuarded = false
    this.startCycles = this.stroke.cycles
    this.lead = 0
    this.leadBanked = 0
    this.nextFollowAt = 0
    this.pendingPaceSync = null
    this.stoppedForStagnation = false
    // 페이스 신뢰 판정(paceDistrusted)은 기기에 대한 지식이라 지우지 않는다 — 카운트다운 중 들어온 샘플로 이미 판정돼 있을 수 있다.
    this.speedSource = 'none'
    // 상어·라이벌도 출발선에서 함께 기다린다 (대기 중엔 update()가 움직이지 않는다)
    this.shark?.start(0)
    this.rival?.start(0)
    this.regatta?.start(0)
    this.duel?.start(0)
    this.modeEvents.length = 0
  }

  /** 마지막으로 가져간 뒤 쌓인 모드 사건. 가져가면 비운다. */
  drainModeEvents(): ModeEvent[] {
    if (!this.modeEvents.length) return []
    const out = this.modeEvents
    this.modeEvents = []
    return out
  }

  /**
   * 레이스 중 목표 페이스를 바꾼다. 구간 강도는 그대로 곱해지고, 페이스 보트는 관성(PACE_INERTIA_SEC)으로 새 속도에 붙는다.
   * 범위 밖이면 잘라낸다. 실제 적용된 값을 돌려준다.
   */
  setBaseSplit(split: number): number {
    const clamped = Math.min(BASE_SPLIT_MAX, Math.max(BASE_SPLIT_MIN, Math.round(split)))
    this.baseSplit = clamped
    return clamped
  }

  /**
   * 최근 windowSec초의 내 화면 페이스를 기준 스플릿으로 삼고, 페이스 보트를 내 옆으로 데려온다.
   * 기준 스플릿은 강도 1.0일 때의 값이라, 돌아본 구간의 평균 강도를 곱해 되돌린다 (가벼운 구간에서 잰 페이스는 그만큼 빠른 기준이 된다).
   * 그 구간에 제대로 젓지 않았으면 아무것도 바꾸지 않고 null을 돌려준다.
   * @param skipBefore 이 시각(초) 앞의 기록은 보지 않는다 — 자동 맞춤이 출발 직후를 건너뛸 때 쓴다
   * @param kind 왜 맞추는지. calibrate면 그때까지의 차이는 버린다(맞지 않는 기준으로 쌓인 값이다). 나머지는 gapTotal에 쌓는다
   */
  syncPace(windowSec = PACE_SYNC_WINDOW_SEC, skipBefore = 0, kind: PaceSyncKind = 'manual'): PaceSync | null {
    if (this.phase !== 'running') return null
    const from = Math.max(skipBefore, this.elapsed - windowSec)
    const rows = this.track.filter(r => r.t >= from)
    if (rows.length < 2) return null
    // 토막마다의 속도 — 최근 쪽부터 자른다 (가장 오래된 자투리는 버린다)
    const speeds: number[] = []
    let end = rows[rows.length - 1]!
    for (let i = rows.length - 2; i >= 0; i--) {
      const row = rows[i]!
      if (end.t - row.t >= PACE_SYNC_BUCKET_SEC) {
        speeds.push((end.sd - row.sd) / (end.t - row.t))
        end = row
      }
    }
    // 젓고 있었는지는 물 위의 속도로 본다 — 페이스를 8:00으로 보내는 콘솔의 화면 속도는 1 m/s 남짓이다
    const k = this.paceScale
    const rowing = speeds.filter(v => v * k >= PACE_SYNC_MIN_SPEED).sort((a, b) => a - b)
    if (speeds.length < 2 || rowing.length < Math.max(2, Math.ceil(speeds.length * PACE_SYNC_ROWING_SHARE))) return null
    const mid = rowing.length >> 1
    const speed = rowing.length % 2 ? rowing[mid]! : (rowing[mid - 1]! + rowing[mid]!) / 2
    const split = 500 / speed
    const base = this.setBaseSplit(split * meanIntensityBetween(this.course.profile, end.t, rows[rows.length - 1]!.t))
    const gap = this.lead
    this.placeAlongside(kind !== 'calibrate')
    return { base, split, kind, gap, regrouped: this.regroupModes() }
  }

  /**
   * 목표 페이스를 내 페이스로 새로 잡았다 (자동 맞춤·따라오기·눈금 지킴). 그때까지 상대는 맞지 않는 목표로 달렸으니
   * 벌어진 거리를 버리고 제자리에서 다시 겨룬다 — 클래식에서 페이스 보트를 옆으로 데려오는 것과 같다.
   * 상어는 출발 때처럼 선미 뒤 30m에, 달아난 라이벌은 제 출발 거리 앞에, 레가타의 배들은 내 앞뒤(지금 진행률의 자리)에,
   * 결투 중인 도전자는 옆에 선다. 모두 새 목표 속도로 곧장 간다 (옛 목표의 속도가 관성으로 남아 있지 않게).
   * @returns 상대를 옮겼는지 — 알림 문구에 쓴다
   */
  private regroupModes(): boolean {
    const target = this.paceScale * this.paceTarget()
    let moved = false
    if (this.shark) { this.shark.regroup(this.chaseDistance, this.elapsed, target); moved = true }
    if (this.rival) moved = this.rival.regroup(this.chaseDistance, target)
    if (this.regatta) { this.regatta.regroup(this.chaseDistance, target); moved = true }
    if (this.duel) moved = this.duel.regroup(this.chaseDistance, target)
    return moved
  }

  /**
   * 페이스 보트를 내 옆으로 데려온다 — 차이를 0으로 돌리고, 지금 목표 속도로 곧장 달리게 한다 (관성으로 따라붙기를 기다리지 않는다).
   * 기준 스플릿은 건드리지 않는다. 그때까지의 차이는 gapTotal에 남는다.
   */
  recenterPace() {
    this.placeAlongside(true)
  }

  /** @param bank 그때까지의 차이를 세션 합계(gapTotal)에 남길지 */
  private placeAlongside(bank: boolean) {
    if (this.phase !== 'running') return
    if (bank) this.leadBanked += this.lead
    this.lead = 0
    this.paceDistance = this.boat.distance
    this.paceSpeed = this.paceTarget()
  }

  /**
   * 따라오기에서 페이스를 못 쟀을 때(돌아본 구간에 쉬었다): 지금 다시 젓고 있으면 목표는 그대로 두고 페이스 보트만 옆으로 데려온다.
   * 아직 쉬는 중이면 아무것도 하지 않는다 — 데려와 봐야 곧바로 다시 멀어진다.
   * 추월 레이스의 라이벌은 페이스 보트처럼 내가 쉬는 동안 목표 속도로 달아났다 — 제 출발 거리 앞으로 다시 데려온다.
   * (상어는 쉬는 동안 선미에 와 있을 뿐이고, 레가타의 배들은 고무줄에 걸려 이미 기다리고 있다.)
   */
  private rejoinPace(): PaceSync | null {
    const last = this.track[this.track.length - 1]
    if (!last) return null
    const from = this.track.find(r => r.t >= last.t - PACE_SYNC_BUCKET_SEC)
    if (!from || last.t - from.t < PACE_SYNC_BUCKET_SEC) return null
    if (((last.sd - from.sd) / (last.t - from.t)) * this.paceScale < PACE_SYNC_MIN_SPEED) return null
    const gap = this.lead
    this.placeAlongside(true)
    return { base: this.baseSplit, split: null, kind: 'follow', gap, regrouped: this.rival?.regroup(this.chaseDistance) ?? false }
  }

  /** 자동 맞춤이 방금 일어났으면 그 결과를 한 번 돌려준다 (가져가면 비운다) */
  takePaceSync(): PaceSync | null {
    const r = this.pendingPaceSync
    this.pendingPaceSync = null
    return r
  }

  /**
   * 페이스 보트가 코스를 마칠 때 가 있을 거리 (m) — 지금까지 간 거리 + 남은 시간을 지금 기준 스플릿으로 달린 거리.
   * 출발 전엔 코스 선택 화면의 예상 거리와 같다. 목표 페이스를 바꾸면 결승선이 여기로 옮겨진다.
   */
  projectedTotal(): number {
    const left = Math.max(0, this.durationSec - this.elapsed)
    if (left <= 0) return this.paceDistance
    return this.paceDistance + this.paceAhead(left)
  }

  /** 페이스 보트가 지금부터 seconds초 동안 물 위를 갈 거리 (m) — 구간 강도와 페이스 눈금 배율이 들어 있다 */
  paceAhead(seconds: number): number {
    if (!(seconds > 0)) return 0
    const mean = meanIntensityBetween(this.course.profile, this.elapsed, this.elapsed + seconds)
    return this.paceScale * splitToSpeed(this.baseSplit) * mean * seconds
  }

  /**
   * 페이스 눈금 배율 K — 화면 페이스로 1m 간 것이 물 위(기기 거리)로 몇 m인지.
   * 페이스와 거리가 같은 자인 기기는 1. 다른 자인 기기에서는 출발 뒤의 (기기 거리 ÷ 화면 속도 적분)을 쓴다.
   */
  get paceScale(): number { return this.scaled ? this.scaleValue : 1 }

  /** 기준 스플릿을 물 위의 페이스로 옮긴 값 (초/500m) — 페이스 보트의 노 젓는 박자처럼 '보이는 빠르기'에 쓴다 */
  get worldBaseSplit(): number { return this.baseSplit / this.paceScale }

  /** 상어·라이벌이 쫓는 내 거리 (m, 물 위) */
  get chased(): number { return this.chaseDistance }

  /**
   * 같은 기기의 앞선 기록에서 읽은 배율을 물려받는다 — 안 물려주면 처음 6~10초 동안 결승선이 엉뚱한 곳에 있다.
   * 같은 자(1.6배 안)면 물려받을 것이 없다.
   */
  presetPaceScale(k: number | null) {
    this.paceMismatchMs = 0
    this.paceAgreeMs = 0
    if (k !== null && isScaled(k)) {
      this.scaled = true
      this.scaleValue = k
      this.scaleSeed = { k, weight: SCALE_PRIOR_METERS }
    } else {
      this.scaled = false
      this.scaleValue = 1
      this.scaleSeed = null
    }
  }

  /** 배율을 출발 뒤의 (기기 거리 ÷ 화면 속도 적분)으로 다시 잰다. 출발값은 그 무게만큼 섞인다 */
  private refreshScale() {
    if (!this.scaled) return
    const travelled = this.boat.deviceTravelled
    if (travelled === null) return
    const seed = this.scaleSeed
    const weight = seed?.weight ?? 0
    const total = weight + this.speedDistance
    if (!(total > 1)) return
    const k = (weight * (seed?.k ?? 0) + travelled) / total
    if (isFinite(k) && k > 0) this.scaleValue = Math.min(50, Math.max(0.02, k))
  }

  /**
   * 눈금 지킴. 페이스 눈금이 거리와 다른 기기인데 목표가 내 화면 페이스와 PACE_MISMATCH_RATIO배 넘게 다르면
   * (고정 티어의 2:15, 예전 기록에서 온 1:38) 지금 내 화면 페이스를 목표로 삼고 페이스 보트를 옆에 둔다.
   * 급히 잰 값이라 자동 맞춤(autoPaceAt)을 걸어 1분 30초에 한 번 더 맞춘다. 세션에 한 번만 본다.
   */
  private guardScale() {
    if (!this.scaled || this.scaleGuarded || this.elapsed < SCALE_GUARD_AFTER_SEC) return
    const last = this.track[this.track.length - 1]
    const from = last ? this.track.find(r => r.t >= last.t - SCALE_GUARD_WINDOW_SEC) : undefined
    if (!last || !from || last.t - from.t < SCALE_GUARD_WINDOW_SEC - 1) return
    const speed = (last.sd - from.sd) / (last.t - from.t)
    // 쉬는 중이면 다음에 본다
    if (speed * this.paceScale < PACE_SYNC_MIN_SPEED) return
    this.scaleGuarded = true
    const mine = 500 / speed
    const target = this.baseSplit / this.intensity
    const ratio = mine > target ? mine / target : target / mine
    if (ratio <= PACE_MISMATCH_RATIO) return
    const gap = this.lead
    const base = this.setBaseSplit(mine * this.intensity)
    this.placeAlongside(false)
    const regrouped = this.regroupModes()
    this.autoPaceAt = Math.max(AUTO_PACE_AT_SEC, this.elapsed + AUTO_PACE_SKIP_SEC)
    this.pendingPaceSync = { base, split: mine, kind: 'scale', gap, regrouped }
  }

  /** 따로 연결한 심박 센서의 값. at은 샘플과 같은 performance.now() 기준 ms. */
  setExternalHeartRate(bpm: number, at: number) {
    this.externalHeartRate = bpm > 0 ? { bpm, at } : null
  }

  /** 마지막으로 받은 원본 샘플 — 진단 로그용 */
  get lastRaw(): RowerSample | null { return this.lastSample }

  /**
   * 최근 4초 창의 거리 증가분 / 시간 (m/s). 이번 샘플을 창에 넣고 계산한다.
   * 거리를 안 주는 샘플이면 창은 그대로 두고 null. 창이 1.5초보다 짧아도 null.
   * 콘솔이 거리를 되돌리면(새 운동) 창을 비운다.
   */
  private windowedDistanceSpeed(s: RowerSample): number | null {
    const d = s.totalDistance
    if (d === undefined) return null
    const log = this.distanceLog
    const last = log[log.length - 1]
    if (last && (d < last.d - 5 || s.at < last.at)) log.length = 0
    if (last && (d < last.d - 5 || s.at < last.at)) { this.distanceEdges.length = 0; this.edgeSpeed = null }
    log.push({ at: s.at, d })
    // 창보다 오래된 샘플은 버리되, 창의 바깥 경계 하나는 남겨 창이 늘 4초 가까이 되게 한다
    while (log.length > 2 && s.at - log[1]!.at >= DISTANCE_WINDOW_MS) log.shift()

    // 거리가 바뀐 순간(모서리)을 모은다
    const edges = this.distanceEdges
    const lastEdge = edges[edges.length - 1]
    if (!lastEdge || d !== lastEdge.d) {
      edges.push({ at: s.at, d })
      if (edges.length > 8) edges.shift()
      // 계단식이면 모서리끼리 잰다 — 계단 수와 그 사이 시간이 정확히 맞아떨어진다
      if (this.distanceIsStepwise()) {
        const from = edges[Math.max(0, edges.length - 1 - STEP_SPEED_EDGES)]!
        const to = edges[edges.length - 1]!
        this.edgeSpeed = to.at > from.at ? (to.d - from.d) / ((to.at - from.at) / 1000) : null
      } else {
        this.edgeSpeed = null
      }
    }
    if (this.edgeSpeed !== null) {
      // 마지막 계단 뒤로 계단 두 번 걸릴 시간이 지나도록 조용하면 멈춘 것이다 — 아래 창 계산이 0으로 내려가게 둔다
      const quietFor = s.at - edges[edges.length - 1]!.at
      if (quietFor <= 2 * this.medianEdgeInterval()) return this.edgeSpeed
    }

    const first = log[0]!
    const span = (s.at - first.at) / 1000
    if (span * 1000 < DISTANCE_WINDOW_MIN_MS) return null
    return (d - first.d) / span
  }

  /** 최근 거리 변화들의 간격 중앙값 (ms). 모서리가 둘 미만이면 0 */
  private medianEdgeInterval(): number {
    const e = this.distanceEdges
    if (e.length < 2) return 0
    const gaps = e.slice(1).map((x, i) => x.at - e[i]!.at).sort((a, b) => a - b)
    return gaps[gaps.length >> 1]!
  }

  /** 기기 거리가 계단식으로 오르는지 — 최근 모서리 넷 이상에서 간격과 한 계단의 크기를 본다 */
  private distanceIsStepwise(): boolean {
    const e = this.distanceEdges
    if (e.length < 4) return false
    const steps = e.slice(1).map((x, i) => x.d - e[i]!.d).sort((a, b) => a - b)
    return this.medianEdgeInterval() >= STEP_MIN_INTERVAL_MS && steps[steps.length >> 1]! >= STEP_MIN_METERS
  }

  /**
   * 스트로크 레이트·횟수를 전혀 안 주는 기기(EXCIDER ER: 평균 레이트만 준다)에서 아바타·콤보·박자가 죽지 않게
   * 대신할 값을 만든다. 믿을 만한 순서대로:
   *  1) 거리가 계단식이면 계단 하나가 스트로크 하나다 — 횟수로 세어 넘기면 박자와 위상이 실제 스트로크에 맞는다
   *  2) 평균 스트로크 레이트 필드 (세션 평균이라 느리게 따라오지만 박자는 맞다)
   *  3) 아무것도 없으면 속도에서 그럴듯한 레이트를 만든다 (2:15에 24, 1:40에 28spm쯤)
   * 멈췄으면 0을 넘긴다.
   */
  private feedStrokeFallback(s: RowerSample, speed: number, distanceChanged: boolean, moving: boolean, stopped: boolean) {
    if (this.fieldCounts.strokeRate > 0 || this.fieldCounts.strokeCount > 0) return
    if (this.sampleCount < STROKE_FALLBACK_AFTER_SAMPLES) return
    if (stopped || speed < 0.8) {
      this.stroke.onSample(0, undefined, s.at, false)
      return
    }
    if (this.distanceIsStepwise()) {
      if (distanceChanged) this.syntheticStrokes++
      this.stroke.onSample(undefined, this.syntheticStrokes, s.at, moving)
      return
    }
    const avg = s.avgStrokeRate
    const rate = avg !== undefined && avg >= 10 && avg <= 60
      ? avg
      : Math.min(34, Math.max(16, 14 + speed * 2.8))
    this.stroke.onSample(rate, undefined, s.at, moving)
  }

  /**
   * 기기가 보고한 속도를 거리와 대조한다. 어긋남이 충분히 오래 이어지면:
   *  - 페이스 필드를 보내는 기기 → 페이스는 **그대로 화면에 쓴다** (콘솔에 보이는 숫자다). 거리와 다른 자라는 것만 기억해서
   *    (scaled) 배·페이스 보트·결승선을 물 위의 거리로 옮길 배율을 잰다. 예전엔 이때 페이스를 버리고 거리로 잰 값을 보였는데,
   *    EXCIDER ER에서 화면이 콘솔과 딴 숫자(1:39 대 8:00)가 됐고, 세게 당겨도 화면 페이스가 안 움직였다.
   *  - 페이스 필드 없이 파워만 보내는 기기 → 파워에서 환산한 속도는 기기의 숫자가 아니라 우리 계산이다. 버리고 거리로 잰다.
   * 다시 맞아 들어가면 훨씬 까다로운 조건으로 되돌린다.
   */
  private checkPaceTrust(s: RowerSample, reported: number | null) {
    if (reported !== null) {
      if (this.reportedSmooth === null || this.reportedSmoothAt === null) this.reportedSmooth = reported
      else this.reportedSmooth += (reported - this.reportedSmooth) * (1 - Math.exp(-Math.max(0, s.at - this.reportedSmoothAt) / PACE_RETRUST_SMOOTH_MS))
      this.reportedSmoothAt = s.at
    }
    const windowed = this.windowSpeed
    const first = this.distanceLog[0]
    const moved = first && s.totalDistance !== undefined ? s.totalDistance - first.d : 0
    if (reported === null || windowed === null || windowed < PACE_CHECK_MIN_SPEED || moved < PACE_CHECK_MIN_METERS) {
      // 비교할 수 없는 샘플(거리 없음, 정지, 관성) — 시간을 쌓지도 않고 누적을 지우지도 않는다.
      // 멈췄다 다시 저을 때의 감속·가속 불일치는 이렇게 둘로 나뉘어 각각 몇 초에 그치고, 사이에 한 번만 맞으면 지워진다.
      this.lastPaceCheckAt = null
      return
    }
    const dt = this.lastPaceCheckAt === null ? 0 : s.at - this.lastPaceCheckAt
    this.lastPaceCheckAt = s.at
    const ratio = reported / windowed
    if (!this.paceDistrusted && !this.scaled) {
      if (ratio > PACE_MISMATCH_RATIO || ratio < 1 / PACE_MISMATCH_RATIO) {
        this.paceMismatchMs += dt
        if (this.paceMismatchMs >= PACE_DISTRUST_AFTER_MS) {
          this.paceAgreeMs = 0
          if (this.reportedKind === 'pace') {
            this.scaled = true
            this.scaleSeed = { k: windowed / reported, weight: SCALE_SEED_METERS }
            this.scaleValue = windowed / reported
            this.refreshScale()
            // 배는 이제부터 거리로 잰 속도로 민다 — 관성 없이 바로 옮긴다
            this.boat.onSample(null, this.boat.speed, windowed)
          } else {
            this.paceDistrusted = true
            this.rebaseLeadToDeviceDistance()
          }
        }
      } else {
        this.paceMismatchMs = 0
      }
      return
    }
    // 이미 다른 자로 판정했다: 평활한 값이 거리와 10% 안에서 1분 동안 붙어 있어야 되돌린다. 한 번이라도 벗어나면 처음부터 다시 센다
    const smooth = (this.reportedSmooth ?? reported) / windowed
    if (smooth <= PACE_RETRUST_RATIO && smooth >= 1 / PACE_RETRUST_RATIO) {
      this.paceAgreeMs += dt
      if (this.paceAgreeMs >= PACE_RETRUST_AFTER_MS) {
        this.paceDistrusted = false
        this.scaled = false
        this.scaleSeed = null
        this.paceMismatchMs = 0
      }
    } else {
      this.paceAgreeMs = 0
    }
  }

  /**
   * 파워로 환산한 속도를 버리기로 한 순간, 그때까지 화면 속도로 쌓은 리드를 기기 거리 기준으로 다시 맞춘다.
   *
   * 파워가 틀린 기기는 판정이 나기까지(6~10초) 화면 속도가 엉터리다 — 출발 직후라면 거의 0이라
   * 그 사이 페이스 보트가 20~30m 앞서 버리고, 그 손해가 세션 끝까지 남는다. 이런 기기는 거리가 믿을 값이므로
   * 지금까지의 리드를 (기기 거리 − 페이스 보트가 간 거리)로 바꿔 준다. 이후에는 거리로 잰 속도를 적분하므로 이어진다.
   */
  private rebaseLeadToDeviceDistance() {
    if (this.phase !== 'running') return
    // 화면 거리는 엉터리 속도 탓에 기기 거리보다 몇 m 뒤처져 있다 — 기기가 보고한 거리를 기준으로 삼는다
    const travelled = this.boat.deviceTravelled ?? this.boat.distance
    const paceTravelled = this.speedDistance - this.lead
    this.speedDistance = travelled
    this.chaseDistance = travelled
    this.lead = travelled - paceTravelled
    this.paceDistance = this.boat.distance - this.lead
    // 화면 속도도 거리로 잰 값으로 바로 옮긴다. 관성으로 천천히 올리면 그동안(τ·Δv ≈ 5m) 또 뒤처진다
    if (this.windowSpeed !== null) this.boat.speed = this.windowSpeed
  }

  /**
   * 같은 기기로 앞선 레이스에서 페이스를 못 믿는다고 판정했으면 그 판정을 물려받는다.
   * 세션은 레이스마다 새로 만들어지므로, 안 물려주면 매번 처음 6~10초를 엉터리 페이스로 시작한다.
   * 물려받은 뒤에도 페이스가 거리와 다시 맞아 들어가면 평소 규칙대로 되돌린다.
   */
  presetPaceDistrust(distrusted: boolean) {
    this.paceDistrusted = distrusted
    this.paceMismatchMs = 0
    this.paceAgreeMs = 0
  }

  /**
   * 카운트다운이 끝났다. 첫 스트로크가 들어올 때까지 시계·페이스 보트·고스트가 기다린다.
   * 카운트다운 마지막 몇 초 안에 스트로크를 완료했다면 이미 젓는 중이니 바로 출발한다.
   * (붙들고 있는 옛 페이스 값이나 관성으로 도는 플라이휠은 출발 근거가 아니다.)
   */
  arm() {
    this.start()
    this.phase = 'armed'
    const last = this.lastSample
    this.armStrokeCount = this.lastStrokeCountSeen
    this.armDistance = this.lastDistanceValue
    const [a, b] = this.strokeAdvanceTimes
    if (last && a !== undefined && b !== undefined && last.at - b <= RECENT_STROKE_MS) {
      this.launch(last)
    }
  }

  /** 출발 대기 중인지 */
  get waitingForStroke() { return this.phase === 'armed' }

  finish() { this.phase = 'finished' }

  /**
   * 첫 스트로크가 들어왔다. 출발선은 지금 이 샘플의 기기 거리다.
   * 대기 중에는 보트를 0에 붙들어 뒀으므로 출발 순간 화면이 튀지 않는다.
   */
  private launch(s: RowerSample) {
    this.phase = 'running'
    this.boat.reset()
    // 카운트다운 중 이미 리듬을 타서 arm()과 동시에 출발하는 경로에서도 플레이어와
    // 페이스 보트가 같은 관성으로 출발해야 한다. 분할 알림이면 직전 유효 속도를 쓴다.
    const v0 = this.paceDistrusted
      ? (this.windowSpeed ?? 0)
      : (this.sampleSpeed(s) ?? this.lastReportedSpeed ?? 0)
    // 다른 자인 기기는 물 위의 속도를 따로 준다 — 창이 아직 없으면 화면 속도에 배율을 곱한 값
    const motion0 = this.scaled ? (this.windowSpeed ?? v0 * this.scaleValue) : undefined
    this.boat.onSample(s.totalDistance ?? null, v0, motion0)
    // 페이스 보트는 출발선에서 곧바로 목표 속도다. 내 화면 속도도 0에서 관성으로 올리지 않고 첫 샘플 속도로 시작해야
    // 출발하자마자 τ·v ≈ 3m를 잃고 시작하지 않는다 (gap은 화면 속도의 적분이다).
    this.boat.snapSpeed(v0, motion0)
    this.startCycles = this.stroke.cycles
    if (this.armStrokeCount !== null) this.startStrokeCount = this.armStrokeCount
  }

  /**
   * 샘플이 말하는 속도. 페이스가 있으면 페이스, 없으면 파워에서. 둘 다 없거나
   * 값이 그럴듯하지 않으면(잘못 파싱된 패킷, 0xFFFF 센티널) null.
   */
  private sampleSpeed(s: RowerSample): number | null {
    const pace = s.instantaneousPace
    if (pace !== undefined && pace >= PACE_MIN && pace <= PACE_MAX) return splitToSpeed(pace)
    // 페이스가 없거나 못 믿을 값(0xFFFF '없음' 센티널 포함)이면 파워로 넘어간다
    const power = s.instantaneousPower
    if (power !== undefined && power > 0 && power <= POWER_MAX) return powerToSpeed(power)
    return null
  }

  /**
   * 거리 증가분으로 구한 속도. 직전에 거리가 바뀐 샘플과 비교한다 — 스트로크마다 한 번만
   * 거리를 갱신하는 콘솔도 있어 창이 몇 초씩 벌어질 수 있다. 그럴듯한 범위 밖이면 null.
   */
  private speedFromDistance(s: RowerSample): number | null {
    const distance = s.totalDistance
    if (distance === undefined) return null
    if (
      this.distanceSpeedAt === null || this.distanceSpeedValue === null
      || s.at <= this.distanceSpeedAt || distance < this.distanceSpeedValue
    ) {
      this.distanceSpeedAt = s.at
      this.distanceSpeedValue = distance
      return null
    }
    const dt = (s.at - this.distanceSpeedAt) / 1000
    // 5Hz 타이머는 실제로 199.xms가 될 수 있다. 그보다 빠른 짧은 간격은 기준을 버리지 않고 누적한다.
    if (dt < 0.15) return null
    const v = (distance - this.distanceSpeedValue) / dt
    this.distanceSpeedAt = s.at
    this.distanceSpeedValue = distance
    if (dt > 15) return null
    const split = speedToSplit(v)
    if (!(split >= PACE_MIN && split <= PACE_MAX)) return null
    return v
  }

  /**
   * 기기가 속도를 명시적으로 "없음"이라고 말했는지 — 보내는 필드는 전부 0(또는 0xFFFF)이고, 하나는 보냈다.
   * 0xFFFF는 uint16 페이스의 '무한대'라 DIY·오픈소스 펌웨어가 대기 중에 흔히 보낸다.
   */
  private reportsZero(s: RowerSample) {
    const pace = s.instantaneousPace
    const paceZero = pace === undefined || pace === 0 || pace > PACE_MAX
    const powerZero = s.instantaneousPower === undefined || s.instantaneousPower === 0
    const any = pace !== undefined || s.instantaneousPower !== undefined
    return any && paceZero && powerZero
  }

  /**
   * 대기 중에 이 샘플이 '젓기 시작했다'를 뜻하는지.
   * 1) arm 이후 스트로크가 완료됐다 — 가장 믿을 만하다 (FTMS 로어는 거의 다 strokeCount를 준다)
   * 2) 속도가 직전보다 확실히 빨라졌다 — 관성은 느려지기만 하고 붙든 값은 그대로다
   * 3) 스트로크도 속도도 안 주는 기기: 거리가 기준보다 2m 넘게 늘었다
   */
  private startsRowing(s: RowerSample, reported: number | null) {
    if (s.strokeCount !== undefined) {
      if (this.armStrokeCount === null || s.strokeCount < this.armStrokeCount) {
        // 기준이 없거나 콘솔이 카운터를 리셋했다 — 여기서부터 기준을 다시 잡는다
        this.armStrokeCount = s.strokeCount
      } else if (s.strokeCount > this.armStrokeCount) {
        return true
      }
    }
    // 직전 속도가 없으면(카운트다운 내내 조용했던 콘솔) 첫 속도가 곧 첫 스트로크다.
    // 붙든 값과 관성은 어차피 대기 중에 직전 속도를 남기므로 이 예외에 걸리지 않는다.
    if (
      reported !== null && reported >= START_SPEED
      && (this.lastReportedSpeed === null || reported > this.lastReportedSpeed + START_ACCEL)
    ) return true
    if (s.totalDistance !== undefined) {
      if (this.armDistance === null || s.totalDistance < this.armDistance - 5) {
        // 콘솔이 새 운동을 시작하며 누적 거리를 0으로 되돌렸다. 옛 기준을 붙들고 있으면
        // 거리만 주는 기기는 이전 누적거리까지 다시 갈 때까지 영원히 출발하지 못한다.
        this.armDistance = s.totalDistance
      } else {
        const moved = s.totalDistance - this.armDistance
        // 스트로크도 속도도 안 주는 기기: 거리가 2m 넘게 늘면 출발
        if (s.strokeCount === undefined && reported === null && moved >= 2) return true
        // 안전망: 스트로크 수가 올라가지 않고 속도도 못 쓰는 기기라도 이만큼 갔으면 젓고 있는 것이다
        if (moved >= ARMED_DISTANCE_FALLBACK) return true
      }
    }
    return false
  }

  /** BLE 연결 상태를 알려준다. 끊겨 있으면 세션 시계가 멈춘다. */
  setLinkDown(down: boolean) { this.linkDown = down }

  /**
   * 데이터가 안 들어와 세션이 멈춰야 하는 상태인지.
   *
   * 연결이 끊긴 경우와, 연결은 살아있는데 패킷이 끊긴 경우 둘 다 잡는다.
   * 후자는 GATT는 유지되는데 알림만 죽는 실제 BLE 실패 모드다.
   */
  get stallReason(): StallReason {
    // 출발 대기 중에도 연결이 끊긴 건 알려야 한다 — 안 그러면 죽은 연결에 대고 노를 젓는다.
    // 데이터 없음은 대기 중엔 한동안 정상일 수 있어(가만히 있으면 조용한 콘솔) 훨씬 길게 기다린다.
    // GATT는 살아 있는데 알림만 죽는 실제 BLE 실패는 그래도 잡아야 한다.
    if (this.phase === 'armed') {
      if (this.linkDown) return 'link'
      if (this.sinceSample > ARMED_QUIET_AFTER) return 'nodata'
      return null
    }
    if (this.phase !== 'running') return null
    if (this.linkDown) return 'link'
    if (this.sinceSample > STALL_AFTER) return 'nodata'
    return null
  }

  /** 지금 코스가 요구하는 속도 배율 */
  get intensity(): number {
    return intensityAt(this.course.profile, this.elapsed)
  }

  /**
   * 페이스 보트와의 차이가 벌어지는 속도 (화면 눈금 m/s).
   * 가운데 막대의 허용 범위(±GAUGE_TOLERANCE초 × paceUnit) 안에서 타면 0이다 — 막대가 "목표 페이스 유지 중"이라고 하는 동안
   * 페이스 보트는 옆에 그대로 있고, 범위를 벗어난 만큼만 벌어진다 (범위 끝에서 끊기지 않게 초과분만 센다).
   */
  private leadRate(v: number): number {
    const pace = this.paceSpeed
    if (!(pace > 0)) return v - pace
    const tol = GAUGE_TOLERANCE * paceUnit(this.baseSplit)
    const target = speedToSplit(pace)
    const fastEdge = splitToSpeed(Math.max(1, target - tol))
    const slowEdge = splitToSpeed(target + tol)
    return v > fastEdge ? v - fastEdge : v < slowEdge ? v - slowEdge : 0
  }

  /** 지금 구간에서 페이스 보트가 내야 할 속도 (m/s) */
  private paceTarget(): number {
    return splitToSpeed(this.baseSplit) * this.intensity
  }

  onSample(s: RowerSample) {
    this.sinceSample = 0
    this.lastSample = s
    this.sampleCount++
    this.firstSampleAt ??= s.at
    this.lastSampleAt = s.at
    const fc = this.fieldCounts
    if (s.instantaneousPace !== undefined) fc.pace++
    if (s.instantaneousPower !== undefined) fc.power++
    if (s.totalDistance !== undefined) fc.dist++
    if (s.strokeCount !== undefined) fc.strokeCount++
    if (s.strokeRate !== undefined) fc.strokeRate++
    if (s.heartRate !== undefined) fc.hr++
    if (s.heartRate !== undefined) {
      this.lastHeartRate = s.heartRate
      this.lastHeartRateAt = s.at
    }

    // 스트로크 완료와 거리 변화는 "아직 움직인다"의 증거다 — 멈춤 판정을 막고 출발 판정을 연다.
    // 비교 상대는 직전 샘플이 아니라 그 필드를 실은 마지막 샘플이다 (분할 알림 콘솔).
    const strokeAdvanced = s.strokeCount !== undefined
      && this.lastStrokeCountSeen !== null && s.strokeCount > this.lastStrokeCountSeen
    if (s.strokeCount !== undefined) this.lastStrokeCountSeen = s.strokeCount
    if (strokeAdvanced) this.strokeAdvanceTimes = [s.at, this.strokeAdvanceTimes[0] ?? -Infinity]
    const distanceChanged = s.totalDistance !== undefined && s.totalDistance !== this.lastDistanceValue
    const distanceAdvanced = s.totalDistance !== undefined
      && this.lastDistanceValue !== null && s.totalDistance > this.lastDistanceValue
    // 페이스도 파워도 안 실어 주는(또는 못 믿을 값만 주는) 기기용 예비 속도: 거리 증가분 / 경과 시간.
    // 거리가 늘었는데 속도가 0이면 배는 패킷마다 끌려가듯 움직이고 스플릿·게이지는 텅 빈다.
    // 창(4초)이 쌓이기 전엔 직전 두 패킷으로, 쌓인 뒤엔 창 평균으로 잰다 — 정수 미터 양자화 떨림을 누른다.
    this.windowSpeed = this.windowedDistanceSpeed(s)
    const pairwiseSpeed = distanceChanged ? this.speedFromDistance(s) : null
    const distanceSpeed = distanceChanged ? (this.windowSpeed ?? pairwiseSpeed) : null
    if (strokeAdvanced || distanceAdvanced) {
      this.zeroSince = null
      this.stoppedForStagnation = false
    }
    if (s.totalDistance !== undefined && s.totalDistance !== this.lastDistanceValue) {
      this.lastDistanceValue = s.totalDistance
      this.lastDistanceChangeAt = s.at
    }

    this.stroke.onSample(s.strokeRate, s.strokeCount, s.at, strokeAdvanced || distanceAdvanced)

    if (s.strokeCount !== undefined && this.startStrokeCount === null) {
      this.startStrokeCount = s.strokeCount
    }

    const reported = this.sampleSpeed(s)
    const paceValid = s.instantaneousPace !== undefined && s.instantaneousPace >= PACE_MIN && s.instantaneousPace <= PACE_MAX
    this.reportedKind = reported === null ? null : paceValid ? 'pace' : 'power'
    this.checkPaceTrust(s, reported)
    if (
      this.stoppedForStagnation && reported !== null && this.lastReportedSpeed !== null
      && reported > this.lastReportedSpeed + START_ACCEL
    ) {
      // 거리/카운트 패킷보다 새 페이스가 먼저 오는 분할 알림도 있다. 붙든 값과 달리
      // 확실히 빨라진 속도는 다시 젓기 시작했다는 증거이므로 정지 latch를 푼다.
      this.stoppedForStagnation = false
    }
    let speed: number
    let explicitlyStopped = false
    if (reported !== null && (paceValid || !this.paceDistrusted)) {
      // 기기 페이스를 그대로 쓴다 — 콘솔에 보이는 숫자와 같아야 "속도대로 가는데"가 성립한다.
      // 거리와 몇 배 어긋나도 그대로다: 그 어긋남은 배율(paceScale)이 받는다
      speed = reported
      this.zeroSince = null
      this.speedSource = paceValid ? 'pace' : 'power'
    } else if (distanceSpeed !== null) {
      // 다른 자인 기기에서 페이스가 잠깐 빠지면, 거리로 잰 속도를 화면 페이스의 자로 옮겨 잇는다 — 안 그러면 8:00이던 숫자가 1:39로 튄다
      speed = this.scaled ? distanceSpeed / this.scaleValue : distanceSpeed
      this.zeroSince = null
      this.speedSource = 'distance'
    } else if (this.reportsZero(s) && !strokeAdvanced && !distanceAdvanced) {
      // 기기가 명시적으로 "0"이라고 말했다. 충분히 오래 이어지면 정말 멈춘 것이다.
      // 예전엔 이 경우 마지막 속도를 그대로 유지해서 노를 놓아도 배가 영원히 미끄러졌다.
      this.zeroSince ??= s.at
      explicitlyStopped = s.at - this.zeroSince >= STOP_AFTER_ZERO_MS
      speed = explicitlyStopped ? 0 : this.boat.speed
    } else {
      // 페이스·파워를 안 실은 패킷(분할 알림)이거나 값이 이상한 경우 — 아는 게 없으니 유지한다.
      // zeroSince는 건드리지 않는다: 0을 실은 패킷과 안 실은 패킷이 번갈아 와도 0은 이어지는 중이다.
      speed = this.boat.speed
    }
    // 마지막 값을 붙들고 보내는 기기(PM5)는 0을 보내지 않는다. 거리가 멈춘 게 유일한 신호다.
    // 스트로크마다 한 번만 거리를 갱신하는 콘솔은 스트로크 주기만큼 기다려 준다.
    const strokeWindow = this.stroke.spm > 1 ? 1.5 * 60000 / this.stroke.spm : STAGNANT_DISTANCE_MS
    const stagnantWindow = Math.max(STAGNANT_DISTANCE_MS, strokeWindow)
    const lastStroke = this.strokeAdvanceTimes[0]
    if (
      this.phase === 'running'
      && s.totalDistance !== undefined && this.lastDistanceValue !== null && !strokeAdvanced
      && s.at - this.lastDistanceChangeAt >= stagnantWindow
      && (lastStroke === undefined || s.at - lastStroke >= stagnantWindow)
      && this.boat.speed > 0.05
    ) {
      this.stoppedForStagnation = true
    }
    if (this.stoppedForStagnation) speed = 0
    if (explicitlyStopped || this.stoppedForStagnation) {
      this.stroke.coast()
      this.lastPower = 0
    } else if (s.instantaneousPower !== undefined) {
      this.lastPower = s.instantaneousPower
    }

    // 물 위의 속도: 다른 자인 기기는 거리로 잰 속도로 배를 민다. 이번 샘플에 거리가 안 바뀌었으면 가던 속도를 잇는다
    const stopped = explicitlyStopped || this.stoppedForStagnation
    const motion = this.scaled ? (stopped ? 0 : distanceSpeed ?? this.boat.worldSpeed) : undefined
    if (this.phase === 'armed') {
      if (this.startsRowing(s, reported)) {
        this.launch(s)
        this.boat.onSample(s.totalDistance ?? null, speed, motion)
      } else {
        // 대기 중엔 보트를 출발선에 붙들어 둔다 — 관성으로 도는 플라이휠 때문에 풍경이 흐르면 안 된다
        // 콘솔이 마지막 strokeRate를 붙들고 있어도 아바타가 혼자 계속 젓지 않게 함께 멈춘다.
        this.stroke.coast()
        this.boat.onSample(null, 0)
      }
    } else {
      // 출발 직후 첫 유효 속도는 관성 없이 바로 쓴다 — 0에서 올리면 τ·v ≈ 3~5m를 잃고 시작한다 (launch()와 같은 이유)
      if (this.speedDistance === 0 && this.boat.speed === 0 && speed > 0) this.boat.snapSpeed(speed, motion)
      this.boat.onSample(s.totalDistance ?? null, speed, motion)
    }
    // 한 번의 0 패킷만으로 기준 속도를 0으로 낮추면, 분할 알림에서 `power: 0` 뒤에
    // 붙들린 pace 패킷이 오는 것만으로도 새 가속으로 오판한다. 충분히 오래 0이 이어져
    // 실제 정지로 확정됐을 때만 0을 기준으로 삼는다.
    this.lastReportedSpeed = reported !== null ? reported : explicitlyStopped ? 0 : this.lastReportedSpeed
    if (s.strokeRate === undefined && s.strokeCount === undefined) {
      // 레이트를 지어낼 때는 물 위의 속도로 본다 (화면 페이스가 8:00인 콘솔의 화면 속도는 1 m/s 남짓이다)
      this.feedStrokeFallback(s, motion ?? speed, distanceChanged, strokeAdvanced || distanceAdvanced, stopped)
    }
  }

  update(dt: number) {
    this.stroke.update(dt)

    if (this.phase !== 'running') {
      // 대기 중에도 조용한 시간은 센다 — 알림이 죽은 연결을 알아채야 한다
      if (this.phase === 'armed') this.sinceSample += dt
      this.boat.update(dt)
      return
    }

    this.sinceSample += dt

    // 데이터가 없으면 시계를 세운다. 젓지 못한 시간을 기록에 넣을 수는 없다.
    // 보트와 아바타는 계속 갱신해서 자연스럽게 멈추도록 둔다.
    if (this.stallReason !== null) {
      this.boat.update(dt)
      return
    }

    this.elapsed += dt
    this.boat.update(dt)
    // 페이스 보트는 구간 강도에 따라 빨라졌다 느려진다. 출발은 start()에서 이미 목표 속도로 맞춰 뒀다.
    this.paceSpeed += (this.paceTarget() - this.paceSpeed) * (1 - Math.exp(-dt / PACE_INERTIA_SEC))
    // 차이는 화면 속도와 페이스 보트 속도의 차이를 적분한다 — 화면이 목표라고 하면 페이스 보트는 옆에 있다.
    // 페이스 보트의 절대 위치는 내 (기기) 거리에서 리드를 뺀 자리라 결승선·구간 경계와 같은 공간에 있다.
    // 페이스 눈금이 거리와 다른 기기에서는 그 차이에 배율을 곱해 물 위의 m로 옮긴다 (같은 자면 1배)
    const v = this.boat.speed
    this.speedDistance += v * dt
    this.refreshScale()
    const k = this.paceScale
    this.chaseDistance += k * v * dt
    this.lead += k * this.leadRate(v) * dt
    this.paceDistance = this.boat.distance - this.lead
    // 상어·라이벌은 페이스 보트와 같은 목표 속도를 기준으로, 내 화면 속도 적분 거리를 쫓는다 — 구간 강도가 그대로 먹는다
    if (this.shark) this.modeEvents.push(...this.shark.update(dt, this.elapsed, k * this.paceTarget(), this.chaseDistance))
    if (this.rival) this.modeEvents.push(...this.rival.update(dt, this.elapsed, k * this.paceTarget(), this.chaseDistance))
    // 레가타의 배들은 코스 진행률에 따라 자리를 옮긴다 — 연장 중에는 결승선의 자리를 지킨 채 목표 속도로 간다
    if (this.regatta) {
      const progress = Math.min(1, this.elapsed / this.course.durationSec)
      const events = this.regatta.update(dt, this.elapsed, k * this.paceTarget(), this.chaseDistance, progress)
      // 목표를 아직 재는 중(자동 맞춤 전)의 순위 변화는 알리지 않는다 — 맞지 않는 목표로 벌어진 것이고, 맞추면 다시 옆에서 겨룬다
      this.modeEvents.push(...(this.autoPaceAt === null ? events : events.filter(e => e.kind !== 'regatta-rank')))
    }
    // 결투는 끝까지 치를 시간이 남았을 때만 건다. 목표를 아직 재는 중이면 그게 끝난 뒤로 미룬다
    if (this.duel) {
      if (this.autoPaceAt !== null) this.duel.notBefore(this.autoPaceAt + DUEL_AFTER_SYNC_SEC)
      this.modeEvents.push(...this.duel.update(dt, this.elapsed, k * this.paceTarget(), this.chaseDistance, this.durationSec - this.elapsed))
    }

    const sec = Math.floor(this.elapsed)
    if (sec !== this.lastTrackAt) {
      this.lastTrackAt = sec
      const m = this.metrics()
      this.track.push({
        t: sec, d: m.distance, sd: this.speedDistance, split: m.split, spm: m.spm, power: m.power,
        gap: m.gap, hr: m.heartRate ?? 0,
      })
    }

    this.guardScale()

    // 자동 맞춤: 출발 직후를 건너뛴 내 페이스로 기준을 잡는다. 그때 젓고 있지 않았으면 조금 뒤 다시 본다
    if (this.autoPaceAt !== null && this.elapsed >= this.autoPaceAt) {
      const synced = this.syncPace(PACE_SYNC_WINDOW_SEC, AUTO_PACE_SKIP_SEC, 'calibrate')
      if (synced) {
        this.autoPaceAt = null
        this.pendingPaceSync = synced
      } else {
        this.autoPaceAt = this.elapsed + AUTO_PACE_RETRY_SEC <= AUTO_PACE_GIVE_UP_SEC ? this.elapsed + AUTO_PACE_RETRY_SEC : null
      }
    }

    // 따라오기: 페이스 보트가 화면 밖으로 벌어지면 내 페이스에 다시 맞춘다 (첫 자동 맞춤이 끝난 뒤부터, 끝나기 직전은 빼고).
    // 돌아본 구간에 쉬어서 페이스를 못 쟀으면, 다시 젓기 시작한 뒤에 자리만 옆으로 옮긴다.
    // 결투에서는 스프린트가 섞이지 않은 구간으로만 잰다 — 스프린트 페이스가 목표가 되면 다음 도전자는 그보다도 빠르다
    if (
      this.followPace && this.autoPaceAt === null && Math.abs(this.lead) >= PACE_FOLLOW_GAP_M
      && this.elapsed >= this.nextFollowAt && this.durationSec - this.elapsed > PACE_FOLLOW_QUIET_END_SEC
      && (!this.duel || this.duel.calmFor(this.elapsed, PACE_SYNC_WINDOW_SEC))
    ) {
      const synced = this.syncPace(PACE_SYNC_WINDOW_SEC, 0, 'follow') ?? this.rejoinPace()
      if (synced) this.pendingPaceSync = synced
      else this.nextFollowAt = this.elapsed + PACE_FOLLOW_RETRY_SEC
      // 목표가 바뀌었으면 다음 도전자는 그 알림이 지나간 뒤에 온다 (자동 맞춤 때와 같다)
      if (synced && synced.split !== null) this.duel?.notBefore(this.elapsed + DUEL_AFTER_SYNC_SEC)
    }

    if (this.elapsed >= this.durationSec) {
      if (this.holdAtEnd) this.reachedEnd = true
      else this.finish()
    }
  }

  /**
   * 세션을 sec초 늘린다 ("10분 더"). 구간 강도는 코스 프로파일이 그대로 이어진다
   * (스테디는 그대로, 인터벌은 패턴이 반복되고, 빌드는 마지막 강도를 유지한다).
   */
  extend(sec: number) {
    if (this.phase === 'finished' || !(sec > 0)) return
    this.durationSec += sec
    this.extensions++
    this.reachedEnd = false
    // 남은 시간이 모자라 미뤄 둔 도전자는 시간이 늘어난 바로 그 순간에 올 수 있다 — '완주' 알림이 지나간 뒤에 오게 한다
    this.duel?.notBefore(this.elapsed + DUEL_AFTER_SYNC_SEC)
  }

  /** 진단 로그용: 받은 샘플 수, 평균 주기(Hz), 필드별 횟수 */
  diagnostics(): { samples: number; hz: number; fields: Record<string, number> } {
    const span = this.firstSampleAt !== null && this.lastSampleAt !== null ? (this.lastSampleAt - this.firstSampleAt) / 1000 : 0
    return {
      samples: this.sampleCount,
      hz: span > 0 ? (this.sampleCount - 1) / span : 0,
      fields: { ...this.fieldCounts },
    }
  }

  /** 특정 시점의 구간 이름 — 다음 구간 예고에 쓴다 */
  stepLabelAt(t: number): string {
    return stepAt(this.course.profile, t).label
  }

  /**
   * [from, to] 구간의 실제 성적. 5분 체크포인트 피드백에 쓴다.
   * 기록이 부족하면 null.
   */
  windowStats(from: number, to: number): WindowStats | null {
    const inRange = this.track.filter(x => x.t >= from && x.t <= to)
    if (inRange.length < 5) return null
    const first = inRange[0]!, lastRow = inRange[inRange.length - 1]!
    const seconds = lastRow.t - first.t
    // 화면 속도 적분 거리 — 피드백의 '최근 5분 스플릿'이 화면 페이스·페이스 보트 차이와 같은 기준이어야 한다
    const paced = lastRow.sd - first.sd
    if (seconds <= 0 || paced <= 0) return null

    const mean = (f: (x: typeof first) => number) =>
      inRange.reduce((a, x) => a + f(x), 0) / inRange.length

    return {
      split: (seconds / paced) * 500,
      targetSplit: this.baseSplit / meanIntensityBetween(this.course.profile, from, to),
      spm: mean(x => x.spm),
      power: mean(x => x.power),
      // '최근 N m를 저었어요'는 물 위의 거리다
      distance: paced * this.paceScale,
      seconds,
    }
  }

  metrics(): Metrics {
    const d = this.boat.distance
    const split = speedToSplit(this.boat.speed)
    // 평균도 화면 페이스의 평균이다 — 거리로 내면 페이스 눈금이 다른 기기에서 화면(8:00)과 딴 숫자(1:38)가 된다
    const avgSplit = this.elapsed > 0 && this.speedDistance > 0 ? (this.elapsed / this.speedDistance) * 500 : Infinity
    const k = this.paceScale
    const sc = this.lastSample?.strokeCount
    const intensity = this.intensity
    const ghostDistance = this.ghost ? this.ghost.distanceAt(this.elapsed) : null
    const step = stepAt(this.course.profile, this.elapsed)
    const nextStep = nextStepAt(this.course.profile, this.elapsed, this.durationSec)
    return {
      distance: d,
      speed: this.boat.speed,
      worldSpeed: this.boat.worldSpeed,
      elapsed: this.elapsed,
      remaining: Math.max(0, this.durationSec - this.elapsed),
      split,
      avgSplit,
      spm: this.stroke.spm,
      power: this.lastPower,
      // 스트로크 수를 안 보내는 기기는 노 젓는 위상이 캐치를 지난 횟수로 센다 (예전엔 0으로 남았다)
      strokeCount: sc !== undefined && this.startStrokeCount !== null
        ? sc - this.startStrokeCount
        : this.fieldCounts.strokeCount === 0 && this.phase !== 'idle' && this.phase !== 'armed' ? Math.max(0, this.stroke.cycles - this.startCycles) : 0,
      heartRate: this.heartRate(),
      calories: this.lastSample?.totalEnergy,
      gap: d - this.paceDistance,
      gapTotal: this.leadBanked + (d - this.paceDistance),
      paceFollows: this.followPace,
      paceSpeed: k * this.paceSpeed,
      progress: Math.min(1, this.elapsed / this.durationSec),
      targetSplit: this.baseSplit / intensity,
      baseSplit: this.baseSplit,
      paceUnit: paceUnit(this.baseSplit),
      paceScale: k,
      paceScaled: this.scaled,
      step,
      nextStep,
      nextTargetSplit: nextStep ? this.baseSplit / nextStep.intensity : null,
      boundaryAlong: step.remaining === null || nextStep === null
        ? null
        : this.paceDistance + this.paceAhead(step.remaining) - d,
      intensity,
      stalled: this.stallReason !== null,
      stallReason: this.stallReason,
      ghostDistance,
      ghostGap: ghostDistance === null ? null : d - ghostDistance,
      speedSource: this.speedSource,
      paceDistrusted: this.paceDistrusted,
      mode: this.mode,
      shark: this.shark ? this.shark.view(this.chaseDistance) : null,
      rival: this.rival ? this.rival.view(this.chaseDistance) : null,
      regatta: this.regatta ? this.regatta.view(this.chaseDistance) : null,
      duel: this.duel ? this.duel.view(this.chaseDistance) : null,
    }
  }

  /**
   * 심박: 따로 연결한 센서가 있으면 그 값, 없으면 로잉머신 FTMS 필드.
   * 둘 다 마지막 샘플 시각 기준으로 HEART_RATE_STALE_MS 안에 들어온 값만 쓴다 — 벨트가 빠지면 숫자가 굳지 않고 사라진다.
   */
  private heartRate(): number | undefined {
    const now = this.lastSample?.at
    const external = this.externalHeartRate
    if (external && (now === undefined || now - external.at <= HEART_RATE_STALE_MS)) return external.bpm
    if (this.lastHeartRateAt !== undefined && (now ?? this.lastHeartRateAt) - this.lastHeartRateAt <= HEART_RATE_STALE_MS) {
      return this.lastHeartRate
    }
    return undefined
  }
}
