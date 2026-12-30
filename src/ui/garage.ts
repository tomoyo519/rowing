import { COURSES, PACE_TIERS } from '../game/courses'
import { gameModeById, type GameModeId } from '../game/modes'
import {
  dailyChallenge, dateLabel, fetchLeaderboard, kstDateKey, loadNickname, modeLabel, saveNickname, NICKNAME_MAX,
  type DailyChallenge, type LeaderboardEntry,
} from '../game/daily'
import { fetchSharedGhost, sharedGhostIdFromUrl, type SharedGhost } from '../game/friendGhost'
import { BLADES, BOATS, HULLS, buySkin, isUnlocked, loadWallet, saveWallet, type SkinKind, type WalletState } from '../game/wallet'
import type { BoatShape } from '../three/boats'
import { DEFAULT_MAX_HR, loadMaxHr, MAX_HR_MAX, MAX_HR_MIN, saveMaxHr, targetZoneForTier, ZONE_LABELS } from '../game/hrZone'
import { formatSplitShort } from '../game/physics'
import { escapeHtml } from './charts'

/**
 * 코스 선택 화면의 재미 요소 — 오늘의 도전 카드, 친구 고스트 배너, 내 보트(해금), 별명·최대 심박.
 * 그리고 순위표 패널. main.ts는 goCourseSelect에서 renderArcadeSelect(hooks)만 부른다.
 */
export interface Selection {
  courseId: string
  tierId: string
  mode: GameModeId
}

export interface SelectHooks {
  current(): Selection
  /** 오늘의 도전·친구 코스를 고르면 main이 선택을 바꾸고 화면을 다시 그린다 */
  pick(sel: Partial<Selection>): void
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T | null

// ── 친구 고스트 (링크로 들어온 기록) ──────────────────────
let sharedGhost: SharedGhost | null = null
let sharedGhostOn = true
let sharedGhostLoading = false

/** 앱 시작 시 한 번. `?ghost=id`가 있으면 받아 둔다 */
export async function loadSharedGhostFromUrl(onReady?: () => void) {
  const id = sharedGhostIdFromUrl()
  if (!id) return
  sharedGhostLoading = true
  sharedGhost = await fetchSharedGhost(id)
  sharedGhostLoading = false
  onReady?.()
}

/** 이 코스에 붙일 친구 고스트. 끈 상태거나 코스가 다르면 null */
export function friendGhostFor(courseId: string): SharedGhost | null {
  return sharedGhost && sharedGhostOn && sharedGhost.courseId === courseId ? sharedGhost : null
}

/** 지금 선택이 오늘의 도전과 같으면 그 도전 */
export function activeDaily(sel: Selection, dateKey = kstDateKey()): DailyChallenge | null {
  const d = dailyChallenge(dateKey)
  return d.courseId === sel.courseId && d.tierId === sel.tierId && d.mode === sel.mode ? d : null
}

export function renderArcadeSelect(hooks: SelectHooks) {
  renderTop(hooks)
  renderGarage()
}

function renderTop(hooks: SelectHooks) {
  const host = $('arcade-select')
  if (!host) return
  const sel = hooks.current()
  const d = dailyChallenge()
  const course = COURSES.find(c => c.id === d.courseId)
  const tier = PACE_TIERS.find(t => t.id === d.tierId)
  const active = activeDaily(sel) !== null
  const parts: string[] = []

  parts.push(`
  <div class="daily-card card${active ? ' sel' : ''}" id="daily-card">
    <div class="daily-head">
      <span class="k">오늘의 도전 · ${d.label}</span>
      <button class="link-btn" type="button" id="daily-board">순위표</button>
    </div>
    <div class="daily-body"><b>${escapeHtml(course?.name ?? d.courseId)}</b> · ${modeLabel(d.mode)} · ${tier ? `${tier.label} ${formatSplitShort(tier.split)}` : ''}</div>
    <div class="daily-sub">모두 같은 코스·상대·날씨로 탑니다. 완주하면 코인 1.5배, 결과는 별명으로 순위표에 올릴 수 있어요.</div>
    <button class="btn ghost daily-pick" type="button" id="daily-pick"${active ? ' disabled' : ''}>${active ? '선택됨 · 아래 시작을 누르세요' : '이 조건으로 도전하기'}</button>
  </div>`)

  if (sharedGhostLoading) {
    parts.push('<div class="friend-banner card"><div class="friend-text">친구 고스트를 불러오는 중…</div></div>')
  } else if (sharedGhost) {
    const g = sharedGhost
    const same = g.courseId === sel.courseId
    parts.push(`
    <div class="friend-banner card${sharedGhostOn && same ? ' sel' : ''}" id="friend-banner">
      <div class="friend-text">
        <b>친구 ${escapeHtml(g.name)}</b>의 고스트 · ${escapeHtml(g.courseName)} · ${(g.distance / 1000).toFixed(2)} km · ${formatSplitShort(g.avgSplit)}/500m
        <span class="friend-sub">${sharedGhostOn ? (same ? '이 코스를 타면 친구 기록과의 차이가 화면에 나옵니다 (내 최고 기록 대신)' : '아래 버튼으로 그 코스를 고르세요') : '꺼져 있어요'}</span>
      </div>
      <div class="friend-actions">
        ${!same || !sharedGhostOn ? '<button class="hr-btn" type="button" id="friend-pick">이 코스로 함께 타기</button>' : ''}
        <button class="link-btn" type="button" id="friend-toggle">${sharedGhostOn ? '끄기' : '켜기'}</button>
      </div>
    </div>`)
  }
  host.innerHTML = parts.join('')

  $('daily-pick')?.addEventListener('click', () => hooks.pick({ courseId: d.courseId, tierId: d.tierId, mode: d.mode }))
  $('daily-board')?.addEventListener('click', () => void showLeaderboard(d.date))
  $('friend-pick')?.addEventListener('click', () => {
    sharedGhostOn = true
    if (sharedGhost) hooks.pick({ courseId: sharedGhost.courseId })
  })
  $('friend-toggle')?.addEventListener('click', () => { sharedGhostOn = !sharedGhostOn; renderTop(hooks) })
}

// ── 내 보트·별명·최대 심박 ─────────────────────────────────
/**
 * 보트 모양의 옆모습 (뱃머리가 오른쪽). 32×20 칸에 그린 한 줄짜리 실루엣 — 글자색을 따른다.
 * 실제 모델은 three/boats.ts가 만든다. 여기는 고르는 버튼의 그림일 뿐이다.
 */
const BOAT_ICONS: Record<BoatShape, string> = {
  shell: '<path d="M1 12.2h30q-15 4.6-30 0z"/><path d="M12.6 12.2l2.4-4.4h2l2.4 4.4z" opacity=".55"/>',
  skiff: '<path d="M3 8.4l2.2 7.2q10.8 1.6 20.6 0L30.6 7.2Q17 10.8 3 8.4z"/>',
  duck: '<path d="M2.4 10.2h22.8v.8q-.6 5-5.6 5H8q-5 0-5.6-5.8z"/><path d="M2.6 10.6L.8 6.4l5 3.8z"/><path d="M20.4 10.6V6h4.2v4.6z"/><circle cx="23.4" cy="4.6" r="3.3"/><path d="M26 3.6l4.8 2-4.6 1.2z"/>',
  swan: '<path d="M2.2 10.6h21.6q-.4 5-5.4 5.4H8q-5.2-.2-5.8-5.4z"/><path d="M2.4 11L1 6.6l5.4 3.8z"/><path d="M21.6 11.4C28.4 10 20.4 3.4 26 3.2" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"/><circle cx="26.4" cy="3.3" r="1.8"/><path d="M27.6 2.3l3.6 1.5-3.4.9z"/>',
  gondola: '<path d="M1 6.4q1.6 6.6 8 7.4 7 .9 14 0 5.4-.8 6-8.8h1.6V2.6h-3.2q.2 8-5 8.8-6.6.9-13.2 0Q3.6 10.6 2.4 6z"/>',
  viking: '<path d="M2 4.4q-.6 8.2 6 10.6 8 1.4 16 0 6-2.2 6-10.4-.1-3-2.6-2.8-1.7.3-1.3 2 .3 1 1.4.8-.1 5.6-4.5 7.2-7 1.2-14 0Q4.2 10.2 4.2 5.8q1-.1 1.2-1 .2-1.4-1.2-1.7Q2.2 2.9 2 4.4z"/><circle cx="11" cy="11" r="1.5" opacity=".55"/><circle cx="16" cy="11.4" r="1.5" opacity=".55"/><circle cx="21" cy="11" r="1.5" opacity=".55"/>',
  dragon: '<path d="M1.4 5.2q-.4 7.6 5.6 9 9 1.3 18 0 3.6-.8 4.2-5.2l2.4-1.2-.4-1.6-2.2.2-.8-2-1.2 1.8q-1.6.6-1.6 2.6-.2 2.4-2 2.8-8.4 1.2-16.8 0Q3.6 11 3.6 7.4l1.6-2.6z"/><path d="M27 3.6l1.6-2 .2 2.2z"/>',
}

function boatIcon(shape: BoatShape) {
  return `<i class="boat-ic" aria-hidden="true"><svg viewBox="0 0 32 20" fill="currentColor">${BOAT_ICONS[shape]}</svg></i>`
}

function renderGarage() {
  const host = $('garage')
  if (!host) return
  const w = loadWallet()
  const maxHr = loadMaxHr()
  /** icon은 색 견본(동그라미)이거나 보트 실루엣 */
  const swatch = (kind: SkinKind, id: string, label: string, cost: number, icon: string, selected: boolean) => {
    const owned = isUnlocked(w, kind, id)
    const affordable = w.coins >= cost
    return `<button class="skin${selected ? ' sel' : ''}${owned ? '' : ' locked'}" type="button" data-kind="${kind}" data-id="${id}"
      aria-pressed="${selected}" ${!owned && !affordable ? 'disabled' : ''} title="${escapeHtml(label)}">
      ${icon}<b>${escapeHtml(label)}</b><span>${owned ? (selected ? '사용 중' : '보유') : `${cost} 코인`}</span></button>`
  }
  const dot = (color: string) => `<i style="background:${color}"></i>`
  host.innerHTML = `
  <div class="garage-head">
    <h2>내 보트</h2>
    <div class="garage-wallet"><span class="coin-ic">●</span><b class="num" id="garage-coins">${w.coins}</b> 코인${w.streak >= 2 ? ` · 연속 ${w.streak}일` : ''}</div>
  </div>
  <p class="tier-hint garage-hint">완주·거리·콤보·파워 구간·떼 건너기·심박 부스트로 코인을 모아 보트 모양과 색을 삽니다. 모양은 겉모습만 다르고 빠르기는 같아요. 궂은 날(비·눈·바람)과 무지개는 코인이 더 붙어요.</p>
  <div class="skin-row" role="group" aria-label="보트 모양">${BOATS.map(b => swatch('shape', b.id, b.label, b.cost, boatIcon(b.id), w.shape === b.id)).join('')}</div>
  <div class="skin-row" role="group" aria-label="선체 색">${HULLS.map(h => swatch('hull', h.id, h.label, h.cost, dot(h.hull), w.hull === h.id)).join('')}</div>
  <div class="skin-row" role="group" aria-label="노 색">${BLADES.map(b => swatch('blade', b.id, b.label, b.cost, dot(b.blade), w.blade === b.id)).join('')}</div>
  <div class="garage-fields">
    <label class="field"><span>별명 <small>순위표·공유 링크에 보입니다</small></span><input id="nick-input" type="text" maxlength="${NICKNAME_MAX}" placeholder="별명" value="${escapeHtml(loadNickname())}" autocomplete="off"></label>
    <label class="field"><span>최대 심박 <small>심박 존 게이지 기준 · 모르면 220 − 나이</small></span><input id="maxhr-input" type="number" inputmode="numeric" min="${MAX_HR_MIN}" max="${MAX_HR_MAX}" value="${maxHr}"></label>
  </div>
  <p class="tier-hint garage-hint" id="hrz-hint"></p>`

  for (const btn of host.querySelectorAll<HTMLButtonElement>('.skin')) {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.kind as SkinKind
      const id = btn.dataset.id!
      const next = buySkin(loadWallet(), kind, id)
      if (!next) return
      saveWallet(next)
      renderGarage()
    })
  }
  const nick = $<HTMLInputElement>('nick-input')
  // 치는 대로 저장한다 — 입력 칸을 벗어나기 전에 화면이 바뀌거나 앱이 닫혀도 남는다
  nick?.addEventListener('input', () => { saveNickname(nick.value) })
  nick?.addEventListener('change', () => { saveNickname(nick.value); nick.value = loadNickname() })
  nick?.addEventListener('blur', () => { saveNickname(nick.value); nick.value = loadNickname() })
  const hr = $<HTMLInputElement>('maxhr-input')
  hr?.addEventListener('change', () => {
    const n = Number(hr.value)
    saveMaxHr(n >= MAX_HR_MIN && n <= MAX_HR_MAX ? n : DEFAULT_MAX_HR)
    hr.value = String(loadMaxHr())
    renderHrHint()
  })
  renderHrHint()
}

/** 현재 티어의 목표 존을 숫자로 — 심박 입력 아래 */
let hrHintTier = 'steady'
export function setGarageTier(tierId: string) { hrHintTier = tierId; renderHrHint() }
function renderHrHint() {
  const el = $('hrz-hint')
  if (!el) return
  const maxHr = loadMaxHr()
  const zone = targetZoneForTier(hrHintTier)
  const lo = Math.round(maxHr * [0, 0, 0.6, 0.7, 0.8, 0.9][zone]!)
  const hi = zone >= 5 ? maxHr : Math.round(maxHr * [0, 0.6, 0.7, 0.8, 0.9, 1][zone]!)
  el.textContent = `심박 센서가 있으면 레이스 중 Z${zone} ${ZONE_LABELS[zone]} 존(${lo}~${hi} bpm)에 2분 머물 때마다 10초 부스트와 코인을 줍니다.`
}

// ── 순위표 패널 ────────────────────────────────────────────
export async function showLeaderboard(date: string) {
  const panel = $('leaderboard')
  const list = $('lb-list')
  const title = $('lb-title')
  if (!panel || !list || !title) return
  panel.hidden = false
  title.textContent = `오늘의 도전 순위표 · ${dateLabel(date)}`
  list.innerHTML = '<div class="empty">불러오는 중…</div>'
  $('lb-close')?.addEventListener('click', () => { panel.hidden = true }, { once: true })
  const data = await fetchLeaderboard(date)
  if (!data) { list.innerHTML = '<div class="empty">순위표를 불러오지 못했어요.<br>네트워크나 서버 설정을 확인하세요.</div>'; return }
  if (!data.entries.length) { list.innerHTML = '<div class="empty">아직 아무도 올리지 않았어요.<br>오늘의 도전을 완주하고 첫 번째로 올려 보세요.</div>'; return }
  list.innerHTML = `<ol class="lb-rows">${data.entries.map((e, i) => row(e, i + 1)).join('')}</ol>
    <div class="lb-foot">${data.count}명 참가${data.count > data.entries.length ? ` · 상위 ${data.entries.length}명 표시` : ''}</div>`
}

function row(e: LeaderboardEntry, rank: number) {
  const mode = gameModeById(e.mode)
  const score = e.mode === 'shark' ? ` · 잡힘 ${e.modeScore}회` : e.mode === 'chase' ? ` · 추월 ${e.modeScore}명`
    : e.mode === 'regatta' ? (e.modeScore ? ` · ${e.modeScore}위` : '') : e.mode === 'duel' ? ` · ${e.modeScore}승` : ''
  return `<li class="lb-row${e.mine ? ' mine' : ''}">
    <span class="lb-rank num">${rank}</span>
    <span class="lb-name">${escapeHtml(e.name || '익명')}${e.mine ? ' <i>나</i>' : ''}</span>
    <span class="lb-meta">${mode.id !== 'classic' ? mode.label : ''}${score}</span>
    <span class="lb-dist num"><b>${(e.distance / 1000).toFixed(2)}</b> km${e.avgSplit ? ` · ${formatSplitShort(e.avgSplit)}` : ''}</span>
  </li>`
}

export type { WalletState }
