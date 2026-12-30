import { describe, it, expect } from 'vitest'
import {
  SharkChase, RivalChase, RegattaRace, SprintDuel, rivalSpec, regattaOffset, gameModeById, josa, particle, GAME_MODES,
  REGATTA_BOATS, REGATTA_SIZE, REGATTA_STARTER_LEAD, REGATTA_STARTER_FADE, REGATTA_STARTER_PEAK_AT,
  REGATTA_CLOSER_DROP, REGATTA_CLOSER_FINISH, REGATTA_CLOSER_SURGE_AT, REGATTA_STEADY_WOBBLE, REGATTA_STEADY_FINISH,
  REGATTA_SCALE_MIN, REGATTA_SCALE_MAX, REGATTA_RANK_MARGIN, REGATTA_SETTLE_SEC, REGATTA_LEASH_M,
  DUEL_NAMES, DUEL_FIRST_MIN, DUEL_FIRST_MAX, DUEL_READY_SEC, DUEL_SEC, DUEL_REST_MIN, DUEL_REST_MAX,
  DUEL_FIRST_FACTOR, DUEL_FACTOR_WIN_STEP, DUEL_FACTOR_LOSS_STEP, DUEL_FACTOR_MIN, DUEL_FACTOR_MAX,
  DUEL_ENTRY_BEHIND, DUEL_FADE_BEHIND, DUEL_MIN_TAIL_SEC, DUEL_AFTER_SYNC_SEC,
  SHARK_HEAD_START, SHARK_BITE_REACH, SHARK_CRUISE_FACTOR, SHARK_SURGE_FACTOR, SHARK_SURGE_SEC, SHARK_WARN_SEC,
  SHARK_FIRST_SURGE_MIN, SHARK_SURGE_GAP_MAX, SHARK_RETREAT_SEC, SHARK_DANGER_RANGE, SHARK_REGROUP_QUIET_SEC,
  RIVAL_FIRST_LEAD, RIVAL_LEAD_STEP, RIVAL_FIRST_FACTOR, RIVAL_FACTOR_MAX, RIVAL_LEAD_MAX, RIVAL_PASS_MARGIN,
  RIVAL_CONTEST_WITHIN, RIVAL_CONTEST_SEC, RIVAL_FADE_BEHIND, RIVAL_NAMES,
  type ModeEvent,
} from './modes'
import { Session, type PaceSync } from './state'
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

  /** 목표 속도가 TARGET × targetFactor로 바뀐 뒤: 플레이어가 그 목표 × playerFactor로 seconds초를 젓는다 */
  function driveAt(
    s: SharkChase, seconds: number, targetFactor: number, playerFactor: number, start: { elapsed: number; player: number }, dt = 0.1,
  ) {
    const events: ModeEvent[] = []
    let { elapsed, player } = start
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      elapsed += dt
      player += TARGET * targetFactor * playerFactor * dt
      events.push(...s.update(dt, elapsed, TARGET * targetFactor, player))
    }
    return { events, elapsed, player }
  }

  it('regroup: 한참 뒤처진 상어가 출발 거리(SHARK_HEAD_START) 뒤로 돌아오고, 새 목표 속도로 곧장 쫓아온다', () => {
    const s = new SharkChase('t')
    s.start(0)
    // 목표보다 20% 빠르게 3분 — 상어는 130m 넘게 뒤처져 더는 위협이 아니다
    const far = drive(s, 180, 1.2)
    expect(s.view(far.player).gap).toBeGreaterThan(130)
    const best = s.maxLead

    // 목표를 내 페이스(×1.2)로 새로 잡았다
    s.regroup(far.player, far.elapsed, TARGET * 1.2)
    const v = s.view(far.player)
    expect(v.gap).toBeCloseTo(SHARK_HEAD_START, 6)
    expect(v.speed).toBeCloseTo(TARGET * 1.2, 6)
    expect(v.state).toBe('cruise')
    // 기록은 그대로다
    expect(s.maxLead).toBe(best)
    expect(s.caught).toBe(0)
    // 새 목표대로 저으면 그 거리가 유지된다 — 옛 속도가 관성으로 남아 벌어지거나 좁혀지지 않는다
    const on = driveAt(s, SHARK_REGROUP_QUIET_SEC - 1, 1.2, 1, far)
    expect(on.events).toHaveLength(0)
    expect(Math.abs(s.view(on.player).gap - SHARK_HEAD_START)).toBeLessThan(0.05)
  })

  it('regroup: 선미에 붙어 떨어지지 않던 상어도 출발 거리 뒤에서 다시 시작한다 — 잡힌 횟수는 남는다', () => {
    const s = new SharkChase('t')
    s.start(0)
    // 목표보다 30% 느리게 1분 — 27초쯤에 물리고, 물러났다 다시 와서 또 문다
    const slow = drive(s, 60, 0.7)
    const caught = s.caught
    expect(caught).toBeGreaterThanOrEqual(2)
    expect(s.view(slow.player).gap).toBeLessThan(SHARK_HEAD_START / 2)

    s.regroup(slow.player, slow.elapsed, TARGET * 0.7)
    expect(s.state).toBe('cruise')
    expect(s.view(slow.player).gap).toBeCloseTo(SHARK_HEAD_START, 6)
    expect(s.caught).toBe(caught)
    // 새 목표(내 페이스)로 저으면 1분 뒤에도 물리지 않는다 (덮치기 한 번은 3m 남짓 좁힐 뿐이다)
    const on = driveAt(s, 60, 0.7, 1, slow)
    expect(on.events.some(e => e.kind === 'shark-bite')).toBe(false)
    expect(s.view(on.player).gap).toBeGreaterThan(SHARK_HEAD_START - 5)
  })

  it('regroup: 덮치던 중이면 그만두고, 곧 덮칠 참이었어도 SHARK_REGROUP_QUIET_SEC 동안은 예고하지 않는다', () => {
    // 같은 seed의 첫 예고 시각
    const probe = new SharkChase('t')
    probe.start(0)
    const whole = drive(probe, SHARK_SURGE_GAP_MAX + 1, 1.0)
    const warnAt = whole.times[whole.events.findIndex(e => e.kind === 'shark-warn')]!

    // 예고가 뜬 직후에 다시 세운다 — 덮치기는 취소되고 다음 덮치기를 새로 잡는다 (1분 뒤부터)
    const a = new SharkChase('t')
    a.start(0)
    const warned = drive(a, warnAt + 0.5, 1.0)
    expect(a.state).toBe('warn')
    a.regroup(warned.player, warned.elapsed, TARGET)
    expect(a.state).toBe('cruise')
    expect(drive(a, SHARK_WARN_SEC + SHARK_SURGE_SEC + 5, 1.0, warned).events).toHaveLength(0)

    // 예고 1초 전(순항 중)에 다시 세운다 — 예고가 SHARK_REGROUP_QUIET_SEC 뒤로 밀린다
    const b = new SharkChase('t')
    b.start(0)
    const before = drive(b, warnAt - 1, 1.0)
    expect(b.state).toBe('cruise')
    b.regroup(before.player, before.elapsed, TARGET)
    const quiet = drive(b, SHARK_REGROUP_QUIET_SEC - 0.5, 1.0, before)
    expect(quiet.events).toHaveLength(0)
    const then = drive(b, 1, 1.0, quiet)
    expect(then.events.map(e => e.kind)).toEqual(['shark-warn'])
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

  it('regroup: 제 출발 거리보다 멀리 달아난 라이벌은 그 거리 앞으로 돌아오고, 그 안의 라이벌은 그대로다', () => {
    const r = new RivalChase('t')
    r.start(0)
    // 목표보다 20% 느리게 2분 — 6% 느린 첫 라이벌도 달아난다 (0.14 × 3.7m/s × 120초 ≈ 60m 더)
    const slow = drive(r, 120, 0.8)
    expect(r.view(slow.player).gap).toBeLessThan(-(RIVAL_FIRST_LEAD + 50))

    // 목표를 내 페이스(×0.8)로 새로 잡았다
    expect(r.regroup(slow.player, TARGET * 0.8)).toBe(true)
    expect(r.view(slow.player).gap).toBeCloseTo(-RIVAL_FIRST_LEAD, 6)
    expect(r.speed).toBeCloseTo(TARGET * 0.8 * RIVAL_FIRST_FACTOR, 6)
    // 추월한 수와 라이벌의 차례는 그대로다
    expect(r.passed).toBe(0)
    expect(r.spec.index).toBe(0)

    // 원래 목표대로 1분 더 저으면 13m쯤 좁힌다 — 좁힌 거리는 건드리지 않는다
    const closer = drive(r, 60, 1.0, slow)
    const gap = r.view(closer.player).gap
    expect(gap).toBeGreaterThan(-RIVAL_FIRST_LEAD + 8)
    expect(r.regroup(closer.player, TARGET)).toBe(false)
    expect(r.view(closer.player).gap).toBe(gap)
  })

  it('regroup: 쉬다 돌아왔을 때(목표는 그대로)는 자리만 옮기고, 화면에 안 보이는 차이는 옮기지 않는다', () => {
    const r = new RivalChase('t')
    r.start(0)
    const at = drive(r, 30, 1.0)
    const speed = r.speed
    // 1m도 안 넘었으면 그대로다 — 알림만 뜨고 달라지는 것이 없다
    r.distance = at.player + RIVAL_FIRST_LEAD + 0.4
    expect(r.regroup(at.player)).toBe(false)
    expect(r.distance).toBe(at.player + RIVAL_FIRST_LEAD + 0.4)
    // 내가 쉬는 동안 80m 더 달아났다
    r.distance = at.player + RIVAL_FIRST_LEAD + 80
    expect(r.regroup(at.player)).toBe(true)
    expect(r.view(at.player).gap).toBeCloseTo(-RIVAL_FIRST_LEAD, 6)
    expect(r.speed).toBe(speed)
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

  it('가장 높았던 순위는 확실히 제친 배만 센다 — 출발선의 1위(아직 아무도 앞으로 판정되지 않았을 뿐)는 기억하지 않는다', () => {
    // 기준선이 움직이지 않게(목표 속도 0) 두고 내 자리만 옮긴다. 시각은 1분이 지난 뒤다
    const behind = new RegattaRace('t')
    behind.start(0)
    // 세 척이 반 뼘(1.5m) 앞: 이력 폭 안이라 순위는 아직 1위로 남아 있다
    behind.update(0.1, 100, 0, -1.5, 0)
    expect(behind.rank).toBe(1)
    // 그대로 5m 뒤로 처졌다 — 한 번도 앞선 적이 없다
    behind.update(0.1, 101, 0, -5, 0)
    const v = behind.view(-5)
    expect(v.rank).toBe(REGATTA_SIZE)
    expect(v.bestRank).toBe(REGATTA_SIZE)

    // 세 척을 3m 넘게 따돌린 적이 있으면 그건 1위였다
    const led = new RegattaRace('t')
    led.start(0)
    led.update(0.1, 100, 0, 3, 0)
    led.update(0.1, 101, 0, -5, 0)
    expect(led.view(-5).rank).toBe(REGATTA_SIZE)
    expect(led.view(-5).bestRank).toBe(1)
    // 가장 높았던 순위가 지금 순위보다 낮게 나오지는 않는다 (이력 폭 안에서 지금 1위로 판정돼 있을 때)
    const now = new RegattaRace('t')
    now.start(0)
    now.update(0.1, 100, 0, 1, 0)
    expect(now.view(1).rank).toBe(1)
    expect(now.view(1).bestRank).toBe(1)
  })

  it('겨루는 상대와의 거리는 부호를 순위 판정에 맞춘다 — 이력 폭 안에서 순위와 다른 말을 하지 않는다', () => {
    const r = new RegattaRace('t')
    r.start(0)
    // 세 척이 1.5m 앞이지만 순위 판정은 아직 내가 1위다 → '뒤 배'와의 거리는 0으로 눌린다 (실제 자리는 따로 준다)
    r.update(0.1, 100, 0, -1.5, 0)
    const v = r.view(-1.5)
    expect(v.rank).toBe(1)
    expect(v.target.ahead).toBe(false)
    expect(v.target.gap).toBe(0)
    expect(v.placing).toBe(REGATTA_SIZE)
    expect(v.placingTarget.gap).toBeCloseTo(-1.5, 6)
    expect(v.finished).toBe(false)

    // 3m 뒤로 처져 4위가 된 뒤 1.5m 앞으로 나섰다: 판정은 아직 4위 → '앞 배'까지의 거리도 0으로 눌린다
    r.update(0.1, 101, 0, -3, 0)
    r.update(0.1, 102, 0, 1.5, 0)
    const w = r.view(1.5)
    expect(w.rank).toBe(REGATTA_SIZE)
    expect(w.target.ahead).toBe(true)
    expect(w.target.gap).toBe(0)
    expect(w.placing).toBe(1)
    expect(w.placingTarget.gap).toBeCloseTo(1.5, 6)
  })

  it('결승선에서는 실제 자리로 순위를 매겨 굳힌다 — 1.5m 뒤져 들어왔는데 화면의 순위(이력)가 1위였어도 2위다', () => {
    const r = new RegattaRace('a')
    const seconds = 30 * 60, dt = 0.25
    const pace = TARGET * 1.00175
    r.start(0)
    let elapsed = 0, player = 0
    // 결승선 한 틱 전까지
    for (let i = 0; i < Math.round(seconds / dt) - 1; i++) {
      elapsed += dt
      player += pace * dt
      r.update(dt, elapsed, TARGET, player, elapsed / seconds)
    }
    const before = r.view(player)
    // 스퍼트형이 막판에 1.5m 앞으로 나왔지만 이력 폭(2m)을 넘지 못해 화면의 순위는 아직 1위다
    expect(before.finished).toBe(false)
    expect(before.rank).toBe(1)
    expect(before.placing).toBe(2)

    elapsed += dt
    player += pace * dt
    const events = r.update(dt, elapsed, TARGET, player, 1)
    // 굳히는 것은 순위 변화로 알리지 않는다 — 바로 뒤에 완주 알림이 뜬다
    expect(events).toHaveLength(0)
    const v = r.view(player)
    expect(v.finished).toBe(true)
    expect(v.rank).toBe(2)
    expect(v.placing).toBe(2)
    const closer = v.boats.find(b => b.style === 'closer')!
    expect(closer.gap).toBeLessThan(-1)
    expect(closer.gap).toBeGreaterThan(-REGATTA_RANK_MARGIN)
    expect(closer.ahead).toBe(true)
    expect(v.placingTarget).toEqual({ name: closer.name, gap: closer.gap })
    expect(v.target).toEqual({ name: closer.name, gap: closer.gap, ahead: true })
  })

  it('결승선을 지난 뒤(연장)에는 순위가 바뀌지 않고 알리지도 않는다 — 배들은 계속 옆에서 간다', () => {
    const r = new RegattaRace('t')
    const seconds = 30 * 60
    const done = race(r, seconds, 1)
    const final = r.view(done.player)
    expect(final.finished).toBe(true)
    expect(final.rank).toBe(final.placing)
    const frozen = { rank: final.rank, placing: final.placing, placingTarget: final.placingTarget, bestRank: final.bestRank }

    // 연장 2분을 목표의 70%로(쿨다운) — 세 척이 모두 지나가지만 순위도 사건도 그대로다
    let { elapsed, player } = done
    const events: ModeEvent[] = []
    for (let i = 0; i < 120 * 4; i++) {
      elapsed += 0.25
      player += TARGET * 0.7 * 0.25
      events.push(...r.update(0.25, elapsed, TARGET, player, 1))
    }
    const cool = r.view(player)
    expect(events).toHaveLength(0)
    expect(cool.boats.every(b => b.gap < -REGATTA_RANK_MARGIN)).toBe(true)
    expect({ rank: cool.rank, placing: cool.placing, placingTarget: cool.placingTarget, bestRank: cool.bestRank }).toEqual(frozen)
    // 화면의 '지금 겨루는 배'는 살아 있다 — 지금 가장 가까운 앞 배
    expect(cool.target.ahead).toBe(true)
    expect(cool.target.gap).toBe(Math.max(...cool.boats.map(b => b.gap)))

    // 연장 중에 목표를 다시 잡아도(regroup) 자리만 다시 잡는다
    r.regroup(player, TARGET * 0.7)
    expect(r.view(player).rank).toBe(frozen.rank)
    expect(r.view(player).placing).toBe(frozen.placing)
    expect(r.view(player).finished).toBe(true)
    // 다시 달려 세 척을 모두 제쳐도 마찬가지다
    for (let i = 0; i < 120 * 4; i++) {
      elapsed += 0.25
      player += TARGET * 0.7 * 1.3 * 0.25
      events.push(...r.update(0.25, elapsed, TARGET * 0.7, player, 1))
    }
    expect(events).toHaveLength(0)
    expect(r.view(player).boats.every(b => b.gap > REGATTA_RANK_MARGIN)).toBe(true)
    expect(r.view(player).rank).toBe(frozen.rank)
    expect(r.view(player).bestRank).toBe(frozen.bestRank)

    // 다음 레이스(start)에서는 다시 처음부터 매긴다
    r.start(0)
    expect(r.view(0).finished).toBe(false)
    expect(r.view(0).rank).toBe(1)
  })

  it('가장 높았던 순위도 결승선에서 굳는다 — 연장 중에 선두로 나서도 레이스의 최고 순위는 그대로다', () => {
    const r = new RegattaRace('t')
    const seconds = 30 * 60
    // 목표보다 3% 느리게 완주: 꼴찌로 들어왔고 선두에 서 본 적이 없다
    const done = race(r, seconds, 0.97)
    const final = r.view(done.player)
    expect(final.finished).toBe(true)
    expect(final.rank).toBe(REGATTA_SIZE)
    expect(final.bestRank).toBeGreaterThan(1)
    // 연장 3분을 목표보다 30% 빠르게 — 세 척을 모두 2m 넘게 따돌린다 (요약의 '한때 N위'가 결승선 뒤의 일을 말하면 안 된다)
    let { elapsed, player } = done
    for (let i = 0; i < 180 * 4; i++) {
      elapsed += 0.25
      player += TARGET * 1.3 * 0.25
      r.update(0.25, elapsed, TARGET, player, 1)
    }
    const after = r.view(player)
    expect(after.boats.every(b => b.gap > REGATTA_RANK_MARGIN)).toBe(true)
    expect(after.rank).toBe(REGATTA_SIZE)
    expect(after.bestRank).toBe(final.bestRank)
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

  it('regroup에 새 목표 속도를 주면 기준선이 곧장 그 속도로 간다 — 옛 목표의 속도가 남아 무리를 앞으로 밀지 않는다', () => {
    const seconds = 30 * 60
    /** 목표보다 20% 느리게 4분을 저은 뒤(기준선은 여전히 옛 목표 속도다) 다시 세우고, 새 목표(×0.8)대로 10초를 더 간다 */
    const drift = (snap: boolean) => {
      const r = new RegattaRace('t')
      r.start(0)
      let elapsed = 0, player = 0
      for (let i = 0; i < 240 * 4; i++) {
        elapsed += 0.25
        player += TARGET * 0.8 * 0.25
        r.update(0.25, elapsed, TARGET, player, elapsed / seconds)
      }
      if (snap) r.regroup(player, TARGET * 0.8)
      else r.regroup(player)
      for (let i = 0; i < 10 * 4; i++) {
        elapsed += 0.25
        player += TARGET * 0.8 * 0.25
        r.update(0.25, elapsed, TARGET * 0.8, player, elapsed / seconds)
      }
      // 기준선이 내 자리에서 얼마나 앞으로 나갔는지 (m): 배의 자리 − 자리 곡선 − 내 자리
      const p = elapsed / seconds
      const b = r.boats[0]!
      return b.distance - regattaOffset(b.style, p, b.scale, b.phase) - player
    }
    expect(Math.abs(drift(true))).toBeLessThan(0.01)
    // 주지 않으면 관성(1.5초)만큼 옛 속도로 더 간다: 0.2 × 3.7m/s × 1.5초 ≈ 1.1m
    expect(drift(false)).toBeGreaterThan(0.8)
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
    const won = row(strong, 40 * 60, 1.2)
    expect(strong.wins).toBeGreaterThan(8)
    expect(strong.losses).toBe(0)
    expect(strong.streak).toBe(strong.wins)
    expect(strong.factor).toBe(DUEL_FACTOR_MAX)

    const weak = new SprintDuel('t')
    weak.start(0)
    const lost = row(weak, 40 * 60, 0.9)
    expect(weak.wins).toBe(0)
    expect(weak.losses).toBeGreaterThan(8)
    expect(weak.factor).toBe(DUEL_FACTOR_MIN)

    // 결과 사건은 다음 도전자가 실제로 빨라지거나 느려질 때만 그렇다고 한다 — 상한·하한에 닿은 뒤로는 same
    const nexts = (r: { events: ModeEvent[] }) => r.events.flatMap(e => (e.kind === 'duel-result' ? [e.next] : []))
    // ×1.04에서 1.5%씩 여섯 번 오르면 상한(1.12)이다
    const steps = Math.ceil((DUEL_FACTOR_MAX - DUEL_FIRST_FACTOR) / DUEL_FACTOR_WIN_STEP - 1e-9)
    expect(nexts(won).slice(0, steps)).toEqual(Array(steps).fill('faster'))
    expect(nexts(won).slice(steps).every(n => n === 'same')).toBe(true)
    expect(nexts(won).length).toBeGreaterThan(steps)
    // 1%씩 두 번 내리면 하한(1.02)이다
    expect(nexts(lost).slice(0, 2)).toEqual(['slower', 'slower'])
    expect(nexts(lost).slice(2).every(n => n === 'same')).toBe(true)
  })

  it('끝난 도전자는 내가 쉬어도 나를 다시 앞질러 달아나지 않는다 — 내 속도에 맞춰 힘을 뺀다', () => {
    // 이긴 뒤(도전자가 뒤에 있다) 1분을 쉰다: 목표 속도로만 재면 힘 뺀 도전자(×0.55)도 120m를 가서 100m 넘게 앞지른다
    const d = new SprintDuel('t')
    d.start(0)
    const won = row(d, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1.08)
    expect(d.view(won.player).lastWon).toBe(true)
    const behind = d.view(won.player).gap
    expect(behind).toBeGreaterThan(0)
    const rest = row(d, 60, 0, won)
    expect(d.view(rest.player).state).toBe('leave')
    // 관성으로 몇 m 더 올 뿐이다 (속도 2m/s 남짓 × 1.5초)
    expect(d.view(rest.player).gap).toBeGreaterThan(behind - 6)
    expect(d.view(rest.player).gap).toBeGreaterThan(0)
    expect(d.view(rest.player).speed).toBeLessThan(0.01)
    // 다시 저으면 뒤로 처진다
    const again = row(d, 20, 1, rest)
    expect(d.view(again.player).gap).toBeGreaterThan(d.view(rest.player).gap + 25)

    // 진 순간(도전자가 5m 앞에 있다)부터 쉬어도 그 자리 근처에 선다 — 관성으로 몇 m 더 갈 뿐이다
    const probe = new SprintDuel('t')
    probe.start(0)
    const endAt = timeOf(row(probe, DUEL_FIRST_MAX + DUEL_READY_SEC + DUEL_SEC + 1, 1), 'duel-result')
    const l = new SprintDuel('t')
    l.start(0)
    const lost = row(l, endAt, 1)
    expect(l.view(lost.player).state).toBe('leave')
    expect(l.view(lost.player).lastWon).toBe(false)
    const ahead = l.view(lost.player).gap
    expect(ahead).toBeLessThan(-4)
    const stop = row(l, 60, 0, lost)
    expect(l.view(stop.player).gap).toBeGreaterThan(ahead - 8)
    expect(l.view(stop.player).gap).toBeLessThan(0)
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
    expect(d.regroup(at.player, TARGET * 0.8)).toBe(true)
    const after = d.view(at.player)
    expect(after.state).toBe('go')
    expect(after.gap).toBe(0)
    expect(after.countdown).toBe(before.countdown)
    expect(after.round).toBe(before.round)
    // 새 목표 속도(× 제 배율)로 곧장 젓는다
    expect(after.speed).toBeCloseTo(TARGET * 0.8 * after.factor, 6)

    // 쉬는 중에는 아무것도 하지 않는다
    const idle = new SprintDuel('t')
    idle.start(0)
    const wait = idle.view(0).countdown
    expect(idle.regroup(50, TARGET)).toBe(false)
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
  /** 노를 놓고 seconds초를 쉰다 — 콘솔이 0을 보내고 거리가 멈춘다 (2.5초 뒤 배가 선다. 시계는 계속 간다) */
  function restOn(s: Session, from: Rowed, seconds: number): Rowed {
    const first = from.sec * 2
    for (let i = first; i < first + seconds * 2; i++) {
      s.onSample(rowing({
        at: 1000 + i * 500, strokeRate: 0, strokeCount: 11 + Math.floor((first - 1) / 4), totalDistance: from.dist,
        instantaneousPace: 0, instantaneousPower: 0,
      }))
      s.update(0.25); s.update(0.25)
    }
    return { sec: from.sec + seconds, dist: from.dist }
  }
  /** 따라오기가 목표를 다시 잡을 때까지 factor로 젓는다 (1초씩, 길어야 limit초). 맞추기 직전의 지표도 돌려준다 */
  function rowUntilSync(s: Session, from: Rowed, factor: number, limit = 120, stepSec = 1) {
    let at = from
    let before = s.metrics()
    let sync: PaceSync | null = null
    for (let i = 0; i < limit / stepSec && !sync; i++) {
      before = s.metrics()
      at = rowOn(s, at, stepSec, factor)
      sync = s.takePaceSync()
    }
    return { at, before, sync }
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
    // 기준선은 새 목표 속도로 곧장 간다 — 맞춘 지 5초 뒤에도 기준선(배의 자리 − 자리 곡선)이 내 옆 그대로다.
    // 옛 목표(더 빠른)의 속도가 관성으로 남아 있었다면 0.74m/s × 1.5초 ≈ 1.1m 앞에 가 있다
    const lane = s.regatta!.boats[0]!
    const ref = lane.distance - regattaOffset(lane.style, s.elapsed / course.durationSec, lane.scale, lane.phase)
    expect(Math.abs(ref - s.chased)).toBeLessThan(0.3)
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

  it('상어 모드(맞춤): 목표보다 한참 빠르면 따라오기가 목표를 다시 잡고, 뒤처진 상어가 30m 뒤로 돌아온다', () => {
    const s = new Session(course, 135, null, 'seed', 'shark')
    s.followPace = true
    // 목표(2:15)보다 30% 빠르게 — 보이지 않는 페이스 보트가 90m 뒤처질 때까지 (80초쯤)
    const start = rowSession(s, 60, 1.3)
    expect(s.takePaceSync()).toBeNull()
    expect(s.baseSplit).toBe(135)
    const { at, before, sync } = rowUntilSync(s, start, 1.3)
    expect(sync).toMatchObject({ kind: 'follow', regrouped: true })
    expect(sync!.split).not.toBeNull()
    // 상어는 100m 넘게 뒤처져 더는 위협이 아니었다
    expect(before.shark!.gap).toBeGreaterThan(100)
    expect(s.baseSplit).toBeLessThan(110)
    const v = s.metrics().shark!
    expect(Math.abs(v.gap - SHARK_HEAD_START)).toBeLessThan(1)
    expect(v.state).toBe('cruise')
    // 새 목표 속도로 곧장 헤엄친다 — 옛 목표(30% 느린)의 속도가 관성으로 남아 있으면 그동안 더 처진다
    expect(Math.abs(v.speed - s.metrics().paceSpeed * SHARK_CRUISE_FACTOR)).toBeLessThan(0.05)
    // 기록은 남는다
    expect(v.caught).toBe(0)
    expect(v.maxLead).toBeGreaterThan(100)
    // 같은 페이스로 1분 더: 상어는 30m 언저리에서 쫓아온다 (덮치기 한 번이 3m 남짓 좁힐 뿐이다)
    rowOn(s, at, 60, 1.3)
    expect(s.metrics().shark!.gap).toBeGreaterThan(SHARK_HEAD_START - 6)
    expect(s.metrics().shark!.gap).toBeLessThan(SHARK_HEAD_START + 6)
    expect(s.takePaceSync()).toBeNull()
  })

  it('상어 모드(맞춤): 목표가 너무 빨라 물리던 중이어도 목표를 내려 잡고 30m 뒤에서 다시 시작한다', () => {
    const s = new Session(course, 135, null, 'seed', 'shark')
    s.followPace = true
    // 목표의 60% 속도 — 20초 남짓에 물리고 그 뒤로도 계속 물린다
    const start = rowSession(s, 55, 0.6)
    expect(s.takePaceSync()).toBeNull()
    const { at, before, sync } = rowUntilSync(s, start, 0.6)
    expect(sync).toMatchObject({ kind: 'follow', regrouped: true })
    const caught = before.shark!.caught
    expect(caught).toBeGreaterThanOrEqual(2)
    expect(s.baseSplit).toBeGreaterThan(200)
    expect(Math.abs(s.metrics().shark!.gap - SHARK_HEAD_START)).toBeLessThan(1)
    expect(s.metrics().shark!.state).toBe('cruise')
    expect(s.metrics().shark!.caught).toBe(caught)
    // 새 목표(내 페이스)대로 2분: 더 물리지 않는다
    rowOn(s, at, 120, 0.6)
    expect(s.metrics().shark!.caught).toBe(caught)
    expect(s.drainModeEvents().filter(e => e.kind === 'shark-bite')).toHaveLength(caught)
  })

  it('상어 모드: 목표를 내 페이스로 새로 잡으면(자동 맞춤) 뒤처진 상어가 30m 뒤에서 다시 쫓아온다', () => {
    const s = new Session(course, 135, null, 'seed', 'shark')
    s.autoPaceAt = 90
    // 목표보다 25% 빠르게 85초 — 상어는 100m 넘게 뒤처졌다
    let at = rowSession(s, 85, 1.25)
    expect(s.metrics().shark!.gap).toBeGreaterThan(100)
    at = rowOn(s, at, 6, 1.25)
    expect(s.autoPaceAt).toBeNull()
    expect(s.takePaceSync()).toMatchObject({ kind: 'calibrate', regrouped: true })
    expect(s.baseSplit).toBeLessThan(115)
    expect(Math.abs(s.metrics().shark!.gap - SHARK_HEAD_START)).toBeLessThan(1)
  })

  it('상어 모드(맞춤): 쉬다 돌아온 것만으로는 상어를 옮기지 않는다 — 목표가 그대로면 알릴 것도 없다', () => {
    const s = new Session(course, 135, null, 'seed', 'shark')
    s.followPace = true
    let at = rowSession(s, 60, 1)
    // 40초를 쉰다: 상어가 와서 문다 (보이지 않는 페이스 보트는 90m 넘게 앞서 간다)
    at = restOn(s, at, 40)
    expect(s.takePaceSync()).toBeNull()
    const caught = s.metrics().shark!.caught
    expect(caught).toBeGreaterThanOrEqual(1)
    // 다시 저으면 페이스 보트의 자리만 옆으로 옮긴다 (목표 그대로)
    const { sync } = rowUntilSync(s, at, 1, 30, 0.5)
    expect(sync).toMatchObject({ kind: 'follow', split: null, base: 135, regrouped: false })
    // 상어는 출발 거리(30m)로 돌아가지 않았다 — 물고 물러난 만큼만 떨어져 있다
    expect(s.metrics().shark!.gap).toBeLessThan(SHARK_HEAD_START - 5)
    expect(s.metrics().shark!.caught).toBeGreaterThanOrEqual(caught)
  })

  it('추월 모드(맞춤): 달아난 라이벌은 따라오기가 목표를 다시 잡을 때 제 출발 거리 앞으로 돌아온다', () => {
    const s = new Session(course, 135, null, 'seed', 'chase')
    s.followPace = true
    // 목표의 60% 속도 — 6% 느린 첫 라이벌도 1분이면 70m 넘게 더 달아난다
    const start = rowSession(s, 55, 0.6)
    expect(s.takePaceSync()).toBeNull()
    const { at, before, sync } = rowUntilSync(s, start, 0.6)
    expect(sync).toMatchObject({ kind: 'follow', regrouped: true })
    expect(sync!.split).not.toBeNull()
    expect(before.rival!.gap).toBeLessThan(-(RIVAL_FIRST_LEAD + 50))
    expect(s.baseSplit).toBeGreaterThan(200)
    const v = s.metrics().rival!
    expect(Math.abs(v.gap + RIVAL_FIRST_LEAD)).toBeLessThan(1)
    expect(v.passed).toBe(0)
    expect(v.index).toBe(0)
    // 새 목표 속도(× 제 배율)로 곧장 젓는다 — 옛 목표(훨씬 빠른)의 속도가 관성으로 남아 있으면 그동안 다시 달아난다
    expect(Math.abs(v.speed - s.metrics().paceSpeed * RIVAL_FIRST_FACTOR)).toBeLessThan(0.1)
    // 새 목표(내 페이스)에서는 6% 느린 첫 라이벌을 따라잡는다 — (50 + 8)m ÷ (0.06 × 2.2m/s) ≈ 7분 남짓
    rowOn(s, at, 10 * 60, 0.6)
    expect(s.metrics().rival!.passed).toBeGreaterThanOrEqual(1)
  })

  it('추월 모드(맞춤): 좁혀 가던 라이벌은 목표를 다시 잡아도 그 자리에 있다', () => {
    const s = new Session(course, 135, null, 'seed', 'chase')
    s.followPace = true
    // 목표보다 30% 빠르게 — 첫 라이벌은 45초쯤에 추월하고 둘째를 쫓는 중에 따라오기가 온다
    const start = rowSession(s, 60, 1.3)
    const { before, sync } = rowUntilSync(s, start, 1.3)
    expect(sync).toMatchObject({ kind: 'follow', regrouped: false })
    expect(s.baseSplit).toBeLessThan(110)
    const v = s.metrics().rival!
    expect(v.passed).toBe(1)
    // 둘째 라이벌은 제 출발 거리(62m) 안쪽에 있었고, 맞춘 뒤에도 그 자리다 (1초 동안 좁힌 만큼만 다르다)
    expect(before.rival!.gap).toBeGreaterThan(-(RIVAL_FIRST_LEAD + RIVAL_LEAD_STEP))
    expect(Math.abs(v.gap - before.rival!.gap)).toBeLessThan(3)
  })

  it('추월 모드(맞춤): 쉬다 돌아오면 그동안 달아난 라이벌이 제 출발 거리 앞에서 기다린다 — 목표는 그대로다', () => {
    const s = new Session(course, 135, null, 'seed', 'chase')
    s.followPace = true
    // 목표 페이스로 1분 — 첫 라이벌(6% 느림)을 10m 넘게 좁혔다
    let at = rowSession(s, 60, 1)
    expect(s.metrics().rival!.gap).toBeGreaterThan(-RIVAL_FIRST_LEAD + 8)
    // 40초를 쉰다: 라이벌은 130m를 더 간다. 쉬는 동안에는 데려오지 않는다 — 데려와 봐야 곧바로 다시 멀어진다
    at = restOn(s, at, 40)
    expect(s.takePaceSync()).toBeNull()
    expect(s.metrics().rival!.gap).toBeLessThan(-(RIVAL_FIRST_LEAD + 80))
    // 다시 젓기 시작하면 곧 돌아온다
    const { sync } = rowUntilSync(s, at, 1, 30, 0.5)
    expect(sync).toMatchObject({ kind: 'follow', split: null, base: 135, regrouped: true })
    expect(s.baseSplit).toBe(135)
    expect(Math.abs(s.metrics().rival!.gap + RIVAL_FIRST_LEAD)).toBeLessThan(1)
    expect(s.metrics().rival!.passed).toBe(0)
  })

  it('레가타 모드: 코스 끝에서 순위가 굳는다 — 이어 가는 동안(연장)에는 순위도 알림도 바뀌지 않는다', () => {
    // 5분짜리로 줄인 코스. 끝에 닿아도 끝내지 않고 이어 간다 (main.ts의 handleCourseEnd처럼)
    const s = new Session({ ...course, durationSec: 300 }, 135, null, 'seed', 'regatta')
    s.holdAtEnd = true
    let at = rowSession(s, 299, 1)
    expect(s.metrics().regatta!.finished).toBe(false)
    s.drainModeEvents()
    at = rowOn(s, at, 1.5, 1)
    expect(s.reachedEnd).toBe(true)
    // 완주 순간의 지표(요약·기록이 쓰는 값)에 굳은 순위가 들어 있다
    const final = s.metrics().regatta!
    expect(final.finished).toBe(true)
    expect(final.rank).toBe(final.placing)
    expect(final.rank).toBe(1 + final.boats.filter(b => b.gap < 0).length)

    s.extend(600)
    // 쿨다운: 목표의 70%로 2분 — 세 척이 모두 지나가도 순위는 그대로고 순위 알림도 없다
    at = rowOn(s, at, 120, 0.7)
    const cool = s.metrics().regatta!
    expect(cool.boats.every(b => b.gap < -REGATTA_RANK_MARGIN)).toBe(true)
    expect(cool.rank).toBe(final.rank)
    expect(cool.placing).toBe(final.placing)
    expect(cool.placingTarget).toEqual(final.placingTarget)
    expect(s.drainModeEvents().filter(e => e.kind === 'regatta-rank')).toHaveLength(0)
  })

  it('결투 모드: 코스 끝에서 세션이 늘어나면 미뤄 둔 도전자는 DUEL_AFTER_SYNC_SEC 뒤에 온다 — 완주 알림 위로 바로 나타나지 않는다', () => {
    // 같은 seed로 먼저 본다: 첫 결투가 끝나고 다음 도전자가 올 시각
    const probe = new Session(course, 135, null, 'seed', 'duel')
    let pat = rowSession(probe, DUEL_FIRST_MIN - 1, 1)
    while (probe.metrics().duel!.lastWon === null) pat = rowOn(probe, pat, 0.5, 1)
    const nextAt = probe.elapsed + probe.metrics().duel!.countdown!

    // 그 시각 5초 뒤에 끝나는 코스: 다음 도전자는 남은 시간이 모자라 오지 못한 채 끝에 닿는다
    const duration = Math.ceil(nextAt) + 5
    const s = new Session({ ...course, durationSec: duration }, 135, null, 'seed', 'duel')
    s.holdAtEnd = true
    let at = rowSession(s, duration - 1, 1)
    expect(s.metrics().duel!.round).toBe(1)
    expect(s.metrics().duel!.countdown).toBeNull()
    at = rowOn(s, at, 1.5, 1)
    expect(s.reachedEnd).toBe(true)
    s.drainModeEvents()

    const extendedAt = s.elapsed
    s.extend(600)
    // 늘어난 바로 다음 틱: 미뤄 둔 도전자는 아직 오지 않고, 남은 시간이 DUEL_AFTER_SYNC_SEC에서부터 줄어든다
    at = rowOn(s, at, 0.5, 1)
    expect(s.drainModeEvents()).toHaveLength(0)
    expect(s.metrics().duel!.countdown).toBeCloseTo(extendedAt + DUEL_AFTER_SYNC_SEC - s.elapsed, 6)
    at = rowOn(s, at, DUEL_AFTER_SYNC_SEC - 1.5, 1)
    expect(s.drainModeEvents()).toHaveLength(0)
    expect(s.metrics().duel!.round).toBe(1)
    rowOn(s, at, 2, 1)
    expect(s.drainModeEvents().map(e => e.kind)).toEqual(['duel-ready'])
    expect(s.metrics().duel!.round).toBe(2)
  })
})
