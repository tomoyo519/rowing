const MUTE_KEY = 'makeRowing.metronomeMuted'
/** 똑(pull)과 딱(return)의 최대 음량. 마스터 게인(0.85) 뒤에 곱해진다. */
export const CLICK_GAIN_PULL = 0.55
export const CLICK_GAIN_RETURN = 0.38

export type StrokeCue = 'pull' | 'return'

/**
 * 한 스트로크에서 두 시점을 검출한다.
 *
 * - pull: 캐치에서 당기기를 시작할 때
 * - return: 드라이브를 마치고 원위치로 돌아가기 시작할 때
 *
 * update()는 화면 프레임마다 한 번 불린다. 3D가 무거워 프레임이 길어지면 위상이 캐치나 복귀 경계를
 * 한 번에 훌쩍 넘어가므로, "경계 바로 뒤에 도착했는가"가 아니라 "이번 프레임 사이에 경계를 지났는가"로
 * 판단한다. 대신 너무 늦게 알아챈 소리는 박자를 흐리므로 내지 않는다(아래 update의 표).
 *
 * FTMS의 늦은 strokeCount가 예상 캐치 직후 phase를 다시 0으로 보정해도
 * 같은 pull 소리가 두 번 나지 않도록, 사이클 중반을 지난 뒤에만 다음 pull을 허용한다.
 */
export class StrokeCueDetector {
  private previousPhase: number | null = null
  private pullLocked = true
  private returnPlayed = true

  update(phase: number, spm: number, driveFraction: number, active: boolean): StrokeCue | null {
    if (
      !active
      || !Number.isFinite(phase)
      || !Number.isFinite(spm)
      || !Number.isFinite(driveFraction)
      || spm < 6
    ) {
      this.reset()
      return null
    }

    const normalized = ((phase % 1) + 1) % 1
    const recoveryAt = Math.min(0.58, Math.max(0.25, driveFraction))
    if (this.previousPhase === null) {
      this.previousPhase = normalized
      // 운동 도중 소리를 켜도 현재 동작 중간에서 갑자기 울리지 않고 다음 경계부터 맞춘다.
      this.pullLocked = normalized < 0.58
      this.returnPlayed = normalized >= recoveryAt
      return null
    }

    const previous = this.previousPhase
    this.previousPhase = normalized
    let cue: StrokeCue | null = null

    // 위상이 0.12 넘게 뒤로 갔으면 이번 프레임 사이에 캐치(1 → 0)를 지난 것이다.
    // 예전에는 캐치 직후(0.075 미만)에 도착한 프레임만 인정했다. 그래서 프레임이 길면
    // (30spm 기준 0.15초 이상) 그 스트로크의 똑과 딱이 함께 빠졌다 — 0.3초 프레임에서는 절반 가까이 사라졌다.
    // 잠금은 그대로다: 예상 wrap 직후 들어온 늦은 strokeCount 보정(예: 0.18 → 0)은
    // 사이클 후반을 아직 못 봤으므로 잠겨 있어 중복 소리를 내지 않는다.
    const passedCatch = previous - normalized > 0.12
    if (passedCatch && !this.pullLocked) {
      this.pullLocked = true
      // 캐치를 지난 뒤 어디에 도착했는지에 따라 한 가지만 한다.
      //   드라이브 전반      → 똑. 조금 늦었어도 당기는 박자를 잡아 준다.
      //   드라이브 후반      → 똑은 건너뛴다. 딱은 아래 경계 규칙이 제때 낸다.
      //   리커버리 전반      → 복귀 경계까지 넘어왔으므로 딱만 낸다.
      //   리커버리 후반 이후 → 둘 다 너무 늦었다. 이번 스트로크는 조용히 넘긴다.
      if (normalized < recoveryAt / 2) {
        this.returnPlayed = false
        cue = 'pull'
      } else if (normalized < recoveryAt) {
        this.returnPlayed = false
      } else {
        this.returnPlayed = true
        if (normalized < (recoveryAt + 1) / 2) cue = 'return'
      }
    } else if (!this.returnPlayed && normalized >= recoveryAt) {
      // 복귀 경계는 spm을 따라 움직인다. 이전 프레임 위상이 경계 아래였는지까지 따지면, 레이트가 떨어져
      // 경계가 위상 밑으로 내려온 프레임에서 딱을 놓친다. 아직 안 울렸고 지금 경계를 넘어 있으면 낸다.
      this.returnPlayed = true
      cue = 'return'
    }

    // 사이클 후반까지 온 것을 본 뒤에만 다음 pull을 연다. 캐치 처리보다 뒤에 두어야
    // 캐치를 지나 곧장 후반에 도착한 긴 프레임에서도 다음 스트로크가 잠긴 채 남지 않는다.
    if (normalized >= 0.58) this.pullLocked = false

    return cue
  }

  reset() {
    this.previousPhase = null
    this.pullLocked = true
    this.returnPlayed = true
  }
}

/** 실제 로잉 동작에 맞춰 당길 때 `똑`, 돌아갈 때 `딱` 소리를 낸다. */
export class RowingMetronome {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private detector = new StrokeCueDetector()
  private muted = false

  constructor() {
    try { this.muted = localStorage.getItem(MUTE_KEY) === '1' } catch { /* 저장소 미지원 */ }
  }

  get isMuted() { return this.muted }

  /**
   * 이벤트 큐(AudioCues)가 같은 오디오 그래프를 쓰도록 노출한다.
   * 컨텍스트를 두 개 만들면 iOS에서 하나가 잠기는 일이 생긴다.
   */
  get audioNodes(): { ctx: AudioContext; master: GainNode } | null {
    return this.context && this.master ? { ctx: this.context, master: this.master } : null
  }
  get isSupported() { return typeof window !== 'undefined' && 'AudioContext' in window }

  /** iOS의 사용자 제스처 제한 때문에 시작 버튼의 첫 await 전에 호출해야 한다. */
  async unlock(): Promise<boolean> {
    try {
      if (!this.context) {
        this.context = new AudioContext({ latencyHint: 'interactive' })
        this.master = this.context.createGain()
        this.master.gain.value = this.muted ? 0 : 0.85
        this.master.connect(this.context.destination)
      }
      if (this.context.state === 'suspended') await this.context.resume()
      return this.context.state === 'running'
    } catch {
      // 소리가 지원되지 않아도 운동 시작 자체는 절대 막지 않는다.
      return false
    }
  }

  update(phase: number, spm: number, driveFraction: number, active: boolean) {
    const cue = this.detector.update(phase, spm, driveFraction, active)
    if (cue && !this.muted) this.click(cue)
    return cue
  }

  setMuted(muted: boolean) {
    this.muted = muted
    try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0') } catch { /* 저장소 미지원 */ }
    if (this.context && this.master) {
      const now = this.context.currentTime
      this.master.gain.cancelScheduledValues(now)
      this.master.gain.setValueAtTime(this.master.gain.value, now)
      this.master.gain.linearRampToValueAtTime(muted ? 0 : 0.85, now + 0.018)
      if (!muted && this.context.state === 'suspended') void this.context.resume().catch(() => {})
    }
  }

  toggleMuted() {
    this.setMuted(!this.muted)
    return this.muted
  }

  stop() { this.detector.reset() }

  dispose() {
    this.detector.reset()
    void this.context?.close().catch(() => {})
    this.context = null
    this.master = null
  }

  private click(cue: StrokeCue) {
    const context = this.context
    const master = this.master
    if (!context || !master || context.state !== 'running') return

    const now = context.currentTime
    const oscillator = context.createOscillator()
    const envelope = context.createGain()
    const isPull = cue === 'pull'
    const duration = isPull ? 0.07 : 0.042

    oscillator.type = 'triangle'
    // 고정된 두 음높이와 짧은 감쇠를 써서 기존의 `삐융` 같은 전자음 느낌을 없앤다.
    oscillator.frequency.setValueAtTime(isPull ? 520 : 980, now)
    envelope.gain.setValueAtTime(0.0001, now)
    // 로잉머신 팬 소리 위로 들려야 하므로 크게 낸다. 예전 0.13/0.085는 iPad 스피커로는 거의 안 들렸다.
    envelope.gain.exponentialRampToValueAtTime(isPull ? CLICK_GAIN_PULL : CLICK_GAIN_RETURN, now + 0.003)
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration)
    oscillator.connect(envelope)
    envelope.connect(master)
    oscillator.start(now)
    oscillator.stop(now + duration + 0.006)
    oscillator.onended = () => {
      oscillator.disconnect()
      envelope.disconnect()
    }
  }
}
