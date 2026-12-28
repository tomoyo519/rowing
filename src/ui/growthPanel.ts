import {
  BLOCK_WEEKS, MIN_SECONDS, WINDOW, comparable, compare, courseOptions, distanceAt, growthSeries, inCourse, metricOf, weeklyVolume,
  type Basis, type Comparison, type GrowthPoint, type MetricChange, type MetricId, type WeeklyVolume,
} from '../game/growth'
import { totalDistance, type SessionRecord } from '../game/history'
import { dateKeyOf } from '../game/journal'
import { formatSplit } from '../game/physics'
import { escapeHtml, niceSplitDomain } from './charts'

/**
 * 기록 화면의 성장 블록 — 과거의 나와 지금의 나(나란히 달리기 + 네 가지 값), 기록마다의 흐름, 주마다 저은 거리.
 * 무엇을 견줄지는 game/growth.ts(순수 함수)가 정하고 여기서는 그리기만 한다.
 *
 * 색은 하나(청록)다: 과거의 나는 옅게, 지금의 나는 짙게. 세 그림에서 같은 뜻으로만 쓴다. 지난 기록 하나하나는 회색 점, 최고는 금색 마름모.
 * 못 미친 값은 빨갛게 적지 않는다 — 좋아진 것만 초록 화살표를 받고 나머지는 숫자만 적는다 (요약 화면과 같은 말투).
 */

const f1 = (v: number) => (Math.round(v * 10) / 10).toString()
const km = (m: number, digits = 1) => (m / 1000).toFixed(digits)
/** '12/21' */
const shortDate = (key: string) => { const [, m, d] = key.split('-').map(Number); return `${m}/${d}` }
/** '2026.12.21' — 해가 섞인 기록에서 어느 해인지 알 수 있게 */
const longDate = (key: string) => key.split('-').map(Number).join('.')
const pastWord = (basis: Basis) => (basis === 'first' ? '처음' : `${BLOCK_WEEKS}주 전`)

function reducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** 단위를 뺀 값. 페이스는 먼저 0.1초로 반올림한다 — 1:59.96이 '1:60.0'으로 적히지 않게 */
export function valueText(id: MetricId, v: number): string {
  return id === 'pace' ? formatSplit(Math.round(v * 10) / 10) : v.toFixed(metricOf(id).digits)
}

/** 좋아진(또는 못 미친) 만큼. 페이스는 부호 대신 말로 적는다 — '+3초'가 빨라진 건지 느려진 건지 헷갈린다 */
export function gainText(c: MetricChange): string {
  if (c.state === 'same') return '비슷'
  const m = metricOf(c.id), g = Math.abs(c.gain).toFixed(m.digits)
  if (c.id === 'pace') return `${g}초 ${c.state === 'better' ? '빠름' : '느림'}`
  return `${c.state === 'better' ? '+' : '−'}${g}${m.unit}`
}

/** 맨 위 한 문장 — 좋아진 것 가운데 가장 와닿는 것 하나. 좋아진 게 없으면 지금까지 쌓은 것을 말한다 */
export function headline(cmp: Comparison, total: { sessions: number; meters: number }): string {
  const since = `${pastWord(cmp.basis)}보다`
  const better = new Map(cmp.changes.filter(c => c.state === 'better').map(c => [c.id, c.gain]))
  if (better.has('pace')) return `${since} 500m 페이스가 ${better.get('pace')!.toFixed(1)}초 빨라졌어요`
  if (better.has('power')) return `${since} ${better.get('power')!.toFixed(0)}W 더 세게 저어요`
  if (better.has('stroke')) return `${since} 한 번 저을 때 ${better.get('stroke')!.toFixed(1)}m 더 나아가요`
  if (better.has('distance')) return `${since} 한 번에 ${better.get('distance')!.toFixed(2)}km 더 멀리 가요`
  return `지금까지 ${total.sessions}번, ${km(total.meters)}km를 저었어요`
}

/** '9/20~9/27 3번 평균' */
function windowText(rs: readonly SessionRecord[]): string {
  const a = shortDate(dateKeyOf(rs[0]!.at)), b = shortDate(dateKeyOf(rs[rs.length - 1]!.at))
  return `${a === b ? a : `${a}~${b}`} ${rs.length === 1 ? '기록' : `${rs.length}번 평균`}`
}

/**
 * 나란히 달리기 — 과거의 나와 지금의 나가 각자의 평균 페이스로 같은 시간을 탔을 때 간 거리.
 * 막대라서 0에서 시작한다. 시간은 가장 최근에 탄 코스의 길이다.
 */
function raceHtml(cmp: Comparison, grown: boolean): string {
  const pace = cmp.changes.find(c => c.id === 'pace')
  if (!pace) return ''
  const last = cmp.now[cmp.now.length - 1]!
  const seconds = last.durationSec > 0 ? last.durationSec : last.elapsed
  const minutes = Math.round(seconds / 60)
  const past = distanceAt(pace.past, seconds), now = distanceAt(pace.now, seconds)
  const max = Math.max(past, now)
  const pastName = `${pastWord(cmp.basis)}의 나`
  const lane = (cls: string, name: string, m: number) => `
    <div class="gr-lane ${cls}"><span>${name}</span>
      <div class="gr-water"><i style="width:${((m / max) * 100).toFixed(1)}%"></i></div>
      <b class="num">${km(m, 2)}<small>km</small></b></div>`
  const gap = Math.round(now - past)
  return `
    <div class="gr-race${grown ? ' grown' : ''}" role="img" aria-label="평균 페이스로 ${minutes}분을 타면 ${pastName} ${km(past, 2)}킬로미터, 지금의 나 ${km(now, 2)}킬로미터">
      ${lane('past', pastName, past)}${lane('now', '지금의 나', now)}
    </div>
    <p class="gr-cap">${gap >= 1 ? `평균 페이스로 ${minutes}분을 나란히 타면 <b class="num">지금의 내가 ${gap}m 앞서요</b>` : `평균 페이스로 ${minutes}분을 탔을 때 가는 거리`}</p>
    <p class="gr-cap sm">${pastName} ${windowText(cmp.past)} · 지금의 나 ${windowText(cmp.now)}</p>`
}

// ── 값 네 칸 ────────────────────────────────────────────────

/** 작은 흐름 선의 최대 점 수 */
const SPARK_POINTS = 24

/**
 * 작은 흐름 선. 위가 언제나 좋은 쪽이다. 선 전체는 회색, '지금의 나'에 해당하는 끝부분만 색을 입는다.
 * 가로로 늘려 그리므로(viewBox) 점은 찍지 않는다.
 */
export function sparkSvg(all: readonly number[], lowerIsBetter: boolean, nowCount: number): string {
  if (all.length < 2) return ''
  const W = 100, H = 24, pad = 3
  // 기록이 많으면 SPARK_POINTS칸으로 묶어 평균 낸다 — 작은 그림에서는 잔떨림이 아니라 흐름만 읽힌다
  const n = Math.min(all.length, SPARK_POINTS)
  const values = Array.from({ length: n }, (_, i) => {
    const part = all.slice(Math.floor((i * all.length) / n), Math.floor(((i + 1) * all.length) / n))
    return part.reduce((a, b) => a + b, 0) / part.length
  })
  const lo = Math.min(...values), hi = Math.max(...values)
  const x = (i: number) => (i / (values.length - 1)) * W
  const y = (v: number) => {
    if (hi === lo) return H / 2
    const k = (v - lo) / (hi - lo)
    return pad + (lowerIsBetter ? k : 1 - k) * (H - pad * 2)
  }
  const path = (from: number) => `M${values.slice(from).map((v, i) => `${f1(x(from + i))},${f1(y(v))}`).join(' L')}`
  const nowFrom = Math.max(0, n - Math.max(2, Math.round((nowCount * n) / all.length)))
  return `<svg class="gr-spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><path d="${path(0)}"/><path class="now" d="${path(nowFrom)}"/></svg>`
}

function tileHtml(c: MetricChange, cmp: Comparison, rows: readonly SessionRecord[], selected: boolean): string {
  const m = metricOf(c.id)
  const series = growthSeries(rows, c.id).map(p => p.avg)
  return `<button type="button" class="tile gr-tile${selected ? ' sel' : ''}" data-metric="${c.id}" aria-pressed="${selected}">
    <span class="k">${m.label}</span>
    <span class="v">${valueText(c.id, c.now)}<span>${m.unit}</span></span>
    <span class="gr-was num">${pastWord(cmp.basis)} ${valueText(c.id, c.past)}</span>
    <span class="delta ${c.state === 'better' ? 'good' : 'flat'}"><i aria-hidden="true">${c.state === 'better' ? '▲' : '●'}</i><b class="num">${gainText(c)}</b></span>
    ${sparkSvg(series, m.lowerIsBetter, cmp.now.length)}
  </button>`
}

// ── 그래프 ──────────────────────────────────────────────────

const round6 = (v: number) => Math.round(v * 1e6) / 1e6
/** 페이스 축 눈금의 m:ss. 눈금은 값보다 넓게 잡혀 10분을 넘을 수 있다 — formatSplitShort는 그런 값을 '--:--'로 적는다 */
const splitTick = (v: number) => `${Math.floor(v / 60)}:${String(Math.round(v % 60)).padStart(2, '0')}`

/** 1·2·5 계열의 깔끔한 축. 눈금 칸은 다섯을 넘지 않고, 0 아래로 내려가지 않는다 */
export function niceDomain(lo: number, hi: number): { lo: number; hi: number; step: number } {
  const raw = Math.max(hi - lo, 1e-6) / 4
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw * 0.999)!
  const a = Math.max(0, round6(Math.floor(lo / step + 1e-9) * step))
  const b = round6(Math.ceil(hi / step - 1e-9) * step)
  return { lo: a, hi: b > a ? b : round6(a + step), step }
}

interface Box { x0: number; x1: number; y0: number; y1: number }
const overlaps = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
/** 11px 글자의 대략의 폭 — 한글은 넓고 숫자·기호는 좁다 */
const textWidth = (s: string) => [...s].reduce((a, ch) => a + (ch.charCodeAt(0) > 255 ? 11.5 : 6.6), 0)

export interface RefLine { label: string; value: number }

export interface GrowthChart {
  html: string
  /** 눌러 읽을 자리의 가로 위치 (점·막대마다 하나) */
  xs: number[]
  W: number
}

/**
 * 기록 하나가 점 하나(회색), 선은 최근 WINDOW번의 평균이라 하루의 출렁임 대신 흐름을 보여 준다. 위가 언제나 좋은 쪽이다.
 * 변화가 몇 %라서 세로축은 값의 범위에 맞춘다 (0에서 시작하면 선이 눕는다). 과거의 나는 가로 점선(기준선) 하나다.
 * 직접 적는 값은 최고 기록과 기준선뿐이고, 나머지는 눈금·누르면 나오는 값·표가 맡는다.
 */
export function buildGrowthChart(points: readonly GrowthPoint[], id: MetricId, ref: RefLine | null, width: number): GrowthChart | null {
  if (points.length < 2) return null
  const m = metricOf(id)
  const W = Math.max(240, Math.round(width)), H = 190
  const plot = { l: 46, r: 16, t: 24, b: 24 }
  const vs = [...points.map(p => p.value), ...(ref ? [ref.value] : [])]
  const min = Math.min(...vs), max = Math.max(...vs)
  const pad = Math.max((max - min) * 0.12, max * 0.01)
  const { lo, hi, step } = id === 'pace' ? niceSplitDomain(Math.max(0, min - pad), max + pad) : niceDomain(min - pad, max + pad)
  const inner = W - plot.l - plot.r - 16
  const x = (i: number) => plot.l + 8 + (i / (points.length - 1)) * inner
  const y = (v: number) => {
    const k = (v - lo) / (hi - lo)
    return plot.t + (m.lowerIsBetter ? k : 1 - k) * (H - plot.t - plot.b)
  }
  const digits = step >= 1 ? 0 : step >= 0.1 ? 1 : 2
  const ticks = Math.round((hi - lo) / step)
  let svg = ''
  for (let k = 0; k <= ticks; k++) {
    const v = lo + k * step
    svg += `<line class="hgrid" x1="${plot.l}" x2="${W - plot.r}" y1="${f1(y(v))}" y2="${f1(y(v))}"/>`
    if (ticks <= 6 || k % 2 === 0) svg += `<text class="htick num" x="${plot.l - 8}" y="${f1(y(v) + 3.5)}" text-anchor="end">${id === 'pace' ? splitTick(v) : v.toFixed(digits)}</text>`
  }
  // 날짜는 처음과 끝, 넉넉하면 가운데도
  const last = points.length - 1
  const mid = points.length >= 5 && W >= 420 ? [Math.floor(last / 2)] : []
  for (const i of [0, ...mid, last]) {
    svg += `<text class="htick num" x="${f1(x(i))}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === last ? 'end' : 'middle'}">${shortDate(points[i]!.date)}</text>`
  }
  if (ref) svg += `<line class="gr-ref" x1="${plot.l}" x2="${W - plot.r}" y1="${f1(y(ref.value))}" y2="${f1(y(ref.value))}"/>`
  svg += `<path class="gr-avg" d="M${points.map((p, i) => `${f1(x(i))},${f1(y(p.avg))}`).join(' L')}"/>`
  // 점이 서로 붙을 만큼 기록이 많으면 최고만 남기고 선에 맡긴다
  const dots = inner / last >= 9
  const bi = points.findIndex(p => p.best), bx = x(bi), by = y(points[bi]!.value)
  svg += points.map((p, i) => {
    const cx = f1(x(i)), cy = y(p.value)
    if (p.best) return `<path class="tr-dot best" d="M${cx},${f1(cy - 5.5)} L${f1(x(i) + 5.5)},${f1(cy)} L${cx},${f1(cy + 5.5)} L${f1(x(i) - 5.5)},${f1(cy)} Z"/>`
    return dots ? `<circle class="tr-dot${p.now ? ' now' : ''}" cx="${cx}" cy="${f1(cy)}" r="4"/>` : ''
  }).join('')

  // 직접 표기 둘: 최고 기록, 그리고 자리가 있으면 기준선의 이름과 값 (없으면 범례가 맡는다)
  const marks: Box[] = points.flatMap((p, i) => [
    ...(dots || p.best ? [{ x0: x(i) - 6, x1: x(i) + 6, y0: y(p.value) - 6, y1: y(p.value) + 6 }] : []),
    { x0: x(i) - 3, x1: x(i) + 3, y0: y(p.avg) - 3, y1: y(p.avg) + 3 },
  ])
  const bestText = `최고 ${valueText(id, points[bi]!.value)}`
  const bw = textWidth(bestText)
  const anchor = bx + bw / 2 > W - 4 ? 'end' : bx - bw / 2 < plot.l ? 'start' : 'middle'
  const bestY = by - 11 >= 11 ? by - 11 : by + 20
  const bx0 = anchor === 'end' ? bx + 6 - bw : anchor === 'start' ? bx - 6 : bx - bw / 2
  const bestBox: Box = { x0: bx0, x1: bx0 + bw, y0: bestY - 10, y1: bestY + 3 }
  svg += `<text class="hlabel num" x="${f1(anchor === 'end' ? bx + 6 : anchor === 'start' ? bx - 6 : bx)}" y="${f1(bestY)}" text-anchor="${anchor}">${bestText}</text>`
  const refText = ref ? `${ref.label} ${valueText(id, ref.value)}` : ''
  if (ref) {
    const rw = textWidth(refText), ry = y(ref.value)
    // 요즘 값이 기준선보다 위에 있으면(좋아졌으면) 선 아래에 적는다
    const below = y(points[last]!.avg) < ry
    const spots = [[W - plot.r - 2, below], [W - plot.r - 2, !below], [plot.l + 4 + rw, !below], [plot.l + 4 + rw, below]] as const
    for (const [x1, under] of spots) {
      const base = under ? ry + 14 : ry - 6
      const box: Box = { x0: x1 - rw, x1, y0: base - 10, y1: base + 3 }
      if (box.y0 < 2 || box.y1 > H - plot.b || overlaps(box, bestBox) || marks.some(b => overlaps(box, b))) continue
      svg += `<text class="hlabel ref num" x="${f1(x1)}" y="${f1(base)}" text-anchor="end">${refText}</text>`
      break
    }
  }
  svg += `<line class="hx" x1="0" x2="0" y1="${plot.t}" y2="${H - plot.b}" style="display:none"/>`

  const rows = [...points].reverse().map(p => `<tr><td>${longDate(p.date)}${p.best ? ' · 최고' : ''}</td><td>${escapeHtml(p.courseName)}</td><td>${valueText(id, p.value)}</td><td>${valueText(id, p.avg)}</td></tr>`).join('')
  const html = `<div class="hchart" style="height:${H}px"><svg class="hcurve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.label} 흐름 (${m.unit})">${svg}</svg><div class="htip num" hidden></div></div>
    <div class="hlegend gr-legend">${dots ? '<span><i class="dot"></i>기록 하나</span>' : ''}<span><i></i>최근 ${WINDOW}번 평균</span>${ref ? `<span><i class="ref"></i>${refText}</span>` : ''}<span class="hint">${m.lowerIsBetter ? '위가 빠름' : '위가 좋음'}</span></div>
    <details class="htable"><summary>표로 보기</summary><table><thead><tr><th>날짜</th><th>코스</th><th>${m.label} (${m.unit})</th><th>최근 ${WINDOW}번 평균</th></tr></thead><tbody>${rows}</tbody></table></details>`
  return { html, xs: points.map((_, i) => x(i)), W }
}

/**
 * 주마다 저은 거리 — 왼쪽 네 주가 '그 전 4주'(옅게), 오른쪽 네 주가 '최근 4주'(짙게). 막대라서 0에서 시작한다.
 * 값은 이번 주와 가장 많이 탄 주에만 적는다. 한 주도 타지 않았으면 null.
 */
export function buildWeeksChart(v: WeeklyVolume, width: number): GrowthChart | null {
  const top = Math.max(...v.weeks.map(w => w.meters))
  if (!(top > 0)) return null
  const W = Math.max(240, Math.round(width)), H = 150
  const plot = { l: 46, r: 16, t: 22, b: 24 }
  const { hi, step } = niceDomain(0, top / 1000)
  const band = (W - plot.l - plot.r) / v.weeks.length
  const bw = Math.min(24, band * 0.6)
  const y = (k: number) => H - plot.b - (k / hi) * (H - plot.t - plot.b)
  let svg = ''
  for (let k = 0; k <= Math.round(hi / step); k++) {
    const yy = y(k * step)
    svg += `<line class="hgrid" x1="${plot.l}" x2="${W - plot.r}" y1="${f1(yy)}" y2="${f1(yy)}"/><text class="htick num" x="${plot.l - 8}" y="${f1(yy + 3.5)}" text-anchor="end">${(k * step).toFixed(step < 1 ? 1 : 0)}</text>`
  }
  const xs = v.weeks.map((_, i) => plot.l + band * (i + 0.5))
  const topAt = v.weeks.map(w => w.meters).lastIndexOf(top)
  const every = band >= 44 ? 1 : 2
  v.weeks.forEach((w, i) => {
    const cx = xs[i]!, x0 = cx - bw / 2, x1 = cx + bw / 2, yy = y(w.meters / 1000), base = y(0), r = Math.min(4, base - yy)
    // 위쪽(값 쪽)만 둥글고 바닥은 반듯하다
    if (w.meters > 0) svg += `<path class="gr-bar${w.block === 'now' ? ' now' : ''}" d="M${f1(x0)},${f1(base)} V${f1(yy + r)} Q${f1(x0)},${f1(yy)} ${f1(x0 + r)},${f1(yy)} H${f1(x1 - r)} Q${f1(x1)},${f1(yy)} ${f1(x1)},${f1(yy + r)} V${f1(base)} Z"/>`
    if (w.meters > 0 && (w.current || i === topAt)) svg += `<text class="hlabel num" x="${f1(cx)}" y="${f1(yy - 6)}" text-anchor="middle">${km(w.meters)}</text>`
    if ((v.weeks.length - 1 - i) % every === 0) svg += `<text class="htick num${w.current ? ' today' : ''}" x="${f1(cx)}" y="${H - 6}" text-anchor="middle">${w.current ? '이번 주' : shortDate(w.monday)}</text>`
  })
  // 눌러서 읽는 자리는 막대가 아니라 칸 전체다
  svg += v.weeks.map((w, i) => `<rect class="tr-hit" data-i="${i}" x="${f1(plot.l + band * i)}" y="0" width="${f1(band)}" height="${H}" tabindex="0" role="img" aria-label="${weekTip(w)}"/>`).join('')
  const rows = [...v.weeks].reverse().map(w => `<tr><td>${w.current ? '이번 주' : `${longDate(w.monday)} 주`}</td><td>${w.sessions}번</td><td>${km(w.meters, 2)} km</td></tr>`).join('')
  // 더 탄 만큼은 적힌 두 값의 차이다 — 화면의 숫자끼리 어긋나지 않게
  const more = Number(km(v.recent)) - Number(km(v.before))
  const legend = `<p class="gr-cap keys"><span><i class="gr-key"></i>그 전 ${BLOCK_WEEKS}주 <b class="num">${km(v.before)}km</b></span><span><i class="gr-key now"></i>최근 ${BLOCK_WEEKS}주 <b class="num">${km(v.recent)}km</b></span>${v.before > 0 && more >= 0.05 ? `<b class="num">${more.toFixed(1)}km 더 탔어요</b>` : ''}</p>`
  const html = `<div class="hchart" style="height:${H}px"><svg class="hcurve" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="주마다 저은 거리 (km)">${svg}</svg><div class="htip num" hidden></div></div>${legend}
    <details class="htable"><summary>표로 보기</summary><table><thead><tr><th>주 (월요일부터)</th><th>횟수</th><th>거리</th></tr></thead><tbody>${rows}</tbody></table></details>`
  return { html, xs, W }
}

function weekTip(w: WeeklyVolume['weeks'][number]): string {
  return `${w.current ? '이번 주' : `${shortDate(w.monday)} 주`} · ${w.sessions}번 · ${km(w.meters, 2)}km`
}

/** 그래프를 갈아 끼운다. 화면을 돌려 다시 그릴 때 펼쳐 둔 표가 닫히지 않게 한다 */
function setChart(host: HTMLElement, html: string): void {
  const open = host.querySelector('details')?.open === true
  host.innerHTML = html
  if (open) host.querySelector('details')?.setAttribute('open', '')
}

function placeTip(tip: HTMLElement, text: string, cx: number, W: number): void {
  tip.textContent = text
  tip.hidden = false
  tip.style.left = `${cx}px`
  tip.style.transform = cx > W / 2 ? 'translateX(calc(-100% - 10px))' : 'translateX(10px)'
}

/** 선 그래프: 세로선이 가장 가까운 기록에 붙는다 — 2px 선이 아니라 날짜를 겨냥한다 */
function mountLine(host: HTMLElement, chart: GrowthChart, tipText: (i: number) => string): void {
  setChart(host, chart.html)
  const svg = host.querySelector('svg')!, hx = host.querySelector<SVGLineElement>('.hx')!, tip = host.querySelector<HTMLElement>('.htip')!
  const show = (e: PointerEvent) => {
    const px = e.clientX - svg.getBoundingClientRect().left
    let i = 0
    chart.xs.forEach((v, k) => { if (Math.abs(v - px) < Math.abs(chart.xs[i]! - px)) i = k })
    const cx = chart.xs[i]!
    hx.setAttribute('x1', String(cx)); hx.setAttribute('x2', String(cx)); hx.style.display = ''
    placeTip(tip, tipText(i), cx, chart.W)
  }
  svg.addEventListener('pointermove', show)
  svg.addEventListener('pointerdown', show)
  svg.addEventListener('pointerleave', () => { hx.style.display = 'none'; tip.hidden = true })
}

/** 막대 그래프: 칸마다 눌러(또는 초점을 옮겨) 읽는다 */
function mountBars(host: HTMLElement, chart: GrowthChart, tipText: (i: number) => string): void {
  setChart(host, chart.html)
  const tip = host.querySelector<HTMLElement>('.htip')!
  const hide = () => { tip.hidden = true }
  for (const hit of host.querySelectorAll<SVGRectElement>('.tr-hit')) {
    const i = Number(hit.dataset.i)
    const show = () => placeTip(tip, tipText(i), chart.xs[i]!, chart.W)
    hit.addEventListener('pointerenter', show)
    hit.addEventListener('pointerdown', show)
    hit.addEventListener('focus', show)
    hit.addEventListener('pointerleave', hide)
    hit.addEventListener('blur', hide)
  }
}

const emptyChart = (text: string) => `<div class="hcurve-cap"><span>${text}</span></div>`

// ── 화면 ────────────────────────────────────────────────────

// 고른 것은 화면을 나갔다 와도 남는다 (새로 열면 처음으로)
let basis: Basis = 'first'
let metric: MetricId = 'pace'
let course: string | null = null
let observer: ResizeObserver | null = null
/** 다시 그릴 때마다 오른다 — 앞선 그림이 예약해 둔 그리기가 새 화면에 옛 값을 그리지 않게 */
let generation = 0

/**
 * 성장 블록을 host에 그린다. 기록이 없으면 숨긴다.
 * @param today 오늘 (KST YYYY-MM-DD)
 * @param animate 나란히 달리기 막대가 자라나게 할지 — 화면에 들어올 때만
 */
export function renderGrowth(host: HTMLElement, history: readonly SessionRecord[], today: string, animate = true): void {
  observer?.disconnect()
  observer = null
  host.hidden = history.length === 0
  if (!history.length) { host.innerHTML = ''; return }

  const options = courseOptions(history)
  if (course !== null && !options.some(o => o.key === course)) course = null
  const rows = comparable(history, course)
  const all = inCourse(history, course)
  const first = compare(rows, 'first', today)
  const month = compare(rows, 'month', today)
  const cmp = basis === 'month' && month ? month : first
  const shown: MetricId | null = cmp ? (cmp.changes.some(c => c.id === metric) ? metric : cmp.changes[0]?.id ?? null) : null
  const points = shown ? growthSeries(rows, shown, cmp) : []
  const change = cmp?.changes.find(c => c.id === shown)
  const volume = weeklyVolume(all, today)
  const chip = (value: Basis, label: string) =>
    `<button type="button" class="prep-chip${cmp?.basis === value ? ' sel' : ''}" data-basis="${value}" aria-pressed="${cmp?.basis === value}">${label}</button>`

  host.innerHTML = `
    ${options.length || (first && month) ? `<div class="gr-filters">
      ${options.length ? `<label class="gr-pick"><span>코스</span><select aria-label="견줄 코스">
        <option value="">전체 코스</option>${options.map(o => `<option value="${escapeHtml(o.key)}"${o.key === course ? ' selected' : ''}>${escapeHtml(o.label)} · 완주 ${o.count}번</option>`).join('')}
      </select></label>` : '<span></span>'}
      ${first && month ? `<div class="gr-chips" role="group" aria-label="견줄 때">${chip('first', '처음과')}${chip('month', `${BLOCK_WEEKS}주 전과`)}</div>` : ''}
    </div>` : ''}
    <section class="card gr-card">
      <div class="gr-head"><span class="k">과거의 나 · 지금의 나</span></div>
      ${cmp ? `<h2 class="gr-title">${headline(cmp, { sessions: all.length, meters: all.reduce((a, r) => a + totalDistance(r), 0) })}</h2>${raceHtml(cmp, !animate)}`
        : `<p class="gr-cap">${course === null ? `${Math.round(MIN_SECONDS / 60)}분 넘게 두 번 타면 처음의 나와 견줘 드려요.` : '이 코스를 두 번 완주하면 처음의 나와 견줘 드려요.'}</p>`}
      ${cmp && course === null && options.length ? '<p class="gr-cap sm">코스마다 강도가 달라요. 코스를 고르면 같은 코스 완주끼리 견줘요.</p>' : ''}
    </section>
    ${cmp && shown ? `<div class="tiles gr-tiles" role="group" aria-label="그래프로 볼 값">${cmp.changes.map(c => tileHtml(c, cmp, rows, c.id === shown)).join('')}</div>
    <section class="card gr-card">
      <div class="gr-head"><span class="k">${metricOf(shown).label} 흐름 (${metricOf(shown).unit})</span><span class="gr-hint">위 칸을 누르면 바뀌어요</span></div>
      <div class="gr-growth"></div>
    </section>` : ''}
    <section class="card gr-card">
      <div class="gr-head"><span class="k">주마다 저은 거리 (km)</span></div>
      <div class="gr-weeks"></div>
    </section>`

  const redraw = (focus: string) => {
    renderGrowth(host, history, today, false)
    // 다시 그리면 초점이 사라진다 — 누른 자리로 돌려놓는다
    host.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true })
  }
  host.querySelector<HTMLSelectElement>('.gr-pick select')?.addEventListener('change', e => {
    course = (e.target as HTMLSelectElement).value || null
    redraw('.gr-pick select')
  })
  for (const b of host.querySelectorAll<HTMLButtonElement>('[data-basis]')) {
    b.addEventListener('click', () => { basis = b.dataset.basis as Basis; redraw(`[data-basis="${basis}"]`) })
  }
  for (const b of host.querySelectorAll<HTMLButtonElement>('[data-metric]')) {
    b.addEventListener('click', () => { metric = b.dataset.metric as MetricId; redraw(`[data-metric="${metric}"]`) })
  }

  // 폭을 재서 그린다. 화면이 보이는 상태에서 불리면 바로, 아니면 보인 뒤(관찰자가 알려 줄 때) 그린다
  let drawn = 0
  const gen = ++generation
  const draw = () => {
    const weeks = host.querySelector<HTMLElement>('.gr-weeks')
    const width = weeks?.clientWidth ?? 0
    if (gen !== generation || !weeks || !width || width === drawn) return
    drawn = width
    const growth = host.querySelector<HTMLElement>('.gr-growth')
    if (growth && shown) {
      const m = metricOf(shown)
      const unit = m.unit.startsWith('/') ? m.unit : ` ${m.unit}`
      const chart = buildGrowthChart(points, shown, cmp && change ? { label: `${pastWord(cmp.basis)} 평균`, value: change.past } : null, width)
      if (chart) mountLine(growth, chart, i => `${longDate(points[i]!.date)} · ${points[i]!.courseName} · ${valueText(shown, points[i]!.value)}${unit} · 최근 ${WINDOW}번 평균 ${valueText(shown, points[i]!.avg)}`)
      else growth.innerHTML = emptyChart('이 값을 잰 기록이 아직 부족해요')
    }
    const chart = buildWeeksChart(volume, width)
    if (chart) mountBars(weeks, chart, i => weekTip(volume.weeks[i]!))
    else weeks.innerHTML = emptyChart(`최근 ${BLOCK_WEEKS * 2}주 동안 탄 기록이 없어요`)
    const race = host.querySelector<HTMLElement>('.gr-race')
    if (race && !race.classList.contains('grown')) {
      if (reducedMotion()) race.classList.add('grown')
      else requestAnimationFrame(() => requestAnimationFrame(() => race.classList.add('grown')))
    }
  }
  draw()
  if (typeof ResizeObserver === 'undefined') {
    requestAnimationFrame(draw)
  } else {
    // 그리면 host의 높이가 바뀐다. 관찰자 안에서 바로 그리면 '되돌아 불리는 관찰자' 오류가 창에 올라가고
    // 그 오류는 진단 로그 업로드를 부른다(main.ts) — 다음 프레임에 그린다
    observer = new ResizeObserver(() => requestAnimationFrame(draw))
    observer.observe(host)
  }
}
