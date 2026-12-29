import type { RowingMetronome } from './metronome'

/**
 * 상황 알림음 + 음성 안내.
 *
 * 노를 젓는 동안에는 화면을 계속 볼 수 없다. 구간 전환·피드백·연결 끊김을 소리로 알린다.
 * 스트로크마다 울리는 메트로놈과는 역할이 다르지만 **오디오 그래프와 음소거 상태는 공유한다**
 * — 컨텍스트를 따로 만들면 iOS에서 한쪽이 잠기고, 음소거 버튼도 두 개가 되어버린다.
 */
export class AudioCues {
  private speechPrimed = false

  constructor(private host: RowingMetronome) {}

  /** ⚠️ 사용자 제스처 안에서. 메트로놈 unlock()과 같은 자리에서 부른다. */
  primeSpeech() {
    if (this.speechPrimed || !('speechSynthesis' in window)) return
    try {
      // iOS는 제스처 안에서 한 번 발화해야 이후 speak()가 먹는다
      const u = new SpeechSynthesisUtterance(' ')
      u.volume = 0
      window.speechSynthesis.speak(u)
      this.speechPrimed = true
    } catch { /* 소리가 없어도 운동은 굴러가야 한다 */ }
  }

  // ── 상황별 큐 ────────────────────────────────────────────

  countdown() { this.tone(660, 0.12, 0.5) }

  go() {
    this.tone(880, 0.16, 0.6)
    this.tone(1320, 0.26, 0.45, 0.09)
    this.say('시작')
  }

  /** 첫 스트로크가 들어와 페이스 보트가 출발할 때. '시작'을 또 말하면 두 번 시작하는 것 같아 소리만 낸다. */
  launch() {
    this.tone(660, 0.1, 0.5)
    this.tone(990, 0.2, 0.5, 0.08)
  }

  /** @param harder 더 빡세지는 구간이면 올라가는 음, 아니면 내려가는 음 */
  segment(label: string, harder: boolean) {
    if (harder) {
      this.tone(520, 0.10, 0.5)
      this.tone(790, 0.16, 0.5, 0.09)
    } else {
      this.tone(620, 0.10, 0.45)
      this.tone(415, 0.20, 0.45, 0.09)
    }
    this.say(label)
  }

  finish() {
    this.tone(660, 0.16, 0.55)
    this.tone(880, 0.16, 0.55, 0.15)
    this.tone(1180, 0.42, 0.55, 0.30)
    this.say('완주했습니다', 0.7)
  }

  linkLost() {
    this.tone(320, 0.22, 0.55)
    this.tone(225, 0.32, 0.55, 0.18)
    this.say('연결이 끊겼습니다')
  }

  linkBack() {
    this.tone(600, 0.10, 0.5)
    this.tone(900, 0.16, 0.5, 0.09)
    this.say('다시 연결됐습니다')
  }

  // ── 플레이 모드 ─────────────────────────────────────────

  /** 상어가 몇 초 뒤 덮친다 — 낮은 두 음이 바짝 붙는다 */
  sharkWarn() {
    this.tone(110, 0.22, 0.6)
    this.tone(124, 0.26, 0.6, 0.28)
    this.say('상어가 다가옵니다')
  }

  /** 지금 덮치는 중 — 세 음이 빠르게 올라간다 */
  sharkSurge() {
    this.tone(150, 0.10, 0.55)
    this.tone(190, 0.10, 0.55, 0.11)
    this.tone(240, 0.16, 0.55, 0.22)
  }

  /** 물렸다 */
  sharkBite() {
    this.tone(90, 0.36, 0.7)
    this.tone(70, 0.5, 0.6, 0.16)
    this.say('잡혔습니다')
  }

  /** 라이벌이 추월당하지 않으려고 버틴다. @param subject 조사까지 붙인 이름 ('강변의 노장이') */
  rivalContest(subject: string) {
    this.tone(500, 0.10, 0.5)
    this.tone(500, 0.10, 0.5, 0.14)
    this.say(`${subject} 버팁니다`)
  }

  /** 추월! */
  overtake(passed: number) {
    this.tone(660, 0.12, 0.55)
    this.tone(880, 0.12, 0.55, 0.12)
    this.tone(1320, 0.3, 0.55, 0.24)
    this.say(`추월! ${passed}명째`)
  }

  /** 레가타: 한 척을 제치고 순위가 올랐다 — 두 음이 올라간다 */
  rankUp(rank: number) {
    this.tone(660, 0.12, 0.55)
    this.tone(990, 0.24, 0.55, 0.12)
    this.say(`${rank}위`)
  }

  /** 레가타: 한 척에게 따라잡혀 순위가 내려갔다 — 두 음이 내려간다 */
  rankDown(rank: number) {
    this.tone(420, 0.14, 0.5)
    this.tone(300, 0.26, 0.5, 0.14)
    this.say(`${rank}위`)
  }

  /** 레가타: 막판 스퍼트형 배가 속도를 올린다. @param subject 조사까지 붙인 이름 ('추격자가') */
  fleetSurge(subject: string) {
    this.tone(500, 0.10, 0.5)
    this.tone(500, 0.10, 0.5, 0.14)
    this.say(`${subject} 스퍼트를 시작합니다`)
  }

  /** 결투: 도전자가 뒤에서 올라온다 — 같은 음 셋이 다가온다 */
  duelReady() {
    this.tone(440, 0.09, 0.45)
    this.tone(440, 0.09, 0.5, 0.16)
    this.tone(440, 0.09, 0.55, 0.32)
    this.say('도전자가 나타났습니다')
  }

  /** 결투 시작 — 출발 신호처럼 길게 한 음 */
  duelGo() {
    this.tone(880, 0.42, 0.6)
    this.say('출발')
  }

  /** 결투에서 이겼다 */
  duelWon(wins: number) {
    this.tone(660, 0.12, 0.55)
    this.tone(880, 0.12, 0.55, 0.12)
    this.tone(1320, 0.3, 0.55, 0.24)
    this.say(`승리! ${wins}승`)
  }

  /** 결투에서 졌다 — 꾸짖지 않는 낮은 두 음 */
  duelLost() {
    this.tone(330, 0.16, 0.5)
    this.tone(262, 0.3, 0.5, 0.16)
    this.say('아쉽습니다')
  }

  /** 음소거 시 진행 중인 발화를 즉시 끊는다 */
  stopSpeech() {
    try { window.speechSynthesis?.cancel() } catch { /* 무시 */ }
  }

  // ── 저수준 ───────────────────────────────────────────────

  private tone(freq: number, dur: number, gain: number, delay = 0) {
    if (this.host.isMuted) return
    const nodes = this.host.audioNodes
    if (!nodes) return
    try {
      const { ctx, master } = nodes
      const t0 = ctx.currentTime + delay
      const osc = ctx.createOscillator()
      const g = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t0)
      // 앞뒤를 부드럽게 열고 닫아야 딸깍 소리가 안 난다
      g.gain.setValueAtTime(0.0001, t0)
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012)
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
      osc.connect(g)
      g.connect(master)
      osc.start(t0)
      osc.stop(t0 + dur + 0.02)
    } catch { /* 무시 */ }
  }

  private say(text: string, delaySec = 0.2) {
    if (this.host.isMuted || !text) return
    if (!('speechSynthesis' in window)) return
    window.setTimeout(() => {
      if (this.host.isMuted) return       // 대기 중에 음소거됐을 수 있다
      try {
        const u = new SpeechSynthesisUtterance(text)
        u.lang = 'ko-KR'
        u.rate = 1.05
        window.speechSynthesis.speak(u)
      } catch { /* 무시 */ }
    }, delaySec * 1000)
  }
}
