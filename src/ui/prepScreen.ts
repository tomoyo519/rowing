import {
  buildPrepSteps, isSquatId, prepCoins, prepEstimateSec, PrepRunner, loadPrepTempos, savePrepTempos, savePrepEntry, TEMPO_STEP,
  type PrepEvent, type PrepPlan, type PrepStep, type PrepSummary,
} from '../game/prep'
import { addCoins, loadWallet, saveWallet } from '../game/wallet'
import { formatClock } from '../game/physics'
import type { PrepCues } from '../audio/prepCues'
import { figurePose, PrepFigure } from './prepFigure'

/**
 * 로잉 전 운동 화면 — 스쿼트·코어 안내.
 *
 * 2m 떨어져 스쿼트를 하면서 읽어야 하므로 화면 한가운데 숫자 하나(지금 횟수 또는 남은 초)만 크게 둔다.
 * 횟수는 박자에 맞춰 스스로 올라가고 소리로도 알린다 — 손은 쓰지 않는다. 박자·횟수 보정·일시정지·건너뛰기만 버튼이다.
 * 시간은 main.ts의 프레임 루프가 update(dt)로 흘려 준다. DOM 쓰기는 값이 바뀔 때만 한다.
 */
export interface PrepCallbacks {
  /** 완료 카드에서 '로잉 시작' — 사용자 제스처 안에서 불린다 (오디오 잠금 해제에 필요) */
  onRow(summary: PrepSummary | null): void
  /** 로잉 없이 나간다 */
  onExit(): void
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function stepTitle(step: PrepStep): string {
  if (step.kind === 'reps') return `${step.name} ${step.reps}${isSquatId(step.id) ? '개' : '회'}`
  if (step.kind === 'hold') return `${step.name} ${step.seconds}초`
  return `${step.name} ${step.seconds}초`
}

export class PrepScreen {
  private runner: PrepRunner | null = null
  private cb: PrepCallbacks | null = null
  private text = new Map<string, string>()
  private totalEstimate = 1
  private finished = false
  private summary: PrepSummary | null = null
  private wired = false
  private figure: PrepFigure | null = null
  /** 동작 그림의 숨쉬기 시계 (초) — 일시정지 중에는 멈춘다 */
  private figureTime = 0

  constructor(private readonly cues: PrepCues) {}

  /** 운동이 진행 중인지 (완료 카드가 뜬 뒤에는 false) */
  get active(): boolean { return this.runner !== null && !this.finished }

  private setText(id: string, value: string) {
    if (this.text.get(id) === value) return
    this.text.set(id, value)
    $(id).textContent = value
  }

  private wire() {
    if (this.wired) return
    this.wired = true
    $('prep-pause').addEventListener('click', () => {
      const r = this.runner
      if (!r || this.finished) return
      if (r.paused) r.resume()
      else r.pause()
      this.render()
    })
    $('prep-minus').addEventListener('click', () => this.apply(this.runner?.adjust(-1) ?? []))
    $('prep-plus').addEventListener('click', () => this.apply(this.runner?.adjust(+1) ?? []))
    $('prep-slower').addEventListener('click', () => this.changeTempo(-TEMPO_STEP))
    $('prep-faster').addEventListener('click', () => this.changeTempo(+TEMPO_STEP))
    $('prep-skip').addEventListener('click', () => this.apply(this.runner?.skip() ?? []))
    $('prep-quit').addEventListener('click', () => {
      const r = this.runner
      if (!r || this.finished) return
      this.apply(r.finishNow())
    })
    $('prep-go').addEventListener('click', () => { const cb = this.cb; const s = this.summary; this.close(); cb?.onRow(s) })
    $('prep-end').addEventListener('click', () => { const cb = this.cb; this.close(); cb?.onExit() })
  }

  start(plan: PrepPlan, cb: PrepCallbacks) {
    this.wire()
    const steps = buildPrepSteps(plan)
    this.runner = new PrepRunner(steps, loadPrepTempos())
    this.cb = cb
    this.finished = false
    this.summary = null
    this.text.clear()
    this.totalEstimate = Math.max(1, prepEstimateSec(steps, s => this.runner!.tempoOf(s)))
    $('prep-run').hidden = false
    $('prep-done').hidden = true
    this.apply(this.runner.update(0))
  }

  /** 매 프레임. dt는 실제 흐른 시간(초) */
  update(dt: number) {
    const r = this.runner
    if (!r || this.finished) return
    if (!r.paused) this.figureTime += dt
    this.apply(r.update(dt))
  }

  private changeTempo(delta: number) {
    const r = this.runner
    if (!r || this.finished || r.step?.kind !== 'reps') return
    r.setTempo(r.tempo + delta)
    savePrepTempos(r.tempoOverrides)
    this.render()
  }

  private apply(events: PrepEvent[]) {
    for (const e of events) {
      switch (e.kind) {
        case 'step':
          if (e.step.kind === 'rest') { if (e.index > 0) this.cues.rest() }
          else this.cues.go()
          break
        case 'rep':
          this.cues.rep(e.count, e.total)
          this.bump()
          break
        case 'countdown':
          this.cues.countdown()
          break
        case 'done':
          this.finish()
          return
      }
    }
    this.render()
  }

  /** 숫자가 한 번 튄다 — 횟수가 올라간 걸 눈으로도 */
  private bump() {
    const num = $('prep-num')
    num.classList.remove('bump')
    void num.offsetWidth
    num.classList.add('bump')
  }

  private render() {
    const r = this.runner
    if (!r || this.finished) return
    const step = r.step
    if (!step) return
    const run = $('prep-run')
    run.dataset.kind = step.kind
    run.classList.toggle('paused', r.paused)

    this.setText('prep-name', step.name)
    this.setText('prep-note', step.kind === 'rest'
      ? (r.next ? `다음: ${stepTitle(r.next)}` : '')
      : step.note)
    if (step.kind === 'reps') {
      this.setText('prep-num', String(r.count))
      this.setText('prep-of', `/ ${step.reps}`)
      this.setText('prep-tempo', `분당 ${r.tempo}회`)
    } else {
      this.setText('prep-num', String(Math.ceil(r.remaining - 1e-9)))
      this.setText('prep-of', '초')
    }
    // 동작 그림: 지금 동작을 박자에 맞춰 따라 한다. 휴식 중에는 서서 쉰다
    this.figure ??= new PrepFigure(document.getElementById('prep-fig') as unknown as SVGSVGElement | null)
    this.figure.draw(figurePose(step.kind === 'rest' ? null : step.id, step.kind === 'reps' ? r.repPhase : 0, r.count, this.figureTime))

    $('prep-ring').style.strokeDashoffset = (1 - Math.max(0, Math.min(1, r.progress))).toFixed(3)

    const next = r.next
    this.setText('prep-next', step.kind === 'rest' ? '' : next ? `다음: ${stepTitle(next)}` : '마지막 동작')
    // 전체 진행: 흐른 시간 / 예상 시간 (박자를 바꾸면 예상도 달라지지만 막대는 대략이면 된다)
    const overall = Math.max(0, Math.min(1, r.totalElapsed / this.totalEstimate))
    $('prep-bar-fill').style.transform = `scaleX(${overall.toFixed(3)})`
    const work = r.steps.filter(s => s.kind !== 'rest')
    const doneWork = r.steps.slice(0, r.index).filter(s => s.kind !== 'rest').length
    this.setText('prep-progress', `${Math.min(work.length, doneWork + (step.kind === 'rest' ? 0 : 1))} / ${work.length} · ${formatClock(r.totalElapsed)}`)

    this.setText('prep-pause', r.paused ? '계속' : '일시정지')
    this.setText('prep-skip', step.kind === 'rest' ? '휴식 건너뛰기' : '이 동작 건너뛰기')
  }

  /** 끝났다 — 기록·코인을 남기고 완료 카드를 띄운다 */
  private finish() {
    const r = this.runner
    if (!r || this.finished) return
    this.finished = true
    const s = r.summary()
    const didSomething = s.squats > 0 || s.coreReps > 0 || s.holdSeconds > 0 || (s.extraReps ?? 0) > 0
    this.summary = didSomething ? s : null
    let coins = 0
    if (didSomething) {
      savePrepEntry(s)
      coins = prepCoins(s)
      if (coins > 0) saveWallet(addCoins(loadWallet(), coins))
      this.cues.done()
    }
    $('prep-run').hidden = true
    $('prep-done').hidden = false
    $('prep-done-title').textContent = !didSomething ? '준비 운동을 건너뛰었어요' : s.completed ? '준비 운동 완료!' : '여기까지 했어요'
    $('prep-done-sum').textContent = didSomething ? `${s.label} · ${formatClock(s.seconds)}` : '바로 로잉으로 넘어갈 수 있어요.'
    const coinEl = $('prep-done-coins')
    coinEl.hidden = coins <= 0
    coinEl.textContent = `+${coins} 코인`
  }

  private close() {
    this.runner = null
    this.cb = null
    this.finished = false
  }

  /** 화면을 떠날 때 (다른 화면으로 강제 전환) */
  stop() { this.close() }
}
