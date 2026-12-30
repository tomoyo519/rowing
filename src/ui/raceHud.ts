import type { Course } from '../game/courses'
import { biomeSpec } from '../game/biome'
import type { Metrics } from '../game/state'
import {
  FLEET_LANE_OFFSETS, localPathPoint, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET, SHARK_LANE_OFFSET, type CoursePath,
} from '../game/coursePath'
import { DUEL_SEC, gameModeById, RIVAL_PASS_MARGIN, SHARK_BITE_REACH, type GameModeId } from '../game/modes'
import { duelLine, regattaLine } from '../game/modeSummary'
import {
  paceGaugeBar, paceGaugeLabels, paceGaugeState, paceGaugeTicks, paceGaugeTolerance, type PaceGaugeState,
} from '../game/paceGauge'
import { formatClock, formatSplitShort, SPLIT_DISPLAY_MAX } from '../game/physics'
import { secondsText } from '../game/paceScale'
import { profileStripSvg, type StripMarker } from './charts'

/**
 * 레이스 HUD의 숫자·그래프 렌더링.
 *
 * 노를 젓는 사람은 1m 밖에서 한 번 흘깃 보고 "얼마나 빠른지, 충분한지, 얼마나 차이나는지"를 읽어야 한다.
 * 그래서
 *  - 현재 스플릿은 한 곳(가운데 큰 숫자)에만 있고, 그 바로 아래 목표 대비 초 차이가 부호·색·단어와 함께 선다.
 *  - 목표 게이지는 가운데가 목표인 양방향 막대다 — 방향과 크기가 한눈에 들어온다.
 *  - 표시용 스플릿·파워는 0.8초 지수평활로 다듬는다. 1~2Hz로 들어오는 샘플을 60fps로 그대로 뿌리면
 *    경계에서 2:19↔2:20이 떨리고, 큰 숫자는 떨리면 읽을 수 없다. 기록·판정은 원래 값을 쓴다.
 *  - DOM 쓰기는 값이 바뀔 때만 한다 (setText 캐시). 매 프레임 20개 문자열을 다시 쓰면 iPad가 레이아웃을 다시 잡는다.
 */
export interface StrokeView {
  /** 0..1 스트로크 위상 */
  phase: number
  /** 드라이브가 차지하는 위상 비율 */
  driveFraction: number
}

const BANK_MINI_OFFSET = 15
const MINI_RING = '#0f1a24'
/** 미니맵 강 띠의 기본 폭 (px) */
const MINI_RIVER_PX = 13
/** 미니맵에서 가장 큰 점의 반지름 + 테두리 (px) — 물을 레인 폭에 맞출 때 점이 물 밖으로 삐져나오지 않게 더한다 */
const MINI_DOT_PAD = 6

/**
 * '내 페이스로 맞추기' 단추를 띄우는 조건: 출발 뒤 이만큼(초) 지났고 페이스 보트와 이만큼(m) 벌어졌을 때.
 * 60m는 2분 남짓 500m당 5초 어긋난 거리 — 그쯤이면 고른 목표가 오늘의 나와 안 맞는 것이다.
 */
const PACE_SYNC_OFFER_AFTER_SEC = 45
const PACE_SYNC_OFFER_GAP_M = 60
/** 게이지 눈금 글자 사이가 이보다 좁아지면(px) 안쪽 글자를 숨긴다 */
const GAUGE_LABEL_MIN_GAP = 4

/** 점수 칩의 이름 — 상어: 잡힌 횟수, 추월: 추월 수, 레가타: 순위, 결투: 전적 (결투 중엔 위 칩이 '결투 N초'라 이름을 달리한다) */
const MODE_CHIP_LABEL: Record<GameModeId, string> = { classic: '', shark: '잡힘', chase: '추월', regatta: '순위', duel: '전적' }
/** 미니맵 범례의 상대 표식 — 클래식(페이스 보트)은 설명이 필요 없어 비운다 */
const MODE_LEGEND: Record<GameModeId, string> = { classic: '', shark: '◆ 상어', chase: '● 라이벌', regatta: '● 상대 세 척', duel: '● 도전자' }
/** 레가타 이름표 요소 — REGATTA_BOATS 순서 */
const FLEET_TAG_IDS = ['tag-fleet-0', 'tag-fleet-1', 'tag-fleet-2']

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function ema(prev: number, next: number, dt: number, tau: number) {
  if (!isFinite(prev)) return next
  return prev + (next - prev) * (1 - Math.exp(-dt / tau))
}

/** 보트 이름표의 화면 좌표 (CSS px) */
export interface BoatTag { x: number; y: number }

/** 재미 요소가 미니맵에 올리는 표식. along은 내 보트 기준 앞(+)으로 m */
export interface ArcadeMarkers {
  /** 파워 구간 시작선(soon) 또는 끝선(active)까지 */
  zoneAlong: number | null
  zoneActive: boolean
  /** 백조 떼가 건너는 선까지. 없으면 null */
  swanAlong: number | null
}

export class RaceHud {
  private course: Course | null = null
  private path: CoursePath | null = null
  private total = 1
  /** '내 페이스로 맞추기' 단추가 지금 보이는지 */
  private syncOffered = false
  private text = new Map<string, string>()
  private cls = new Map<string, string>()
  private dispSplit = Infinity
  private dispSpeed = 0
  private dispPow = 0
  private splitText = '--:--'
  private lastGaugeState: PaceGaugeState | null = null
  /** 게이지 글자를 만든 눈금 배율 — 목표가 느린 기기에서 2·4·8 (paceUnit) */
  private gaugeUnit = 1
  private lastStepLabel: string | null = null
  private stepTotal = 0
  private lastMiniMapAt = -1
  private lastPhase = 0
  /** 점수 칩이 바뀔 때 한 번 튀게 하기 위한 직전 값 */
  private lastScore = -1
  /** 코스 띠에 그릴 파워 구간 (arcade.ts가 준다) */
  private stripMarkers: readonly StripMarker[] = []
  /** 미니맵에 그릴 재미 요소 표식 — 파워 구간 출입구(앞으로 m)와 백조 떼 선 */
  private markers: ArcadeMarkers = { zoneAlong: null, zoneActive: false, swanAlong: null }
  /** '내 최고' 칩의 이름. 친구 기록과 견줄 때는 바뀐다 */
  private ghostLabel = '내 최고'
  /** 이름표 폭의 절반 (px) — 화면 가장자리에서 잘리지 않게 미는 데 쓴다 */
  private tagHalfWidth = new Map<string, number>()

  constructor() {
    this.buildGaugeTicks()
  }

  /** 눈금과 그 아래 글자는 한 번만 만든다 — 자리는 paceGauge.ts가 정한다 (바깥으로 갈수록 촘촘한 눈금) */
  private buildGaugeTicks() {
    const track = $('pg-track')
    for (const tick of track.querySelectorAll('.pg-tick')) tick.remove()
    const fragment = document.createDocumentFragment()
    for (const t of paceGaugeTicks()) {
      const i = document.createElement('i')
      i.className = 'pg-tick'
      i.style.left = `${t.pct.toFixed(2)}%`
      fragment.append(i)
    }
    track.prepend(fragment)
    const scale = $('pg-scale')
    this.fillGaugeLabels()
    const tol = paceGaugeTolerance()
    const gauge = $('pace-gauge')
    gauge.style.setProperty('--pg-tl', `${tol.left.toFixed(2)}%`)
    gauge.style.setProperty('--pg-tr', `${tol.right.toFixed(2)}%`)
    // 막대 길이는 화면 크기뿐 아니라 왼쪽 숫자의 자릿수로도 바뀐다. 바뀔 때마다 글자가 들어가는지 다시 본다.
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this.fitGaugeLabels()).observe(scale)
  }

  /** 눈금 아래 글자 — 목표가 느린 기기에서는 같은 자리에 2·4·8배의 값을 적는다 ('2분 느림' → '8분 느림') */
  private fillGaugeLabels() {
    const scale = $('pg-scale')
    scale.textContent = ''
    for (const label of paceGaugeLabels(this.gaugeUnit)) {
      const span = document.createElement('span')
      span.className = label.place
      span.textContent = label.text
      if (label.place === 'mid' || label.place === 'center') span.style.left = `${label.pct.toFixed(2)}%`
      scale.append(span)
    }
  }

  /** 목표가 눈금 경계를 넘으면 글자와 조절 단추의 설명을 새 눈금으로 바꾼다 */
  private setGaugeUnit(unit: number) {
    if (unit === this.gaugeUnit) return
    this.gaugeUnit = unit
    this.fillGaugeLabels()
    this.fitGaugeLabels()
    const step = secondsText(5 * unit)
    $('pg-slower').setAttribute('aria-label', `목표 페이스 ${step} 느리게`)
    $('pg-faster').setAttribute('aria-label', `목표 페이스 ${step} 빠르게`)
  }

  /**
   * 막대가 짧으면(휴대폰에서는 100px 안팎) '30초'·'10초'가 양 끝 글자와 겹친다. 그때는 안쪽 둘을 숨기고
   * 양 끝과 '목표'만 남긴다. 숨긴 글자도 자리는 그대로라, 숨겼는지와 상관없이 같은 판단이 나온다(깜빡이지 않는다).
   */
  private fitGaugeLabels() {
    const scale = $('pg-scale')
    const boxes = [...scale.children].map(label => label.getBoundingClientRect())
    // 레이스 화면이 아직 안 보이면 크기가 0이다 — 보일 때 다시 불린다
    if (boxes.length < 2 || scale.getBoundingClientRect().width <= 0) return
    const tight = boxes.some((box, i) => i > 0 && box.left - boxes[i - 1]!.right < GAUGE_LABEL_MIN_GAP)
    scale.classList.toggle('tight', tight)
  }

  /** 레이스 시작 — 코스 띠를 그리고 캐시를 비운다 */
  start(course: Course, path: CoursePath, total: number, hasGhost: boolean, mode: GameModeId = 'classic') {
    this.course = course
    this.path = path
    this.total = total
    this.text.clear()
    this.cls.clear()
    this.dispSplit = Infinity
    this.dispSpeed = 0
    this.dispPow = 0
    this.splitText = '--:--'
    this.lastGaugeState = null
    this.lastStepLabel = null
    this.stepTotal = 0
    this.lastMiniMapAt = -1
    this.lastPhase = 0
    this.lastScore = -1
    this.stripMarkers = []
    this.markers = { zoneAlong: null, zoneActive: false, swanAlong: null }
    this.ghostLabel = '내 최고'
    this.mode = mode
    this.syncOffered = false
    $('pace-sync').hidden = true
    $('ghost-gap').classList.toggle('on', hasGhost)
    this.renderLegend()
    this.setText('gap-k', mode === 'shark' ? '상어까지' : gameModeById(mode).actor)
    $('mode-chip').classList.toggle('on', mode !== 'classic')
    $('mode-chip').classList.remove('bump')
    this.setText('mode-chip-k', MODE_CHIP_LABEL[mode])
    const veil = $('danger-veil')
    veil.style.setProperty('--danger', '0')
    veil.classList.remove('close')
    this.setText('route-total', `${(total / 1000).toFixed(1)} km`)
    this.renderProfile()
  }

  private mode: GameModeId = 'classic'

  /** 차이 칩은 모드의 상대(페이스 보트·상어·라이벌)를 가리킨다. 미니맵 표식도 모양이 다르다 */
  private renderLegend() {
    const actor = MODE_LEGEND[this.mode]
    // 미니맵에는 나와 모드의 상대만 있다 — 클래식(페이스 보트)은 설명이 필요 없다
    $('mini-legend').textContent = actor ? `▲ 나 · ${actor}` : ''
    const small = $('ghost-gap').querySelector('small')
    if (small) small.textContent = this.ghostLabel
  }

  /** 친구 기록처럼 '내 최고'가 아닌 기록과 견줄 때 칩의 이름을 바꾼다 */
  setGhostLabel(label: string) {
    this.ghostLabel = label
    this.renderLegend()
  }

  /** 세션이 연장됐다 — 코스 띠를 늘어난 길이로 다시 그린다 (강도 프로파일은 그대로 이어진다) */
  setDuration(durationSec: number) {
    if (!this.course || this.course.durationSec === durationSec) return
    this.course = { ...this.course, durationSec }
    this.renderProfile()
    this.lastMiniMapAt = -1
  }

  /** 코스 띠에 파워 구간을 그린다. 레이스 시작 뒤 arcade.ts가 부른다 */
  setStripMarkers(markers: readonly StripMarker[]) {
    this.stripMarkers = markers
    this.renderProfile()
  }

  /** 미니맵 표식 — 매 프레임 arcade.ts가 갱신한다 */
  setMarkers(markers: ArcadeMarkers) {
    this.markers = markers
  }

  /**
   * 보트 머리 위 이름표 — '목표 페이스'(페이스 보트)·라이벌(도전자) 이름·레가타의 세 척. 자리는 view.actorTags()가 준다.
   * transform만 바꾸므로 레이아웃을 다시 잡지 않는다.
   * @param fleetNames 레가타 배들의 이름 (tags.fleet과 같은 차례)
   */
  setBoatTags(
    tags: { pace: BoatTag | null; rival: BoatTag | null; fleet?: readonly (BoatTag | null)[] },
    rivalName: string | null, fleetNames: readonly string[] = [],
  ) {
    this.placeTag('tag-pace', tags.pace, '목표 페이스')
    this.placeTag('tag-rival', tags.rival, rivalName ?? '라이벌')
    FLEET_TAG_IDS.forEach((id, i) => this.placeTag(id, tags.fleet?.[i] ?? null, fleetNames[i] ?? ''))
  }

  private placeTag(id: string, at: BoatTag | null, label: string) {
    const el = $(id)
    const shown = at !== null
    if (this.cls.get(id) !== (shown ? 'on' : 'off')) {
      this.cls.set(id, shown ? 'on' : 'off')
      el.hidden = !shown
    }
    if (!at) return
    if (this.text.get(id) !== label) {
      this.setText(id, label)
      // 글자가 바뀔 때만 폭을 잰다 (매 프레임 재면 레이아웃을 다시 잡는다)
      this.tagHalfWidth.set(id, el.offsetWidth / 2)
    }
    // 보트가 화면 가장자리에 걸려도 이름표는 잘리지 않게 안쪽으로 민다
    const half = this.tagHalfWidth.get(id) ?? 40
    const x = Math.max(half + 6, Math.min(window.innerWidth - half - 6, at.x))
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0) translate(-50%, -100%)`
  }

  /** 레이스 화면을 떠날 때 이름표를 치운다 */
  hideBoatTags() {
    this.setBoatTags({ pace: null, rival: null, fleet: [] }, null)
  }

  /** 레이스 중 목표 페이스가 바뀌면 페이스 보트의 예상 완주 거리, 곧 결승선이 옮겨진다 */
  setTotal(total: number) {
    this.total = Math.max(1, total)
    this.setText('route-total', `${(this.total / 1000).toFixed(1)} km`)
    this.lastMiniMapAt = -1
  }

  /** 사용자가 목표 페이스를 바꿨다 — 목표 숫자가 한 번 튀어 "바뀌었다"를 알린다 */
  pulseTarget() {
    const el = $('pg-target')
    el.classList.remove('settle')
    void el.offsetWidth
    el.classList.add('settle')
  }

  /** 화면 크기가 바뀌면 코스 띠를 새 폭으로 다시 그린다 (늘리지 않으므로 선 두께가 유지된다) */
  resize() {
    this.renderProfile()
    this.lastMiniMapAt = -1
  }

  private renderProfile() {
    if (!this.course) return
    const host = $('race-profile')
    const width = host.clientWidth || 600
    host.innerHTML = profileStripSvg(this.course, width, 24, 240, this.stripMarkers)
  }

  private setText(id: string, value: string) {
    if (this.text.get(id) === value) return
    this.text.set(id, value)
    $(id).textContent = value
  }

  private setClass(id: string, value: string) {
    if (this.cls.get(id) === value) return
    this.cls.set(id, value)
    // SVG 요소의 className은 읽기 전용(SVGAnimatedString)이라 속성으로 쓴다
    $(id).setAttribute('class', value)
  }

  /**
   * @param m       세션 지표
   * @param stroke  스트로크 위상 (리듬 링·박동)
   * @param running 출발 뒤인지
   * @param dt      프레임 간격 (초)
   */
  update(m: Metrics, stroke: StrokeView, running: boolean, dt: number) {
    // ── 상단 지표 ─────────────────────────────────────────
    this.setText('s-time', formatClock(m.elapsed))
    this.setText('s-dist', String(Math.round(m.distance)))
    this.setText('s-avg', formatSplitShort(m.avgSplit))
    this.setText('s-calories', m.calories === undefined ? '—' : String(Math.round(m.calories)))
    const hr = m.heartRate !== undefined && m.heartRate > 0 ? Math.round(m.heartRate) : 0
    this.setText('s-hr', hr > 0 ? String(hr) : '—')
    this.setClass('stat-cal', `stat${m.calories === undefined ? ' na' : ''}`)
    this.setClass('stat-hr', `stat${hr > 0 ? ' live' : ' na'}`)
    if (hr > 0) $('stat-hr').style.setProperty('--beat', `${(60 / hr).toFixed(2)}s`)

    // ── 현재 페이스 (표시용 평활) ─────────────────────────
    // 속도로 평활한 뒤 스플릿으로 바꾼다. 스플릿(초/500m)을 직접 평균하면 스트로크 안의 빠른·느린 순간이
    // 느린 쪽으로 치우쳐서(조화평균) 화면은 목표대로인데 실제로는 더 빨라 페이스 보트가 뒤로 처진다.
    // 멈출 때 스쳐 가는 12:40 같은 숫자는 보이지 않는다. 목표가 느린 기기(8:00)에서는 10:00이 평소 값이라 그만큼 뒤에서 끊는다
    const unit = m.paceUnit
    const live = isFinite(m.split) && m.split > 0 && m.split < Math.min(SPLIT_DISPLAY_MAX, 600 * unit)
    this.dispSpeed = live ? (this.dispSpeed > 0 ? ema(this.dispSpeed, m.speed, dt, 0.8) : m.speed) : 0
    this.dispSplit = this.dispSpeed > 0 ? 500 / this.dispSpeed : Infinity
    const candidate = formatSplitShort(this.dispSplit)
    if (candidate !== this.splitText) {
      // 정수 초 경계를 0.4초 넘게 지나야 글자가 바뀐다 — 경계에서 2:19↔2:20이 떨리지 않는다
      const frac = isFinite(this.dispSplit) ? this.dispSplit - Math.floor(this.dispSplit) : 0.5
      // '--:--'에서 처음 숫자가 생길 때와 숫자가 사라질 때는 기다리지 않는다 — 안 그러면 고른 페이스에선 첫 숫자가 한참 안 뜬다
      if (!isFinite(this.dispSplit) || frac > 0.4 || frac < 0.1 || candidate === '--:--' || this.splitText === '--:--') {
        this.splitText = candidate
        const hero = $('s-split')
        hero.classList.remove('settle')
        void hero.offsetWidth
        hero.classList.add('settle')
      }
    }
    this.setText('s-split', this.splitText)
    const idle = this.splitText === '--:--'
    // 기기가 페이스를 안 주거나(또는 단위가 틀려 버렸거나) 거리 증가분으로 잰 값이면 그렇다고 적는다 — 숫자가 조금 더 거칠다
    this.setText('dial-u', idle ? '노를 저으면 표시됩니다' : m.speedSource === 'distance' ? '거리로 계산한 페이스' : '')
    this.dispPow = ema(this.dispPow, m.power, dt, 1.0)
    this.setText('s-pow', String(Math.round(this.dispPow)))
    this.setText('s-spm', String(Math.round(m.spm)))

    // ── 목표 게이지 ───────────────────────────────────────
    this.setGaugeUnit(unit)
    const g = paceGaugeState(this.dispSplit, m.targetSplit, unit)
    const gauge = $('pace-gauge')
    const bar = paceGaugeBar(g.delta, unit)
    gauge.style.setProperty('--pg-l', `${bar.left.toFixed(2)}%`)
    gauge.style.setProperty('--pg-r', `${bar.right.toFixed(2)}%`)
    if (g.state !== this.lastGaugeState) {
      const entering = this.lastGaugeState !== null && g.state === 'behind'
      this.lastGaugeState = g.state
      gauge.classList.remove('idle', 'behind', 'ok', 'ahead', 'enter')
      gauge.classList.add(g.state)
      if (entering) { void gauge.offsetWidth; gauge.classList.add('enter') }
    }
    this.setText('pg-target', formatSplitShort(m.targetSplit))
    // 막대가 2분 느림까지 움직이므로 숫자도 99에서 멈추지 않는다 — 멈추면 막대만 움직이고 숫자는 그대로다
    const whole = isFinite(g.delta) ? Math.round(Math.abs(g.delta)) : 0
    this.setText('pg-delta-n', g.state === 'idle' ? '—' : `${g.delta > 0 ? '+' : '−'}${whole}`)
    this.setText('pg-word', g.state === 'behind' ? '느림' : g.state === 'ahead' ? '빠름' : g.state === 'ok' ? '유지' : '')
    const gap = Math.round(m.gap)
    // 게이지 아래 한 줄은 모드의 상대와의 거리다
    const boat = m.shark
      ? `상어가 ${Math.round(m.shark.gap)}m 뒤${m.shark.state === 'surge' ? ' · 덮치는 중!' : m.shark.state === 'warn' ? ' · 곧 덮칩니다' : ''}`
      : m.rival
        ? (m.rival.gap >= 0
          ? `${m.rival.name}보다 ${Math.round(m.rival.gap)}m 앞 · 추월까지 ${Math.max(0, Math.ceil(RIVAL_PASS_MARGIN - m.rival.gap))}m`
          : `${m.rival.name}보다 ${Math.round(-m.rival.gap)}m 뒤${m.rival.contesting ? ' · 버티는 중!' : ''}`)
        : m.regatta
          ? regattaLine(m.regatta)
          : m.duel
            ? duelLine(m.duel)
            : gap >= 0 ? `페이스 보트보다 ${gap}m 앞` : `페이스 보트보다 ${Math.abs(gap)}m 뒤`
    const idleMain = m.shark ? '상어보다 빨리 저으세요' : m.rival ? '라이벌을 따라잡으세요'
      : m.regatta ? '세 척보다 먼저 들어오세요' : m.duel ? `도전자가 오면 ${DUEL_SEC}초만 앞서세요` : '페이스 보트를 따라가세요'
    this.setText('pg-msg-main', g.state === 'idle'
      ? (running ? '노를 저어 목표 선까지 끌어올리세요' : idleMain)
      : g.state === 'behind' ? (g.delta > 60 * unit ? '목표까지 한참 남음 · 더 세게 당기세요' : '더 세게 당기세요')
        : g.state === 'ok' ? '목표 페이스 유지 중' : '여유 있음 · 이대로')
    this.setText('pg-msg-sub', running ? boat : '')
    // 큰 숫자 옆 상태 칩: 점(색) + 글자 — 색만으로 뜻을 나르지 않는다
    const off = this.dispSplit - m.targetSplit
    const tone = idle ? '' : off < -1.5 * unit ? 'fast' : off > 1.5 * unit ? 'slow' : ''
    this.setClass('dial-state', `dial-state ${tone}`)
    this.setText('dial-state', idle ? '' : tone === 'fast' ? `${secondsText(-off)} 빠름` : tone === 'slow' ? `${secondsText(off)} 느림` : '목표 페이스')

    // ── 구간 카드 ─────────────────────────────────────────
    const bucket = (v: number) => v < 0.97 ? 'easy' : v > 1.03 ? 'hard' : ''
    this.setText('seg-label', m.step.label)
    this.setText('seg-rem', m.step.remaining !== null ? formatClock(m.step.remaining) : '')
    this.setText('s-target', formatSplitShort(m.targetSplit))
    this.setClass('seg-int', `int-chip ${bucket(m.intensity)}`)
    this.setText('seg-int-b', `${Math.round(m.intensity * 100)}%`)
    if (m.step.label !== this.lastStepLabel) {
      // 타는 중에 구간이 넘어가면 카드를 번쩍인다 (첫 구간은 제외)
      if (this.lastStepLabel !== null) {
        const card = $('seg-card')
        card.classList.remove('flip')
        void card.offsetWidth
        card.classList.add('flip')
      }
      this.lastStepLabel = m.step.label
      this.stepTotal = m.step.remaining ?? 0
    }
    const left = this.stepTotal > 0 && m.step.remaining !== null ? m.step.remaining / this.stepTotal : 1
    $('seg-card').style.setProperty('--seg-left', left.toFixed(3))
    $('seg-bar-fill').style.background = `var(--int-${bucket(m.intensity) === 'easy' ? 1 : bucket(m.intensity) === 'hard' ? 3 : 2})`

    const next = m.nextStep
    this.setText('s-next-label', next ? next.label : '구간 변화 없음')
    this.setText('s-next-in', next ? `${formatClock(next.startsIn)} 뒤` : '')
    this.setText('s-next-target', m.nextTargetSplit === null ? '—' : formatSplitShort(m.nextTargetSplit))
    this.setClass('next-int', `int-chip ${next ? bucket(next.intensity) : ''}`)
    this.setText('next-int-b', next ? `${Math.round(next.intensity * 100)}%` : '—')
    const up = next !== null && next.intensity > m.intensity + 0.02
    const down = next !== null && next.intensity < m.intensity - 0.02
    this.setClass('next-dir', `next-dir ${up ? 'up' : down ? 'down' : ''}`)
    this.setText('next-dir', next ? (up ? '▲ 더 세게' : down ? '▼ 더 느리게' : '● 그대로') : '')
    // 시간제 코스라 실제 완주 거리는 정해져 있지 않다. 페이스 보트 기준 예상 잔여 거리임을 명시한다.
    const targetLeft = m.remaining <= 0 ? 0 : Math.max(0, Math.round(this.total - m.distance + m.gap))
    this.setText('s-remaining', `${formatClock(m.remaining)} 남음 · 목표 약 ${targetLeft.toLocaleString('en-US')}m`)

    // ── 상대(페이스 보트·상어·라이벌)·최고 기록 차이 ─────────
    if (m.shark) {
      // 상어까지의 거리. 15m 안이면 위험 — ▼와 붉은 숫자. 멀면 ▲와 초록
      const sg = Math.round(m.shark.gap)
      const safe = m.shark.gap > 15
      this.setText('s-gap', `${safe ? '▲' : '▼'} ${sg} m`)
      this.setClass('gap-chip', `gap-chip glass ${safe ? 'ahead' : 'behind'}`)
    } else if (m.rival) {
      const rg = Math.round(m.rival.gap)
      this.setText('s-gap', `${rg >= 0 ? '▲' : '▼'} ${Math.abs(rg)} m`)
      this.setClass('gap-chip', `gap-chip glass ${rg >= 0 ? 'ahead' : 'behind'}`)
    } else if (m.regatta) {
      // 지금 겨루는 배(바로 앞 배, 선두면 바로 뒤 배)와의 거리 — 칩의 이름이 그 배다.
      // 앞뒤는 순위 판정(t.ahead)을 따른다: 거리의 부호로 고르면 이력 폭 안에서 순위 칩과 다른 말을 한다
      const t = m.regatta.target
      this.setText('gap-k', t.name)
      this.setText('s-gap', `${t.ahead ? '▼' : '▲'} ${Math.abs(Math.round(t.gap))} m`)
      this.setClass('gap-chip', `gap-chip glass ${t.ahead ? 'behind' : 'ahead'}`)
    } else if (m.duel) {
      // 결투 중에는 남은 시간과 도전자와의 거리, 그 밖에는 다음 도전자까지 남은 시간
      const d = m.duel
      if (d.state === 'go') {
        const dg = Math.round(d.gap)
        this.setText('gap-k', `결투 ${Math.ceil(d.countdown ?? 0)}초`)
        this.setText('s-gap', `${dg >= 0 ? '▲' : '▼'} ${Math.abs(dg)} m`)
        this.setClass('gap-chip', `gap-chip glass ${dg >= 0 ? 'ahead' : 'behind'}`)
      } else {
        const ready = d.state === 'ready'
        this.setText('gap-k', ready ? '출발까지' : '다음 도전')
        this.setText('s-gap', d.countdown === null ? '—' : ready ? `${Math.ceil(d.countdown)}초` : formatClock(d.countdown))
        this.setClass('gap-chip', 'gap-chip glass')
      }
    } else {
      this.setText('s-gap', `${gap >= 0 ? '▲' : '▼'} ${Math.abs(gap)} m`)
      this.setClass('gap-chip', `gap-chip glass ${gap >= 0 ? 'ahead' : 'behind'}`)
    }
    // 페이스 보트가 멀어지면(클래식에서만 — 페이스 보트가 있는 모드) '내 페이스로 맞추기'를 띄운다.
    // 멀리 있는 기준은 기준 구실을 못 한다: 뒤로 160m를 넘으면 화면에서도 사라진다.
    // 맞춤 티어(따라오기)에서는 페이스 보트가 스스로 돌아오므로 단추가 필요 없다
    const offerSync = running && m.mode === 'classic' && !m.stalled && !m.paceFollows
      && m.elapsed >= PACE_SYNC_OFFER_AFTER_SEC && m.remaining > 0 && Math.abs(m.gap) >= PACE_SYNC_OFFER_GAP_M
    if (offerSync !== this.syncOffered) {
      this.syncOffered = offerSync
      $('pace-sync').hidden = !offerSync
    }
    // 점수 칩: 잡힌 횟수 / 추월 수 / 순위 / 전적. 바뀔 때 한 번 튄다
    const score = m.shark ? m.shark.caught : m.rival ? m.rival.passed
      : m.regatta ? m.regatta.rank : m.duel ? m.duel.wins * 1000 + m.duel.losses : -1
    if (score >= 0) {
      this.setText('mode-chip-v', m.shark ? `${score}회` : m.rival ? `${score}명`
        : m.regatta ? `${m.regatta.rank}위 / ${m.regatta.size}` : `${m.duel!.wins}승 ${m.duel!.losses}패`)
      if (this.lastScore >= 0 && score !== this.lastScore) {
        const chip = $('mode-chip')
        chip.classList.remove('bump')
        void chip.offsetWidth
        chip.classList.add('bump')
      }
      this.lastScore = score
    }
    // 상어가 가까울수록 화면 가장자리가 붉어지고, 절반 안으로 들어오면 맥동한다 — 가까울수록 빠르게
    if (m.shark) {
      const veil = $('danger-veil')
      const danger = running ? m.shark.danger : 0
      veil.style.setProperty('--danger', danger.toFixed(2))
      const close = danger > 0.5
      if (close) veil.style.setProperty('--pulse', `${(0.35 + (1 - danger) * 1.2).toFixed(2)}s`)
      veil.classList.toggle('close', close)
    }
    if (m.ghostGap !== null) {
      const gg = Math.round(m.ghostGap)
      this.setText('s-ghost-gap', `${gg >= 0 ? '▲' : '▼'} ${Math.abs(gg)} m`)
      this.setClass('ghost-gap', `gap-chip glass ghost on ${gg >= 0 ? 'ahead' : 'behind'}`)
    }

    // ── 리듬 링과 박동 ────────────────────────────────────
    const df = Math.max(1e-3, Math.min(0.999, stroke.driveFraction))
    const inDrive = stroke.phase < df
    const ring = inDrive ? stroke.phase / df : 1 - (stroke.phase - df) / (1 - df)
    const ph = $('ph-ring')
    ph.style.strokeDashoffset = (1 - Math.max(0, Math.min(1, ring))).toFixed(3)
    this.setClass('ph-ring', `ph-fg${inDrive ? ' drive' : ''}`)
    if (running && stroke.phase < this.lastPhase - 0.5) {
      const spm = $('s-spm')
      spm.classList.remove('beat')
      void spm.offsetWidth
      spm.classList.add('beat')
    }
    this.lastPhase = stroke.phase

    // ── 코스 띠와 미니맵 (10Hz) ───────────────────────────
    if (this.lastMiniMapAt < 0 || m.elapsed - this.lastMiniMapAt >= 0.1) {
      this.lastMiniMapAt = m.elapsed
      const host = $('race-profile')
      const width = host.clientWidth || 600
      const px = (m.progress * width).toFixed(1)
      const done = document.getElementById('prof-done-r')
      done?.setAttribute('width', px)
      for (const id of ['s-prog', 's-prog-ring']) {
        const line = document.getElementById(id)
        line?.setAttribute('x1', px)
        line?.setAttribute('x2', px)
      }
      this.drawMiniMap(m)
    }
  }

  /**
   * 미니맵: 강과 땅은 장소의 색이다 (src/game/biome.ts의 mini — 채도가 낮아 상태색과 겹치지 않는다). 세 보트는 모양으로 구분한다 —
   * 나는 삼각형, 페이스 보트는 찬 점, 지난 최고 기록은 빈 고리. 표식마다 2px 어두운 테두리가 있어 강 위에서도 보인다.
   * 다음 구간 경계는 강을 가로지르는 막대 — 페이스 보트가 속도를 바꿀 자리가 코스 띠와 같은 색으로 보인다.
   */
  private drawMiniMap(m: Metrics) {
    if (!this.path) return
    const path = this.path
    const canvas = $<HTMLCanvasElement>('mini-map')
    const cssSize = Math.max(90, canvas.clientWidth || 118)
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    const pixels = Math.round(cssSize * ratio)
    if (canvas.width !== pixels || canvas.height !== pixels) {
      canvas.width = pixels
      canvas.height = pixels
    }
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
    const size = canvas.width / ratio
    const center = size / 2
    const baseY = size * 0.80
    const scaleForward = (size * 0.70) / 430
    const scaleSide = size / 54
    const distance = m.distance
    const mapPoint = (along: number, lateral: number) => {
      const point = localPathPoint(path, distance, along, lateral, PLAYER_LANE_OFFSET)
      return { x: center + point.z * scaleSide, y: baseY - point.x * scaleForward }
    }

    ctx.clearRect(0, 0, size, size)
    ctx.save()
    ctx.beginPath()
    ctx.arc(center, center, center - 1, 0, Math.PI * 2)
    ctx.clip()

    const drawPath = (lateral: number, color: string | CanvasGradient, width: number) => {
      ctx.beginPath()
      for (let along = -70, i = 0; along <= 440; along += 10, i++) {
        const point = mapPoint(along, lateral)
        if (i === 0) ctx.moveTo(point.x, point.y)
        else ctx.lineTo(point.x, point.y)
      }
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.lineCap = 'round'
      ctx.lineJoin = 'round'
      ctx.stroke()
    }
    // 강둑 사이의 땅, 강, 가운데 하이라이트, 둑선 — 색은 장소를 따른다 (사막은 모래, 남극은 얼음)
    const venue = biomeSpec(this.course?.venue.biome)
    drawPath(0, venue.mini.land, BANK_MINI_OFFSET * 2 * scaleSide)
    const river = ctx.createLinearGradient(0, 0, 0, size)
    river.addColorStop(0, venue.mini.river[0])
    river.addColorStop(1, venue.mini.river[1])
    if (m.regatta) {
      // 레가타는 레인이 넷이라 바깥 레인이 강 중심에서 10m 떨어져 있다 — 좁은 띠 그대로면 바깥 두 척이 땅 위에 찍힌다.
      // 그 레인의 점까지 물로 덮는다. 굵은 선으로 넓히면 강이 비스듬히 흐르는 곳에서 둑선 밖으로 넘치므로
      // (둑선은 옆으로 민 길이고 선의 굵기는 길에 수직이다) 둑선처럼 옆으로 민 두 길 사이를 채운다 — 늘 둑선 안쪽이다
      const half = Math.min(BANK_MINI_OFFSET, Math.max(...FLEET_LANE_OFFSETS.map(Math.abs)) + MINI_DOT_PAD / scaleSide)
      // 앞뒤 끝은 원 밖까지 낸다 (뒤 130m·앞 500m) — 선과 달리 둥근 끝이 없어서, 짧으면 물이 원 안에서 뚝 끊겨 보인다
      ctx.beginPath()
      for (let along = -130, i = 0; along <= 500; along += 10, i++) {
        const point = mapPoint(along, half)
        if (i === 0) ctx.moveTo(point.x, point.y)
        else ctx.lineTo(point.x, point.y)
      }
      for (let along = 500; along >= -130; along -= 10) {
        const point = mapPoint(along, -half)
        ctx.lineTo(point.x, point.y)
      }
      ctx.closePath()
      ctx.fillStyle = river
      ctx.fill()
    } else {
      drawPath(0, river, MINI_RIVER_PX)
    }
    drawPath(0, 'rgba(255,255,255,.14)', 2)
    drawPath(BANK_MINI_OFFSET, venue.mini.bank, 1.2)
    drawPath(-BANK_MINI_OFFSET, venue.mini.bank, 1.2)

    // 다음 구간 경계
    if (m.boundaryAlong !== null && m.nextStep && m.boundaryAlong > -20 && m.boundaryAlong < 440) {
      const a = mapPoint(m.boundaryAlong, 9), b = mapPoint(m.boundaryAlong, -9)
      const up = m.nextStep.intensity > m.intensity + 0.02, down = m.nextStep.intensity < m.intensity - 0.02
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.strokeStyle = MINI_RING
      ctx.lineWidth = 5
      ctx.stroke()
      ctx.strokeStyle = up ? '#f0851a' : down ? '#ffd89a' : '#ffb648'
      ctx.lineWidth = 3
      ctx.stroke()
    }

    // 결승선: 체크무늬
    const finishAlong = this.total - distance
    if (finishAlong > -35 && finishAlong < 440) {
      const left = mapPoint(finishAlong, 8)
      const right = mapPoint(finishAlong, -8)
      const n = 8
      for (let i = 0; i < n; i++) {
        const t0 = i / n, t1 = (i + 1) / n
        ctx.beginPath()
        ctx.moveTo(left.x + (right.x - left.x) * t0, left.y + (right.y - left.y) * t0)
        ctx.lineTo(left.x + (right.x - left.x) * t1, left.y + (right.y - left.y) * t1)
        ctx.strokeStyle = i % 2 ? '#111' : '#fff'
        ctx.lineWidth = 3
        ctx.lineCap = 'butt'
        ctx.stroke()
      }
    }

    // 파워 구간 출입구: 강을 가로지르는 금색 선. 활성 중엔 끝선, 예고 중엔 시작선
    const zm = this.markers
    if (zm.zoneAlong !== null && zm.zoneAlong > -30 && zm.zoneAlong < 440) {
      const a = mapPoint(zm.zoneAlong, 10), b = mapPoint(zm.zoneAlong, -10)
      ctx.beginPath()
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
      ctx.strokeStyle = MINI_RING
      ctx.lineWidth = 5
      ctx.lineCap = 'round'
      ctx.stroke()
      ctx.strokeStyle = '#ffb648'
      ctx.lineWidth = zm.zoneActive ? 3 : 2
      ctx.setLineDash(zm.zoneActive ? [] : [3, 3])
      ctx.stroke()
      ctx.setLineDash([])
    }
    // 강을 건너는 떼(백조·펭귄·악어…): 강을 가로지르는 점 넷. 색은 장소의 동물을 따른다
    if (zm.swanAlong !== null && zm.swanAlong > -30 && zm.swanAlong < 440) {
      for (let i = 0; i < 4; i++) {
        const p = mapPoint(zm.swanAlong, -7 + i * 4.6)
        ctx.beginPath()
        ctx.arc(p.x, p.y, 2.6, 0, Math.PI * 2)
        ctx.fillStyle = MINI_RING
        ctx.fill()
        ctx.beginPath()
        ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2)
        ctx.fillStyle = venue.crossing.dot
        ctx.fill()
      }
    }

    const ringed = (x: number, y: number, r: number, fill: string | null) => {
      ctx.beginPath()
      ctx.arc(x, y, r + 2, 0, Math.PI * 2)
      ctx.fillStyle = MINI_RING
      ctx.fill()
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      if (fill) { ctx.fillStyle = fill; ctx.fill() }
      else { ctx.lineWidth = 1.6; ctx.strokeStyle = '#fff'; ctx.stroke() }
    }
    if (m.shark) {
      // 상어 — 앞을 향한 마름모(지느러미). 어두운 몸에 흰 테두리
      const nose = localPathPoint(path, distance, -(m.shark.gap + SHARK_BITE_REACH), SHARK_LANE_OFFSET, PLAYER_LANE_OFFSET)
      const sx = center + nose.z * scaleSide
      const sy = baseY - nose.x * scaleForward
      if (sy > -8 && sy < size + 8) {
        ctx.beginPath()
        ctx.moveTo(sx, sy - 6)
        ctx.lineTo(sx + 4, sy + 1)
        ctx.lineTo(sx, sy + 6)
        ctx.lineTo(sx - 4, sy + 1)
        ctx.closePath()
        ctx.lineJoin = 'round'
        ctx.lineWidth = 3.5
        ctx.strokeStyle = MINI_RING
        ctx.stroke()
        ctx.fillStyle = '#5a6775'
        ctx.fill()
        ctx.lineWidth = 1.4
        ctx.strokeStyle = '#fff'
        ctx.stroke()
      }
    } else if (m.rival) {
      // 라이벌 — 찬 점 (페이스 보트 자리). 지나간 라이벌은 작은 점으로 뒤에 남는다
      const rival = localPathPoint(path, distance, -m.rival.gap, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
      const rx = center + rival.z * scaleSide
      const ry = baseY - rival.x * scaleForward
      if (ry > -8 && ry < size + 8) ringed(rx, ry, 4, '#ffffff')
      if (m.rival.previous) {
        const prev = localPathPoint(path, distance, -m.rival.previous.gap, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
        const px = center + prev.z * scaleSide
        const py = baseY - prev.x * scaleForward
        if (py > -8 && py < size + 8) ringed(px, py, 2.5, 'rgba(255,255,255,.6)')
      }
    } else if (m.regatta) {
      // 레가타 — 상대 세 척이 제 레인에. 지금 겨루는 배만 크게 그린다
      const target = m.regatta.target.name
      m.regatta.boats.forEach((boat, i) => {
        const at = localPathPoint(path, distance, -boat.gap, FLEET_LANE_OFFSETS[i] ?? PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
        const fx = center + at.z * scaleSide
        const fy = baseY - at.x * scaleForward
        if (fy > -8 && fy < size + 8) ringed(fx, fy, boat.name === target ? 4 : 2.8, boat.name === target ? '#ffffff' : 'rgba(255,255,255,.72)')
      })
    } else if (m.duel) {
      // 도전자 — 페이스 레인의 찬 점. 도전자가 없는 동안에는 나뿐이다
      if (m.duel.state !== 'rest') {
        const at = localPathPoint(path, distance, -m.duel.gap, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
        const dx = center + at.z * scaleSide
        const dy = baseY - at.x * scaleForward
        if (dy > -8 && dy < size + 8) ringed(dx, dy, 4, '#ffffff')
      }
    } else {
      // 페이스 보트 — 찬 점
      const pace = localPathPoint(path, distance, -m.gap, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
      const paceX = center + pace.z * scaleSide
      const paceY = baseY - pace.x * scaleForward
      if (paceY > -8 && paceY < size + 8) ringed(paceX, paceY, 4, '#ffffff')
    }
    // 나 — 삼각형
    ctx.beginPath()
    ctx.moveTo(center, baseY - 8)
    ctx.lineTo(center - 6, baseY + 6)
    ctx.lineTo(center + 6, baseY + 6)
    ctx.closePath()
    ctx.lineJoin = 'round'
    ctx.lineWidth = 4
    ctx.strokeStyle = MINI_RING
    ctx.stroke()
    ctx.fillStyle = '#fff'
    ctx.fill()
    ctx.restore()

    const actorLabel = m.shark
      ? `상어 ${Math.round(m.shark.gap)}m 뒤`
      : m.rival
        ? `${m.rival.name} ${m.rival.gap >= 0 ? '+' : ''}${Math.round(m.rival.gap)}m`
        : m.regatta
          ? `${m.regatta.rank}위, ${m.regatta.target.name} ${m.regatta.target.ahead ? '-' : '+'}${Math.abs(Math.round(m.regatta.target.gap))}m`
          : m.duel
            ? (m.duel.state === 'rest' ? `결투 ${m.duel.wins}승 ${m.duel.losses}패` : `${m.duel.name} ${m.duel.gap >= 0 ? '+' : ''}${Math.round(m.duel.gap)}m`)
            : `페이스 보트 ${m.gap >= 0 ? '+' : ''}${Math.round(m.gap)}m`
    canvas.setAttribute('aria-label', `앞으로 ${Math.max(0, Math.round(this.total - distance))}m, ${actorLabel}`)
    const caption = $('mini-caption')
    const text = `${(distance / 1000).toFixed(1)} / ${(this.total / 1000).toFixed(1)} km`
    if (this.text.get('mini-caption') !== text) {
      this.text.set('mini-caption', text)
      caption.innerHTML = `<b>${(distance / 1000).toFixed(1)}</b> / ${(this.total / 1000).toFixed(1)} km`
    }
  }
}
