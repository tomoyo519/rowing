/**
 * 로잉 전 운동 화면의 졸라맨 — 지금 하는 동작을 옆에서 본 모습으로 따라 한다.
 *
 * 좌표는 100×100 상자(바닥 y=88), 오른쪽을 보고 선다. 관절은 각도와 뼈 길이로 놓는다 — 자세를 섞어도 팔다리가 늘어나지 않는다.
 * 횟수 운동은 한 번(phase 0→1)에 내려갔다 올라오고, 소리가 나는 순간(phase 1)에 처음 자세로 돌아와 있다.
 * 버티기 운동은 자세를 잡고 숨만 쉰다.
 */
export type Pt = readonly [number, number]
export interface FigurePose {
  head: Pt
  neck: Pt
  hip: Pt
  /** 팔 둘: [팔꿈치, 손] */
  arms: readonly [readonly [Pt, Pt], readonly [Pt, Pt]]
  /** 다리 둘: [무릎, 발목] */
  legs: readonly [readonly [Pt, Pt], readonly [Pt, Pt]]
  /** 보는 쪽: 1 오른쪽(기본), -1 왼쪽 — 발끝·얼굴 방향을 정한다 */
  facing?: 1 | -1
  /** 손에 든 것 — 아령 운동 */
  prop?: 'dumbbell'
  /** 등을 기댄 벽의 x 자리 — 월 싯 */
  wallX?: number
}

export const FLOOR_Y = 88
const TORSO = 26
const THIGH = 20
const SHIN = 20
const ARM = 12
const HEAD = 8

const rad = (deg: number) => (deg * Math.PI) / 180
/** from에서 deg 방향(0=오른쪽, 90=위)으로 len만큼 */
const at = (from: Pt, deg: number, len: number): Pt => [from[0] + Math.cos(rad(deg)) * len, from[1] - Math.sin(rad(deg)) * len]
const lerp = (a: number, b: number, t: number) => a + (b - a) * t
const mid = (a: Pt, b: Pt, t = 0.5): Pt => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]
const smooth = (t: number) => t * t * (3 - 2 * t)
/**
 * 0→1→0. 사람은 기계처럼 같은 빠르기로 오르내리지 않는다 — 천천히 내려가(55%) 아래에서 아주 잠깐 머물고(8%) 힘줘서 올라온다.
 */
const thereAndBack = (phase: number) => {
  if (phase < 0.55) return smooth(phase / 0.55)
  if (phase < 0.63) return 1
  return 1 - smooth((phase - 0.63) / 0.37)
}
const limb = (from: Pt, deg1: number, len1: number, deg2: number, len2: number): readonly [Pt, Pt] => {
  const a = at(from, deg1, len1)
  return [a, at(a, deg2, len2)]
}
const mirror = (p: Pt): Pt => [100 - p[0], p[1]]
const mirrorPose = (f: FigurePose): FigurePose => ({
  facing: -1, prop: f.prop,
  head: mirror(f.head), neck: mirror(f.neck), hip: mirror(f.hip),
  arms: [[mirror(f.arms[0][0]), mirror(f.arms[0][1])], [mirror(f.arms[1][0]), mirror(f.arms[1][1])]],
  legs: [[mirror(f.legs[0][0]), mirror(f.legs[0][1])], [mirror(f.legs[1][0]), mirror(f.legs[1][1])]],
})

/**
 * 두 마디 관절(허벅지+정강이, 위팔+아래팔)의 가운데 관절 자리. 닿지 않는 거리면 곧게 편다.
 * @param bend +1이면 from→to를 보는 방향의 왼쪽(화면에서는 위·앞)으로, -1이면 반대로 굽는다
 */
export function ik(from: Pt, to: Pt, l1: number, l2: number, bend: 1 | -1): Pt {
  const dx = to[0] - from[0], dy = to[1] - from[1]
  const d = Math.max(1e-6, Math.min(l1 + l2 - 1e-6, Math.hypot(dx, dy)))
  const a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a))
  const ux = dx / Math.hypot(dx, dy || 1e-9), uy = dy / Math.hypot(dx, dy || 1e-9)
  return [from[0] + ux * a + uy * h * bend, from[1] + uy * a - ux * h * bend]
}
const leg = (hip: Pt, ankle: Pt, bend: 1 | -1 = 1): readonly [Pt, Pt] => [ik(hip, ankle, THIGH, SHIN, bend), ankle]
const arm2 = (neck: Pt, hand: Pt, bend: 1 | -1 = -1): readonly [Pt, Pt] => [ik(neck, hand, ARM, ARM, bend), hand]
const mixPt = (a: Pt, b: Pt, t: number): Pt => mid(a, b, t)
/**
 * 두 자세 사이 (버피처럼 자세를 이어 붙일 때). 몸통과 손발 끝만 섞고 무릎·팔꿈치는 다시 구한다 —
 * 관절까지 그대로 섞으면 중간에 팔다리가 짧아진다.
 */
function mix(a: FigurePose, b: FigurePose, t: number): FigurePose {
  const neck = mixPt(a.neck, b.neck, t), hip = mixPt(a.hip, b.hip, t)
  const legOf = (i: 0 | 1): readonly [Pt, Pt] => {
    const ankle = mixPt(a.legs[i][1], b.legs[i][1], t)
    const knee = ik(hip, ankle, THIGH, SHIN, 1)
    return [[knee[0], Math.min(FLOOR_Y, knee[1])], ankle]
  }
  const armOf = (i: 0 | 1): readonly [Pt, Pt] => arm2(neck, mixPt(a.arms[i][1], b.arms[i][1], t), -1)
  return { head: mixPt(a.head, b.head, t), neck, hip, arms: [armOf(0), armOf(1)], legs: [legOf(0), legOf(1)] }
}
const lift = (f: FigurePose, dy: number): FigurePose => {
  const m = (q: Pt): Pt => [q[0], q[1] - dy]
  return { ...f, head: m(f.head), neck: m(f.neck), hip: m(f.hip), arms: [[m(f.arms[0][0]), m(f.arms[0][1])], [m(f.arms[1][0]), m(f.arms[1][1])]], legs: [[m(f.legs[0][0]), m(f.legs[0][1])], [m(f.legs[1][0]), m(f.legs[1][1])]] }
}

// ── 추가 운동: 하체 ─────────────────────────────────────────
/** @param side 0이면 앞다리가 가까운 쪽, 1이면 먼 쪽 — 좌우를 번갈아 한다 */
function lunge(s: number, side: number): FigurePose {
  const hip: Pt = [47, lerp(49.5, 63, s)]
  const front = leg(hip, [64, FLOOR_Y], 1)
  const back = leg(hip, [30, FLOOR_Y - 2], 1)
  const neck = at(hip, 88, TORSO)
  const hand: Pt = [hip[0] + 3, hip[1] - 2]
  const a = arm2(neck, hand, -1)
  return { head: at(neck, 88, HEAD), neck, hip, arms: [a, a], legs: side % 2 ? [back, front] : [front, back] }
}

function gluteBridge(s: number): FigurePose {
  const neck: Pt = [22, FLOOR_Y - 2]
  const up = lerp(0, 17, s)
  const hip: Pt = [neck[0] + Math.sqrt(TORSO * TORSO - up * up), FLOOR_Y - 2 - up]
  const l = leg(hip, [68, FLOOR_Y], 1)
  const a: readonly [Pt, Pt] = [[neck[0] + ARM, FLOOR_Y], [neck[0] + ARM * 2, FLOOR_Y]]
  return { head: [neck[0] - HEAD, FLOOR_Y - 3], neck, hip, arms: [a, a], legs: [l, l] }
}

function calfRaise(s: number): FigurePose {
  const f = lift(standing(0), 4.5 * s)
  // 손은 허리에
  const a = arm2(f.neck, [f.hip[0] + 3, f.hip[1] - 3], -1)
  return { ...f, arms: [a, a] }
}

function wallSit(breath: number): FigurePose {
  const hip: Pt = [40, FLOOR_Y - SHIN + breath * 0.3]
  const knee: Pt = [hip[0] + THIGH, hip[1]]
  const l: readonly [Pt, Pt] = [knee, [knee[0], FLOOR_Y]]
  const neck = at(hip, 90, TORSO)
  const a = arm2(neck, [knee[0] - 4, knee[1] - 3], -1)
  return { head: at(neck, 90, HEAD), neck, hip, arms: [a, a], legs: [l, l], wallX: hip[0] - 4.5 }
}

// ── 추가 운동: 상체·전신 ────────────────────────────────────
function pushUp(s: number): FigurePose {
  const foot: Pt = [8, FLOOR_Y]
  const hand: Pt = [72, FLOOR_Y]
  const neck: Pt = [70, lerp(FLOOR_Y - ARM * 2 + 0.5, FLOOR_Y - 7, s)]
  // 발끝부터 어깨까지 일직선
  const hip = mid(foot, neck, (THIGH + SHIN) / (THIGH + SHIN + TORSO))
  const knee = mid(foot, hip)
  // 팔꿈치는 뒤(발 쪽)로 접힌다
  const a = arm2(neck, hand, -1)
  return { head: at(neck, 18, HEAD), neck, hip, arms: [a, a], legs: [[knee, foot], [knee, foot]] }
}

function superman(s: number): FigurePose {
  const hip: Pt = [48, FLOOR_Y - 3]
  const up = lerp(2, 17, s)
  const neck = at(hip, up, TORSO)
  const a = limb(neck, up + 6, ARM, up + 8, ARM)
  const lg = limb(hip, 180 - lerp(0, 13, s), THIGH, 180 - lerp(0, 15, s), SHIN)
  return { head: at(neck, up + 10, HEAD), neck, hip, arms: [a, a], legs: [lg, lg] }
}

/** @param drive 0~1: 가까운 쪽 무릎이 가슴으로 온 정도 (먼 쪽은 반대) */
function mountainClimber(drive: number): FigurePose {
  const hand: Pt = [70, FLOOR_Y]
  const neck: Pt = [68, FLOOR_Y - ARM * 2 + 0.5]
  const hip: Pt = [43, 66]
  const a = arm2(neck, hand, 1)
  const deg = (r: number) => (r * 180) / Math.PI
  // 뻗은 다리는 발끝이 바닥에 닿는 각도, 당긴 다리는 무릎이 가슴 쪽으로
  const back = 180 + deg(Math.asin((FLOOR_Y - hip[1]) / (THIGH + SHIN)))
  const one = (t: number): readonly [Pt, Pt] => {
    const knee = at(hip, lerp(back, 325, t), THIGH)
    // 발은 바닥을 스치듯 — 가운데에서 살짝 뜬다
    const drop = Math.max(0, Math.min(SHIN, FLOOR_Y - 4 * Math.sin(Math.PI * t) - knee[1]))
    return [knee, at(knee, 180 + deg(Math.asin(drop / SHIN)), SHIN)]
  }
  return { head: at(neck, 18, HEAD), neck, hip, arms: [a, a], legs: [one(drive), one(1 - drive)] }
}

/** 앞에서 본 모습 — 팔다리를 좌우로 벌린다 */
function jumpingJack(s: number): FigurePose {
  const hop = Math.sin(Math.PI * Math.min(1, s * 1.2)) * 2.5
  const hip: Pt = [50, FLOOR_Y - 39 - hop]
  const neck = at(hip, 90, TORSO)
  const spread = lerp(3, 15, s)
  const armAt = lerp(-78, 40, s)
  const l = (dir: 1 | -1): readonly [Pt, Pt] => leg(hip, [50 + dir * spread, FLOOR_Y - hop], dir)
  const a = (dir: 1 | -1): readonly [Pt, Pt] => limb(neck, dir > 0 ? armAt : 180 - armAt, ARM, dir > 0 ? armAt + 8 : 172 - armAt, ARM)
  return { head: at(neck, 90, HEAD), neck, hip, arms: [a(1), a(-1)], legs: [l(1), l(-1)] }
}

/** 선다 → 앉는다 → 다리를 뻗는다 → 당긴다 → 뛴다. phase를 그대로 쓴다 */
function burpee(p: number): FigurePose {
  const stand = standing(0), crouch = squat(1), plankUp = pushUp(0)
  if (p >= 0.4 && p < 0.5) return mix(plankUp, plankUp, 0)
  if (p < 0.2) return mix(stand, crouch, smooth(p / 0.2))
  if (p < 0.4) return mix(crouch, plankUp, smooth((p - 0.2) / 0.2))
  if (p < 0.7) return mix(plankUp, crouch, smooth((p - 0.5) / 0.2))
  const t = (p - 0.7) / 0.3
  const up = mix(crouch, stand, smooth(Math.min(1, t * 1.6)))
  // 일어나며 뛴다 — 팔은 머리 위로
  const jump = Math.sin(Math.PI * t) * 3
  const reach = limb(up.neck, lerp(-84, 35, Math.sin(Math.PI * t)), ARM, lerp(-88, 45, Math.sin(Math.PI * t)), ARM)
  return lift({ ...up, arms: [reach, reach] }, jump)
}

// ── 추가 운동: 아령 ─────────────────────────────────────────
function gobletSquat(s: number): FigurePose {
  const f = squat(s)
  const hand = at(f.neck, lerp(-60, -30, s), 9)
  const a = arm2(f.neck, hand, -1)
  return { ...f, arms: [a, a], prop: 'dumbbell' }
}

function dbRow(s: number): FigurePose {
  const foot: Pt = [46, FLOOR_Y]
  const knee = at(foot, 80, SHIN)
  const hip = at(knee, 112, THIGH)
  const neck = at(hip, 28, TORSO)
  const hand: Pt = [neck[0] - lerp(1, 9, s), neck[1] + lerp(ARM * 2 - 0.5, 9, s)]
  const a = arm2(neck, hand, 1)
  return { head: at(neck, 20, HEAD), neck, hip, arms: [a, a], legs: [[knee, foot], [knee, foot]], prop: 'dumbbell' }
}

function dbPress(s: number): FigurePose {
  const f = standing(0)
  const a = limb(f.neck, lerp(-62, 32, s), ARM, lerp(84, 78, s), ARM)
  return { ...f, arms: [a, a], prop: 'dumbbell' }
}

function dbCurl(s: number): FigurePose {
  const f = standing(0)
  const a = limb(f.neck, -86, ARM, lerp(-84, 72, s), ARM)
  return { ...f, arms: [a, a], prop: 'dumbbell' }
}

function dbDeadlift(s: number): FigurePose {
  const foot: Pt = [50, FLOOR_Y]
  const knee = at(foot, lerp(90, 82, s), SHIN)
  const hip = at(knee, lerp(90, 118, s), THIGH)
  const lean = lerp(90, 24, s)
  const neck = at(hip, lean, TORSO)
  const a = limb(neck, -90, ARM, -90, ARM)
  return { head: at(neck, lean - 4 * s, HEAD), neck, hip, arms: [a, a], legs: [[knee, foot], [knee, foot]], prop: 'dumbbell' }
}

function standing(breath: number): FigurePose {
  const foot: Pt = [50, FLOOR_Y]
  const knee = at(foot, 90, SHIN)
  const hip = at(knee, 90, THIGH)
  const neck = at(hip, 90, TORSO - breath)
  const arm = limb(neck, -84, ARM, -88, ARM)
  return { head: at(neck, 90, HEAD), neck, hip, arms: [arm, arm], legs: [[knee, foot], [knee, foot]] }
}

function squat(s: number): FigurePose {
  const foot: Pt = [52, FLOOR_Y]
  const knee = at(foot, lerp(90, 56, s), SHIN)
  const hip = at(knee, lerp(90, 176, s), THIGH)
  const lean = lerp(90, 60, s)
  const neck = at(hip, lean, TORSO)
  // 내려가면서 팔을 앞으로 뻗어 균형을 잡는다
  const a = lerp(-84, 4, s)
  const arm = limb(neck, a, ARM, a, ARM)
  return { head: at(neck, lean, HEAD), neck, hip, arms: [arm, arm], legs: [[knee, foot], [knee, foot]] }
}

function plank(breath: number): FigurePose {
  const foot: Pt = [16, FLOOR_Y]
  const neck: Pt = [70, 66 + breath]
  const hip = mid(foot, neck, 0.52)
  const knee = mid(foot, hip)
  const elbow: Pt = [70, FLOOR_Y]
  const hand: Pt = [70 + ARM, FLOOR_Y]
  return { head: at(neck, 22, HEAD), neck, hip, arms: [[elbow, hand], [elbow, hand]], legs: [[knee, foot], [knee, foot]] }
}

function sidePlank(breath: number): FigurePose {
  const foot: Pt = [16, FLOOR_Y]
  const neck: Pt = [68, 58 + breath]
  const hip = mid(foot, neck, 0.52)
  const knee = mid(foot, hip)
  const elbow: Pt = [68, FLOOR_Y - 12]
  const down: readonly [Pt, Pt] = [elbow, [68 + ARM, FLOOR_Y]]
  // 위쪽 팔은 하늘로
  const up = limb(neck, 92, ARM, 92, ARM)
  return { head: at(neck, 30, HEAD), neck, hip, arms: [down, up], legs: [[knee, foot], [knee, foot]] }
}

function crunch(s: number): FigurePose {
  const hip: Pt = [56, FLOOR_Y - 1]
  const leg = limb(hip, 58, THIGH, -62, SHIN)
  const ang = lerp(180, 148, s)
  const neck = at(hip, ang, TORSO)
  const head = at(neck, ang - 8 * s, HEAD)
  // 손은 머리 뒤에
  const arm: readonly [Pt, Pt] = [at(neck, ang - 78, ARM * 0.8), head]
  return { head, neck, hip, arms: [arm, arm], legs: [leg, leg] }
}

function legRaise(s: number): FigurePose {
  const hip: Pt = [48, FLOOR_Y - 1]
  const neck = at(hip, 180, TORSO)
  const a = lerp(6, 86, s)
  const leg = limb(hip, a, THIGH, a, SHIN)
  const arm: readonly [Pt, Pt] = [[neck[0] + ARM, FLOOR_Y], [neck[0] + ARM * 2, FLOOR_Y]]
  return { head: at(neck, 176, HEAD), neck, hip, arms: [arm, arm], legs: [leg, leg] }
}

/** @param swing -1(뒤쪽)~+1(앞쪽). 몸통을 돌리는 것은 옆에서 보면 손이 앞뒤로 오가는 것으로 보인다 */
function twist(swing: number): FigurePose {
  const hip: Pt = [46, FLOOR_Y - 1]
  const neck = at(hip, 122, TORSO)
  const leg = limb(hip, 38, THIGH, -18, SHIN)
  const hand: Pt = [hip[0] + 5 + swing * 16, FLOOR_Y - 19]
  const elbow = mid(neck, hand, 0.5)
  const arm: readonly [Pt, Pt] = [[elbow[0], elbow[1] + 3], hand]
  return { head: at(neck, 118, HEAD), neck, hip, arms: [arm, arm], legs: [leg, leg] }
}

function birdDog(s: number): FigurePose {
  const hip: Pt = [44, FLOOR_Y - THIGH - 1]
  const neck = at(hip, 4, TORSO)
  // 짚은 손은 어깨 바로 아래 바닥에
  const palm: Pt = [neck[0], FLOOR_Y]
  const support: readonly [Pt, Pt] = [mid(neck, palm), palm]
  // 반대쪽 팔은 앞으로, 다리는 뒤로 길게
  const a = lerp(-90, 6, s)
  const out = limb(neck, a, ARM, a, ARM)
  // 짚고 있을 때는 손바닥이 바닥에 — 뻗으면서 떨어진다
  const hand = mid(palm, out[1], s)
  const reach: readonly [Pt, Pt] = [mid(support[0], out[0], s), [hand[0], Math.min(FLOOR_Y, hand[1])]]
  const knee = at(hip, -90, THIGH)
  const kneel: readonly [Pt, Pt] = [knee, [knee[0] - SHIN, FLOOR_Y]]
  const back = limb(hip, lerp(270, 182, s), THIGH, 180, SHIN)
  return { head: at(neck, 24, HEAD), neck, hip, arms: [support, reach], legs: [kneel, back] }
}

/**
 * 지금 자세.
 * @param id    동작 id (prep.ts의 PrepStep.id). 모르는 id·휴식은 서 있는 자세
 * @param phase 횟수 운동의 한 번 안에서의 진행 0~1
 * @param count 지금까지 센 횟수 — 좌우를 번갈아 하는 동작(러시안 트위스트)이 방향을 정한다
 * @param time  흐른 시간(초) — 버티기·휴식의 숨쉬기
 */
export function figurePose(id: string | null, phase: number, count: number, time: number): FigurePose {
  const p = Math.max(0, Math.min(1, phase))
  const breath = Math.sin(time * 2.2) * 0.7
  switch (id) {
    case 'squat': return squat(thereAndBack(p))
    case 'crunch': return crunch(thereAndBack(p))
    case 'leg-raise': return legRaise(thereAndBack(p))
    // 한 번 셀 때마다 반대쪽 끝에 닿는다
    case 'twist': return twist(Math.cos(Math.PI * (count + p)))
    case 'bird-dog': return birdDog(thereAndBack(p))
    case 'plank': return plank(breath)
    case 'side-plank-l': return sidePlank(breath)
    case 'side-plank-r': return mirrorPose(sidePlank(breath))
    // 추가 운동
    case 'lunge': return lunge(thereAndBack(p), count)
    case 'glute-bridge': return gluteBridge(thereAndBack(p))
    case 'calf-raise': return calfRaise(thereAndBack(p))
    case 'wall-sit': return wallSit(breath)
    case 'push-up': return pushUp(thereAndBack(p))
    case 'superman': return superman(thereAndBack(p))
    // 한 번 셀 때마다 다리가 바뀐다
    case 'mountain-climber': return mountainClimber((1 + Math.cos(Math.PI * (count + p))) / 2)
    case 'jumping-jack': return jumpingJack((1 - Math.cos(2 * Math.PI * p)) / 2)
    case 'burpee': return burpee(p)
    case 'db-goblet-squat': return gobletSquat(thereAndBack(p))
    case 'db-row': return dbRow(thereAndBack(p))
    case 'db-press': return dbPress(thereAndBack(p))
    case 'db-curl': return dbCurl(thereAndBack(p))
    case 'db-deadlift': return dbDeadlift(thereAndBack(p))
    default: return standing(breath)
  }
}

const f = (n: number) => n.toFixed(1)
const SVG_NS = 'http://www.w3.org/2000/svg'
const seg = (a: Pt, b: Pt, t0: number, t1: number) => `M${f(lerp(a[0], b[0], t0))} ${f(lerp(a[1], b[1], t0))}L${f(lerp(a[0], b[0], t1))} ${f(lerp(a[1], b[1], t1))}`
const unit = (a: Pt, b: Pt): Pt => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [(b[0] - a[0]) / d, (b[1] - a[1]) / d] }

/** 발: 발목에서 발끝까지. 정강이에 직각으로, 보는 쪽으로 뻗는다 — 바닥 아래로는 내려가지 않는다 */
export function footTip(knee: Pt, ankle: Pt, facing: 1 | -1): Pt {
  const [dx, dy] = unit(knee, ankle)
  return [ankle[0] + dy * 5.2 * facing, Math.min(FLOOR_Y, ankle[1] - dx * 5.2 * facing)]
}

type Part = 'skin' | 'shirt' | 'shorts' | 'shoe' | 'hair'
interface Stroke { el: SVGPathElement }

/**
 * SVG(#prep-fig)에 사람 모양으로 그린다 — 굵기가 다른 팔다리, 티셔츠·반바지·운동화, 머리카락과 눈, 바닥 그림자.
 * 뒤쪽 팔다리는 어둡게 깔아 앞뒤가 읽힌다. 요소는 처음 한 번 만들고 매 프레임 좌표만 바꾼다.
 */
export class PrepFigure {
  private last = ''
  private parts: Record<string, Stroke> = {}
  private shadow: SVGEllipseElement | null = null
  private hair: SVGCircleElement | null = null
  private face: SVGCircleElement | null = null
  private eye: SVGCircleElement | null = null
  private bells: SVGPathElement[] = []
  private wall: SVGPathElement | null = null

  constructor(private readonly root: SVGSVGElement | null) {
    if (!root) return
    for (const old of [...root.querySelectorAll('.far, .near, .head, .body')]) old.remove()
    const g = document.createElementNS(SVG_NS, 'g')
    g.setAttribute('class', 'body')
    this.shadow = document.createElementNS(SVG_NS, 'ellipse')
    this.shadow.setAttribute('class', 'shadow')
    g.append(this.shadow)
    this.wall = document.createElementNS(SVG_NS, 'path')
    this.wall.setAttribute('class', 'wall')
    g.append(this.wall)
    const stroke = (name: string, part: Part, width: number, far = false) => {
      const el = document.createElementNS(SVG_NS, 'path')
      el.setAttribute('class', `p-${part}${far ? ' is-far' : ''}`)
      el.setAttribute('stroke-width', String(width))
      g.append(el)
      this.parts[name] = { el }
    }
    // 뒤에서 앞으로 쌓는다
    for (const side of ['far', 'near'] as const) {
      const far = side === 'far'
      if (!far) { stroke('neck', 'skin', 3.6); stroke('torso', 'shirt', 10); stroke('hips', 'shorts', 9.4) }
      if (far) stroke(`${side}-upper`, 'skin', 4.6, far), stroke(`${side}-sleeve`, 'shirt', 5.2, far), stroke(`${side}-fore`, 'skin', 4, far)
      stroke(`${side}-thigh`, 'skin', 7, far); stroke(`${side}-shorts`, 'shorts', 7.8, far)
      stroke(`${side}-shin`, 'skin', 5.4, far); stroke(`${side}-foot`, 'shoe', 4.4, far)
      if (far) this.bells.push(this.bell(g, true))
      if (!far) {
        this.hair = document.createElementNS(SVG_NS, 'circle'); this.hair.setAttribute('class', 'p-hair-fill'); this.hair.setAttribute('r', '6.1')
        this.face = document.createElementNS(SVG_NS, 'circle'); this.face.setAttribute('class', 'p-skin-fill'); this.face.setAttribute('r', '5.3')
        this.eye = document.createElementNS(SVG_NS, 'circle'); this.eye.setAttribute('class', 'p-eye'); this.eye.setAttribute('r', '0.75')
        g.append(this.hair, this.face, this.eye)
        stroke(`${side}-upper`, 'skin', 4.6); stroke(`${side}-sleeve`, 'shirt', 5.2); stroke(`${side}-fore`, 'skin', 4)
        this.bells.unshift(this.bell(g, false))
      }
    }
    root.append(g)
  }

  /** 아령 — 손에 쥔 짧은 봉과 양끝의 추 */
  private bell(g: SVGGElement, far: boolean): SVGPathElement {
    const el = document.createElementNS(SVG_NS, 'path')
    el.setAttribute('class', `p-bell${far ? ' is-far' : ''}`)
    g.append(el)
    return el
  }

  private set(name: string, d: string) { this.parts[name]?.el.setAttribute('d', d) }

  draw(pose: FigurePose) {
    if (!this.root) return
    const key = JSON.stringify(pose, (_k, v) => (typeof v === 'number' ? Math.round(v * 10) / 10 : v))
    if (key === this.last) return
    this.last = key
    const facing = pose.facing ?? 1
    const { neck, hip, head } = pose
    this.set('neck', seg(neck, head, 0, 0.6))
    this.set('torso', seg(neck, hip, 0.1, 0.8))
    this.set('hips', seg(neck, hip, 0.8, 1))
    ;(['near', 'far'] as const).forEach((side, i) => {
      const [elbow, hand] = pose.arms[i]!
      const [knee, ankle] = pose.legs[i]!
      this.set(`${side}-upper`, seg(neck, elbow, 0, 1))
      this.set(`${side}-sleeve`, seg(neck, elbow, 0, 0.5))
      this.set(`${side}-fore`, seg(elbow, hand, 0, 1))
      this.set(`${side}-thigh`, seg(hip, knee, 0, 1))
      this.set(`${side}-shorts`, seg(hip, knee, 0, 0.6))
      this.set(`${side}-shin`, seg(knee, ankle, 0, 1))
      const tip = footTip(knee, ankle, facing)
      this.set(`${side}-foot`, `M${f(ankle[0])} ${f(ankle[1])}L${f(tip[0])} ${f(tip[1])}`)
    })
    this.wall?.setAttribute('d', pose.wallX === undefined ? '' : `M${f(pose.wallX)} 4V${f(FLOOR_Y)}`)
    // 아령: 손 자리에 가로로. bells[0]이 가까운 손
    this.bells.forEach((el, i) => {
      const [hx, hy] = pose.arms[i]![1]
      el.setAttribute('d', pose.prop === 'dumbbell'
        ? `M${f(hx - 3.4)} ${f(hy)}h6.8M${f(hx - 3.4)} ${f(hy - 2.2)}v4.4M${f(hx + 3.4)} ${f(hy - 2.2)}v4.4`
        : '')
    })
    // 머리: 뒤통수 쪽에 머리카락이 남게 얼굴을 앞·아래로 조금 민다
    const [ux, uy] = unit(neck, head)              // 목→머리 (위쪽)
    const fwd: Pt = [-uy * facing, ux * facing]    // 얼굴이 향하는 쪽
    this.hair?.setAttribute('cx', f(head[0])); this.hair?.setAttribute('cy', f(head[1]))
    this.face?.setAttribute('cx', f(head[0] + fwd[0] * 1.2 - ux * 0.9)); this.face?.setAttribute('cy', f(head[1] + fwd[1] * 1.2 - uy * 0.9))
    this.eye?.setAttribute('cx', f(head[0] + fwd[0] * 3.6 + ux * 0.4)); this.eye?.setAttribute('cy', f(head[1] + fwd[1] * 3.6 + uy * 0.4))
    // 그림자: 몸이 낮고 길게 누울수록 넓어진다
    const xs = [head[0], hip[0], ...pose.legs.flat().map(p => p[0]), ...pose.arms.flat().map(p => p[0])]
    const lo = Math.min(...xs), hi = Math.max(...xs)
    this.shadow?.setAttribute('cx', f((lo + hi) / 2)); this.shadow?.setAttribute('cy', f(FLOOR_Y + 2.2))
    this.shadow?.setAttribute('rx', f(Math.max(9, (hi - lo) / 2 + 4))); this.shadow?.setAttribute('ry', '2.4')
  }
}
