/**
 * 레가타·스프린트 결투가 화면에서 하는 말 — 레이스 중 게이지 아래 한 줄, 그리고 요약 화면의 첫 줄·제목·칩·기록에 남길 점수.
 *
 * 끝난 직후엔 숫자보다 기분이 먼저다: 진 날에도 해낸 것부터 말하고, 중간에 그만둔 날에 '들어왔다'고 하지 않는다.
 * 순수 함수라 문구 규칙만 따로 테스트한다. 요약 문장은 HTML로 들어간다 (<b>만 쓴다 — 이름은 모두 코드 안의 상수다).
 */
import { particle, type DuelView, type RegattaView } from './modes'
import { formatClock } from './physics'

/**
 * 레이스 중 게이지 아래 한 줄 (레가타): 순위와 지금 겨루는 배. 앞뒤는 순위 판정(target.ahead)을 따른다 — 거리의 부호로 고르면
 * 이력 폭 안에서 순위와 다른 말을 한다. 결승선을 지난 뒤(연장)에는 들어온 순위만 말한다.
 */
export function regattaLine(r: RegattaView): string {
  if (r.finished) return `${r.rank}위로 골인 · 여기부터는 보너스`
  const d = Math.round(Math.abs(r.target.gap))
  const rival = r.target.ahead ? `${r.target.name}까지 ${d}m` : `${r.target.name}보다 ${d}m 앞`
  return `${r.rank}위 / ${r.size} · ${rival}`
}

/** 레이스 중 게이지 아래 한 줄 (스프린트 결투): 도전자가 오는 중인지, 결투가 몇 초 남았는지, 다음은 언제인지 */
export function duelLine(d: DuelView): string {
  const record = `${d.wins}승 ${d.losses}패`
  if (d.state === 'ready') return `‘${d.name}’ 도전! ${Math.ceil(d.countdown ?? 0)}초 뒤 출발`
  if (d.state === 'go') {
    const g = Math.round(Math.abs(d.gap))
    return `결투 ${Math.ceil(d.countdown ?? 0)}초 남음 · ${d.gap >= 0 ? `${g}m 앞` : `${g}m 뒤`}`
  }
  return d.countdown === null ? `남은 결투 없음 · ${record}` : `다음 도전자까지 ${formatClock(d.countdown)} · ${record}`
}

export interface ModeSummary {
  /** 요약 첫 줄 (HTML) */
  line: string
  /** 완주했을 때 '완주 성공!' 대신 쓸 제목. 없으면 null */
  title: string | null
  /** 점수 칩 — 글리프와 글자가 뜻을 나르고 색(tone)은 거든다 */
  chip: { tone: 'good' | 'flat'; glyph: '▲' | '●'; value: string; label: string }
  /** 거리 칩 (레가타): 첫 줄이 말한 그 배와의 거리 (m, +면 내가 앞). 없으면 null */
  versus: { name: string; gap: number } | null
  /** 기록(SessionRecord.modeScore)에 남길 점수 — 레가타: 순위, 결투: 이긴 횟수 */
  score: number
}

/**
 * @param courseName 코스 이름
 * @param completed  코스를 끝까지 탔는지 — 중간에 그만뒀으면 그때의 순위일 뿐이다
 * @param effort     저은 시간·거리를 알아봐 주는 공통 문장 (HTML)
 */
export function regattaSummary(r: RegattaView, courseName: string, completed: boolean, effort: string): ModeSummary {
  // 완주했으면 결승선을 지난 순간의 실제 자리로 말한다. 레이스 중의 순위는 나란히 갈 때 떨리지 않게 이력(2m)을 두고 매겨서,
  // 반 뼘 차 승부에서는 실제와 다를 수 있다 — 1m 뒤져 들어온 사람에게 '우승'이라고 하거나 그 순위를 기록에 남기면 안 된다.
  // 중간에 그만뒀으면 그때 화면에 보이던 순위 그대로다
  const rank = completed ? r.placing : r.rank
  const target = completed ? r.placingTarget : r.target
  const name = target.name
  const d = Math.round(Math.abs(target.gap))
  const won = rank === 1
  // 한때 더 높은 순위에 있었으면 그것부터 알아봐 준다
  const best = r.bestRank < rank ? ` 한때 <b>${r.bestRank}위</b>까지 올랐어요.` : ''
  // 1m도 안 되는 차이를 '0m'라고 하지 않는다
  const behind = d >= 1 ? `앞 배 ‘${name}’까지 <b>${d}m</b>.` : `앞 배 ‘${name}’${particle(name, '과', '와')} 간발의 차였어요.`
  const line = !completed
    ? `${r.size}척 가운데 <b>${rank}위</b>로 달리던 중이었어요.${best} ${effort}`
    : won
      ? `<b>${courseName}</b> 레가타 <b>우승</b>! 2위 ‘${name}’${particle(name, '을', '를')} ${d >= 1 ? `<b>${d}m</b> 차로` : '간발의 차로'} 따돌렸어요.`
      : rank < r.size
        ? `${r.size}척 가운데 <b>${rank}위</b>로 들어왔어요. ${behind}${best} 다음엔 한 척 더 제칠 수 있어요.`
        : `<b>${rank}위</b>로 들어왔어요. ${behind}${best} ${effort}`
  return {
    line,
    title: completed && won ? '레가타 우승!' : null,
    chip: { tone: won ? 'good' : 'flat', glyph: won ? '▲' : '●', value: `${rank}위`, label: `${r.size}척 가운데` },
    versus: { name, gap: target.gap },
    score: rank,
  }
}

/**
 * @param completed 코스를 끝까지 탔는지
 * @param effort    저은 시간·거리를 알아봐 주는 공통 문장 (HTML)
 */
export function duelSummary(d: DuelView, completed: boolean, effort: string): ModeSummary {
  const total = d.wins + d.losses
  const line = total === 0
    ? effort
    : d.losses === 0
      ? (total === 1 ? '첫 결투를 <b>이겼어요</b>! 도전자를 끝까지 앞세우지 않았어요.' : `결투 <b>${total}전 전승</b>! 어떤 도전자도 앞세우지 않았어요.`)
      : d.wins === 0
        ? `도전자 <b>${total}명</b>과 맞붙었어요. ${effort}`
        : `결투 <b>${total}번</b> 가운데 <b>${d.wins}번</b> 이겼어요. ${d.wins >= d.losses ? '스프린트가 살아 있어요!' : '다음엔 출발 직후 열 스트로크를 더 세게 당겨 보세요.'}`
  const ahead = d.wins > d.losses
  return {
    line,
    title: completed && d.wins > 0 ? `결투 ${d.wins}승!` : null,
    chip: { tone: ahead ? 'good' : 'flat', glyph: ahead ? '▲' : '●', value: `${d.wins}승 ${d.losses}패`, label: '스프린트 결투' },
    versus: null,
    score: d.wins,
  }
}
