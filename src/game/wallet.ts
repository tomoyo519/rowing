import type { RigColors } from '../three/rig'
import type { BoatShape } from '../three/boats'

/**
 * 코인 지갑과 해금 — 세션을 넘어가는 동기.
 *
 * 완주·거리·콤보·파워 구간·체크포인트·떼 건너기·심박 부스트로 코인을 모아 보트 모양과 보트 색, 노 색을 산다.
 * 지갑은 이 브라우저(localStorage)에 남는다. 기록처럼 브라우저 데이터를 지우면 함께 사라진다.
 *
 * 코인 규칙은 한곳(COIN_RULES)에 모아 둔다 — 요약 화면의 내역과 실제 적립이 어긋나지 않게 CoinLedger가 같은 상수를 쓴다.
 */
export const WALLET_KEY = 'makeRowing.wallet.v1'

export interface HullSkin {
  id: string
  label: string
  cost: number
  hull: string
  trim: string
}

export interface BladeSkin {
  id: string
  label: string
  cost: number
  blade: string
  oar: string
}

export interface BoatSkin {
  id: BoatShape
  label: string
  cost: number
}

/**
 * 보트 모양 (three/boats.ts). 첫 항목은 기본(무료)인 레이싱 셸이다.
 * 모양만 다르고 빠르기는 같다 — 사람·노·시트의 자리가 같아 젓는 동작도 그대로다.
 */
export const BOATS: readonly BoatSkin[] = [
  { id: 'shell', label: '레이싱 셸', cost: 0 },
  { id: 'skiff', label: '나무 보트', cost: 150 },
  { id: 'duck', label: '오리배', cost: 220 },
  { id: 'swan', label: '백조 보트', cost: 280 },
  { id: 'gondola', label: '곤돌라', cost: 340 },
  { id: 'viking', label: '바이킹선', cost: 420 },
  { id: 'dragon', label: '용선', cost: 500 },
]

/** 선체 색. 첫 항목은 기본(무료)이고 rig.ts의 COLORS_PLAYER와 같다 */
export const HULLS: readonly HullSkin[] = [
  { id: 'navy', label: '네이비', cost: 0, hull: '#112b40', trim: '#dce5e8' },
  { id: 'coral', label: '코랄', cost: 120, hull: '#c2412f', trim: '#f5e1d6' },
  { id: 'lemon', label: '레몬', cost: 140, hull: '#f0c030', trim: '#fff6cf' },
  { id: 'forest', label: '포레스트', cost: 160, hull: '#1f5a3a', trim: '#d8ead9' },
  { id: 'sunset', label: '선셋', cost: 200, hull: '#d97a2b', trim: '#ffe8c7' },
  { id: 'pearl', label: '펄 화이트', cost: 240, hull: '#eef1f3', trim: '#aebbc6' },
  { id: 'violet', label: '바이올렛', cost: 260, hull: '#4a2d82', trim: '#e3dcf7' },
  { id: 'carbon', label: '카본', cost: 320, hull: '#1a1d22', trim: '#9aa3ad' },
  { id: 'gold', label: '골드', cost: 500, hull: '#b8892e', trim: '#fff1c4' },
]

/** 노 색. 첫 항목은 기본(무료) */
export const BLADES: readonly BladeSkin[] = [
  { id: 'white', label: '화이트', cost: 0, blade: '#e8edef', oar: '#172737' },
  { id: 'red', label: '레드', cost: 80, blade: '#e2475a', oar: '#2a1b1e' },
  { id: 'teal', label: '틸', cost: 100, blade: '#35c2a5', oar: '#15302c' },
  { id: 'yellow', label: '옐로', cost: 120, blade: '#ffd166', oar: '#3a2e10' },
  { id: 'gold', label: '골드', cost: 300, blade: '#e0a33a', oar: '#4a3610' },
]

export const COIN_RULES = {
  /** 100m마다 1코인 (날씨 배율이 곱해진다) */
  perMeter: 1 / 100,
  completion: 50,
  zoneSuccess: 30,
  /** 페이스 보트보다 앞선 채 체크포인트를 지나면 */
  checkpointLead: 5,
  swans: 15,
  hrBoost: 20,
  combo: { 10: 5, 25: 10, 50: 20, 100: 50, 200: 100 } as Record<number, number>,
  /** 코스를 완주한 뒤 이어서 탄 10분마다 */
  extension: 15,
  /** 오늘의 도전을 완주하면 총액에 곱한다 */
  dailyMult: 1.5,
  /** 연속 출석 보너스: (연속일 − 1) × 10, 최대 50 */
  streakPerDay: 10,
  streakMax: 50,
} as const

export interface WalletState {
  coins: number
  /** 지금까지 번 코인 총액 (쓴 것 포함) */
  earned: number
  unlocked: string[]
  hull: string
  blade: string
  /** 보트 모양 (BOATS의 id) */
  shape: BoatShape
  /** 마지막으로 완주한 날 (YYYY-MM-DD, KST) */
  lastDay: string | null
  /** 연속 완주 일수 */
  streak: number
}

export function emptyWallet(): WalletState {
  return {
    coins: 0, earned: 0, unlocked: ['hull:navy', 'blade:white'], hull: 'navy', blade: 'white', shape: 'shell', lastDay: null, streak: 0,
  }
}

export function loadWallet(): WalletState {
  try {
    const raw = localStorage.getItem(WALLET_KEY)
    if (!raw) return emptyWallet()
    const parsed = JSON.parse(raw) as Partial<WalletState>
    const base = emptyWallet()
    return {
      coins: Number.isFinite(parsed.coins) ? Math.max(0, Math.floor(parsed.coins!)) : 0,
      earned: Number.isFinite(parsed.earned) ? Math.max(0, Math.floor(parsed.earned!)) : 0,
      unlocked: Array.isArray(parsed.unlocked) ? [...new Set([...base.unlocked, ...parsed.unlocked.filter(x => typeof x === 'string')])] : base.unlocked,
      hull: typeof parsed.hull === 'string' && HULLS.some(h => h.id === parsed.hull) ? parsed.hull : 'navy',
      blade: typeof parsed.blade === 'string' && BLADES.some(b => b.id === parsed.blade) ? parsed.blade : 'white',
      // 예전 지갑에는 모양이 없다 — 레이싱 셸로 읽는다
      shape: BOATS.find(b => b.id === parsed.shape)?.id ?? 'shell',
      lastDay: typeof parsed.lastDay === 'string' ? parsed.lastDay : null,
      streak: Number.isFinite(parsed.streak) ? Math.max(0, Math.floor(parsed.streak!)) : 0,
    }
  } catch {
    return emptyWallet()
  }
}

export function saveWallet(w: WalletState) {
  try { localStorage.setItem(WALLET_KEY, JSON.stringify(w)) } catch { /* 저장소 미지원 — 이번 세션만 */ }
}

/** 살 수 있는 것의 종류: 선체 색, 노 색, 보트 모양 */
export type SkinKind = 'hull' | 'blade' | 'shape'
export type SkinKey = `${SkinKind}:${string}`

export function skinKey(kind: SkinKind, id: string): SkinKey { return `${kind}:${id}` }

function skinItem(kind: SkinKind, id: string): { id: string; cost: number } | undefined {
  return kind === 'hull' ? HULLS.find(h => h.id === id) : kind === 'blade' ? BLADES.find(b => b.id === id) : BOATS.find(b => b.id === id)
}

/** 산 것, 그리고 값이 0인 기본(레이싱 셸처럼 예전 지갑에 해금 기록이 없는 것)은 열려 있다 */
export function isUnlocked(w: WalletState, kind: SkinKind, id: string) {
  return w.unlocked.includes(skinKey(kind, id)) || skinItem(kind, id)?.cost === 0
}

/** 살 수 있으면 산 뒤의 지갑을, 아니면 null. 이미 가진 건 그대로 돌려준다(선택만 바뀐다) */
export function buySkin(w: WalletState, kind: SkinKind, id: string): WalletState | null {
  const item = skinItem(kind, id)
  if (!item) return null
  if (isUnlocked(w, kind, id)) return selectSkin(w, kind, id)
  if (w.coins < item.cost) return null
  const next = { ...w, coins: w.coins - item.cost, unlocked: [...w.unlocked, skinKey(kind, id)] }
  return selectSkin(next, kind, id)
}

export function selectSkin(w: WalletState, kind: SkinKind, id: string): WalletState {
  if (!skinItem(kind, id) || !isUnlocked(w, kind, id)) return w
  return kind === 'hull' ? { ...w, hull: id } : kind === 'blade' ? { ...w, blade: id } : { ...w, shape: id as BoatShape }
}

/** 지갑의 선택을 리그에 입힌다 (선체 색·노 색·보트 모양). base는 기본 플레이어 색(COLORS_PLAYER) */
export function playerRigColors(w: Pick<WalletState, 'hull' | 'blade'> & { shape?: string }, base: RigColors): RigColors {
  const hull = HULLS.find(h => h.id === w.hull) ?? HULLS[0]!
  const blade = BLADES.find(b => b.id === w.blade) ?? BLADES[0]!
  const boat = BOATS.find(b => b.id === w.shape) ?? BOATS[0]!
  const colors: RigColors = { ...base, hull: hull.hull, trim: hull.trim, blade: blade.blade, oar: blade.oar }
  // 셸은 기본이라 적지 않는다 — 기본 지갑은 base와 똑같은 값이 된다
  if (boat.id !== 'shell') colors.shape = boat.id
  return colors
}

/** 코인을 더한다 (음수 불가) */
export function addCoins(w: WalletState, coins: number): WalletState {
  const c = Math.max(0, Math.floor(coins))
  return { ...w, coins: w.coins + c, earned: w.earned + c }
}

/** YYYY-MM-DD 하루 전 */
export function previousDay(dayKey: string): string {
  const d = new Date(`${dayKey}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - 1)
  return d.toISOString().slice(0, 10)
}

/**
 * 완주한 날을 찍고 연속 출석을 센다. 같은 날 두 번째 완주는 그대로다.
 * 돌려주는 bonus는 이번 완주에 붙는 출석 보너스 코인(지갑에는 아직 안 더해졌다).
 */
export function touchDay(w: WalletState, dayKey: string): { wallet: WalletState; streak: number; bonus: number; newDay: boolean } {
  if (w.lastDay === dayKey) return { wallet: w, streak: w.streak, bonus: 0, newDay: false }
  const streak = w.lastDay === previousDay(dayKey) ? w.streak + 1 : 1
  const bonus = Math.min(COIN_RULES.streakMax, Math.max(0, streak - 1) * COIN_RULES.streakPerDay)
  return { wallet: { ...w, lastDay: dayKey, streak }, streak, bonus, newDay: true }
}

export interface LedgerEntry {
  label: string
  coins: number
}

/** 한 세션의 코인 내역. 거리 코인은 소수로 쌓다가 내역에는 정수로 보인다 */
export class CoinLedger {
  private distanceCoins = 0
  private lastDistance: number | null = null
  readonly extras: LedgerEntry[] = []

  /** 매 프레임: 늘어난 거리에 날씨 배율을 곱해 쌓는다 */
  addDistance(distance: number, mult: number) {
    if (this.lastDistance === null) { this.lastDistance = distance; return }
    const gained = Math.max(0, distance - this.lastDistance)
    this.lastDistance = distance
    this.distanceCoins += gained * COIN_RULES.perMeter * Math.max(1, mult)
  }

  /** 달리지 않는 동안(대기·끊김) 거리 기준만 맞춘다 — 그 사이 늘어난 거리는 코인이 아니다 */
  mark(distance: number) { this.lastDistance = distance }

  add(label: string, coins: number) {
    if (coins <= 0) return
    const existing = this.extras.find(e => e.label === label)
    if (existing) existing.coins += coins
    else this.extras.push({ label, coins })
  }

  get distanceTotal() { return Math.floor(this.distanceCoins) }
  get total() { return this.distanceTotal + this.extras.reduce((a, e) => a + e.coins, 0) }

  /** 요약에 보여줄 내역 — 거리가 맨 앞 */
  entries(): LedgerEntry[] {
    const out: LedgerEntry[] = []
    if (this.distanceTotal > 0) out.push({ label: '거리', coins: this.distanceTotal })
    return [...out, ...this.extras]
  }

  reset() {
    this.distanceCoins = 0
    this.lastDistance = null
    this.extras.length = 0
  }
}
