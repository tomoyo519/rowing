/**
 * Concept2 표준 관계식: P = 2.80 / t³  (t = 초/미터)
 * 실내 로잉계에서 파워↔페이스 변환의 사실상 표준이라 이걸 쓴다.
 */
export const C2_K = 2.80

/** watts → m/s */
export function powerToSpeed(watts: number): number {
  if (watts <= 0) return 0
  return Math.cbrt(watts / C2_K)
}

/** m/s → 500m 스플릿(초) */
export function speedToSplit(mps: number): number {
  return mps > 0.05 ? 500 / mps : Infinity
}

/** 500m 스플릿(초) → m/s */
export function splitToSpeed(split: number): number {
  return split > 0 ? 500 / split : 0
}

/** 500m 스플릿(초) → watts */
export function splitToPower(split: number): number {
  const t = split / 500
  return t > 0 ? C2_K / (t * t * t) : 0
}

/**
 * 페이스로 적는 가장 느린 값 (초/500m) — 30:00. 이보다 느리면 젓는 게 아니다.
 * 예전엔 10:00이었는데, 페이스를 5~10분대로 보내는 콘솔(EXCIDER ER)에서는 평소 값이 그 선을 넘나들어 숫자가 사라졌다.
 * 레이스 화면은 목표가 빠른 기기에서 여전히 10:00에서 끊는다 (raceHud.ts — 멈출 때 스쳐 가는 숫자를 보이지 않으려고).
 */
export const SPLIT_DISPLAY_MAX = 1800

export function formatSplit(sec: number): string {
  if (!isFinite(sec) || sec <= 0 || sec > SPLIT_DISPLAY_MAX) return '--:--'
  const m = Math.floor(sec / 60)
  const s = sec - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

/** 페이스 티어 라벨용 — 소수점 없이 mm:ss */
export function formatSplitShort(sec: number): string {
  // 거의 멈춘 속도에서 나오는 138:53 같은 숫자는 페이스가 아니다
  if (!isFinite(sec) || sec <= 0 || sec > SPLIT_DISPLAY_MAX) return '--:--'
  // 먼저 초로 반올림한다 — 2:59.6이 '2:60'으로 적히지 않게
  const whole = Math.round(sec)
  const m = Math.floor(whole / 60)
  return `${m}:${String(whole - m * 60).padStart(2, '0')}`
}

export function formatClock(sec: number): string {
  if (!isFinite(sec) || sec < 0) return '00:00'
  const m = Math.floor(sec / 60)
  const s = Math.floor(sec - m * 60)
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

/**
 * 보트 위치 추정기.
 *
 * FTMS notification은 1~2Hz로만 오는데 화면은 60fps다. 그 사이를 속도로 외삽(dead reckoning)하고,
 * 새 패킷이 오면 기기가 보고한 거리 쪽으로 부드럽게 수렴시킨다.
 * 기기 거리를 그대로 쓰면 뚝뚝 끊기고, 순수 적분만 하면 실제 머신과 어긋난다.
 */
/**
 * 보트 속도의 관성 (초). 기기의 순간 페이스는 한 스트로크 안에서 드라이브 때 빨라지고 리커버리 때 크게 처진다
 * (플라이휠 속도를 그대로 보내는 콘솔). 그대로 따라가면 "수욱 갔다가 확 멈추는" 배가 된다.
 * 실제 배는 리커버리에도 물 위를 미끄러진다 — 스트로크 주기(2~3초)보다 조금 짧게 잡아 출렁임만 남긴다.
 */
export const BOAT_SPEED_TAU = 1.6
/**
 * 기기 거리와 화면 거리의 차이를 메우는 시간 (초). 짧으면 거리 패킷마다 배가 끌려간다 —
 * 기기 거리는 정수 미터라 패킷마다 0~1m씩 출렁이고, 그걸 빨리 쫓을수록 배가 울컥인다.
 */
export const BOAT_CORRECT_TAU = 2.5
/**
 * 거리가 마지막으로 바뀐 뒤 이만큼(초)까지만 '그 사이 갔을 거리'를 외삽한다.
 * 스트로크마다 한 번 거리를 올리는 콘솔(저레이트 3.3초 주기)도 덮고, 멈췄을 때 화면이 기기보다 멀리 앞서 나가지 않게 한다.
 */
export const BOAT_MAX_LEAD_SEC = 3.5

export class BoatTracker {
  /** 화면에 그릴 거리 (m) */
  distance = 0
  /**
   * 화면 페이스의 속도 (m/s) — 기기가 보낸 페이스(없으면 파워·거리)를 관성으로 다듬은 값.
   * 스플릿 표시와 페이스 보트 비교는 이 값을 쓴다.
   */
  speed = 0

  private deviceDistance: number | null = null
  private targetSpeed = 0
  /**
   * 물 위를 가는 속도 (m/s)와 그 목표. 페이스와 거리를 다른 자로 재는 기기(game/paceScale.ts)에서만 따로 둔다 —
   * 화면 페이스의 속도로 배를 밀면 풍경이 기기 거리를 못 따라가 스트로크마다 끌려간다. null이면 speed와 같다.
   */
  private motion: number | null = null
  private targetMotion = 0
  /**
   * 세션 시작 시점의 기기 누적 거리.
   * 로잉머신의 totalDistance는 전원을 켠 뒤로 계속 쌓이므로 그대로 쓰면
   * 레이스를 시작하자마자 거리가 그 값으로 점프한다. 시작 시점을 0으로 잡아야 한다.
   */
  private origin: number | null = null
  /**
   * 기기 거리가 마지막으로 바뀐 뒤 흐른 시간 (초) — 외삽에 쓴다.
   * 패킷이 아니라 '거리가 바뀐' 시점부터 센다. 거리는 그대로인 패킷이 올 때마다 0으로 되돌리면
   * 스트로크마다 거리를 올리는 콘솔에서 목표 지점이 제자리에 묶여 배가 리커버리마다 끌려 멈춘다.
   */
  private sinceChange = 0

  /**
   * 출발 뒤 기기가 보고한 거리 (m). 화면 거리(distance)는 이 값을 부드럽게 쫓아가므로 몇 m 늦을 수 있다.
   * 기기가 거리를 안 주면 null.
   */
  get deviceTravelled(): number | null { return this.deviceDistance }

  /** 물 위를 가는 속도 (m/s) — 거리 외삽·물보라·카메라에 쓴다. 따로 받은 적이 없으면 화면 페이스의 속도다 */
  get worldSpeed(): number { return this.motion ?? this.speed }

  /**
   * 새 샘플 수신. 기기가 거리를 안 주면 null을 넘기면 된다.
   * @param motion 물 위를 가는 속도 (m/s). 화면 페이스의 속도와 다를 때만 넘긴다 — 한번 넘기면 그 뒤로 따로 굴린다
   */
  onSample(deviceDistance: number | null, speed: number, motion?: number) {
    this.targetSpeed = speed
    if (motion !== undefined) {
      // 처음 받는 순간엔 관성 없이 바로 쓴다 — 0에서 올리면 그동안 배가 기기 거리에 끌려간다
      if (this.motion === null) this.motion = motion
      this.targetMotion = motion
    } else if (this.motion !== null) {
      // 다시 같은 자가 됐다 — 물 위의 속도가 화면 속도로 관성을 갖고 돌아간다
      this.targetMotion = speed
    }
    if (deviceDistance === null) return

    if (this.origin === null) {
      this.origin = deviceDistance
      this.deviceDistance = 0
      this.distance = 0
      this.sinceChange = 0
      return
    }
    const relative = deviceDistance - this.origin
    if (this.deviceDistance !== null && relative < this.deviceDistance - 5) {
      // 콘솔이 새 운동을 시작해 누적 거리를 리셋했다. 화면 위치를 그대로 이어가도록 기준만 옮긴다.
      this.origin = deviceDistance - this.deviceDistance
    } else if (relative !== this.deviceDistance) {
      this.deviceDistance = relative
      this.sinceChange = 0
    }
  }

  /** 매 프레임 호출. dt 단위는 초. */
  update(dt: number) {
    // 보트 관성: 목표 속도로 지수 수렴 (dt에 무관하게 안정적)
    const k = 1 - Math.exp(-dt / BOAT_SPEED_TAU)
    this.speed += (this.targetSpeed - this.speed) * k
    if (this.motion !== null) this.motion += (this.targetMotion - this.motion) * k
    this.sinceChange += dt
    const v = this.motion ?? this.speed

    if (this.deviceDistance === null) {
      this.distance += v * dt
      return
    }

    // 마지막 거리 변화 이후 흐른 시간만큼 외삽한 값이 '지금 있어야 할 위치'다.
    // 패킷 값을 그대로 쫓아가면 항상 그만큼 뒤처지므로 반드시 외삽분을 포함해야 한다.
    const target = this.deviceDistance + v * Math.min(this.sinceChange, BOAT_MAX_LEAD_SEC)
    const err = target - this.distance

    if (Math.abs(err) > 25) {
      this.distance = target            // 재연결 등으로 크게 벌어지면 즉시 스냅
      return
    }
    // 전진분 + 오차 보정. target도 같은 속도로 움직이므로 정상상태 오차가 남지 않는다.
    // 물 위의 배는 뒤로 가지 않는다 — 앞서 나간 만큼은 기다려서 맞춘다.
    this.distance += Math.max(0, v * dt + err * (1 - Math.exp(-dt / BOAT_CORRECT_TAU)))
  }

  /**
   * 관성 없이 속도를 바로 옮긴다 — 출발 순간처럼 0에서 올리면 그 사이 몇 m를 잃는 때.
   * @param motion 물 위를 가는 속도. 이미 따로 굴리고 있을 때만 쓴다
   */
  snapSpeed(speed: number, motion?: number) {
    this.speed = speed
    if (this.motion !== null && motion !== undefined) this.motion = motion
  }

  reset() {
    this.distance = 0
    this.speed = 0
    this.targetSpeed = 0
    this.motion = null
    this.targetMotion = 0
    this.deviceDistance = null
    this.origin = null
    this.sinceChange = 0
  }
}
