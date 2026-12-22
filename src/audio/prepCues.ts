import type { RowingMetronome } from './metronome'

/**
 * 로잉 전 운동의 소리 — 횟수마다 '똑', 열 번째마다 두 음, 끝나기 3·2·1초 전 삑, 동작 시작·휴식·완료.
 * 음성은 쓰지 않는다. 메트로놈의 오디오 그래프와 음소거 상태를 같이 쓴다 (컨텍스트를 따로 만들면 iOS에서 한쪽이 잠긴다).
 */
export class PrepCues {
  constructor(private host: RowingMetronome) {}

  /** 횟수 하나. 열 번째마다, 그리고 마지막 하나는 다르게 울린다 — 화면을 안 봐도 어디쯤인지 안다 */
  rep(count: number, total: number) {
    if (count >= total) {
      this.tone(880, 0.09, 0.5)
      this.tone(1320, 0.22, 0.5, 0.09)
    } else if (count % 10 === 0) {
      this.tone(700, 0.06, 0.5)
      this.tone(1050, 0.12, 0.45, 0.07)
    } else {
      this.tone(700, 0.05, 0.42)
    }
  }

  /** 버티기·휴식이 끝나기 3·2·1초 전 */
  countdown() { this.tone(660, 0.1, 0.45) }

  /** 동작 시작 — 올라가는 두 음 */
  go() {
    this.tone(660, 0.1, 0.5)
    this.tone(990, 0.2, 0.5, 0.1)
  }

  /** 휴식 시작 — 내려가는 두 음 */
  rest() {
    this.tone(620, 0.1, 0.4)
    this.tone(415, 0.22, 0.4, 0.1)
  }

  /** 전부 끝 */
  done() {
    this.tone(523, 0.12, 0.5)
    this.tone(659, 0.12, 0.5, 0.11)
    this.tone(784, 0.12, 0.5, 0.22)
    this.tone(1046, 0.4, 0.5, 0.33)
  }

  private tone(freq: number, dur: number, gain: number, delay = 0) {
    if (this.host.isMuted) return
    const nodes = this.host.audioNodes
    if (!nodes) return
    try {
      const { ctx, master } = nodes
      const t0 = ctx.currentTime + delay
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, t0)
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
      osc.connect(g)
      g.connect(master)
      osc.start(t0)
      osc.stop(t0 + dur + 0.02)
      osc.onended = () => { try { osc.disconnect(); g.disconnect() } catch { /* 무시 */ } }
    } catch { /* 소리가 없어도 운동은 굴러간다 */ }
  }
}
