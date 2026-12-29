import type { Course } from '../game/courses'
import { intensityAt, profileSections } from '../game/profile'
import { formatClock, formatSplit, formatSplitShort, SPLIT_DISPLAY_MAX } from '../game/physics'
import type { CourseTrend, TrendPoint } from '../game/progress'

/**
 * HUD·카드·기록 화면의 차트.
 *
 * 전부 인라인 SVG 문자열이다 — 폰트·이미지 파일 없이 그려지고, 테스트에서 DOM 없이 검증할 수 있다.
 *
 * 색의 역할을 나눈다:
 *  - 강도(얼마나 센 구간인지)는 **서열(ordinal)** 값이라 한 색상(호박색)의 밝기 단계로만 표현한다.
 *  - 목표 대비 빠름/느림은 **상태(status)** 값이라 초록/빨강을 쓴다. 두 역할이 같은 색을 쓰면
 *    코스 그래프의 붉은 구간이 "내가 뒤처졌다"로 읽히므로 섞지 않는다.
 *  - 글자는 색을 입지 않는다. 상태는 글자 옆의 점·화살표가 나른다.
 */

/** 코스 강도 그래프의 고정 세로 범위 — 모든 코스가 같은 자로 그려져 서로 비교된다 */
export const PROFILE_LO = 0.82
export const PROFILE_HI = 1.35

export interface SplitPoint {
  t: number
  split: number
}

const f1 = (v: number) => (Math.round(v * 10) / 10).toString()

function clamp(v: number, lo: number, hi: number) { return v < lo ? lo : v > hi ? hi : v }

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))
}

/** 강도 색 램프(호박색)를 세로 그라데이션으로. y는 강도→세로 위치 함수, lo~hi는 그 그래프의 강도 범위 */
function intensityGradient(id: string, y: (v: number) => number, lo = PROFILE_LO, hi = PROFILE_HI) {
  const at = (v: number) => f1(Math.max(0, Math.min(1, (v - lo) / (hi - lo))))
  return `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" y1="${f1(y(lo))}" x2="0" y2="${f1(y(hi))}">
    <stop offset="0" stop-color="var(--int-0, #fff1d6)"/>
    <stop offset="${at(1.0)}" stop-color="var(--int-1, #ffd89a)"/>
    <stop offset="${at(1.0 + (hi - 1.0) * 0.5)}" stop-color="var(--int-2, #ffb648)"/>
    <stop offset="1" stop-color="var(--int-3, #f0851a)"/>
  </linearGradient>`
}

/** 코스 강도를 n개로 샘플링 (고정 범위로 자른다) */
export function intensitySamples(course: Course, n: number): number[] {
  return Array.from({ length: n }, (_, i) =>
    clamp(intensityAt(course.profile, (i / (n - 1)) * course.durationSec), PROFILE_LO, PROFILE_HI))
}

/**
 * 레이스 화면 상단의 코스 띠.
 * 지나온 부분은 또렷하고 앞으로 올 부분은 흐리다(강조는 지나온 쪽). 기준 페이스(1.0)에 가는 선,
 * 구간 경계는 2px 틈, 5분마다 아래 눈금. 재생 헤드는 흰 선 + 어두운 테두리.
 * 폭을 재서 그리므로(늘리지 않음) 틈·선이 늘 같은 두께다.
 */
/** 코스 띠 위에 표시할 구간 — 파워 구간(powerZones.ts). start·end는 초 */
export interface StripMarker { start: number; end: number }

export function profileStripSvg(course: Course, width: number, height = 24, samples = 240, markers: readonly StripMarker[] = []): string {
  const W = Math.max(120, Math.round(width)), H = height, D = course.durationSec
  const y = (v: number) => H - 1 - ((clamp(v, PROFILE_LO, PROFILE_HI) - PROFILE_LO) / (PROFILE_HI - PROFILE_LO)) * (H - 2)
  const ys = intensitySamples(course, samples)
  const pts = ys.map((v, i) => `${f1((i / (samples - 1)) * W)},${f1(y(v))}`)
  const area = `M0,${H} L${pts.join(' L')} L${W},${H} Z`
  const line = `M${pts.join(' L')}`
  const gaps = profileSections(course.profile, D).slice(1)
    .map(s => `<rect x="${f1((s.start / D) * W - 1)}" y="0" width="2" height="${H}" fill="var(--hud-ring, #0f1a24)"/>`)
    .join('')
  const ticks: string[] = []
  for (let t = 300; t < D; t += 300) {
    const x = f1((t / D) * W)
    ticks.push(`<line x1="${x}" x2="${x}" y1="${H - 5}" y2="${H}" stroke="rgba(255,255,255,.55)" stroke-width="1"/>`)
  }
  // 파워 구간: 띠 아래쪽에 금색 막대. 강도 띠(옅은 주황 계열)와 구분되게 테두리 고리를 두른다
  const zoneMarks = markers
    .map(z => `<rect x="${f1((z.start / D) * W)}" y="${H - 4}" width="${f1(((z.end - z.start) / D) * W)}" height="4" rx="1" fill="var(--gold, #ffb648)" stroke="var(--hud-ring, #0f1a24)" stroke-width="1"/>`)
    .join('')
  const sections = profileSections(course.profile, D)
    .map(s => `<li>${formatClock(s.start)}–${formatClock(s.end)} ${escapeHtml(s.label)}</li>`).join('')
  return `<svg class="pf-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escapeHtml(course.name)} 강도 프로파일" aria-describedby="race-profile-alt">
    <defs>${intensityGradient('pf-int', y)}
      <clipPath id="prof-done"><rect id="prof-done-r" x="0" y="-2" width="0" height="${H + 4}"/></clipPath></defs>
    <path d="${area}" fill="url(#pf-int)" fill-opacity=".48"/>
    <path d="${line}" fill="none" stroke="var(--int-1, #ffd89a)" stroke-opacity=".8" stroke-width="1.3" stroke-linejoin="round"/>
    <g clip-path="url(#prof-done)">
      <path d="${area}" fill="url(#pf-int)" fill-opacity="1"/>
      <path d="${line}" fill="none" stroke="#fff" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/>
    </g>
    <line x1="0" x2="${W}" y1="${f1(y(1))}" y2="${f1(y(1))}" stroke="rgba(255,255,255,.38)" stroke-width="1"/>
    ${ticks.join('')}${gaps}${zoneMarks}
    <line id="s-prog-ring" x1="0" x2="0" y1="-3" y2="${H + 3}" stroke="var(--hud-ring, #0f1a24)" stroke-width="6" stroke-linecap="round"/>
    <line id="s-prog" x1="0" x2="0" y1="-3" y2="${H + 3}" stroke="#fff" stroke-width="2" stroke-linecap="round"/>
  </svg><ul class="sr-only" id="race-profile-alt">${sections}</ul>`
}

/**
 * 코스 카드의 작은 그래프. 기준 페이스(1.0)에 가는 선을 긋고 그 위로 솟은 만큼을 호박색으로 채운다.
 * 세로 범위는 카드마다 잡되 최소 0.88~1.12는 보장한다 — ±3%짜리 잔물결도 모양이 보이고,
 * 스프린트처럼 큰 코스는 그만큼 더 솟는다 (정확한 범위는 카드의 '페이스 97~103%' 글자가 말해 준다).
 * 가장 센 곳이 기준보다 5% 넘게 높으면 그 자리에 ×1.28 같은 값을 하나만 적는다.
 */
export function sparklineSvg(course: Course, id = course.id): string {
  const N = 96, W = 100, H = 44
  const raw = Array.from({ length: N }, (_, i) => intensityAt(course.profile, (i / (N - 1)) * course.durationSec))
  const lo = Math.min(...raw, 0.88), hi = Math.max(...raw, 1.12)
  const y = (v: number) => H - 3 - ((clamp(v, lo, hi) - lo) / (hi - lo)) * (H - 6)
  const pts = raw.map((v, i) => `${f1((i / (N - 1)) * W)},${f1(y(v))}`)
  const yb = f1(y(1))
  const area = `M0,${yb} L${pts.join(' L')} L${W},${yb} Z`
  const peakI = raw.indexOf(Math.max(...raw))
  const peak = raw[peakI]!
  const ticks: string[] = []
  for (let t = 600; t < course.durationSec; t += 600) {
    const x = f1((t / course.durationSec) * W)
    ticks.push(`<line x1="${x}" x2="${x}" y1="${H - 3}" y2="${H}" class="spark-tick"/>`)
  }
  const gid = `sp-${id}`
  return `<div class="spark-wrap"><svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <defs>${intensityGradient(gid, y, lo, hi)}</defs>
    <path d="${area}" fill="url(#${gid})" fill-opacity=".7"/>
    <line x1="0" x2="${W}" y1="${yb}" y2="${yb}" class="spark-base"/>
    <polyline points="${pts.join(' ')}" class="spark-line"/>${ticks.join('')}
  </svg>${peak > 1.05 ? `<span class="spark-peak num" style="left:${f1((peakI / (N - 1)) * 100)}%">×${peak.toFixed(2)}</span>` : ''}</div>`
}

// ── 스플릿 추이 차트 (기록·요약) ──────────────────────────

export interface SplitChartOptions {
  /** DOM id 접두사 — 한 화면에 여러 차트가 있어도 clipPath id가 겹치지 않게 */
  id: string
  curve: SplitPoint[]
  /** 기준 스플릿 (초/500m). 코스가 있으면 목표선 = base / intensity(t) */
  baseSplit: number
  course: Course | null
  durationSec: number
  width: number
  height?: number
  /** 겹쳐 그릴 지난 기록 (같은 코스의 바로 앞 완주) — 회색 점선. 견주는 상대이지 오늘의 값이 아니다 */
  past?: { label: string; curve: SplitPoint[] }
}

export interface SplitChartPoint extends SplitPoint {
  x: number
  y: number
  /** 그 시각의 목표 스플릿. 코스를 모르면 null */
  target: number | null
  /** 지난 기록의 그 시각 스플릿. 겹쳐 그리지 않거나 그 시각의 값이 없으면 null */
  past: number | null
}

export interface SplitChartModel {
  html: string
  points: SplitChartPoint[]
  plot: { l: number; r: number; t: number; b: number; W: number; H: number }
  tMax: number
  lo: number
  hi: number
  step: number
}

/** 스플릿 축 눈금 간격 후보 (초) — 5초부터 5분까지 */
const SPLIT_STEPS = [5, 10, 15, 30, 60, 120, 300] as const
/** 세로축 눈금 칸 수의 상한 — 140px 높이에 글자가 겹치지 않는 만큼 */
const SPLIT_MAX_INTERVALS = 8

/**
 * 스플릿 축의 깔끔한 범위. 눈금 칸이 SPLIT_MAX_INTERVALS를 넘지 않는 가장 촘촘한 간격을 고른다 —
 * 범위가 5:28~10:00처럼 넓어도(기기가 엉뚱한 페이스를 보낼 때) 눈금 글자가 서로 겹치지 않는다.
 */
export function niceSplitDomain(lo: number, hi: number): { lo: number; hi: number; step: number } {
  for (const step of SPLIT_STEPS) {
    const nlo = Math.floor(lo / step) * step
    let nhi = Math.ceil(hi / step) * step
    if (nhi - nlo < step * 2) nhi = nlo + step * 2
    if ((nhi - nlo) / step <= SPLIT_MAX_INTERVALS || step === SPLIT_STEPS[SPLIT_STEPS.length - 1]) return { lo: nlo, hi: nhi, step }
  }
  return { lo, hi, step: hi - lo }   // 닿지 않는다 — 위 반복문이 마지막 후보에서 늘 돌려준다
}

/** 가로축 글자 하나의 폭 (px) — '30:00' 다섯 글자를 눈금 글자 크기(10px)로 적은 폭. 재 보면 28.3px이다 */
const X_LABEL_WIDTH = 28
/** 가로축 글자 하나가 차지하는 칸 (px) — 글자 폭에 틈 10px. 이보다 촘촘하면 글자가 서로 붙는다. 시간 눈금과 추이 차트의 날짜가 같이 쓴다 */
const X_LABEL_SLOT = 38

/**
 * 시간 축에서 글자를 적을 눈금 (초). 눈금 선은 다 긋고 글자만 솎는다 — 좁은 화면에서 '25:00'과 '30:00'이 겹치지 않게.
 * 처음(0:00)과 끝(전체 시간)은 늘 적으므로 그 사이의 눈금만 고른다.
 * 좁으면 몇 눈금마다 하나씩 적는데, 전체가 눈금으로 딱 나뉘면 끝까지 같은 간격이 되는 수를 고른다 (30분에 10분마다, 40분에 20분마다).
 * 끝 글자에 너무 가까운 눈금(37분 기록의 35:00)은 글자를 적지 않는다.
 */
export function timeTickLabels(tMax: number, step: number, plotWidth: number): number[] {
  const ticks: number[] = []
  for (let t = step; t < tMax - 1; t += step) ticks.push(t)
  if (!ticks.length || !(plotWidth > 0)) return []
  const px = (t: number) => (t / tMax) * plotWidth
  // 처음과 끝 글자는 눈금에 가운데를 맞추지 않고 그림 안쪽으로 붙여 적는다 — 옆 눈금은 한 칸에 글자 반 폭을 더한 만큼 떨어져야 한다
  const need = X_LABEL_SLOT + X_LABEL_WIDTH / 2
  const least = Math.max(1, Math.ceil(need / px(step) - 1e-9))
  const whole = tMax / step
  let every = least
  if (Number.isInteger(whole)) {
    for (let d = least; d < whole; d++) if (whole % d === 0) { every = d; break }
  }
  return ticks.filter((t, i) => (i + 1) % every === 0 && plotWidth - px(t) >= need)
}

/**
 * 스플릿 추이 차트 모델. y는 뒤집는다 — 스플릿이 작을수록 빠르므로 위가 빠른 쪽.
 * 목표선을 알면 그보다 빠른 구간은 초록, 느린 구간은 빨강으로 사이를 옅게 칠한다(목표 대비 = 상태 색).
 * 직접 표기는 가장 빠른 지점 하나와 끝점뿐이고, 나머지 값은 눈금·툴팁·표가 맡는다.
 */
export function buildSplitChart(o: SplitChartOptions): SplitChartModel | null {
  const valid = (p: SplitPoint) => isFinite(p.split) && p.split > 0 && p.split <= SPLIT_DISPLAY_MAX
  const pts = o.curve.filter(valid)
  if (pts.length < 2) return null
  const W = Math.max(200, Math.round(o.width)), H = o.height ?? 140
  const plot = { l: 48, r: 16, t: 14, b: 24, W, H }
  const tMax = Math.max(o.durationSec || 0, pts[pts.length - 1]!.t, 1)
  const hasTarget = o.course !== null && isFinite(o.baseSplit) && o.baseSplit > 0
  const target = (t: number) => hasTarget ? o.baseSplit / intensityAt(o.course!.profile, t) : null

  const TN = 121
  const targetLine = hasTarget
    ? Array.from({ length: TN }, (_, i) => ({ t: (i / (TN - 1)) * tMax, split: target((i / (TN - 1)) * tMax)! }))
    : []
  let lo = Math.min(...pts.map(p => p.split)) - 2
  let hi = Math.max(...pts.map(p => p.split)) + 2
  if (targetLine.length) {
    lo = Math.min(lo, Math.min(...targetLine.map(p => p.split)) - 4)
    hi = Math.max(hi, Math.max(...targetLine.map(p => p.split)) + 4)
  }
  const past = (o.past?.curve ?? []).filter(p => valid(p) && p.t <= tMax)
  const hasPast = past.length >= 2
  if (hasPast) {
    lo = Math.min(lo, Math.min(...past.map(p => p.split)) - 2)
    hi = Math.max(hi, Math.max(...past.map(p => p.split)) + 2)
  }
  /** 지난 기록에서 그 시각(±30초)에 가장 가까운 값 — 두 곡선 모두 1분 간격이라 대개 같은 시각이다 */
  const pastAt = (t: number): number | null => {
    if (!hasPast) return null
    const near = past.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a))
    return Math.abs(near.t - t) <= 30 ? near.split : null
  }
  const domain = niceSplitDomain(lo, hi)
  lo = domain.lo; hi = domain.hi
  const x = (t: number) => plot.l + (t / tMax) * (W - plot.l - plot.r)
  const y = (s: number) => plot.t + ((s - lo) / (hi - lo)) * (H - plot.t - plot.b)

  const points: SplitChartPoint[] = pts.map(p => ({ t: p.t, split: p.split, x: x(p.t), y: y(p.split), target: target(p.t), past: pastAt(p.t) }))

  // 눈금과 격자 (실선 헤어라인, 글자는 흐린 잉크)
  const grid: string[] = []
  // 눈금이 촘촘하면 글자는 하나 걸러 적는다 — 선은 다 긋는다
  const tickCount = Math.round((hi - lo) / domain.step)
  const labelEvery = tickCount > 7 ? 2 : 1
  for (let k = 0, s = lo; s <= hi + 1e-6; s += domain.step, k++) {
    const yy = f1(y(s))
    grid.push(`<line class="hgrid" x1="${plot.l}" x2="${W - plot.r}" y1="${yy}" y2="${yy}"/>`)
    if (k % labelEvery === 0 || k === tickCount) {
      // 범위가 아주 넓으면 축이 0에서 시작한다 — 0은 페이스가 아니라 '--:--'로 찍히므로 따로 적는다
      grid.push(`<text class="htick num" x="${plot.l - 8}" y="${f1(y(s) + 3.5)}" text-anchor="end">${s > 0 ? formatSplitShort(s) : '0:00'}</text>`)
    }
  }
  const minuteStep = tMax > 2400 ? 600 : 300
  // 눈금 선은 다 긋고, 글자는 겹치지 않는 눈금에만 적는다
  const labeled = new Set(timeTickLabels(tMax, minuteStep, W - plot.l - plot.r))
  for (let t = minuteStep; t < tMax - 1; t += minuteStep) {
    const xx = f1(x(t))
    grid.push(`<line class="hgrid v" x1="${xx}" x2="${xx}" y1="${plot.t}" y2="${H - plot.b}"/>`)
    if (labeled.has(t)) grid.push(`<text class="htick num" x="${xx}" y="${H - 7}" text-anchor="middle">${formatClock(t)}</text>`)
  }
  grid.push(`<text class="htick num" x="${plot.l}" y="${H - 7}" text-anchor="start">0:00</text>`)
  grid.push(`<text class="htick num" x="${W - plot.r}" y="${H - 7}" text-anchor="end">${formatClock(tMax)}</text>`)

  // 목표선과 목표 대비 띠
  let bands = ''
  let targetPath = ''
  if (targetLine.length) {
    targetPath = `<path class="hcurve-target" d="M${targetLine.map(p => `${f1(x(p.t))},${f1(y(p.split))}`).join(' L')}"/>`
    const tv = points.map(p => p.target!)
    const fastTop = points.map((p, i) => `${f1(p.x)},${f1(y(Math.min(p.split, tv[i]!)))}`)
    const slowBottom = points.map((p, i) => `${f1(p.x)},${f1(y(Math.max(p.split, tv[i]!)))}`)
    const along = points.map((p, i) => `${f1(p.x)},${f1(y(tv[i]!))}`)
    bands = `<path class="hband fast" d="M${fastTop.join(' L')} L${[...along].reverse().join(' L')} Z"/>
      <path class="hband slow" d="M${along.join(' L')} L${[...slowBottom].reverse().join(' L')} Z"/>`
  } else {
    const base = f1(H - plot.b)
    bands = `<path class="hband wash" d="M${points.map(p => `${f1(p.x)},${f1(p.y)}`).join(' L')} L${f1(points[points.length - 1]!.x)},${base} L${f1(points[0]!.x)},${base} Z"/>`
  }

  const pastPath = hasPast ? `<path class="hcurve-past" d="M${past.map(p => `${f1(x(p.t))},${f1(y(p.split))}`).join(' L')}"/>` : ''
  const line = `<path class="hcurve-line" d="M${points.map(p => `${f1(p.x)},${f1(p.y)}`).join(' L')}"/>`
  const best = points.reduce((a, b) => (b.split < a.split ? b : a))
  const last = points[points.length - 1]!
  const labelY = best.y - 10 < plot.t + 8 ? best.y + 16 : best.y - 9
  const marks = `<circle class="hdot" cx="${f1(best.x)}" cy="${f1(best.y)}" r="4"/>
    <text class="hlabel num" x="${f1(best.x)}" y="${f1(labelY)}" text-anchor="middle">${formatSplit(best.split)}</text>
    <circle class="hdot" cx="${f1(last.x)}" cy="${f1(last.y)}" r="4"/>`

  const pastLabel = hasPast ? escapeHtml(o.past!.label) : ''
  const legend = `<div class="hlegend"><span><i class="me"></i>내 스플릿</span>${hasTarget ? '<span><i class="tg"></i>목표</span>' : ''}${hasPast ? `<span><i class="pv"></i>${pastLabel}</span>` : ''}<span class="hint">위가 빠름</span></div>`
  const rows = points.map(p => `<tr><td>${formatClock(p.t)}</td><td>${formatSplit(p.split)}</td><td>${p.target === null ? '—' : formatSplit(p.target)}</td><td>${p.target === null ? '—' : signedSeconds(p.split - p.target)}</td>${hasPast ? `<td>${p.past === null ? '—' : formatSplit(p.past)}</td>` : ''}</tr>`).join('')
  const table = `<details class="htable"><summary>표로 보기</summary><table><thead><tr><th>시각</th><th>스플릿</th><th>목표</th><th>차이</th>${hasPast ? `<th>${pastLabel}</th>` : ''}</tr></thead><tbody>${rows}</tbody></table></details>`

  const html = `<div class="hchart" style="height:${H}px">
    <svg class="hcurve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="스플릿 추이">
      ${grid.join('')}${bands}${targetPath}${pastPath}${line}${marks}
      <line class="hx" id="${o.id}-hx" x1="0" x2="0" y1="${plot.t}" y2="${H - plot.b}" style="display:none"/>
    </svg><div class="htip num" id="${o.id}-tip" hidden></div></div>${legend}${table}`
  return { html, points, plot, tMax, lo, hi, step: domain.step }
}

export function signedSeconds(d: number): string {
  if (!isFinite(d)) return '—'
  if (Math.abs(d) < 0.05) return '±0.0s'
  return `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(1)}s`
}

/**
 * 차트를 호스트에 그리고 십자선·툴팁을 붙인다. 폭을 재야 하므로 호스트가 화면에 보일 때 부른다.
 */
export function renderSplitChart(host: HTMLElement, o: Omit<SplitChartOptions, 'width'>): SplitChartModel | null {
  const model = buildSplitChart({ ...o, width: host.clientWidth || 600 })
  if (!model) {
    host.innerHTML = '<div class="hcurve-cap"><span>곡선을 그릴 기록이 부족합니다</span></div>'
    return null
  }
  host.innerHTML = model.html
  const svg = host.querySelector('svg')!
  const hx = host.querySelector<SVGLineElement>(`#${CSS.escape(o.id)}-hx`)!
  const tip = host.querySelector<HTMLElement>(`#${CSS.escape(o.id)}-tip`)!
  const { plot, tMax, points } = model
  const show = (clientX: number) => {
    const rect = svg.getBoundingClientRect()
    const px = clientX - rect.left
    const t = ((px - plot.l) / (plot.W - plot.l - plot.r)) * tMax
    let best = points[0]!
    for (const p of points) if (Math.abs(p.t - t) < Math.abs(best.t - t)) best = p
    hx.setAttribute('x1', String(best.x))
    hx.setAttribute('x2', String(best.x))
    hx.style.display = ''
    const delta = best.target === null ? '' : ` · 목표 ${formatSplit(best.target)} (${signedSeconds(best.split - best.target)})`
    const past = best.past === null || !o.past ? '' : ` · ${o.past.label} ${formatSplit(best.past)}`
    tip.textContent = `${formatClock(best.t)} · ${formatSplit(best.split)}${delta}${past}`
    tip.hidden = false
    const flip = best.x > plot.W * 0.6
    tip.style.left = `${best.x}px`
    tip.style.transform = flip ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
  }
  svg.addEventListener('pointermove', e => show(e.clientX))
  svg.addEventListener('pointerdown', e => show(e.clientX))
  svg.addEventListener('pointerleave', () => { hx.style.display = 'none'; tip.hidden = true })
  return model
}

// ── 같은 코스의 최근 기록 추이 (요약) ──────────────────────

export interface TrendChartPoint extends TrendPoint {
  x: number
  y: number
}

export interface TrendChartModel {
  html: string
  points: TrendChartPoint[]
  plot: { l: number; r: number; t: number; b: number; W: number; H: number }
  lo: number
  hi: number
  step: number
}

/** 거리 축 눈금 간격 후보 (m) */
const DISTANCE_STEPS = [20, 50, 100, 200, 500, 1000, 2000, 5000] as const

/** 거리 축의 깔끔한 범위 — 눈금 칸이 넷을 넘지 않게 */
export function niceDistanceDomain(lo: number, hi: number): { lo: number; hi: number; step: number } {
  for (const step of DISTANCE_STEPS) {
    const nlo = Math.floor(lo / step) * step
    let nhi = Math.ceil(hi / step) * step
    if (nhi - nlo < step * 2) nhi = nlo + step * 2
    if ((nhi - nlo) / step <= 4 || step === DISTANCE_STEPS[DISTANCE_STEPS.length - 1]) return { lo: Math.max(0, nlo), hi: nhi, step }
  }
  return { lo, hi, step: hi - lo }
}

/** '12/21' */
function shortDate(dateKey: string): string {
  const [, m, d] = dateKey.split('-').map(Number)
  return m && d ? `${m}/${d}` : dateKey
}

/**
 * 같은 코스를 탄 최근 기록들의 거리 추이. 오늘이 주인공이라 오늘 점만 색을 입고 나머지는 회색이다(강조).
 * 변화가 100m 안팎이라 막대(0에서 시작)로는 차이가 안 보인다 — 점과 선으로 그리고 세로축은 기록 범위에 맞춘다.
 * 지난 최고는 금색 마름모(모양도 다르다), 값은 오늘과 지난 최고에만 적는다. 나머지는 눌렀을 때와 표가 맡는다.
 */
export function buildTrendChart(trend: CourseTrend, width: number, height = 132): TrendChartModel | null {
  const src = trend.points
  if (src.length < 2) return null
  const W = Math.max(220, Math.round(width)), H = height
  const plot = { l: 40, r: 14, t: 24, b: 24, W, H }
  const ds = src.map(p => p.distance)
  const span = Math.max(...ds) - Math.min(...ds)
  const pad = Math.max(40, span * 0.2)
  const domain = niceDistanceDomain(Math.min(...ds) - pad, Math.max(...ds) + pad)
  const { lo, hi, step } = domain
  const band = (W - plot.l - plot.r) / src.length
  const x = (i: number) => plot.l + band * (i + 0.5)
  const y = (d: number) => H - plot.b - ((d - lo) / (hi - lo)) * (H - plot.t - plot.b)
  const points: TrendChartPoint[] = src.map((p, i) => ({ ...p, x: x(i), y: y(p.distance) }))
  const digits = step < 100 ? 2 : 1
  const kmText = (m: number, dg = 2) => (m / 1000).toFixed(dg)

  const grid: string[] = []
  for (let v = lo; v <= hi + 1e-6; v += step) {
    const yy = f1(y(v))
    grid.push(`<line class="hgrid" x1="${plot.l}" x2="${W - plot.r}" y1="${yy}" y2="${yy}"/>`)
    grid.push(`<text class="htick num" x="${plot.l - 8}" y="${f1(y(v) + 3.5)}" text-anchor="end">${kmText(v, digits)}</text>`)
  }
  // 날짜는 칸이 넉넉할 때만 다 적고, 좁으면 처음과 오늘만
  const allDates = band >= X_LABEL_SLOT
  const dates = points.map((p, i) => (p.today || allDates || i === 0)
    ? `<text class="htick num${p.today ? ' today' : ''}" x="${f1(p.x)}" y="${H - 7}" text-anchor="middle">${p.today ? '오늘' : shortDate(p.date)}</text>`
    : '').join('')

  const line = `<path class="tr-line" d="M${points.map(p => `${f1(p.x)},${f1(p.y)}`).join(' L')}"/>`
  const marks = points.map(p => {
    if (p.today) return `<circle class="tr-dot today" cx="${f1(p.x)}" cy="${f1(p.y)}" r="6"/>`
    if (p.best) {
      const r = 5.5
      return `<path class="tr-dot best" d="M${f1(p.x)},${f1(p.y - r)} L${f1(p.x + r)},${f1(p.y)} L${f1(p.x)},${f1(p.y + r)} L${f1(p.x - r)},${f1(p.y)} Z"/>`
    }
    return `<circle class="tr-dot" cx="${f1(p.x)}" cy="${f1(p.y)}" r="4"/>`
  }).join('')
  // 직접 표기: 오늘과 (오늘이 아닌) 최고만. 위에 자리가 없으면 아래에 적는다
  const labels = points.filter(p => p.today || p.best).map(p => {
    const above = p.y - 12 >= 10
    const text = `${kmText(p.distance)}${p.best ? (p.today ? ' 최고' : ' 지난 최고') : ''}`
    // 글자가 그림 밖으로 나가지 않게 가장자리에서는 정렬을 바꾼다
    const anchor = p.x > W - plot.r - 44 ? 'end' : p.x < plot.l + 30 ? 'start' : 'middle'
    const tx = anchor === 'end' ? p.x + 8 : anchor === 'start' ? p.x - 8 : p.x
    return `<text class="hlabel num" x="${f1(tx)}" y="${f1(above ? p.y - 11 : p.y + 20)}" text-anchor="${anchor}">${text}</text>`
  }).join('')
  // 눌러서 읽는 자리는 점이 아니라 칸 전체다
  const hits = points.map((p, i) => `<rect class="tr-hit" data-i="${i}" x="${f1(plot.l + band * i)}" y="0" width="${f1(band)}" height="${H}" tabindex="0" role="img" aria-label="${p.today ? '오늘' : shortDate(p.date)} ${kmText(p.distance)}킬로미터"/>`).join('')

  const rows = [...points].reverse().map(p => `<tr><td>${p.today ? '오늘' : shortDate(p.date)}${p.best ? ' · 최고' : ''}</td><td>${kmText(p.distance)} km</td><td>${formatSplit(p.avgSplit)}</td></tr>`).join('')
  const table = `<details class="htable"><summary>표로 보기</summary><table><thead><tr><th>날짜</th><th>거리</th><th>평균 스플릿</th></tr></thead><tbody>${rows}</tbody></table></details>`

  const html = `<div class="hchart" style="height:${H}px">
    <svg class="hcurve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="이 코스 최근 기록의 거리 추이 (km)">
      ${grid.join('')}${dates}${line}${marks}${labels}${hits}
    </svg><div class="htip num" hidden></div></div>${table}`
  return { html, points, plot, lo, hi, step }
}

/** 추이 차트를 호스트에 그리고, 칸을 누르거나 올리면 그 날의 값을 보여 준다. 폭을 재므로 호스트가 보일 때 부른다 */
export function renderTrendChart(host: HTMLElement, trend: CourseTrend): TrendChartModel | null {
  const model = buildTrendChart(trend, host.clientWidth || 520)
  if (!model) { host.innerHTML = ''; return null }
  host.innerHTML = model.html
  const tip = host.querySelector<HTMLElement>('.htip')!
  const show = (i: number) => {
    const p = model.points[i]
    if (!p) return
    tip.textContent = `${p.today ? '오늘' : shortDate(p.date)} · ${(p.distance / 1000).toFixed(2)} km · ${formatSplit(p.avgSplit)}/500m`
    tip.hidden = false
    const flip = p.x > model.plot.W * 0.6
    tip.style.left = `${p.x}px`
    tip.style.transform = flip ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
  }
  const hide = () => { tip.hidden = true }
  for (const hit of host.querySelectorAll<SVGRectElement>('.tr-hit')) {
    const i = Number(hit.dataset.i)
    hit.addEventListener('pointerenter', () => show(i))
    hit.addEventListener('pointerdown', () => show(i))
    hit.addEventListener('focus', () => show(i))
    hit.addEventListener('pointerleave', hide)
    hit.addEventListener('blur', hide)
  }
  return model
}

/** 비교 칩 — 글자는 잉크색, 방향 글리프가 색을 나른다. upGood=false면 작을수록 좋다(스플릿). */
export function deltaChipHtml(d: number, unit: 'm' | 's', ref: string, upGood = true): string {
  if (!isFinite(d)) return ''
  const dir = d > 0.5 ? 'up' : d < -0.5 ? 'down' : 'flat'
  const good = dir === 'flat' ? 'flat' : (dir === 'up') === upGood ? 'good' : 'bad'
  const glyph = dir === 'up' ? '▲' : dir === 'down' ? '▼' : '●'
  const value = dir === 'flat' ? '같음' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(unit === 's' ? 1 : 0)}${unit}`
  return `<span class="delta ${good}"><i>${glyph}</i><b class="num">${value}</b><span>${escapeHtml(ref)}</span></span>`
}
