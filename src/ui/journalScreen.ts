import {
  addExtra, dayMarks, dayTitle, dayView, isActive, loadJournal, monthCells, monthTotals, removeExtra, saveJournal, setFeel, setNote,
  shiftMonth, streak, totalsLine, EXTRA_MAX, FEELS, NOTE_MAX, type Feel,
} from '../game/journal'
import { loadHistory, modeTag } from '../game/history'
import { loadPrepLog } from '../game/prep'
import { kstDateKey } from '../game/daily'
import { formatClock, formatSplit } from '../game/physics'
import { escapeHtml } from './charts'

/**
 * 운동 일지 화면 — 달력에서 날을 고르면 그날 한 운동(로잉·로잉 전 운동·직접 추가)과 느낀 점이 나온다.
 * 느낀 점 상자(컨디션 칩 + 글)는 요약 화면에서도 쓴다: 운동을 끝낸 직후가 적기 가장 좋은 때다.
 * 글은 입력을 멈추면 스스로 저장된다 (저장 버튼 없음). 이 브라우저에만 남고 서버로 보내지 않는다.
 */
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

const SAVE_DEBOUNCE_MS = 400

/**
 * 느낀 점 상자를 host 안에 만든다 — 컨디션 칩 다섯 개와 글 상자.
 * @returns 지금 적힌 글을 바로 저장하는 함수 (화면을 떠날 때 부른다)
 */
export function mountNoteBox(host: HTMLElement, dateKey: string, onChange?: () => void): () => void {
  const day = loadJournal()[dateKey]
  host.innerHTML = `
    <div class="jr-feel" role="group" aria-label="컨디션">
      <span class="jr-feel-k">컨디션</span>
      ${FEELS.map(f => `<button type="button" class="prep-chip jr-feel-chip" data-feel="${f.value}" aria-pressed="false">${f.label}</button>`).join('')}
    </div>
    <textarea class="jr-note" maxlength="${NOTE_MAX}" rows="4" placeholder="오늘 운동은 어땠나요? 몸 상태, 잘된 점, 다음에 바꿀 것을 적어 두세요."></textarea>
    <div class="jr-saved" aria-live="polite"></div>`
  const area = host.querySelector<HTMLTextAreaElement>('.jr-note')!
  const saved = host.querySelector<HTMLElement>('.jr-saved')!
  const chips = [...host.querySelectorAll<HTMLButtonElement>('.jr-feel-chip')]
  area.value = day?.note ?? ''

  const paintFeel = (feel: Feel | null) => {
    for (const c of chips) {
      const on = Number(c.dataset.feel) === feel
      c.classList.toggle('sel', on)
      c.setAttribute('aria-pressed', String(on))
    }
  }
  paintFeel(day?.feel ?? null)

  let timer: number | null = null
  const flush = () => {
    if (timer !== null) { window.clearTimeout(timer); timer = null }
    const journal = loadJournal()
    if ((journal[dateKey]?.note ?? '') === area.value) return
    const ok = saveJournal(setNote(journal, dateKey, area.value))
    saved.textContent = ok ? '저장됨' : '저장하지 못했어요 (저장 공간을 확인하세요)'
    onChange?.()
  }
  area.addEventListener('input', () => {
    saved.textContent = '쓰는 중…'
    if (timer !== null) window.clearTimeout(timer)
    timer = window.setTimeout(flush, SAVE_DEBOUNCE_MS)
  })
  area.addEventListener('blur', flush)
  for (const c of chips) {
    c.addEventListener('click', () => {
      const next = setFeel(loadJournal(), dateKey, Number(c.dataset.feel) as Feel)
      saveJournal(next)
      paintFeel(next[dateKey]?.feel ?? null)
      saved.textContent = '저장됨'
      onChange?.()
    })
  }
  return flush
}

// ── 일지 화면 ───────────────────────────────────────────────
let viewYear = 0
let viewMonth = 0
let selected = ''
let flushNote: (() => void) | null = null
let wired = false

function todayKey() { return kstDateKey() }

/**
 * 일지 화면을 그린다. show('screen-journal')는 부르는 쪽(main.ts)이 한다.
 * @param date 처음 고를 날. 기본은 오늘
 */
export function renderJournal(onBack: () => void, date: string = todayKey()) {
  selected = date
  viewYear = Number(date.slice(0, 4))
  viewMonth = Number(date.slice(5, 7))
  if (!wired) {
    wired = true
    $('jr-prev').addEventListener('click', () => moveMonth(-1))
    $('jr-next').addEventListener('click', () => moveMonth(+1))
    $('jr-today').addEventListener('click', () => {
      flushNote?.()
      selected = todayKey()
      viewYear = Number(selected.slice(0, 4))
      viewMonth = Number(selected.slice(5, 7))
      paint()
    })
    const addExtraNow = () => {
      const input = $<HTMLInputElement>('jr-extra')
      const before = loadJournal()
      const next = addExtra(before, selected, input.value)
      if (next === before) return
      saveJournal(next)
      input.value = ''
      paint(false)
    }
    $('jr-extra-add').addEventListener('click', addExtraNow)
    $<HTMLInputElement>('jr-extra').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addExtraNow() } })
  }
  $('btn-journal-back').onclick = () => { flushNote?.(); onBack() }
  paint()
}

function moveMonth(delta: number) {
  flushNote?.()
  const next = shiftMonth(viewYear, viewMonth, delta)
  viewYear = next.year
  viewMonth = next.month
  paint(false)
}

/** @param remountNote 느낀 점 상자를 새로 만든다 — 날을 바꿀 때만. 달력만 다시 그릴 때는 쓰던 글을 건드리지 않는다 */
function paint(remountNote = true) {
  const history = loadHistory()
  const prepLog = loadPrepLog()
  const journal = loadJournal()
  const today = todayKey()
  const marks = dayMarks(history, prepLog, journal)

  // ── 달 머리 ──
  $('jr-month').textContent = `${viewYear}년 ${viewMonth}월`
  const mt = monthTotals(viewYear, viewMonth, history, prepLog, journal)
  const run = streak(marks, today)
  const parts = [`${mt.activeDays}일 운동`]
  if (mt.sessions > 0) parts.push(`로잉 ${(mt.rowMeters / 1000).toFixed(1)} km`)
  if (mt.squats > 0) parts.push(`스쿼트 ${mt.squats.toLocaleString('ko-KR')}개`)
  $('jr-month-sum').textContent = `${viewMonth}월: ${parts.join(' · ')}${run >= 2 ? ` · 연속 ${run}일째` : ''}`
  // 다음 달이 미래면 넘기지 못한다
  const nextMonth = shiftMonth(viewYear, viewMonth, 1)
  $<HTMLButtonElement>('jr-next').disabled = `${nextMonth.year}-${String(nextMonth.month).padStart(2, '0')}-01` > today

  // ── 달력 ──
  const cal = $('jr-cal')
  const head = ['일', '월', '화', '수', '목', '금', '토'].map(d => `<div class="jr-wd" role="columnheader">${d}</div>`).join('')
  const cells = monthCells(viewYear, viewMonth).flat().map(key => {
    if (!key) return '<div class="jr-cell jr-blank" aria-hidden="true"></div>'
    const m = marks.get(key)
    const future = key > today
    const cls = ['jr-cell', key === selected ? 'sel' : '', key === today ? 'today' : '', isActive(m) ? 'active' : ''].filter(Boolean).join(' ')
    const dots = m
      ? `${m.row ? '<i class="d-row" title="로잉"></i>' : ''}${m.prep || m.extra ? '<i class="d-prep" title="준비 운동·직접 추가"></i>' : ''}${m.note ? '<i class="d-note" title="느낀 점"></i>' : ''}`
      : ''
    const label = `${dayTitle(key)}${m?.row ? ', 로잉' : ''}${m?.prep || m?.extra ? ', 다른 운동' : ''}${m?.note ? ', 느낀 점 있음' : ''}`
    return `<button type="button" class="${cls}" data-date="${key}" ${future ? 'disabled' : ''} aria-label="${label}" aria-pressed="${key === selected}">
      <b>${Number(key.slice(8))}</b><span class="jr-dots">${dots}</span></button>`
  }).join('')
  cal.innerHTML = head + cells
  for (const b of cal.querySelectorAll<HTMLButtonElement>('button.jr-cell')) {
    b.addEventListener('click', () => {
      if (b.dataset.date === selected) return
      flushNote?.()
      selected = b.dataset.date!
      paint()
    })
  }

  // ── 고른 날 ──
  const v = dayView(selected, history, prepLog, journal)
  $('jr-day-title').textContent = `${dayTitle(selected)}${selected === today ? ' · 오늘' : ''}`
  $('jr-day-totals').textContent = totalsLine(v.totals) || (v.day.extras.length ? '' : '기록된 운동이 없어요')
  const clock = (iso: string) => new Date(Date.parse(iso) + 9 * 3600 * 1000).toISOString().slice(11, 16)
  const items: string[] = []
  // 로잉과 준비 운동을 시간순으로 섞는다
  const timeline = [
    ...v.preps.map(p => ({ at: p.at, html: `<li><time>${clock(p.at)}</time><span><b>로잉 전 운동</b> ${escapeHtml(p.label)} · ${formatClock(p.seconds)}${p.completed ? '' : ' <em>중간까지</em>'}</span></li>` })),
    ...v.sessions.map(r => ({
      at: r.at,
      html: `<li><time>${clock(r.at)}</time><span><b>${escapeHtml(r.courseName)}</b> ${(r.distance / 1000).toFixed(2)} km · ${formatClock(r.elapsed)} · ${formatSplit(r.avgSplit)}/500m`
        + `${r.extra ? ` · 연장 +${Math.round(r.extra.seconds / 60)}분 ${(r.extra.distance / 1000).toFixed(2)} km` : ''}`
        + `${modeTag(r) ? ` · ${escapeHtml(modeTag(r))}` : ''}${r.completed ? '' : ' <em>중단</em>'}</span></li>`,
    })),
  ].sort((a, b) => a.at.localeCompare(b.at))
  items.push(...timeline.map(t => t.html))
  items.push(...v.day.extras.map(e =>
    `<li class="extra"><time>직접</time><span>${escapeHtml(e.text)}</span><button type="button" class="link-btn jr-del" data-id="${escapeHtml(e.id)}" aria-label="${escapeHtml(e.text)} 지우기">지우기</button></li>`))
  const list = $('jr-items')
  list.innerHTML = items.join('')
  list.hidden = items.length === 0
  for (const del of list.querySelectorAll<HTMLButtonElement>('.jr-del')) {
    del.addEventListener('click', () => {
      saveJournal(removeExtra(loadJournal(), selected, del.dataset.id!))
      paint(false)
    })
  }
  $<HTMLInputElement>('jr-extra').maxLength = EXTRA_MAX

  if (remountNote) {
    // 느낀 점·컨디션이 바뀌면 달력의 표시만 다시 그린다 (글 상자는 그대로 둔다 — 쓰는 중에 포커스를 잃으면 안 된다)
    flushNote = mountNoteBox($('jr-notebox'), selected, () => paint(false))
  }
}
