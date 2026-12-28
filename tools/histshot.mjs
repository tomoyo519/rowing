// 기록 화면(성장 블록) 스크린샷. `npm run dev`를 띄운 상태에서 Node 20+ 로 실행한다.
//   node tools/histshot.mjs <출력디렉터리> [주소] [tag]
//   예) node tools/histshot.mjs shots/history
//       node tools/histshot.mjs shots/history http://localhost:5183 v2
// 더미 기록을 심어 여러 상태를 찍는다: 꾸준히 좋아진 25번(전체·4주 전·코스·값 바꾸기·기록 펼치기), 기록 하나, 둘, 느려진 기록, 150번.
// 기록 화면은 안쪽에서 스크롤하므로 전체를 보려고 세로로 긴 화면에서도 한 장 찍는다.
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'

const [out = 'shots/history', base = 'http://localhost:5173', tag = 'hist'] = process.argv.slice(2)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const errs = []

/** 브라우저 안에서 돈다 — 오늘을 기준으로 지난 날짜의 기록을 만든다 */
function seed(kind) {
  const DAY = 86400000
  const courses = [
    { id: 'henley-steady-30', name: '헨리 스테디', type: '스테디', mins: 30 },
    { id: 'thames-sprint-20', name: '템스 스프린트', type: '인터벌', mins: 20 },
    { id: 'henley-interval-30', name: '헨리 인터벌', type: '인터벌', mins: 30 },
  ]
  // 재현되는 난수 — 찍을 때마다 같은 그림이 나오게
  let s = 7
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 }
  const mk = (i, daysAgo, split, c, over = {}) => {
    const secs = c.mins * 60
    const spm = 22 + rnd() * 4
    return {
      id: `seed-${kind}-${i}`, at: new Date(Date.now() - daysAgo * DAY - 3600000).toISOString(),
      courseId: c.id, courseName: c.name, courseType: c.type, venue: 'River Thames, Henley',
      durationSec: secs, baseSplit: 150, elapsed: secs, distance: Math.round((500 * secs) / split),
      avgSplit: split, avgSpm: spm, avgPower: 2.8 / Math.pow(split / 500, 3),
      strokeCount: Math.round((secs / 60) * spm), gap: Math.round((150 - split) * 6), completed: true,
      curve: Array.from({ length: c.mins }, (_, k) => ({ t: k * 60, split: Math.round((split + Math.sin(k / 4 + i) * 5 + (k < 2 ? 6 : 0)) * 10) / 10 })),
      ...over,
    }
  }
  let recs = []
  if (kind === 'rich') {
    // 80일 동안 25번, 2:38 → 2:22로 좋아진다 (하루하루는 출렁인다)
    for (let i = 0; i < 25; i++) {
      const daysAgo = Math.round(80 - i * 3.3)
      const split = 158 - i * 0.66 + (rnd() - 0.5) * 6
      const c = courses[i % 5 === 3 ? 1 : i % 5 === 1 ? 2 : 0]
      const over = i === 21 ? { extra: { seconds: 600, distance: 2050 } } : i === 12 ? { completed: false, elapsed: 700, distance: Math.round((500 * 700) / split) } : {}
      recs.push(mk(i, daysAgo, Math.round(split * 10) / 10, c, over))
    }
  } else if (kind === 'one') {
    recs = [mk(0, 1, 151.2, courses[0])]
  } else if (kind === 'two') {
    recs = [mk(0, 9, 156.4, courses[0]), mk(1, 1, 151.2, courses[0])]
  } else if (kind === 'slower') {
    // 쉬다 돌아와 느려진 경우 — 빨갛게 적지 않는지 본다
    recs = [150, 149.5, 151, 148, 155.5, 157, 156].map((sp, i) => mk(i, 70 - i * 10, sp, courses[0]))
  } else if (kind === 'many') {
    for (let i = 0; i < 150; i++) recs.push(mk(i, 300 - i * 2, Math.round((165 - i * 0.13 + (rnd() - 0.5) * 7) * 10) / 10, courses[i % 3]))
  }
  localStorage.setItem('makeRowing.history.v1', JSON.stringify(recs))
}

async function open(kind, viewport) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: dsf(viewport) })
  page.on('console', m => { if (m.type() === 'error') errs.push(`${kind} ${m.text()}`) })
  page.on('pageerror', e => errs.push(`${kind} PAGEERROR: ${e.message}`))
  await page.goto(`${base}/?quality=low`, { waitUntil: 'networkidle' })
  await page.evaluate(seed, kind)
  await page.reload({ waitUntil: 'networkidle' })
  await page.click('#btn-history')
  await page.mouse.move(2, 2)       // 누른 자리에 그래프가 오면 값 상자가 뜬 채로 찍힌다
  await page.waitForTimeout(1400)   // 나란히 달리기 막대가 다 자랄 때까지
  return page
}
const name = (step, vp) => `${out}/${tag}-${step}-${vp.width}x${vp.height}.png`
// 한 변이 1900px을 넘지 않게 — 넓은 화면은 배율을 낮추고, 긴 화면은 위에서부터 여러 장으로 나눠 찍는다
function dsf(vp) { return vp.width > 950 ? 1.5 : 2 }
async function shoot(page, step, vp) {
  const max = Math.floor(1900 / dsf(vp))
  if (vp.height <= max) return page.screenshot({ path: name(step, vp) })
  for (let y = 0, i = 1; y < vp.height; y += max, i++) {
    await page.screenshot({ path: name(`${step}-p${i}`, vp), clip: { x: 0, y, width: vp.width, height: Math.min(max, vp.height - y) } })
  }
}

const IPAD = { width: 1194, height: 834 }, IPAD_TALL = { width: 834, height: 1194 }, PHONE = { width: 390, height: 844 }
// 스크롤 없이 전체를 보는 긴 화면
const LONG = { width: 834, height: 2100 }, LONG_PHONE = { width: 390, height: 2500 }

{
  const page = await open('rich', LONG)
  await shoot(page, 'rich', LONG)
  // 4주 전과 견주기
  await page.click('[data-basis="month"]'); await page.waitForTimeout(300)
  await shoot(page, 'rich-month', LONG)
  // 코스 고르기 + 다른 값
  await page.selectOption('.gr-pick select', { index: 1 }); await page.waitForTimeout(300)
  await page.click('[data-metric="stroke"]'); await page.waitForTimeout(300)
  await shoot(page, 'rich-course-stroke', LONG)
  // 그래프 위에 올리기 (세로선 + 값), 주 막대에 초점
  const box = await page.locator('.gr-growth svg').boundingBox()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.5); await page.waitForTimeout(150)
  await page.screenshot({ path: name('rich-hover', LONG), clip: { x: 0, y: Math.max(0, box.y - 60), width: LONG.width, height: 620 } })
  await page.locator('.gr-weeks .tr-hit').nth(6).focus(); await page.waitForTimeout(150)
  const wbox = await page.locator('.gr-weeks svg').boundingBox()
  await page.screenshot({ path: name('rich-weekfocus', LONG), clip: { x: 0, y: Math.max(0, wbox.y - 50), width: LONG.width, height: 300 } })
  // 기록 하나 펼치기 — 지난번의 나와 겹쳐 보기
  await page.selectOption('.gr-pick select', { index: 0 }); await page.waitForTimeout(200)
  const row = page.locator('.hrow').first()
  await row.click(); await page.waitForTimeout(300)
  await row.scrollIntoViewIfNeeded()
  const rbox = await row.boundingBox()
  await page.screenshot({ path: name('rich-row', LONG), clip: { x: 0, y: Math.max(0, rbox.y - 20), width: LONG.width, height: Math.min(520, rbox.height + 40) } })
  await page.close()
}
for (const vp of [IPAD, IPAD_TALL, PHONE, LONG_PHONE]) {
  const page = await open('rich', vp)
  await shoot(page, 'rich', vp)
  await page.close()
}
for (const kind of ['one', 'two', 'slower', 'many']) {
  const vp = { width: 834, height: kind === 'many' ? 1500 : 1300 }
  const page = await open(kind, vp)
  await shoot(page, kind, vp)
  await page.close()
}
console.log('errors:', errs.length ? errs.slice(0, 8) : 'none')
await browser.close()
