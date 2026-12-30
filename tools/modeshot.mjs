// 플레이 모드(상어 추격·추월 레이스·레가타·스프린트 결투) 화면 확인용. `npm run dev`를 띄운 상태에서 Node 20+ 로 실행한다.
//   node tools/modeshot.mjs <출력디렉터리> [quality=low|medium|high] [WxH] [장면=shark,chase,regatta,duel]
//   예) node tools/modeshot.mjs shots low 1194x834
//       URL=http://localhost:5183/ node tools/modeshot.mjs shots low 844x390 regatta,duel
// 상어: 출발 뒤 30m → 14m → 5m(경고) → 물림, 뒤 보기 창. 추월: 라이벌 50m 앞 → 버팀 → 추월. 요약과 기록 꼬리표.
// 레가타: 출발선의 네 척 → 무리 속(돌격형 앞·스퍼트형 뒤) → 순위 상승 → 스퍼트에 밀림. 결투: 도전자 등장 → 출발 → 결투 중 → 결과.
// 상어·라이벌·배들의 위치는 window.__rowing(DEV 전용) 훅으로 옮긴다 — 실제 시간으로 기다리면 몇 분씩 걸린다.
// 맞춤 티어의 따라오기(목표를 내 페이스로 다시 잡기) 알림도 같은 훅으로 낸다: 상대를 다시 세우고(regroup) 그 결과를 세션에 넣어 준다.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const [out = 'shots', quality = 'low', size = '1194x834', only = 'shark,chase,regatta,duel'] = process.argv.slice(2)
const scenes = new Set(only.split(','))
const [vw, vh] = size.split('x').map(Number)
mkdirSync(out, { recursive: true })
const BASE = process.env.URL ?? 'http://localhost:5173/'
// autoplay 허용: 상어 모드 배경 음악(Web Audio)이 실제로 돌아가며 예외를 내지 않는지 콘솔로 확인하기 위해
const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] })
const page = await browser.newPage({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1 })
const errs = []
page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 300)) })
page.on('pageerror', e => errs.push('PAGEERROR: ' + e.message))

await page.goto(`${BASE}?weather=seed1&quality=${quality}`, { waitUntil: 'networkidle' })
// 모드 점수가 붙은 더미 기록 — 기록 화면의 꼬리표 확인용
await page.evaluate(() => {
  const mk = (i, name, courseId, dist, mode, score) => ({
    id: `seed-${i}`, at: new Date(Date.UTC(2026, 10, 1 + i, 7, 30)).toISOString(),
    courseId, courseName: name, courseType: '인터벌', venue: 'River Thames, Henley',
    durationSec: 1800, baseSplit: 135, elapsed: 1800, distance: dist, avgSplit: (1800 / dist) * 500,
    avgSpm: 26, avgPower: 200, strokeCount: 780, gap: 20, completed: true,
    curve: Array.from({ length: 30 }, (_, k) => ({ t: k * 60, split: 134 + Math.sin(k / 5) * 8 })),
    ...(mode ? { mode, modeScore: score } : {}),
  })
  localStorage.setItem('makeRowing.history.v1', JSON.stringify([
    mk(0, '헨리 인터벌', 'henley-interval-30', 6630, 'shark', 1),
    mk(1, '헨리 스테디', 'henley-steady-30', 6510, 'chase', 3),
    mk(2, '템스 이지', 'thames-easy-20', 4380, null, 0),
    mk(3, '헨리 스테디', 'henley-steady-30', 6580, 'regatta', 1),
    mk(4, '헨리 인터벌', 'henley-interval-30', 6490, 'duel', 4),
  ]))
})
await page.reload({ waitUntil: 'networkidle' })

const tag = `${quality}-${size}`
const shot = n => page.screenshot({ path: `${out}/mode-${tag}-${n}.png` })
const intensity = v => page.locator('#sim-intensity').evaluate((el, v) => { el.value = v; el.dispatchEvent(new Event('input', { bubbles: true })) }, v)
const ev = fn => page.evaluate(fn)
const cycleCamera = () => ev(() => window.__rowing.view.cycleCamera())
/**
 * 알림이 뜬 화면을 찍는다. 소프트웨어 GL에서는 한 장 찍는 데 몇 초가 걸려 그 사이에 알림(2.6초)이 사라지기도 한다 —
 * 앱이 그 알림을 띄운 것(제목)을 확인하고, 앱의 타이머가 끈 뒤에 다시 켜 둔 채로 찍는다 (찍는 도중에 꺼지지 않게).
 */
const toastShot = async (name, title) => {
  await page.waitForFunction(t => document.getElementById('mode-toast-t').textContent.includes(t), title, { timeout: 20000 })
  await page.waitForFunction(() => !document.getElementById('mode-toast').classList.contains('on'), null, { timeout: 20000 })
  const shown = await ev(() => { const el = document.getElementById('mode-toast'); el.classList.add('on'); return document.getElementById('mode-toast-t').textContent })
  if (!shown.includes(title)) console.log(`toast replaced before ${name}:`, shown)
  await shot(name)
}
/**
 * 따라오기가 방금 일어난 것처럼 만든다 — 상대를 다시 세우고(세션이 하는 것과 같은 regroup) 그 결과를 넣어 알림을 띄운다.
 * @param rebased 목표를 새로 잡았는지 (false면 쉬다 돌아와 자리만 옮긴 경우)
 */
const followSync = rebased => page.evaluate(rebased => {
  const s = window.__rowing.session
  const m = s.metrics()
  let regrouped = false
  if (s.shark && rebased) { s.shark.regroup(s.chased, s.elapsed, m.paceSpeed); regrouped = true }
  if (s.rival) regrouped = s.rival.regroup(s.chased, rebased ? m.paceSpeed : undefined)
  s.pendingPaceSync = { base: s.baseSplit, split: rebased ? s.baseSplit : null, kind: 'follow', gap: rebased ? 95 : -95, regrouped }
}, rebased)

await page.click('#btn-history'); await page.waitForTimeout(300)
await shot('history')
await page.click('#btn-hist-back')

/** 코스 선택 화면으로 — 첫 장면은 시뮬레이터 버튼, 그 뒤로는 요약 화면의 '다시' */
const toCourses = async () => {
  if (await page.locator('#btn-again').isVisible()) await page.click('#btn-again')
  else await page.click('#btn-sim')
  await page.waitForTimeout(300)
}
/** 모드와 코스를 고르고 출발해 시뮬레이터 강도를 준다 */
const startRace = async (mode, course, power) => {
  await toCourses()
  await page.locator('.mode', { hasText: mode }).click()
  await page.waitForTimeout(200)
  await page.locator('.course', { hasText: course }).first().click()
  await page.click('#btn-start'); await page.waitForTimeout(3800)
  await intensity(power)
}

// ── 상어 추격 ──
if (scenes.has('shark')) {
  await toCourses()
  await page.locator('.mode', { hasText: '상어 추격' }).click()
  await page.waitForTimeout(200)
  await shot('courses')
  await page.locator('.course', { hasText: '헨리 인터벌' }).first().click()
  await page.click('#btn-start'); await page.waitForTimeout(3800)
  await intensity('78')
  await page.waitForTimeout(5000)
  await shot('shark-30m')
  await ev(() => { const s = window.__rowing.session; s.shark.distance = s.boat.distance - 4.5 - 14 })
  await page.waitForTimeout(900)
  await shot('shark-14m')
  await ev(() => { const s = window.__rowing.session; s.shark.distance = s.boat.distance - 4.5 - 5; s.shark.state = 'warn' })
  await page.waitForTimeout(700)
  await shot('shark-5m-warn')
  await cycleCamera(); await page.waitForTimeout(500)
  await shot('shark-5m-quarter')
  await cycleCamera(); await cycleCamera(); await page.waitForTimeout(500)   // 사이드
  await intensity('0')
  await ev(() => { const s = window.__rowing.session; s.shark.distance = s.boat.distance - 4.5 - 1 })
  for (let i = 0; i < 20; i++) {
    await page.waitForTimeout(400)
    if (await ev(() => window.__rowing.session.metrics().shark.caught) > 0) break
  }
  await page.waitForTimeout(250)
  await shot('shark-bite-side')
  await cycleCamera(); await page.waitForTimeout(300)   // 추격
  await shot('shark-bite-chase')
  // 따라오기: 한참 뒤처진 상어가 목표를 다시 잡는 순간 30m 뒤로 돌아온다
  await intensity('78')
  await ev(() => { const s = window.__rowing.session; s.shark.distance = s.chased - 4.5 - 140 })
  await page.waitForTimeout(900)
  await followSync(true)
  // 다시 세운 직후의 거리 (알림을 찍는 몇 초 사이에도 상어는 다가온다)
  const sharkAfter = await ev(() => { const v = window.__rowing.session.metrics().shark; return { follows: window.__rowing.session.followPace, gap: +v.gap.toFixed(1), state: v.state } })
  await toastShot('shark-follow', '목표 페이스를 내 페이스에 맞췄어요')
  console.log('shark follow:', JSON.stringify({ ...sharkAfter, toast: await ev(() => document.getElementById('mode-toast-t').textContent + ' / ' + document.getElementById('mode-toast-s').textContent) }))
  await page.click('#btn-quit'); await page.waitForTimeout(500)
  await shot('shark-summary')
}

// ── 추월 레이스 ──
if (scenes.has('chase')) {
  await startRace('추월 레이스', '헨리 인터벌', '85')
  await page.waitForTimeout(6000)
  await shot('chase-50m')
  await ev(() => { const s = window.__rowing.session; s.rival.distance = s.boat.distance + 12 })
  await page.waitForTimeout(1500)
  await shot('chase-contest')
  await ev(() => { const s = window.__rowing.session; s.rival.distance = s.boat.distance - 7.5 })
  await page.waitForTimeout(900)
  await shot('chase-overtake')
  // 추월 알림: 다음 라이벌의 이름이 한 번만 나오는지 (버티기 알림이 먼저 떠 있을 수 있어 추월 알림을 기다린다)
  await page.waitForFunction(() => document.getElementById('mode-toast-t').textContent.includes('추월!'), null, { timeout: 20000 })
  console.log('chase overtake:', JSON.stringify(await ev(() => document.getElementById('mode-toast-t').textContent + ' / ' + document.getElementById('mode-toast-s').textContent)))
  await cycleCamera(); await page.waitForTimeout(600)
  await shot('chase-overtake-quarter')
  await cycleCamera(); await cycleCamera(); await cycleCamera(); await page.waitForTimeout(400)   // 추격
  // 따라오기: 200m 앞으로 달아난 라이벌이 목표를 다시 잡는 순간 제 출발 거리 앞으로 돌아온다
  await ev(() => { const s = window.__rowing.session; s.rival.distance = s.chased + 200 })
  await page.waitForTimeout(600)
  await followSync(true)
  const rivalAfter = await ev(() => { const v = window.__rowing.session.metrics().rival; return { follows: window.__rowing.session.followPace, gap: +v.gap.toFixed(1) } })
  await toastShot('chase-follow', '목표 페이스를 내 페이스에 맞췄어요')
  console.log('chase follow:', JSON.stringify({ ...rivalAfter, toast: await ev(() => document.getElementById('mode-toast-t').textContent + ' / ' + document.getElementById('mode-toast-s').textContent) }))
  // 쉬다 돌아왔을 때: 목표는 그대로고 라이벌만 돌아온다
  await page.waitForTimeout(2600)
  await ev(() => { const s = window.__rowing.session; s.rival.distance = s.chased + 200 })
  await followSync(false)
  await toastShot('chase-rejoin', '라이벌이 기다려 줬어요')
  console.log('chase rejoin:', JSON.stringify(await ev(() => document.getElementById('mode-toast-t').textContent + ' / ' + document.getElementById('mode-toast-s').textContent)))
  await page.click('#btn-quit'); await page.waitForTimeout(500)
  await shot('chase-summary')
}

// ── 레가타 ──
// 배들의 자리는 기준선(ref) + 코스 진행률의 함수다. 진행률을 window.__p로 바꿔치기하고 기준선을 내 보트 근처로 옮겨 장면을 만든다.
// 순위 알림은 출발 20초 뒤부터라 세션 시계도 그 뒤인 것처럼 넘긴다. 자동 맞춤(맞춤 티어에 참고할 기록이 없을 때 1분 30초)이
// 걸려 있으면 그동안 순위 알림이 나오지 않고 첫 도전자도 미뤄지므로, 레가타·결투 장면에서는 끈다 (autoPaceAt = null).
if (scenes.has('regatta')) {
  await toCourses()
  await page.locator('.mode', { hasText: '레가타' }).click()
  await page.waitForTimeout(200)
  await page.locator('.modes').scrollIntoViewIfNeeded()
  await shot('regatta-courses')   // 모드 다섯 개와 설명
  await page.locator('.course', { hasText: '헨리 스테디' }).first().click()
  await page.click('#btn-start'); await page.waitForTimeout(3800)
  await intensity('78')
  await shot('regatta-countdown')   // 출발선: 네 척이 한 줄
  await page.waitForTimeout(4000)
  await shot('regatta-start')
  await ev(() => {
    window.__rowing.session.autoPaceAt = null
    const r = window.__rowing.session.regatta
    const update = r.update.bind(r)
    r.update = (dt, elapsed, target, player, p) => update(dt, Math.max(elapsed, 120), target, player, window.__p ?? p)
  })
  /** 진행률 p의 자리 곡선으로, 기준선을 내 보트보다 lead m 앞(음수면 뒤)에 둔다 */
  const pack = (p, lead) => page.evaluate(([p, lead]) => {
    const s = window.__rowing.session
    window.__p = p
    s.regatta.ref = s.chased + lead
    for (const b of s.regatta.boats) b.distance = 0
  }, [p, lead])
  await pack(0.22, -4)   // 돌격형이 20m 남짓 앞, 꾸준형은 옆, 스퍼트형은 뒤
  await page.waitForTimeout(1800)
  await shot('regatta-pack')
  console.log('regatta pack:', JSON.stringify(await ev(() => { const r = window.__rowing.session.metrics().regatta; return { rank: r.rank, target: r.target, gaps: r.boats.map(b => `${b.name} ${b.gap.toFixed(1)}`) } })))
  await cycleCamera(); await page.waitForTimeout(700)
  await shot('regatta-pack-quarter')
  await cycleCamera(); await cycleCamera(); await page.waitForTimeout(700)   // 사이드
  await shot('regatta-pack-side')
  await cycleCamera(); await page.waitForTimeout(500)   // 추격
  await pack(0.22, -34)  // 모두 뒤로 — 1위로 올라선다 (뒤 보기 창)
  await page.waitForTimeout(1400)
  await shot('regatta-rank-up')
  await pack(0.97, 8)    // 막판: 스퍼트형이 앞으로
  await page.waitForTimeout(1400)
  await shot('regatta-rank-down')
  console.log('regatta late:', JSON.stringify(await ev(() => { const r = window.__rowing.session.metrics().regatta; return { rank: r.rank, best: r.bestRank, target: r.target } })))
  // 결승선을 지난 뒤(연장): 순위가 굳고 한 줄이 'N위로 골인'으로 바뀐다. 그 뒤로 배들이 지나가도 순위는 그대로다
  await pack(1, 8)
  await page.waitForTimeout(1200)
  await pack(1, 30)
  await page.waitForTimeout(1400)
  await shot('regatta-finished')
  console.log('regatta finished:', JSON.stringify(await ev(() => { const r = window.__rowing.session.metrics().regatta; return { finished: r.finished, rank: r.rank, placing: r.placing, target: r.target, line: document.getElementById('pg-msg-sub').textContent, chip: document.getElementById('mode-chip-v').textContent } })))
  await page.click('#btn-quit'); await page.waitForTimeout(500)
  await shot('regatta-summary')
}

// ── 스프린트 결투 ──
// 도전 시각·올라오는 시간·결투 길이를 앞당긴다 (소프트웨어 GL에서는 세션 시계가 실시간보다 느리다)
if (scenes.has('duel')) {
  await startRace('스프린트 결투', '헨리 스테디', '80')
  await page.waitForTimeout(4000)
  await shot('duel-rest')
  await ev(() => { const s = window.__rowing.session; s.autoPaceAt = null; s.duel.nextReadyAt = s.elapsed })
  await page.waitForTimeout(1200)
  await shot('duel-ready')
  console.log('duel ready:', JSON.stringify(await ev(() => { const d = window.__rowing.session.metrics().duel; return { state: d.state, name: d.name, gap: +d.gap.toFixed(1), countdown: +(d.countdown ?? -1).toFixed(1) } })))
  await ev(() => { const s = window.__rowing.session; s.duel.readyEndsAt = s.elapsed + 0.4 })
  for (let i = 0; i < 30; i++) {
    await page.waitForTimeout(300)
    if (await ev(() => window.__rowing.session.metrics().duel.state) === 'go') break
  }
  await page.waitForTimeout(500)
  await shot('duel-go')
  await intensity('95')
  await page.waitForTimeout(5000)
  await shot('duel-mid')
  await cycleCamera(); await page.waitForTimeout(700)
  await shot('duel-mid-quarter')
  await cycleCamera(); await cycleCamera(); await cycleCamera(); await page.waitForTimeout(400)   // 추격
  console.log('duel mid:', JSON.stringify(await ev(() => { const d = window.__rowing.session.metrics().duel; return { state: d.state, gap: +d.gap.toFixed(1), countdown: +(d.countdown ?? -1).toFixed(1), factor: d.factor } })))
  await ev(() => { const s = window.__rowing.session; s.duel.goEndsAt = s.elapsed })
  await page.waitForTimeout(900)
  await shot('duel-result')
  await page.waitForTimeout(3500)
  await shot('duel-leave')
  console.log('duel after:', JSON.stringify(await ev(() => { const d = window.__rowing.session.metrics().duel; return { state: d.state, wins: d.wins, losses: d.losses, gap: +d.gap.toFixed(1), countdown: +(d.countdown ?? -1).toFixed(1) } })))
  await page.click('#btn-quit'); await page.waitForTimeout(500)
  await shot('duel-summary')
}

console.log('errors:', errs.length ? errs.slice(0, 8) : 'none')
await browser.close()
