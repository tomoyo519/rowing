import { describe, it, expect } from 'vitest'
import {
  SharkChase, RivalChase, RegattaRace, SprintDuel, rivalSpec, regattaOffset, gameModeById, josa, particle, GAME_MODES,
  REGATTA_BOATS, REGATTA_SIZE, REGATTA_STARTER_LEAD, REGATTA_STARTER_FADE, REGATTA_STARTER_PEAK_AT,
  REGATTA_CLOSER_DROP, REGATTA_CLOSER_FINISH, REGATTA_CLOSER_SURGE_AT, REGATTA_STEADY_WOBBLE, REGATTA_STEADY_FINISH,
  REGATTA_SCALE_MIN, REGATTA_SCALE_MAX, REGATTA_RANK_MARGIN, REGATTA_SETTLE_SEC, REGATTA_LEASH_M,
  DUEL_NAMES, DUEL_FIRST_MIN, DUEL_FIRST_MAX, DUEL_READY_SEC, DUEL_SEC, DUEL_REST_MIN, DUEL_REST_MAX,
  DUEL_FIRST_FACTOR, DUEL_FACTOR_WIN_STEP, DUEL_FACTOR_LOSS_STEP, DUEL_FACTOR_MIN, DUEL_FACTOR_MAX,
  DUEL_ENTRY_BEHIND, DUEL_FADE_BEHIND, DUEL_MIN_TAIL_SEC, DUEL_AFTER_SYNC_SEC,
  SHARK_HEAD_START, SHARK_BITE_REACH, SHARK_SURGE_FACTOR, SHARK_SURGE_SEC, SHARK_WARN_SEC,
  SHARK_FIRST_SURGE_MIN, SHARK_SURGE_GAP_MAX, SHARK_RETREAT_SEC, SHARK_DANGER_RANGE,
  RIVAL_FIRST_LEAD, RIVAL_FIRST_FACTOR, RIVAL_FACTOR_MAX, RIVAL_LEAD_MAX, RIVAL_PASS_MARGIN,
  RIVAL_CONTEST_WITHIN, RIVAL_CONTEST_SEC, RIVAL_FADE_BEHIND, RIVAL_NAMES,
  type ModeEvent,
} from './modes'
import { Session } from './state'
import { COURSES } from './courses'
import type { RowerSample } from '../types'

const TARGET = 500 / 135   // 2:15/500m → m/s

/** 플레이어가 목표 속도 × factor로 저으며 seconds초를 보낸다. 이벤트를 모아 돌려준다. */
function drive(
  actor: SharkChase | RivalChase, seconds: number, playerFactor: number,
  start = { elapsed: 0, player: 0 }, dt = 0.1,
) {
  const events: ModeEvent[] = []
  /** events[i]가 일어난 세션 시각 */
  const times: number[] = []
  let { elapsed, player } = start
  for (let i = 0; i < Math.round(seconds / dt); i++) {
    elapsed += dt
    player += TARGET * playerFactor * dt
    for (const e of actor.update(dt, elapsed, TARGET, player)) { events.push(e); times.push(elapsed) }
  }
  return { events, times, elapsed, player }
}

describe('플레이 모드 목록', () => {
  it('클래식·상어·추월·레가타·결투 다섯이고 모르는 id는 클래식으로 돌아간다', () => {
    expect(GAME_MODES.map(m => m.id)).toEqual(['classic', 'shark', 'chase', 'regatta', 'duel'])
    // 카드에 들어갈 말이 모드마다 다 있다
    for (const m of GAME_MODES) {
      for (const text of [m.label, m.hint, m.description, m.waitHint, m.actor]) expect(text.length).toBeGreaterThan(0)
    }
    expect(gameModeById('nope').id).toBe('classic')
    expect(gameModeById(null).id).toBe('classic')
    expect(gameModeById('shark').actor).toBe('상어')
    // 카드의 말은 글자로 적혀 있다 — 결투 길이를 바꾸면 여기서 걸린다
    expect(gameModeById('duel').hint).toContain(`${DUEL_SEC}초`)
    expect(gameModeById('duel').description).toContain(`${DUEL_SEC}초`)
  })

  it('조사는 받침에 따라 고른다', () => {
    expect(josa('강변의 노장', '이', '가')).toBe('강변의 노장이')
    expect(josa('템스의 번개', '이', '가')).toBe('템스의 번개가')
    expect(josa('보스반 유령', '은', '는')).toBe('보스반 유령은')
    expect(josa('Rival', '이', '가')).toBe('Rival이')
  })

  it('particle은 조사만 돌려준다 — 이름을 따옴표로 감쌀 때 쓴다', () => {
    expect(particle('돌풍', '을', '를')).toBe('을')
    expect(particle('추격자', '을', '를')).toBe('를')
    expect(particle('메트로놈', '이', '가')).toBe('이')
    expect(`‘추격자’${particle('추격자', '이', '가')}`).toBe('‘추격자’가')
  })
})

describe('상어 추격', () => {
  it('출발선에서 상어는 선미 뒤 SHARK_HEAD_START에 있다', () => {
    const s = new SharkChase('t')
    s.start(0)
    const v = s.view(0)
    expect(v.gap).toBeCloseTo(SHARK_HEAD_START, 6)
    expect(v.caught).toBe(0)
    expect(v.danger).toBe(0)
  })

  it('목표 페이스를 정확히 지키면 덮치기 전까지 거리가 유지된다', () => {
    const s = new SharkChase('t')
    s.start(0)
    // 첫 덮치기 경고보다 전까지만
    const { player } = drive(s, SHARK_FIRST_SURGE_MIN - SHARK_WARN_SEC - 1, 1.0)
    expect(s.state).toBe('cruise')
    // 관성 때문에 처음 1~2초는 상어가 느려 조금 벌어진다. 그 뒤로는 유지
    expect(s.view(player).gap).toBeGreaterThanOrEqual(SHARK_HEAD_START - 0.01)
    expect(s.view(player).gap).toBeLessThan(SHARK_HEAD_START + 6)
  })

  it('경고 → 덮치기 → 순항으로 돌아오고, 덮칠 때 속도가 오른다', () => {
    const s = new SharkChase('t')
    s.start(0)
    const first = drive(s, SHARK_SURGE_GAP_MAX + 1, 1.0)
    const kinds = first.events.map(e => e.kind)
    expect(kinds.indexOf('shark-warn')).toBeGreaterThanOrEqual(0)
    expect(kinds.indexOf('shark-surge')).toBeGreaterThan(kinds.indexOf('shark-warn'))
    expect(kinds).not.toContain('shark-bite')

    // 덮치는 동안 상어가 목표보다 빨라서 거리가 준다
    const s2 = new SharkChase('t')
    s2.start(0)
    let cur = { elapsed: 0, player: 0 }
    // 덮치기 직전까지 보낸다
    for (let guard = 0; guard < 2000 && s2.state !== 'surge'; guard++) {
      const r = drive(s2, 0.1, 1.0, cur)
      cur = { elapsed: r.elapsed, player: r.player }
    }
    expect(s2.state).toBe('surge')
    const before = s2.view(cur.player).gap
    const r = drive(s2, SHARK_SURGE_SEC - 0.5, 1.0, cur)
    const after = s2.view(r.player).gap
    expect(after).toBeLessThan(before)
    // 8초 × (1.12 − 1) × 3.7m/s ≈ 3.3m — 관성으로 조금 덜
    expect(before - after).toBeGreaterThan(1.5)
    expect(before - after).toBeLessThan(SHARK_SURGE_SEC * TARGET * (SHARK_SURGE_FACTOR - 1) + 0.5)
  })

  it('노를 놓으면 잡히고, 물린 뒤에는 물러났다가 다시 온다', () => {
    const s = new SharkChase('t')
    s.start(0)
    // 30m 뒤의 상어가 3.7m/s로 오면 8초 남짓
    const { events, elapsed, player } = drive(s, 12, 0)
    const bites = events.filter(e => e.kind === 'shark-bite')
    expect(bites).toHaveLength(1)
    expect(s.caught).toBe(1)
    expect(s.state).toBe('retreat')
    expect(s.view(player).gap).toBe(0)
    expect(s.view(player).danger).toBe(1)
    // 물러나는 동안 다시 저으면 거리가 벌어진다
    const r = drive(s, SHARK_RETREAT_SEC - 1, 1.0, { elapsed, player })
    expect(s.view(r.player).gap).toBeGreaterThan(8)
    expect(s.caught).toBe(1)
    // 물러난 뒤엔 순항으로 돌아온다
    drive(s, 2, 1.0, { elapsed: r.elapsed, player: r.player })
    expect(s.state).toBe('cruise')
  })

  it('상어는 보트를 앞지르지 않는다 — 계속 멈춰 있어도 선미에 붙어 있을 뿐', () => {
    const s = new SharkChase('t')
    s.start(0)
    drive(s, 40, 0)
    expect(s.view(0).gap).toBe(0)
    expect(s.distance).toBeLessThanOrEqual(-SHARK_BITE_REACH + 1e-9)
    // 7초마다 한 번씩 다시 문다
    expect(s.caught).toBeGreaterThanOrEqual(3)
  })

  it('위험도는 거리에 따라 0~1로 오른다', () => {
    const s = new SharkChase('t')
    s.start(0)
    expect(s.view(0).danger).toBe(0)
    // 선미 뒤 SHARK_DANGER_RANGE/2 → 0.5
    const player = s.distance + SHARK_BITE_REACH + SHARK_DANGER_RANGE / 2
    expect(s.view(player).danger).toBeCloseTo(0.5, 6)
    expect(s.view(s.distance + SHARK_BITE_REACH).danger).toBe(1)
  })

  it('같은 seed면 덮치는 시각이 같고, 다른 seed면 다르다', () => {
    const a = new SharkChase('one'); a.start(0)
    const b = new SharkChase('one'); b.start(0)
    const c = new SharkChase('two'); c.start(0)
    const surgeAt = (s: SharkChase) => {
      const r = drive(s, 200, 1.0)
      return r.times[r.events.findIndex(e => e.kind === 'shark-surge')]
    }
    const ta = surgeAt(a), tb = surgeAt(b), tc = surgeAt(c)
    expect(ta).toBeDefined()
    expect(ta).toBe(tb)
    expect(ta).not.toBe(tc)
  })
})

describe('추월 레이스', () => {
  it('첫 라이벌은 RIVAL_FIRST_LEAD 앞에서 목표보다 느리게 출발한다', () => {
    const r = new RivalChase('t')
    r.start(0)
    const v = r.view(0)
    expect(v.gap).toBeCloseTo(-RIVAL_FIRST_LEAD, 6)
    expect(v.name).toBe(RIVAL_NAMES[0])
    expect(v.passed).toBe(0)
    expect(v.previous).toBeNull()
    expect(r.spec.factor).toBe(RIVAL_FIRST_FACTOR)
  })

  it('목표 페이스로 저으면 첫 라이벌(6% 느림)을 몇 분 안에 추월하고 다음 라이벌이 더 멀리·더 빠르게 나타난다', () => {
    const r = new RivalChase('t')
    r.start(0)
    const { events, player } = drive(r, 8 * 60, 1.0)
    const overtakes = events.filter(e => e.kind === 'rival-overtake')
    expect(overtakes.length).toBeGreaterThanOrEqual(1)
    const first = overtakes[0]!
    expect(first.kind === 'rival-overtake' && first.name).toBe(RIVAL_NAMES[0])
    expect(first.kind === 'rival-overtake' && first.next).toBe(RIVAL_NAMES[1])
    expect(r.passed).toBe(overtakes.length)
    expect(r.spec.index).toBe(overtakes.length)
    expect(r.spec.factor).toBeGreaterThan(RIVAL_FIRST_FACTOR)
    expect(r.spec.lead).toBeGreaterThan(RIVAL_FIRST_LEAD)
    // 새 라이벌은 앞에 있다
    expect(r.view(player).gap).toBeLessThan(0)
  })

  it('따라붙으면 라이벌이 한 번 버티고(contest), 10초 뒤 풀린다', () => {
    const r = new RivalChase('t')
    r.start(0)
    let cur = { elapsed: 0, player: 0 }
    const all: ModeEvent[] = []
    // 15m 안으로 들어갈 때까지 빠르게 젓는다
    for (let guard = 0; guard < 5000 && r.view(cur.player).gap < -RIVAL_CONTEST_WITHIN; guard++) {
      const step = drive(r, 0.1, 1.08, cur)
      all.push(...step.events)
      cur = { elapsed: step.elapsed, player: step.player }
    }
    expect(all.filter(e => e.kind === 'rival-contest')).toHaveLength(1)
    expect(r.contesting).toBe(true)
    const after = drive(r, RIVAL_CONTEST_SEC + 0.5, 1.08, cur)
    expect(r.contesting).toBe(false)
    // 같은 라이벌은 두 번 버티지 않는다
    expect(after.events.filter(e => e.kind === 'rival-contest')).toHaveLength(0)
  })

  it('추월은 중심이 RIVAL_PASS_MARGIN을 지나야 인정되고, 지나간 라이벌은 뒤로 멀어지다 사라진다', () => {
    const r = new RivalChase('t')
    r.start(0)
    // 라이벌을 바로 앞에 두고 시작
    r.distance = 2
    const dt = 0.1
    let elapsed = 0, player = 0
    let passedAt: number | null = null
    for (let i = 0; i < 600 && passedAt === null; i++) {
      elapsed += dt
      player += TARGET * 1.2 * dt
      const ev = r.update(dt, elapsed, TARGET, player)
      if (ev.some(e => e.kind === 'rival-overtake')) passedAt = player
    }
    expect(passedAt).not.toBeNull()
    const prev = r.view(passedAt!).previous
    expect(prev).not.toBeNull()
    // 지나간 라이벌은 내 뒤 RIVAL_PASS_MARGIN 근처
    expect(prev!.gap).toBeGreaterThanOrEqual(RIVAL_PASS_MARGIN - 0.5)
    expect(prev!.gap).toBeLessThan(RIVAL_PASS_MARGIN + 2)
    // 충분히 멀어지면 더 그리지 않는다 (다음 라이벌은 멀리 치워 두고 지나간 라이벌만 본다)
    r.distance = player + 10_000
    const far = drive(r, 120, 1.3, { elapsed, player })
    expect(far.player - passedAt! > RIVAL_FADE_BEHIND).toBe(true)
    expect(r.view(far.player).previous).toBeNull()
  })

  it('라이벌 사양은 이름이 끝까지 가도 마지막 이름을 쓰고, 속도·거리는 상한에서 멈춘다', () => {
    const rnd = () => 0.5
    const far = rivalSpec(50, rnd)
    expect(far.name).toBe(RIVAL_NAMES[RIVAL_NAMES.length - 1])
    expect(far.factor).toBe(RIVAL_FACTOR_MAX)
    expect(far.lead).toBe(RIVAL_LEAD_MAX)
  })
})

describe('레가타', () => {
  /** 플레이어가 목표 속도 × factor로 저으며 코스 전체(seconds초)를 탄다 */
  function race(r: RegattaRace, seconds: number, playerFactor: number | ((p: number) => number), dt = 0.25) {
    const events: ModeEvent[] = []
    const times: number[] = []
    let elapsed = 0, player = 0
    r.start(0)
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      elapsed += dt
      const p = elapsed / seconds
      player += TARGET * (typeof playerFactor === 'number' ? playerFactor : playerFactor(p)) * dt
      for (const e of r.update(dt, elapsed, TARGET, player, Math.min(1, p))) { events.push(e); times.push(elapsed) }
    }
    return { events, times, elapsed, player }
  }

  it('자리 곡선: 출발선에서는 모두 0이고, 돌격형은 앞섰다 처지고 스퍼트형은 처졌다 앞선다', () => {
    for (const b of REGATTA_BOATS) expect(regattaOffset(b.style, 0, 1, 1.3)).toBeCloseTo(0, 9)
    expect(regattaOffset('starter', REGATTA_STARTER_PEAK_AT)).toBeCloseTo(REGATTA_STARTER_LEAD, 6)
    expect(regattaOffset('starter', 1)).toBeCloseTo(-REGATTA_STARTER_FADE, 6)
    expect(regattaOffset('closer', 0.5)).toBeCloseTo(-REGATTA_CLOSER_DROP, 6)
    expect(regattaOffset('closer', REGATTA_CLOSER_SURGE_AT)).toBeCloseTo(-REGATTA_CLOSER_DROP, 6)
    expect(regattaOffset('closer', 1)).toBeCloseTo(REGATTA_CLOSER_FINISH, 6)
    // 꾸준형은 기준선 근처에 머문다
    for (let p = 0; p <= 1.0001; p += 0.01) {
      expect(Math.abs(regattaOffset('steady', p, 1, 0.7))).toBeLessThanOrEqual(REGATTA_STEADY_WOBBLE + REGATTA_STEADY_FINISH + 1e-9)
    }
    // 배율은 거리 전체에 곱해지고, 연장(p > 1)에서는 끝의 자리를 지킨다
    expect(regattaOffset('closer', 1, 1.1)).toBeCloseTo(REGATTA_CLOSER_FINISH * 1.1, 6)
    for (const b of REGATTA_BOATS) expect(regattaOffset(b.style, 1.4, 1, 0.4)).toBeCloseTo(regattaOffset(b.style, 1, 1, 0.4), 9)
  })

  it('자리 곡선은 끊기지 않는다 — 20분 코스에서도 배의 속도는 목표의 ±6% 안이다', () => {
    const seconds = 20 * 60
    for (const b of REGATTA_BOATS) {
      let prev = regattaOffset(b.style, 0, REGATTA_SCALE_MAX, 2.1)
      for (let t = 1; t <= seconds; t++) {
        const now = regattaOffset(b.style, t / seconds, REGATTA_SCALE_MAX, 2.1)
        // 1초 동안 자리가 바뀐 양 = 목표 속도에서 벗어난 속도 (m/s)
        expect(Math.abs(now - prev)).toBeLessThan(TARGET * 0.06)
        prev = now
      }
    }
  })

  it('출발선에서는 네 척이 한 줄이고 내가 1위로 센다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    const v = r.view(0)
    expect(v.size).toBe(REGATTA_SIZE)
    expect(v.rank).toBe(1)
    expect(v.boats.map(b => b.name)).toEqual(REGATTA_BOATS.map(b => b.name))
    for (const b of v.boats) { expect(b.gap).toBeCloseTo(0, 9); expect(b.ahead).toBe(false) }
  })

  it('배율과 위상은 seed에서 나온다 — 같은 seed면 같은 레이스, 다른 seed면 다르다', () => {
    const a = new RegattaRace('seed-1'), b = new RegattaRace('seed-1'), c = new RegattaRace('seed-2')
    expect(a.boats.map(x => [x.scale, x.phase])).toEqual(b.boats.map(x => [x.scale, x.phase]))
    expect(a.boats.map(x => x.scale)).not.toEqual(c.boats.map(x => x.scale))
    for (const boat of a.boats) {
      expect(boat.scale).toBeGreaterThanOrEqual(REGATTA_SCALE_MIN)
      expect(boat.scale).toBeLessThanOrEqual(REGATTA_SCALE_MAX)
    }
  })

  it('목표 페이스를 정확히 지키면 중위권으로 들어온다 — 스퍼트형은 앞, 돌격형은 뒤', () => {
    for (const seed of ['a', 'b', 'c', 'd']) {
      const r = new RegattaRace(seed)
      const done = race(r, 30 * 60, 1)
      const v = r.view(done.player)
      const by = (style: string) => v.boats.find(b => b.style === style)!
      expect(by('closer').ahead).toBe(true)
      expect(by('starter').ahead).toBe(false)
      expect(v.rank === 2 || v.rank === 3).toBe(true)
      // 겨루는 상대는 바로 앞 배다
      expect(v.target.gap).toBeLessThan(0)
      expect(v.target.gap).toBe(Math.max(...v.boats.filter(b => b.ahead).map(b => b.gap)))
    }
  })

  it('목표보다 1.5% 빠르면 우승하고, 3% 느리면 꼴찌다', () => {
    const fast = new RegattaRace('t')
    const f = race(fast, 30 * 60, 1.015)
    expect(fast.view(f.player).rank).toBe(1)
    // 선두면 겨루는 상대는 바로 뒤 배 — 가장 가까운 뒤
    const fv = fast.view(f.player)
    expect(fv.target.gap).toBeGreaterThan(0)
    expect(fv.target.gap).toBe(Math.min(...fv.boats.map(b => b.gap)))

    const slow = new RegattaRace('t')
    const s = race(slow, 30 * 60, 0.97)
    expect(slow.view(s.player).rank).toBe(REGATTA_SIZE)
  })

  it('순위가 바뀌면 사건이 나오고, 출발 직후에는 알리지 않는다', () => {
    const r = new RegattaRace('t')
    const done = race(r, 30 * 60, 1)
    const ranks = done.events.filter(e => e.kind === 'regatta-rank')
    expect(ranks.length).toBeGreaterThan(0)
    for (let i = 0; i < done.events.length; i++) {
      if (done.events[i]!.kind === 'regatta-rank') expect(done.times[i]!).toBeGreaterThanOrEqual(REGATTA_SETTLE_SEC)
    }
    // 사건의 순위는 한 칸씩 이어진다
    for (const e of ranks) {
      if (e.kind !== 'regatta-rank') continue
      expect(Math.abs(e.rank - e.previous)).toBe(1)
      expect(REGATTA_BOATS.map(b => b.name)).toContain(e.name)
    }
    // 목표 페이스로 가면 돌격형이 먼저 앞서 나갔다가(순위 하락) 지쳐서 다시 잡힌다(순위 상승)
    const starter = REGATTA_BOATS.find(b => b.style === 'starter')!.name
    const withStarter = ranks.filter(e => e.kind === 'regatta-rank' && e.name === starter)
    expect(withStarter.some(e => e.kind === 'regatta-rank' && e.rank < e.previous)).toBe(true)
  })

  it('스퍼트형이 속도를 올리는 순간을 한 번 알린다', () => {
    const r = new RegattaRace('t')
    const seconds = 30 * 60
    const done = race(r, seconds, 1)
    const surges = done.events.map((e, i) => ({ e, t: done.times[i]! })).filter(x => x.e.kind === 'regatta-surge')
    expect(surges).toHaveLength(1)
    expect(surges[0]!.t).toBeCloseTo(seconds * REGATTA_CLOSER_SURGE_AT, 0)
    const e = surges[0]!.e
    expect(e.kind === 'regatta-surge' && e.name).toBe(REGATTA_BOATS.find(b => b.style === 'closer')!.name)
  })

  it('순위는 중심이 REGATTA_RANK_MARGIN을 지나쳐야 바뀐다 — 나란히 갈 때 떨리지 않는다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    // 기준선이 움직이지 않게(목표 속도 0) 두고 내 자리만 옮긴다
    const step = (player: number) => r.update(0.1, 100, 0, player, 0)
    expect(step(-REGATTA_RANK_MARGIN + 0.5)).toHaveLength(0)
    expect(r.view(-1.5).rank).toBe(1)
    const down = step(-REGATTA_RANK_MARGIN - 0.5)
    expect(r.rank).toBe(REGATTA_SIZE)
    expect(down).toHaveLength(1)
    // 다시 나란히 서도 아직 뒤다
    expect(step(0)).toHaveLength(0)
    expect(r.rank).toBe(REGATTA_SIZE)
    expect(step(REGATTA_RANK_MARGIN - 0.5)).toHaveLength(0)
    step(REGATTA_RANK_MARGIN + 0.5)
    expect(r.rank).toBe(1)
  })

  it('가장 높았던 순위는 출발 1분 뒤부터 센다', () => {
    const r = new RegattaRace('t')
    // 처음엔 앞서다가 코스 20%부터 뒤로 처진다
    const done = race(r, 30 * 60, p => (p < 0.2 ? 1.03 : 0.95))
    const v = r.view(done.player)
    expect(v.rank).toBe(REGATTA_SIZE)
    expect(v.bestRank).toBe(1)
  })

  it('regroup: 배들을 내 자리 앞뒤(지금 진행률의 자리)에 다시 세우고 순위를 조용히 다시 매긴다', () => {
    const r = new RegattaRace('t')
    const seconds = 30 * 60
    r.start(0)
    // 목표보다 20% 느리게 4분 — 세 척 모두 앞서 있다 (고무줄에 걸려 맨 뒤 배가 REGATTA_LEASH_M 앞에서 기다린다)
    let elapsed = 0, player = 0
    const events: ModeEvent[] = []
    for (let i = 0; i < 240 * 4; i++) {
      elapsed += 0.25
      player += TARGET * 0.8 * 0.25
      events.push(...r.update(0.25, elapsed, TARGET, player, elapsed / seconds))
    }
    expect(r.view(player).rank).toBe(REGATTA_SIZE)
    for (const b of r.view(player).boats) expect(b.gap).toBeLessThan(-REGATTA_LEASH_M + 1)

    r.regroup(player)
    const v = r.view(player)
    const p = elapsed / seconds
    v.boats.forEach((b, i) => {
      const boat = r.boats[i]!
      // 내 자리가 기준선이다: 배의 자리 = 내 자리 + 자리 곡선
      expect(-b.gap).toBeCloseTo(regattaOffset(b.style, p, boat.scale, boat.phase), 6)
      expect(b.ahead).toBe(b.gap < 0)
    })
    expect(v.rank).toBe(1 + v.boats.filter(b => b.gap < 0).length)
    expect(v.bestRank).toBe(v.rank)
    // 다시 세운 것은 순위 변화로 알리지 않는다 — 바로 다음 틱에도 사건이 없다
    expect(r.update(0.25, elapsed + 0.25, TARGET, player + TARGET * 0.25, (elapsed + 0.25) / seconds)).toHaveLength(0)
  })

  it('배는 뒤로 가지 않는다 — 기준선이 서도 제자리다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    let elapsed = 0, player = 0
    const seconds = 20 * 60
    // 절반까지 나도 배들도 목표 속도로 간 뒤 목표 속도가 0이 되고 나도 선다 (돌격형의 자리 곡선은 그 뒤로도 계속 내려간다)
    for (let i = 0; i < seconds * 4; i++) {
      elapsed += 0.25
      const target = elapsed < seconds / 2 ? TARGET : 0
      player += target * 0.25
      const was = r.boats.map(b => b.distance)
      r.update(0.25, elapsed, target, player, elapsed / seconds)
      r.boats.forEach((b, k) => { expect(b.distance).toBeGreaterThanOrEqual(was[k]!); expect(b.speed).toBeGreaterThanOrEqual(0) })
    }
  })

  /** 플레이어가 목표 속도 × factor로 seconds초를 더 간다 (30분 코스의 진행률로) */
  function rowOn(r: RegattaRace, at: { elapsed: number; player: number }, seconds: number, factor: number, dt = 0.25) {
    const events: ModeEvent[] = []
    let { elapsed, player } = at
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      elapsed += dt
      player += TARGET * factor * dt
      events.push(...r.update(dt, elapsed, TARGET, player, Math.min(1, elapsed / (30 * 60))))
    }
    return { elapsed, player, events }
  }
  const nearestAhead = (r: RegattaRace, player: number) => Math.max(...r.view(player).boats.map(b => b.gap).filter(g => g < 0))
  const nearestBehind = (r: RegattaRace, player: number) => Math.min(...r.view(player).boats.map(b => b.gap).filter(g => g > 0))

  it('고무줄: 쉬는 동안 맨 뒤 배가 REGATTA_LEASH_M 앞에서 기다리고, 다시 저으면 내 속도만큼만 간다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    // 5분은 목표 페이스로 무리 안에서, 그 뒤 1분을 쉰다 — 목표 속도라면 220m를 가 버릴 시간이다
    let at = rowOn(r, { elapsed: 0, player: 0 }, 300, 1)
    at = rowOn(r, at, 60, 0)
    const rested = r.view(at.player)
    expect(rested.rank).toBe(REGATTA_SIZE)
    expect(nearestAhead(r, at.player)).toBeGreaterThan(-REGATTA_LEASH_M - 1)
    expect(nearestAhead(r, at.player)).toBeLessThan(-REGATTA_LEASH_M + 1)
    // 무리 전체가 서서 기다린다 (자리 곡선이 움직이는 만큼만 흐른다)
    for (const b of rested.boats) expect(b.speed).toBeLessThan(TARGET * 0.06)

    // 목표보다 10% 느리게 다시 저으면 무리도 그 속도로 간다 — 맨 뒤 배는 여전히 REGATTA_LEASH_M 앞
    at = rowOn(r, at, 60, 0.9)
    expect(nearestAhead(r, at.player)).toBeGreaterThan(-REGATTA_LEASH_M - 1)
    expect(nearestAhead(r, at.player)).toBeLessThan(-REGATTA_LEASH_M + 1)
    const slow = r.view(at.player).boats.map(b => b.speed)
    for (const v of slow) expect(Math.abs(v - TARGET * 0.9)).toBeLessThan(TARGET * 0.06)

    // 목표보다 5% 빠르게 4분이면 맨 뒤 배를 잡는다 (20m + 순위 이력 2m)
    const chase = rowOn(r, at, 240, 1.05)
    expect(r.view(chase.player).rank).toBeLessThan(REGATTA_SIZE)
    expect(chase.events.some(e => e.kind === 'regatta-rank' && e.rank < e.previous)).toBe(true)
  })

  it('고무줄: 멀리 달아나도 맨 앞 배가 REGATTA_LEASH_M 뒤에서 따라붙는다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    // 목표보다 15% 빠르게 6분 — 고무줄이 없으면 200m를 앞선다
    let at = rowOn(r, { elapsed: 0, player: 0 }, 360, 1.15)
    expect(r.view(at.player).rank).toBe(1)
    expect(nearestBehind(r, at.player)).toBeGreaterThan(REGATTA_LEASH_M - 1)
    expect(nearestBehind(r, at.player)).toBeLessThan(REGATTA_LEASH_M + 1)
    // 맨 앞 배는 내 속도로 따라온다
    const first = r.view(at.player).boats.reduce((a, b) => (b.gap < a.gap ? b : a))
    expect(Math.abs(first.speed - TARGET * 1.15)).toBeLessThan(TARGET * 0.06)

    // 내가 쉬면 목표 속도로 다가와 20m를 6초쯤에 메우고 지나간다
    at = rowOn(r, at, 12, 0)
    expect(r.view(at.player).rank).toBeGreaterThan(1)
  })

  it('무리 안에서는 고무줄이 걸리지 않는다 — 목표 페이스로 저으면 배들의 자리는 자리 곡선 그대로다', () => {
    for (const seed of ['a', 'b', 'c']) {
      const r = new RegattaRace(seed)
      r.start(0)
      let at = { elapsed: 0, player: 0 }
      /** 기준선이 내 뒤로 얼마나 있는지 (m) — 출발 관성으로 잃은 만큼이고, 그 뒤로는 변하지 않아야 한다 */
      const drift: number[] = []
      for (let minute = 1; minute <= 30; minute++) {
        at = rowOn(r, at, 60, 1)
        const p = Math.min(1, at.elapsed / (30 * 60))
        const behind = r.view(at.player).boats.map((b, i) => b.gap + regattaOffset(b.style, p, r.boats[i]!.scale, r.boats[i]!.phase))
        // 세 척이 같은 기준선에 매여 있다
        expect(Math.max(...behind) - Math.min(...behind)).toBeLessThan(1e-6)
        drift.push(behind[0]!)
      }
      expect(Math.max(...drift) - Math.min(...drift)).toBeLessThan(1e-6)
      expect(drift[0]!).toBeGreaterThan(0)
      expect(drift[0]!).toBeLessThan(TARGET * 2)
    }
  })
})

describe('스프린트 결투', () => {
  /** 플레이어가 목표 속도 × factor로 저으며 seconds초를 보낸다 */
  function row(
    d: SprintDuel, seconds: number, playerFactor: number,
    start = { elapsed: 0, player: 0 }, remaining: number | ((elapsed: number) => number) = Infinity, dt = 0.1,
  ) {
    const events: ModeEvent[] = []
    const times: number[] = []
    let { elapsed, player } = start
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      elapsed += dt
      player += TARGET * playerFactor * dt
      const left = typeof remaining === 'number' ? remaining : remaining(elapsed)
      for (const e of d.update(dt, elapsed, TARGET, player, left)) { events.push(e); times.push(elapsed) }
    }
    return { events, times, elapsed, player }
  }
  const timeOf = (r: { events: ModeEvent[]; times: number[] }, kind: ModeEvent['kind']) => r.times[r.events.findIndex(e => e.kind === kind)]!

  it('처음엔 도전자가 없고, 다음 도전까지 남은 시간을 알려 준다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    const v = d.view(0)
    expect(v.state).toBe('rest')
    expect(v.round).toBe(0)
    expect(v.gap).toBe(0)
    expect(v.wins + v.losses).toBe(0)
    expect(v.lastWon).toBeNull()
    expect(v.factor).toBe(DUEL_FIRST_FACTOR)
    expect(v.countdown).toBeGreaterThanOrEqual(DUEL_FIRST_MIN)
    expect(v.countdown).toBeLessThanOrEqual(DUEL_FIRST_MAX)
  })

  it('도전자는 뒤에서 올라와 DUEL_READY_SEC 뒤 나란히 서고, 그때 결투가 시작된다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    const r = row(d, DUEL_FIRST_MAX + DUEL_READY_SEC + 1, 1)
    const readyAt = timeOf(r, 'duel-ready')
    const goAt = timeOf(r, 'duel-go')
    expect(readyAt).toBeGreaterThanOrEqual(DUEL_FIRST_MIN)
    expect(readyAt).toBeLessThanOrEqual(DUEL_FIRST_MAX + 0.11)
    // 한 틱(0.1초) 안에서 넘어간다
    expect(goAt - readyAt).toBeGreaterThanOrEqual(DUEL_READY_SEC - 1e-6)
    expect(goAt - readyAt).toBeLessThanOrEqual(DUEL_READY_SEC + 0.11)
    const ready = r.events.find(e => e.kind === 'duel-ready')!
    expect(ready.kind === 'duel-ready' && ready.round).toBe(1)
    expect(ready.kind === 'duel-ready' && ready.name).toBe(DUEL_NAMES[0])

    // 올라오는 동안: 처음엔 DUEL_ENTRY_BEHIND 뒤, 점점 가까워져 출발 순간엔 나란히
    const again = new SprintDuel('t')
    again.start(0)
    const upTo = row(again, readyAt, 1)
    expect(again.view(upTo.player).state).toBe('ready')
    expect(again.view(upTo.player).gap).toBeCloseTo(DUEL_ENTRY_BEHIND, 0)
    const gaps: number[] = []
    let at = { elapsed: upTo.elapsed, player: upTo.player }
    for (let i = 0; i < DUEL_READY_SEC - 1; i++) {
      at = row(again, 1, 1, at)
      gaps.push(again.view(at.player).gap)
      expect(again.view(at.player).countdown).toBeCloseTo(DUEL_READY_SEC - 1 - i, 1)
    }
    for (let i = 1; i < gaps.length; i++) expect(gaps[i]!).toBeLessThan(gaps[i - 1]!)
    at = row(again, 1.05, 1, at)
    expect(again.view(at.player).state).toBe('go')
    expect(Math.abs(again.view(at.player).gap)).toBeLessThan(0.5)
  })

  it('목표 페이스로만 저으면 4% 빠른 도전자에게 지고, 다음 도전자는 조금 느려진다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    const r = row(d, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1)
    const result = r.events.find(e => e.kind === 'duel-result')!
    if (result.kind !== 'duel-result') throw new Error('결과 사건이 없다')
    expect(result.won).toBe(false)
    // 40초 동안 4% 빠른 상대: 관성으로 속도가 붙는 시간을 빼면 5m 남짓 뒤진다
    expect(result.margin).toBeLessThan(-4.5)
    expect(result.margin).toBeGreaterThan(-(TARGET * (DUEL_FIRST_FACTOR - 1) * DUEL_SEC))
    expect(result.losses).toBe(1)
    expect(timeOf(r, 'duel-result') - timeOf(r, 'duel-go')).toBeGreaterThanOrEqual(DUEL_SEC - 1e-6)
    expect(timeOf(r, 'duel-result') - timeOf(r, 'duel-go')).toBeLessThanOrEqual(DUEL_SEC + 0.11)
    const v = d.view(r.player)
    expect(v.state).toBe('leave')
    expect(v.lastWon).toBe(false)
    expect(v.streak).toBe(0)
    expect(v.factor).toBeCloseTo(DUEL_FIRST_FACTOR - DUEL_FACTOR_LOSS_STEP, 9)
  })

  it('결투 동안 더 빨리 저으면 이기고, 다음 도전자는 더 빨라진다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    const r = row(d, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1.08)
    const result = r.events.find(e => e.kind === 'duel-result')!
    if (result.kind !== 'duel-result') throw new Error('결과 사건이 없다')
    expect(result.won).toBe(true)
    expect(result.margin).toBeGreaterThan(0)
    expect(result.wins).toBe(1)
    const v = d.view(r.player)
    expect(v.lastWon).toBe(true)
    expect(v.streak).toBe(1)
    expect(v.factor).toBeCloseTo(DUEL_FIRST_FACTOR + DUEL_FACTOR_WIN_STEP, 9)
  })

  it('끝난 도전자는 뒤로 처지다 사라지고, 쉬는 시간 뒤 다음 도전자가 온다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    const first = row(d, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1.08)
    const resultAt = timeOf(first, 'duel-result')
    // 결과 직후: 다음 도전까지 남은 시간이 쉬는 범위 안이다
    const wait = d.view(first.player).countdown!
    expect(wait).toBeGreaterThan(DUEL_REST_MIN - 2)
    expect(wait).toBeLessThanOrEqual(DUEL_REST_MAX)
    // 30초 뒤엔 꽤 뒤로 처져 있다
    const later = row(d, 30, 1, first)
    expect(d.view(later.player).state).toBe('leave')
    expect(d.view(later.player).gap).toBeGreaterThan(30)
    expect(d.view(later.player).gap).toBeLessThan(DUEL_FADE_BEHIND)
    const next = row(d, DUEL_REST_MAX, 1, later)
    const secondAt = timeOf(next, 'duel-ready')
    expect(secondAt - resultAt).toBeGreaterThanOrEqual(DUEL_REST_MIN)
    expect(secondAt - resultAt).toBeLessThanOrEqual(DUEL_REST_MAX + 0.11)
    const second = next.events.find(e => e.kind === 'duel-ready')!
    expect(second.kind === 'duel-ready' && second.round).toBe(2)
    expect(second.kind === 'duel-ready' && second.name).toBe(DUEL_NAMES[1])
  })

  it('속도 배율은 상한과 하한에서 멈춘다', () => {
    const strong = new SprintDuel('t')
    strong.start(0)
    row(strong, 40 * 60, 1.2)
    expect(strong.wins).toBeGreaterThan(8)
    expect(strong.losses).toBe(0)
    expect(strong.streak).toBe(strong.wins)
    expect(strong.factor).toBe(DUEL_FACTOR_MAX)

    const weak = new SprintDuel('t')
    weak.start(0)
    row(weak, 40 * 60, 0.9)
    expect(weak.wins).toBe(0)
    expect(weak.losses).toBeGreaterThan(8)
    expect(weak.factor).toBe(DUEL_FACTOR_MIN)
  })

  it('실력이 배율과 맞물리면 이겼다 졌다 한다 — 목표보다 5% 빠른 사람', () => {
    const d = new SprintDuel('t')
    d.start(0)
    row(d, 40 * 60, 1.05)
    expect(d.wins).toBeGreaterThan(2)
    expect(d.losses).toBeGreaterThan(2)
    expect(d.factor).toBeGreaterThan(1.03)
    expect(d.factor).toBeLessThan(1.07)
  })

  it('끝까지 치를 시간이 안 남으면 새 결투를 걸지 않는다', () => {
    // 첫 도전 시각(가장 이르면 DUEL_FIRST_MIN)이 와도 남은 시간이 DUEL_MIN_TAIL_SEC에 못 미치는 짧은 세션
    const total = DUEL_FIRST_MIN + DUEL_MIN_TAIL_SEC - 1
    expect(total).toBeGreaterThan(DUEL_FIRST_MAX)
    const d = new SprintDuel('t')
    d.start(0)
    const r = row(d, total, 1, { elapsed: 0, player: 0 }, e => total - e)
    expect(r.events).toHaveLength(0)
    expect(d.view(r.player).state).toBe('rest')
    expect(d.view(r.player).countdown).toBeNull()
    // 세션이 늘어나면(연장) 곧바로 도전자가 온다
    const more = row(d, 1, 1, r, 600)
    expect(more.events.some(e => e.kind === 'duel-ready')).toBe(true)
  })

  it('notBefore: 쉬는 동안이면 다음 도전을 그 시각 뒤로 미루고, 이미 시작한 결투는 건드리지 않는다', () => {
    const d = new SprintDuel('t')
    d.start(0)
    d.notBefore(100)
    expect(d.view(0).countdown).toBe(100)
    // 더 이른 시각으로 당기지는 않는다
    d.notBefore(30)
    expect(d.view(0).countdown).toBe(100)

    const r = row(d, 110, 1)
    const readyAt = timeOf(r, 'duel-ready')
    expect(readyAt).toBeGreaterThanOrEqual(100 - 1e-6)
    expect(readyAt).toBeLessThanOrEqual(100.11)
    // 110초: 결투 중 — 미뤄도 그대로 끝까지 간다
    expect(d.view(r.player).state).toBe('go')
    const left = d.view(r.player).countdown
    d.notBefore(500)
    expect(d.view(r.player).state).toBe('go')
    expect(d.view(r.player).countdown).toBe(left)
    expect(row(d, DUEL_SEC, 1, r).events.some(e => e.kind === 'duel-result')).toBe(true)
  })

  it('regroup: 결투 중에 목표가 새로 잡히면 도전자를 다시 옆에 세운다 — 시계는 그대로 간다', () => {
    const probe = new SprintDuel('t')
    probe.start(0)
    const goAt = timeOf(row(probe, DUEL_FIRST_MAX + DUEL_READY_SEC + 1, 0.8), 'duel-go')

    // 목표보다 20% 느리게 저으면 결투 10초 만에 도전자가 몇 m 앞서 있다
    const d = new SprintDuel('t')
    d.start(0)
    const at = row(d, goAt + 10, 0.8)
    const before = d.view(at.player)
    expect(before.state).toBe('go')
    expect(before.gap).toBeLessThan(-3)
    d.regroup(at.player)
    const after = d.view(at.player)
    expect(after.state).toBe('go')
    expect(after.gap).toBe(0)
    expect(after.countdown).toBe(before.countdown)
    expect(after.round).toBe(before.round)

    // 쉬는 중에는 아무것도 하지 않는다
    const idle = new SprintDuel('t')
    idle.start(0)
    const wait = idle.view(0).countdown
    idle.regroup(50)
    expect(idle.view(50).state).toBe('rest')
    expect(idle.view(50).countdown).toBe(wait)
  })

  it('calmFor: 도전자와 겨루는 중이거나 스프린트가 끝난 지 얼마 안 됐으면 조용하지 않다', () => {
    const probe = new SprintDuel('t')
    probe.start(0)
    // 아직 결투가 한 번도 없었다
    expect(probe.calmFor(10, 60)).toBe(true)
    const whole = row(probe, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1)
    const readyAt = timeOf(whole, 'duel-ready'), endAt = timeOf(whole, 'duel-result')

    // 같은 seed로 다시: 올라오는 중 → 결투 중 → 끝난 직후 → 1분 뒤
    const d = new SprintDuel('t')
    d.start(0)
    let at = row(d, readyAt + 1, 1)
    expect(d.view(at.player).state).toBe('ready')
    expect(d.calmFor(at.elapsed, 60)).toBe(false)
    at = row(d, DUEL_READY_SEC + 5, 1, at)
    expect(d.view(at.player).state).toBe('go')
    expect(d.calmFor(at.elapsed, 60)).toBe(false)
    at = row(d, endAt - at.elapsed + 10, 1, at)
    expect(d.view(at.player).state).toBe('leave')
    expect(d.calmFor(at.elapsed, 60)).toBe(false)
    expect(d.calmFor(at.elapsed, 5)).toBe(true)
    // 쉬는 시간은 DUEL_REST_MIN(70초) 이상이라 1분 뒤에도 다음 도전자는 아직이다
    at = row(d, 52, 1, at)
    expect(d.calmFor(at.elapsed, 60)).toBe(true)
  })

  it('같은 seed면 도전 시각이 같고, 다른 seed면 다르다', () => {
    const at = (seed: string) => {
      const d = new SprintDuel(seed)
      d.start(0)
      const r = row(d, DUEL_FIRST_MAX + 1, 1)
      return timeOf(r, 'duel-ready')
    }
    expect(at('seed-1')).toBe(at('seed-1'))
    expect(at('seed-1')).not.toBe(at('seed-2'))
  })
})

describe('세션과 모드', () => {
  const course = COURSES.find(c => c.id === 'henley-steady-30')!
  const rowing = (over: Partial<RowerSample> = {}): RowerSample => ({
    at: 0, strokeRate: 26, strokeCount: 10, totalDistance: 100,
    instantaneousPace: 135, instantaneousPower: 200, ...over,
  })

  it('클래식에는 상어도 라이벌도 레가타의 배도 도전자도 없다', () => {
    const s = new Session(course, 135)
    expect(s.mode).toBe('classic')
    expect(s.metrics().shark).toBeNull()
    expect(s.metrics().rival).toBeNull()
    expect(s.metrics().regatta).toBeNull()
    expect(s.metrics().duel).toBeNull()
  })

  it('상어 모드: 출발 전엔 상어가 기다리고, 출발하면 쫓아오며, 사건은 한 번만 꺼내진다', () => {
    const s = new Session(course, 135, null, 'seed', 'shark')
    s.arm()
    expect(s.metrics().shark?.gap).toBeCloseTo(SHARK_HEAD_START, 6)
    for (let i = 0; i < 6; i++) s.update(0.5)
    expect(s.metrics().shark?.gap).toBeCloseTo(SHARK_HEAD_START, 6)
    // 출발: 스트로크 완료
    s.onSample(rowing({ at: 0, strokeCount: 10 }))
    s.onSample(rowing({ at: 500, strokeCount: 11 }))
    expect(s.phase).toBe('running')
    // 노를 놓으면(페이스·파워 0이 이어지면) 배가 서고, 30m 뒤의 상어가 8초 남짓이면 와서 문다
    for (let i = 0; i < 30; i++) {
      s.onSample(rowing({ at: 1000 + i * 500, strokeRate: 0, strokeCount: 11, instantaneousPace: 0, instantaneousPower: 0 }))
      s.update(0.25); s.update(0.25)
    }
    const m = s.metrics()
    expect(m.shark).not.toBeNull()
    expect(m.shark!.caught).toBeGreaterThanOrEqual(1)
    const events = s.drainModeEvents()
    expect(events.some(e => e.kind === 'shark-bite')).toBe(true)
    expect(s.drainModeEvents()).toHaveLength(0)
  })

  it('추월 모드: 라이벌이 앞에서 기다린다', () => {
    const s = new Session(course, 135, null, 'seed', 'chase')
    s.arm()
    const v = s.metrics().rival
    expect(v).not.toBeNull()
    expect(v!.gap).toBeCloseTo(-RIVAL_FIRST_LEAD, 6)
    expect(s.metrics().mode).toBe('chase')
  })
  /** 어디까지 저었는지 — rowOn이 이어서 젓는다 */
  interface Rowed { sec: number; dist: number }
  /** 출발시키고 2:15 페이스 × factor로 seconds초를 젓는다 (기기가 0.5초마다 페이스를 보낸다) */
  function rowSession(s: Session, seconds: number, factor: number): Rowed {
    s.arm()
    s.onSample(rowing({ at: 0, strokeCount: 10 }))
    s.onSample(rowing({ at: 500, strokeCount: 11 }))
    return rowOn(s, { sec: 0, dist: 100 }, seconds, factor)
  }
  /** 달리는 세션을 이어서 2:15 페이스 × factor로 seconds초 더 젓는다 */
  function rowOn(s: Session, from: Rowed, seconds: number, factor: number): Rowed {
    const pace = 135 / factor
    let dist = from.dist
    const first = from.sec * 2
    for (let i = first; i < first + seconds * 2; i++) {
      dist += (500 / pace) * 0.5
      s.onSample(rowing({ at: 1000 + i * 500, strokeCount: 11 + Math.floor(i / 4), totalDistance: dist, instantaneousPace: pace }))
      s.update(0.25); s.update(0.25)
    }
    return { sec: from.sec + seconds, dist }
  }

  it('레가타 모드: 네 척이 출발선에서 기다리고, 출발하면 순위가 매겨진다', () => {
    const s = new Session(course, 135, null, 'seed', 'regatta')
    s.arm()
    const waiting = s.metrics().regatta
    expect(waiting).not.toBeNull()
    expect(waiting!.boats).toHaveLength(REGATTA_BOATS.length)
    for (let i = 0; i < 6; i++) s.update(0.5)
    for (const b of s.metrics().regatta!.boats) expect(b.gap).toBeCloseTo(0, 6)
    expect(s.metrics().shark).toBeNull()
    expect(s.metrics().mode).toBe('regatta')

    rowSession(s, 240, 1)
    const v = s.metrics().regatta!
    expect(s.phase).toBe('running')
    // 4분(30분 코스의 13%): 돌격형이 앞서 있고 스퍼트형은 뒤에 있다
    expect(v.boats.find(b => b.style === 'starter')!.gap).toBeLessThan(-REGATTA_RANK_MARGIN)
    expect(v.boats.find(b => b.style === 'closer')!.gap).toBeGreaterThan(REGATTA_RANK_MARGIN)
    expect(v.rank).toBeGreaterThanOrEqual(2)
    expect(v.rank).toBeLessThanOrEqual(3)
    for (const b of v.boats) expect(b.speed).toBeGreaterThan(0)
  })

  it('레가타 모드: 목표를 내 페이스로 새로 잡으면(자동 맞춤) 앞서가던 배들이 내 옆에서 다시 겨룬다', () => {
    const s = new Session(course, 135, null, 'seed', 'regatta')
    s.autoPaceAt = 90
    // 목표(2:15)보다 한참 느린 2:49 페이스로 85초 — 세 척이 모두 앞서 있다 (고무줄에 걸려 맨 뒤 배가 REGATTA_LEASH_M 앞)
    let at = rowSession(s, 85, 0.8)
    const before = s.metrics().regatta!
    expect(before.rank).toBe(REGATTA_SIZE)
    for (const b of before.boats) expect(b.gap).toBeLessThan(-REGATTA_LEASH_M + 1)
    expect(s.baseSplit).toBe(135)
    // 세 척이 모두 앞질러 갔지만, 목표를 재는 중의 순위 변화는 알리지 않는다
    expect(s.drainModeEvents().filter(e => e.kind === 'regatta-rank')).toHaveLength(0)

    // 90초에 자동 맞춤: 목표가 내 페이스로 내려오고 배들이 내 앞뒤 몇 m 안으로 돌아온다
    at = rowOn(s, at, 10, 0.8)
    expect(s.autoPaceAt).toBeNull()
    expect(s.baseSplit).toBeGreaterThan(160)
    const after = s.metrics().regatta!
    for (const b of after.boats) expect(Math.abs(b.gap)).toBeLessThan(12)
    expect(after.rank).toBeLessThan(REGATTA_SIZE)
    // 다시 세운 것은 순위 변화로 알리지 않는다 (알렸다면 4위에서 올라왔다는 사건이 있다)
    expect(s.drainModeEvents().filter(e => e.kind === 'regatta-rank' && e.previous === REGATTA_SIZE)).toHaveLength(0)

    // 맞춘 뒤에는 순위를 다시 알린다 — 새 목표보다 20% 빠르게 1분이면 선두로 올라선다
    rowOn(s, at, 60, 0.8 * 1.2)
    expect(s.metrics().regatta!.rank).toBe(1)
    const ups = s.drainModeEvents().filter(e => e.kind === 'regatta-rank')
    expect(ups.length).toBeGreaterThan(0)
    expect(ups.every(e => e.kind === 'regatta-rank' && e.rank < e.previous)).toBe(true)
  })

  it('결투 모드: 목표를 재는 중이면(자동 맞춤) 첫 도전자는 그게 끝나고 DUEL_AFTER_SYNC_SEC 뒤에 온다', () => {
    const s = new Session(course, 135, null, 'seed', 'duel')
    s.autoPaceAt = 90
    // 89초: 원래는 50~80초에 왔을 도전자가 아직 없고, 남은 시간은 자동 맞춤 뒤로 센다
    let at = rowSession(s, 89, 0.8)
    expect(s.drainModeEvents()).toHaveLength(0)
    const waiting = s.metrics().duel!
    expect(waiting.state).toBe('rest')
    expect(waiting.countdown).toBeCloseTo(90 + DUEL_AFTER_SYNC_SEC - s.elapsed, 6)

    // 95초: 맞춤은 끝났고 도전자는 아직
    at = rowOn(s, at, 6, 0.8)
    expect(s.autoPaceAt).toBeNull()
    expect(s.baseSplit).toBeGreaterThan(160)
    expect(s.drainModeEvents()).toHaveLength(0)

    // 100초에 도전자가 온다
    rowOn(s, at, 7, 0.8)
    expect(s.drainModeEvents().map(e => e.kind)).toEqual(['duel-ready'])
    expect(s.metrics().duel!.state).toBe('ready')
  })

  it('레가타 모드(맞춤): 목표가 내 페이스와 한참 어긋나면 따라오기가 목표를 다시 잡고, 배들이 옆에서 다시 겨룬다', () => {
    const s = new Session(course, 135, null, 'seed', 'regatta')
    s.followPace = true
    // 목표(2:15)의 60% 속도 — 보이지 않는 페이스 보트는 1분 남짓에 90m를 앞서 가고, 배들은 고무줄에 걸려 기다린다
    let at = rowSession(s, 55, 0.6)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
    expect(s.metrics().regatta!.rank).toBe(REGATTA_SIZE)
    let sync = s.takePaceSync()
    for (let i = 0; i < 120 && !sync; i++) {
      at = rowOn(s, at, 1, 0.6)
      sync = s.takePaceSync()
    }
    expect(sync?.kind).toBe('follow')
    expect(sync?.split).not.toBeNull()
    // 목표가 내 페이스(3:45)로 왔고, 배들은 내 앞뒤 자리 곡선의 자리에 다시 섰다
    expect(s.baseSplit).toBeGreaterThan(200)
    for (const b of s.metrics().regatta!.boats) expect(Math.abs(b.gap)).toBeLessThan(15)
    // 그 뒤로 같은 페이스면 무리 안에 있다 — 2분 뒤에도 가장 가까운 배가 고무줄 안쪽이다
    rowOn(s, at, 120, 0.6)
    expect(Math.min(...s.metrics().regatta!.boats.map(b => Math.abs(b.gap)))).toBeLessThan(REGATTA_LEASH_M - 5)
    expect(s.takePaceSync()).toBeNull()
  })

  it('결투 모드(맞춤): 따라오기는 스프린트가 섞이지 않은 구간으로만 목표를 다시 잡는다', () => {
    const s = new Session(course, 135, null, 'seed', 'duel')
    s.followPace = true
    let at = rowSession(s, DUEL_FIRST_MIN - 1, 1)
    while (s.metrics().duel!.state !== 'go') at = rowOn(s, at, 1, 1)
    s.drainModeEvents()
    expect(s.takePaceSync()).toBeNull()
    // 결투가 시작되자 목표의 절반 속도로 — 보이지 않는 페이스 보트는 50초쯤에 90m를 벌리지만, 그때는 결투 중이거나 막 끝난 뒤다
    let endedAt: number | null = null
    let syncAt: number | null = null
    for (let i = 0; i < 300 && syncAt === null; i++) {
      at = rowOn(s, at, 0.5, 0.5)
      if (endedAt === null && s.drainModeEvents().some(e => e.kind === 'duel-result')) endedAt = s.elapsed
      const sync = s.takePaceSync()
      if (sync) {
        syncAt = s.elapsed
        expect(sync.kind).toBe('follow')
      }
    }
    expect(endedAt).not.toBeNull()
    expect(syncAt).not.toBeNull()
    // 스프린트가 끝나고 1분이 지난 순간에 잰다
    expect(syncAt! - endedAt!).toBeGreaterThanOrEqual(60 - 0.6)
    expect(syncAt! - endedAt!).toBeLessThan(60 + 1.1)
    expect(['rest', 'leave']).toContain(s.metrics().duel!.state)
    expect(s.baseSplit).toBeGreaterThan(200)
  })

  it('결투 모드(맞춤): 따라오기가 목표를 다시 잡으면 다음 도전자는 DUEL_AFTER_SYNC_SEC 뒤에 온다', () => {
    const s = new Session(course, 135, null, 'seed', 'duel')
    let at = rowSession(s, DUEL_FIRST_MIN - 1, 1)
    while (s.metrics().duel!.state !== 'go') at = rowOn(s, at, 1, 1)
    // 결투와 그 뒤 쉬는 시간을 목표의 절반 속도로 — 보이지 않는 페이스 보트는 90m 넘게 앞서 간다
    while (s.metrics().duel!.state === 'go') at = rowOn(s, at, 1, 0.5)
    // 다음 도전자가 오기 2초 전까지 간다 (쉬는 시간은 70초 이상이라 스프린트가 끝난 지 1분이 넘었다)
    while (s.metrics().duel!.countdown! > 2) at = rowOn(s, at, 0.5, 0.5)
    expect(s.takePaceSync()).toBeNull()
    expect(s.metrics().duel!.round).toBe(1)

    s.followPace = true
    at = rowOn(s, at, 0.5, 0.5)
    const sync = s.takePaceSync()
    expect(sync?.kind).toBe('follow')
    expect(sync?.split).not.toBeNull()
    const d = s.metrics().duel!
    expect(['rest', 'leave']).toContain(d.state)
    expect(d.countdown!).toBeGreaterThan(DUEL_AFTER_SYNC_SEC - 1)
    expect(d.countdown!).toBeLessThanOrEqual(DUEL_AFTER_SYNC_SEC)
    // 그 시간이 지나면 온다
    rowOn(s, at, DUEL_AFTER_SYNC_SEC + 1, 0.5)
    expect(s.metrics().duel!.round).toBe(2)
  })

  it('결투 모드: 결투 중에 목표가 새로 잡히면 도전자가 다시 옆에 선다', () => {
    const s = new Session(course, 135, null, 'seed', 'duel')
    // 목표보다 20% 느리게 — 결투가 시작되고 10초면 도전자가 몇 m 앞서 있다
    let at = rowSession(s, DUEL_FIRST_MIN, 0.8)
    while (s.metrics().duel!.state !== 'go') at = rowOn(s, at, 1, 0.8)
    at = rowOn(s, at, 10, 0.8)
    expect(s.metrics().duel!.gap).toBeLessThan(-3)
    const left = s.metrics().duel!.countdown!

    // 지금 내 페이스로 맞춘다 (눈금 지킴도 같은 길로 온다)
    s.autoPaceAt = s.elapsed
    rowOn(s, at, 0.5, 0.8)
    expect(s.autoPaceAt).toBeNull()
    expect(s.baseSplit).toBeGreaterThan(160)
    const d = s.metrics().duel!
    expect(d.state).toBe('go')
    expect(Math.abs(d.gap)).toBeLessThan(1)
    expect(d.countdown).toBeCloseTo(left - 0.5, 6)
  })

  it('결투 모드: 도전자가 나타나 결투하고 결과가 사건과 전적으로 남는다', () => {
    const s = new Session(course, 135, null, 'seed', 'duel')
    s.arm()
    expect(s.metrics().duel).not.toBeNull()
    expect(s.metrics().duel!.state).toBe('rest')
    expect(s.metrics().rival).toBeNull()
    // 목표보다 10% 빠르게 3분: 첫 도전(50~80초)과 결투(6 + 40초)가 그 안에 끝난다
    rowSession(s, 180, 1.1)
    const events = s.drainModeEvents()
    expect(events.map(e => e.kind).slice(0, 3)).toEqual(['duel-ready', 'duel-go', 'duel-result'])
    const d = s.metrics().duel!
    expect(d.wins).toBe(1)
    expect(d.losses).toBe(0)
    expect(d.lastWon).toBe(true)
    expect(s.drainModeEvents()).toHaveLength(0)
  })
})
