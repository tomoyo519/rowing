import type { RowingMetronome } from './metronome'
import type { CoxTone } from '../game/cox'

/**
 * 콕스·피드백 효과음. 문구는 game/cox.ts·feedback.ts가 정하고 자막으로만 보여 주며, 소리는 여기서 세 가지로 낸다 —
 * 합성 목소리(TTS)는 거슬린다는 피드백으로 뺐다. 메트로놈의 오디오 그래프와 음소거 상태를 같이 쓴다
 * (cues.ts와 같은 이유 — 컨텍스트를 따로 만들면 iOS에서 한쪽이 잠긴다).
 */
export class CoxVoice {
  constructor(private host: RowingMetronome) {}

  /**
   * 잘할 때·중간·못할 때 효과음.
   * - good: 밝게 올라가는 장3화음 아르페지오 (C5 E5 G5 C6) — 칭찬
   * - mid:  같은 높이의 짧은 두 음 (G5 G5) — 안내·예고, 판단 없음
   * - bad:  낮게 내려가는 두 음 (E4 → C4) — 꾸짖지 않는 "다시"
   */
  sfx(tone: CoxTone) {
    switch (tone) {
      case 'good':
        this.tone(523, 0.10, 0.4)
        this.tone(659, 0.10, 0.4, 0.09)
        this.tone(784, 0.12, 0.4, 0.18)
        this.tone(1046, 0.30, 0.42, 0.27)
        break
      case 'mid':
        this.tone(784, 0.07, 0.34)
        this.tone(784, 0.12, 0.34, 0.12)
        break
      case 'bad':
        this.tone(330, 0.14, 0.36)
        this.tone(262, 0.28, 0.34, 0.15)
        break
    }
  }

  /** 콤보 단계 소리 — 단계가 높을수록 음이 올라가고 길어진다 */
  combo(level: number) {
    const base = 520 + level * 90
    this.tone(base, 0.08, 0.4)
    this.tone(base * 1.25, 0.1, 0.4, 0.09)
    if (level >= 2) this.tone(base * 1.5, 0.16, 0.4, 0.18)
    if (level >= 4) this.tone(base * 2, 0.26, 0.4, 0.3)
  }

  /** 콤보가 끊겼다 — 낮게 내려가는 두 음 */
  comboBreak() {
    this.tone(400, 0.1, 0.3)
    this.tone(300, 0.18, 0.3, 0.1)
  }

  /** 파워 구간 시작 — 세 번 울리는 종 */
  zoneStart() {
    for (let i = 0; i < 3; i++) this.tone(880, 0.1, 0.45, i * 0.16)
  }

  zoneResult(success: boolean) {
    if (success) {
      this.tone(660, 0.1, 0.45)
      this.tone(880, 0.1, 0.45, 0.1)
      this.tone(1320, 0.3, 0.45, 0.2)
    } else {
      this.tone(440, 0.14, 0.35)
      this.tone(370, 0.26, 0.35, 0.14)
    }
  }

  /** 체크포인트 통과 — 맑은 한 음 */
  checkpoint(lead: boolean) {
    this.tone(lead ? 1046 : 784, 0.14, 0.4)
    this.tone(lead ? 1318 : 659, 0.2, 0.32, 0.12)
  }

  /** 코인 — 아주 짧은 두 음 */
  coin() {
    this.tone(1760, 0.05, 0.25)
    this.tone(2217, 0.08, 0.25, 0.05)
  }

  /** 심박 부스트 — 올라가는 글리산도 느낌의 네 음 */
  boost() {
    const notes = [523, 659, 784, 1046]
    notes.forEach((f, i) => this.tone(f, 0.12, 0.4, i * 0.07))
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
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
      osc.connect(g)
      g.connect(master)
      osc.start(t0)
      osc.stop(t0 + dur + 0.02)
      osc.onended = () => { try { osc.disconnect(); g.disconnect() } catch { /* 무시 */ } }
    } catch { /* 소리가 없어도 운동은 굴러간다 */ }
  }
}
