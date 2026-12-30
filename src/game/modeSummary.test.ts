import { describe, it, expect } from 'vitest'
import { duelLine, duelSummary, regattaLine, regattaSummary } from './modeSummary'
import { REGATTA_SIZE, type DuelView, type RegattaView } from './modes'

const EFFORT = '<b>30분</b> 동안 <b>6.20km</b>를 저었어요.'

/** 순위와 상대만 주면 실제 자리(placing)도 같은 값으로 채운다 — 둘이 어긋나는 경우는 따로 준다 */
const regatta = (over: Partial<RegattaView> = {}): RegattaView => {
  const rank = over.rank ?? 2
  const target = over.target ?? { name: '추격자', gap: -8.4, ahead: true }
  return {
    rank, size: REGATTA_SIZE, boats: [], target, bestRank: rank,
    placing: rank, placingTarget: { name: target.name, gap: target.gap }, finished: false, ...over,
  }
}

const duel = (over: Partial<DuelView> = {}): DuelView => ({
  state: 'rest', round: 0, name: '', gap: 0, speed: 0, countdown: null,
  wins: 0, losses: 0, streak: 0, lastWon: null, factor: 1.04, ...over,
})

describe('레가타 요약', () => {
  it('1위로 완주하면 우승 — 2위와의 차이를 말하고 제목을 바꾼다', () => {
    const s = regattaSummary(regatta({ rank: 1, bestRank: 1, target: { name: '추격자', gap: 12.4, ahead: false } }), '헨리 스테디', true, EFFORT)
    expect(s.line).toBe('<b>헨리 스테디</b> 레가타 <b>우승</b>! 2위 ‘추격자’를 <b>12m</b> 차로 따돌렸어요.')
    expect(s.title).toBe('레가타 우승!')
    expect(s.chip).toEqual({ tone: 'good', glyph: '▲', value: '1위', label: '4척 가운데' })
    // 거리 칩은 첫 줄이 말한 그 배와의 거리다
    expect(s.versus).toEqual({ name: '추격자', gap: 12.4 })
    expect(s.score).toBe(1)
  })

  it('받침에 맞는 조사를 쓰고, 1m도 안 되는 차이는 간발의 차라고 한다', () => {
    const s = regattaSummary(regatta({ rank: 1, bestRank: 1, target: { name: '돌풍', gap: 0.3, ahead: false } }), '헨리 스테디', true, EFFORT)
    expect(s.line).toContain('2위 ‘돌풍’을 간발의 차로 따돌렸어요.')
    expect(s.line).not.toContain('0m')
    // 진 쪽도 마찬가지다 — '앞 배까지 0m'라고 하지 않는다
    const lost = regattaSummary(regatta({ rank: 2, target: { name: '추격자', gap: -0.4, ahead: true } }), '헨리 스테디', true, EFFORT)
    expect(lost.line).toBe('4척 가운데 <b>2위</b>로 들어왔어요. 앞 배 ‘추격자’와 간발의 차였어요. 다음엔 한 척 더 제칠 수 있어요.')
    expect(regattaSummary(regatta({ rank: 4, target: { name: '돌풍', gap: -0.2, ahead: true } }), '헨리 스테디', true, EFFORT).line)
      .toBe(`<b>4위</b>로 들어왔어요. 앞 배 ‘돌풍’과 간발의 차였어요. ${EFFORT}`)
  })

  it('완주하면 결승선을 지난 순간의 실제 자리로 말한다 — 화면의 순위(이력 2m)가 1위여도 1m 뒤져 들어왔으면 2위다', () => {
    // 화면: 1위, 추격자가 이력 폭 안에서 반 뼘 앞 (거리의 부호는 순위에 맞춰 0으로 눌려 있다). 실제: 추격자가 1.4m 앞
    const view = regatta({
      rank: 1, bestRank: 1, target: { name: '추격자', gap: 0, ahead: false },
      placing: 2, placingTarget: { name: '추격자', gap: -1.4 },
    })
    const s = regattaSummary(view, '헨리 스테디', true, EFFORT)
    expect(s.line).toBe('4척 가운데 <b>2위</b>로 들어왔어요. 앞 배 ‘추격자’까지 <b>1m</b>. 한때 <b>1위</b>까지 올랐어요. 다음엔 한 척 더 제칠 수 있어요.')
    expect(s.title).toBeNull()
    expect(s.chip).toEqual({ tone: 'flat', glyph: '●', value: '2위', label: '4척 가운데' })
    expect(s.versus).toEqual({ name: '추격자', gap: -1.4 })
    expect(s.score).toBe(2)
    // 반대로 화면은 2위인데 실제로는 반 뼘 앞서 들어왔으면 우승이다
    const won = regattaSummary(regatta({
      rank: 2, target: { name: '추격자', gap: 0, ahead: true },
      placing: 1, placingTarget: { name: '추격자', gap: 0.4 },
    }), '헨리 스테디', true, EFFORT)
    expect(won.title).toBe('레가타 우승!')
    expect(won.line).toContain('2위 ‘추격자’를 간발의 차로 따돌렸어요.')
    expect(won.score).toBe(1)
  })

  it('2·3위는 앞 배까지의 거리와 다음 목표를 말한다 — 제목은 그대로', () => {
    const s = regattaSummary(regatta({ rank: 2 }), '헨리 스테디', true, EFFORT)
    expect(s.line).toBe('4척 가운데 <b>2위</b>로 들어왔어요. 앞 배 ‘추격자’까지 <b>8m</b>. 다음엔 한 척 더 제칠 수 있어요.')
    expect(s.title).toBeNull()
    expect(s.chip).toEqual({ tone: 'flat', glyph: '●', value: '2위', label: '4척 가운데' })
    expect(s.score).toBe(2)
  })

  it('한때 더 높은 순위에 있었으면 알아봐 준다', () => {
    const s = regattaSummary(regatta({ rank: 3, bestRank: 1 }), '헨리 스테디', true, EFFORT)
    expect(s.line).toContain('한때 <b>1위</b>까지 올랐어요.')
    expect(regattaSummary(regatta({ rank: 3, bestRank: 3 }), '헨리 스테디', true, EFFORT).line).not.toContain('한때')
  })

  it('꼴찌여도 꾸짖지 않는다 — 저은 시간과 거리를 알아봐 준다', () => {
    const s = regattaSummary(regatta({ rank: 4, bestRank: 4, target: { name: '메트로놈', gap: -31, ahead: true } }), '헨리 스테디', true, EFFORT)
    expect(s.line).toBe(`<b>4위</b>로 들어왔어요. 앞 배 ‘메트로놈’까지 <b>31m</b>. ${EFFORT}`)
    expect(s.chip.tone).toBe('flat')
    expect(s.score).toBe(4)
  })

  it("중간에 그만둔 날에는 '들어왔다'·'우승'이라고 하지 않는다", () => {
    const s = regattaSummary(regatta({ rank: 1, bestRank: 1, target: { name: '추격자', gap: 20, ahead: false } }), '헨리 스테디', false, EFFORT)
    expect(s.line).toBe(`4척 가운데 <b>1위</b>로 달리던 중이었어요. ${EFFORT}`)
    expect(s.title).toBeNull()
    expect(s.line).not.toContain('우승')
    // 점수는 그만둔 순간의 순위다
    expect(s.score).toBe(1)
    // 그만둔 날은 그때 화면에 보이던 순위·거리 그대로다 (실제 자리가 반 뼘 달라도)
    const mid = regattaSummary(regatta({
      rank: 1, target: { name: '추격자', gap: 0, ahead: false }, placing: 2, placingTarget: { name: '추격자', gap: -1.4 },
    }), '헨리 스테디', false, EFFORT)
    expect(mid.line).toBe(`4척 가운데 <b>1위</b>로 달리던 중이었어요. ${EFFORT}`)
    expect(mid.versus).toEqual({ name: '추격자', gap: 0 })
    expect(mid.score).toBe(1)
  })
})

describe('스프린트 결투 요약', () => {
  it('결투가 한 번도 없었으면 저은 것만 알아봐 준다', () => {
    const s = duelSummary(duel(), false, EFFORT)
    expect(s.line).toBe(EFFORT)
    expect(s.title).toBeNull()
    expect(s.chip).toEqual({ tone: 'flat', glyph: '●', value: '0승 0패', label: '스프린트 결투' })
    expect(s.score).toBe(0)
  })

  it('한 번 치러 이겼으면 전승이라고 부풀리지 않는다', () => {
    const s = duelSummary(duel({ wins: 1, losses: 0 }), false, EFFORT)
    expect(s.line).toBe('첫 결투를 <b>이겼어요</b>! 도전자를 끝까지 앞세우지 않았어요.')
    expect(s.line).not.toContain('전승')
    expect(s.score).toBe(1)
  })

  it('전승이면 전승이라고 한다', () => {
    const s = duelSummary(duel({ wins: 5, losses: 0 }), true, EFFORT)
    expect(s.line).toBe('결투 <b>5전 전승</b>! 어떤 도전자도 앞세우지 않았어요.')
    expect(s.title).toBe('결투 5승!')
    expect(s.chip).toEqual({ tone: 'good', glyph: '▲', value: '5승 0패', label: '스프린트 결투' })
    expect(s.score).toBe(5)
  })

  it('이긴 쪽이 많으면 칭찬, 진 쪽이 많으면 다음에 해 볼 것 하나', () => {
    expect(duelSummary(duel({ wins: 4, losses: 3 }), true, EFFORT).line)
      .toBe('결투 <b>7번</b> 가운데 <b>4번</b> 이겼어요. 스프린트가 살아 있어요!')
    const behind = duelSummary(duel({ wins: 2, losses: 6 }), true, EFFORT)
    expect(behind.line).toBe('결투 <b>8번</b> 가운데 <b>2번</b> 이겼어요. 다음엔 출발 직후 열 스트로크를 더 세게 당겨 보세요.')
    expect(behind.chip.tone).toBe('flat')
    expect(behind.title).toBe('결투 2승!')
    expect(behind.score).toBe(2)
  })

  it('한 번도 못 이겼어도 꾸짖지 않는다', () => {
    const s = duelSummary(duel({ wins: 0, losses: 6 }), true, EFFORT)
    expect(s.line).toBe(`도전자 <b>6명</b>과 맞붙었어요. ${EFFORT}`)
    expect(s.title).toBeNull()
    expect(s.score).toBe(0)
  })

  it('중간에 그만둔 날에는 제목을 바꾸지 않는다', () => {
    expect(duelSummary(duel({ wins: 2, losses: 0 }), false, EFFORT).title).toBeNull()
  })

  it('거리 칩은 없다 — 결투의 점수는 전적이다', () => {
    expect(duelSummary(duel({ wins: 2, losses: 1 }), true, EFFORT).versus).toBeNull()
  })
})

describe('레이스 중 한 줄', () => {
  it('레가타: 순위와 지금 겨루는 배 — 뒤처졌으면 그 배까지, 앞섰으면 그 배보다', () => {
    expect(regattaLine(regatta({ rank: 3, target: { name: '돌풍', gap: -7.6, ahead: true } }))).toBe('3위 / 4 · 돌풍까지 8m')
    expect(regattaLine(regatta({ rank: 1, target: { name: '메트로놈', gap: 4.2, ahead: false } }))).toBe('1위 / 4 · 메트로놈보다 4m 앞')
  })

  it('레가타: 앞뒤는 순위 판정을 따른다 — 이력 폭 안에서 거리가 0으로 눌려도 순위와 같은 말을 한다', () => {
    expect(regattaLine(regatta({ rank: 2, target: { name: '추격자', gap: 0, ahead: true } }))).toBe('2위 / 4 · 추격자까지 0m')
    expect(regattaLine(regatta({ rank: 1, target: { name: '추격자', gap: 0, ahead: false } }))).toBe('1위 / 4 · 추격자보다 0m 앞')
  })

  it('레가타: 결승선을 지난 뒤(연장)에는 들어온 순위만 말한다', () => {
    expect(regattaLine(regatta({ rank: 2, finished: true, target: { name: '돌풍', gap: 6, ahead: false } }))).toBe('2위로 골인 · 여기부터는 보너스')
  })

  it('결투: 쉬는 동안엔 다음 도전까지 남은 시간과 전적', () => {
    expect(duelLine(duel({ countdown: 72.4, wins: 2, losses: 1 }))).toBe('다음 도전자까지 01:12 · 2승 1패')
    expect(duelLine(duel({ state: 'leave', countdown: 95, wins: 1, losses: 0 }))).toBe('다음 도전자까지 01:35 · 1승 0패')
    expect(duelLine(duel({ countdown: null, wins: 3, losses: 4 }))).toBe('남은 결투 없음 · 3승 4패')
  })

  it('결투: 올라오는 동안엔 출발까지, 결투 중엔 남은 시간과 거리', () => {
    expect(duelLine(duel({ state: 'ready', name: '강바람', countdown: 3.2 }))).toBe('‘강바람’ 도전! 4초 뒤 출발')
    expect(duelLine(duel({ state: 'go', name: '강바람', countdown: 22.5, gap: 2.6 }))).toBe('결투 23초 남음 · 3m 앞')
    expect(duelLine(duel({ state: 'go', name: '강바람', countdown: 0.4, gap: -1.2 }))).toBe('결투 1초 남음 · 1m 뒤')
  })
})
