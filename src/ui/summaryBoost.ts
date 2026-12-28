import type { Badge, BoostModel, WeekSummary } from '../game/progress'
import { escapeHtml, renderTrendChart } from './charts'

/**
 * 요약 화면의 동기부여 블록 — 오늘 얻은 배지, 레벨 막대, 이번 주, 다음 목표, 같은 코스의 최근 추이.
 * 무엇을 보여 줄지는 game/progress.ts(순수 함수)가 정하고, 여기서는 그리기와 움직임만 맡는다.
 *
 * 움직임은 셋뿐이다: 큰 숫자가 0에서 올라가고, 레벨 막대가 오늘 번 만큼 자라고, 드문 날(새 기록·레벨 업)에 색종이가 한 번 떨어진다.
 * '동작 줄이기'가 켜져 있으면 전부 끝 상태로 바로 그린다.
 */
export interface BoostHosts {
  badges: HTMLElement
  progress: HTMLElement
  trend: HTMLElement
}

const km = (m: number, digits = 1) => (m / 1000).toFixed(digits)

function reducedMotion(): boolean {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches } catch { return false }
}

/** 배지 색조마다 다른 글리프 — 색만으로 등급을 나르지 않는다 */
const BADGE_GLYPH: Record<Badge['tone'], string> = { gold: '★', teal: '◆', plain: '●' }

function badgeHtml(b: Badge, i: number): string {
  return `<span class="badge ${b.tone}" style="--i:${i}"><i aria-hidden="true">${BADGE_GLYPH[b.tone]}</i><b>${escapeHtml(b.label)}</b>${b.detail ? `<em class="num">${escapeHtml(b.detail)}</em>` : ''}</span>`
}

function weekHtml(week: WeekSummary, streak: number): string {
  const days = week.days.map(d => {
    const cls = [d.active ? 'on' : '', d.rowed ? 'rowed' : '', d.today ? 'today' : '', d.future ? 'future' : ''].filter(Boolean).join(' ')
    const state = d.rowed ? `${km(d.meters)} km` : d.active ? '운동함' : d.future ? '' : '쉼'
    return `<li class="${cls}"${state ? ` aria-label="${d.label}요일 ${state}"` : ''}><i aria-hidden="true"></i><span>${d.label}</span><em class="num">${d.rowed ? km(d.meters) : ''}</em></li>`
  }).join('')
  // 지난주와는 넘었을 때만 견준다 — 모자란 만큼은 '다음 목표'가 닿을 거리로 바꿔 말한다
  const versus = week.lastWeek.meters > 0 && week.meters >= week.lastWeek.meters
    ? `지난주 ${km(week.lastWeek.meters)} km를 넘었어요`
    : week.activeDays >= 2 ? `이번 주 ${week.activeDays}일 운동했어요` : ''
  return `
    <div class="wk">
      <div class="wk-head">
        <span class="k">이번 주</span>
        <span class="wk-sum num"><b>${week.sessions}회</b> · ${km(week.meters)} km</span>
        ${streak >= 2 ? `<span class="wk-streak num">연속 ${streak}일</span>` : ''}
      </div>
      <ol class="wk-days">${days}</ol>
      ${versus ? `<div class="wk-cap">${versus}</div>` : ''}
    </div>`
}

function levelHtml(model: BoostModel, gained: number): string {
  const { before, after, leveledUp } = model.level
  // 레벨이 올랐으면 새 레벨의 막대를 처음부터 채운다
  const from = leveledUp ? 0 : before.frac
  const pct = (v: number) => `${(Math.max(0, Math.min(1, v)) * 100).toFixed(2)}%`
  return `
    <div class="lv${leveledUp ? ' up' : ''}">
      <div class="lv-head">
        <span class="lv-no num">Lv.<b>${after.level}</b></span>
        <span class="lv-title">${escapeHtml(after.title)}</span>
        ${leveledUp ? '<span class="lv-up">레벨 업!</span>' : ''}
        <span class="lv-total num">누적 ${km(model.lifetime.distance)} km · ${model.lifetime.sessions}회</span>
      </div>
      <div class="lv-meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(after.frac * 100)}" aria-label="레벨 ${after.level} 진행">
        <i class="lv-prev" style="width:${pct(from)}"></i><i class="lv-gain" style="left:${pct(from)};width:${pct(after.frac - from)}"></i>
      </div>
      <div class="lv-cap num"><span>오늘 +${km(gained, 2)} km</span><span>Lv.${after.level + 1}까지 ${km(after.toNext)} km</span></div>
    </div>`
}

function goalsHtml(model: BoostModel): string {
  if (!model.goals.length) return ''
  return `
    <div class="goals">
      <div class="k">다음 목표</div>
      <ul>${model.goals.map(g => `<li><i aria-hidden="true">→</i><b>${escapeHtml(g.title)}</b><span>${escapeHtml(g.detail)}</span></li>`).join('')}</ul>
    </div>`
}

/** 추이 카드의 비교 칩 — 앞선 만큼은 초록 화살표로, 못 미친 만큼은 색 없이 숫자만 적는다 */
export function softDelta(d: number | null, ref: string): string {
  if (d === null || !isFinite(d)) return ''
  if (Math.abs(d) < 0.5) return `<span class="delta flat"><i>●</i><b class="num">같음</b><span>${escapeHtml(ref)}</span></span>`
  return d > 0
    ? `<span class="delta good"><i>▲</i><b class="num">+${Math.round(d)}m</b><span>${escapeHtml(ref)}</span></span>`
    : `<span class="delta flat"><i>●</i><b class="num">−${Math.round(-d)}m</b><span>${escapeHtml(ref)}</span></span>`
}

/**
 * 배지·진행 카드·추이 카드를 그린다. model이 null(너무 짧아 저장하지 않은 세션)이면 전부 비운다.
 * @param gained 오늘 보탠 거리 (m, 연장 포함) — 레벨 막대의 '오늘 +' 표기
 */
export function renderBoost(hosts: BoostHosts, model: BoostModel | null, gained = 0): void {
  if (!model) {
    for (const h of [hosts.badges, hosts.progress, hosts.trend]) { h.innerHTML = ''; h.hidden = true }
    return
  }
  hosts.badges.innerHTML = model.badges.map(badgeHtml).join('')
  hosts.badges.hidden = model.badges.length === 0

  hosts.progress.innerHTML = `<div class="card boost-card">${levelHtml(model, gained)}${weekHtml(model.week, model.streak)}${goalsHtml(model)}</div>`
  hosts.progress.hidden = false

  const t = model.trend
  if (t) {
    hosts.trend.innerHTML = `
      <div class="card boost-trend">
        <div class="ttl"><span>이 코스 최근 기록 · 거리(km)</span><span class="num">완주 ${t.count}번 중 ${t.rank}위</span></div>
        <div class="chips">${softDelta(t.deltaPrev, '지난번 대비')}${t.avgOf >= 2 ? softDelta(t.deltaAvg, `최근 ${t.avgOf}회 평균 대비`) : ''}</div>
        <div class="tr-chart"></div>
      </div>`
    hosts.trend.hidden = false
  } else {
    hosts.trend.innerHTML = ''
    hosts.trend.hidden = true
  }
}

/**
 * 화면이 보인 뒤에 부른다 — 추이 차트는 폭을 재서 그리고, 레벨 막대는 보이는 상태에서 자라야 한다.
 */
export function animateBoost(hosts: BoostHosts, model: BoostModel | null, celebrateHost: HTMLElement): void {
  if (!model) return
  const chart = hosts.trend.querySelector<HTMLElement>('.tr-chart')
  if (chart && model.trend) renderTrendChart(chart, model.trend)
  const lv = hosts.progress.querySelector<HTMLElement>('.lv')
  if (lv) {
    if (reducedMotion()) lv.classList.add('grown')
    else requestAnimationFrame(() => requestAnimationFrame(() => lv.classList.add('grown')))
  }
  if (model.celebrate && !reducedMotion()) confetti(celebrateHost)
}

/** 0에서 목표값까지 숫자를 올린다. 마지막 글자는 언제나 정확히 목표값이다 */
export function countUp(el: HTMLElement, to: number, digits = 2, ms = 900): void {
  const final = to.toFixed(digits)
  if (reducedMotion() || !(to > 0) || typeof requestAnimationFrame !== 'function') { el.textContent = final; return }
  const start = performance.now()
  el.textContent = (0).toFixed(digits)
  // 같은 요소에 새 값이 오면 앞선 애니메이션은 물러난다
  const token = String(start)
  el.dataset.count = token
  const step = (now: number) => {
    if (el.dataset.count !== token) return
    const k = Math.min(1, (now - start) / ms)
    if (k >= 1) { el.textContent = final; delete el.dataset.count; return }
    const eased = 1 - Math.pow(1 - k, 3)
    el.textContent = (to * eased).toFixed(digits)
    requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
}

const CONFETTI_COLORS = ['#ffb648', '#35c2a5', '#ff5a3c', '#eaf1f7', '#ffd89a'] as const
const CONFETTI_PIECES = 36

/** 색종이 한 번 — 2.6초 뒤 스스로 치운다. 조각 위치는 고정된 수열이라 매번 같은 모양으로 고르게 퍼진다 */
export function confetti(host: HTMLElement): void {
  host.querySelector('.confetti')?.remove()
  const box = document.createElement('div')
  box.className = 'confetti'
  box.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < CONFETTI_PIECES; i++) {
    const piece = document.createElement('i')
    // 황금비 수열로 가로 위치를 고르게 흩는다
    const u = (i * 0.618034) % 1
    const v = (i * 0.381966 + 0.13) % 1
    piece.style.left = `${(u * 100).toFixed(1)}%`
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!
    piece.style.setProperty('--dx', `${((v - 0.5) * 160).toFixed(0)}px`)
    piece.style.setProperty('--rot', `${(360 + v * 540).toFixed(0)}deg`)
    piece.style.animationDelay = `${(v * 0.5).toFixed(2)}s`
    piece.style.animationDuration = `${(1.5 + u * 0.9).toFixed(2)}s`
    if (i % 3 === 0) piece.style.borderRadius = '50%'
    box.appendChild(piece)
  }
  host.appendChild(box)
  window.setTimeout(() => box.remove(), 2800)
}
