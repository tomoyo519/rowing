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
  /** 다리 둘: [무릎, 발] */
  legs: readonly [readonly [Pt, Pt], readonly [Pt, Pt]]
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
/** 0→1→0. 한 번의 동작이 부드럽게 갔다 온다 */
const thereAndBack = (phase: number) => (1 - Math.cos(2 * Math.PI * phase)) / 2
const limb = (from: Pt, deg1: number, len1: number, deg2: number, len2: number): readonly [Pt, Pt] => {
  const a = at(from, deg1, len1)
  return [a, at(a, deg2, len2)]
}
const mirror = (p: Pt): Pt => [100 - p[0], p[1]]
const mirrorPose = (f: FigurePose): FigurePose => ({
  head: mirror(f.head), neck: mirror(f.neck), hip: mirror(f.hip),
  arms: [[mirror(f.arms[0][0]), mirror(f.arms[0][1])], [mirror(f.arms[1][0]), mirror(f.arms[1][1])]],
  legs: [[mirror(f.legs[0][0]), mirror(f.legs[0][1])], [mirror(f.legs[1][0]), mirror(f.legs[1][1])]],
})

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
    default: return standing(breath)
  }
}

const f = (n: number) => n.toFixed(1)
const path = (...pts: Pt[]) => pts.map((p, i) => `${i ? 'L' : 'M'}${f(p[0])} ${f(p[1])}`).join(' ')

/** SVG(.prep-fig)에 자세를 그린다. 요소는 index.html에 있다 */
export class PrepFigure {
  private last = ''
  constructor(private readonly root: SVGSVGElement | null) {}

  draw(pose: FigurePose) {
    if (!this.root) return
    const far = `${path(pose.neck, ...pose.arms[1])} ${path(pose.hip, ...pose.legs[1])}`
    const near = `${path(pose.neck, pose.hip)} ${path(pose.neck, ...pose.arms[0])} ${path(pose.hip, ...pose.legs[0])}`
    const key = `${far}|${near}|${f(pose.head[0])},${f(pose.head[1])}`
    if (key === this.last) return
    this.last = key
    this.root.querySelector('.far')?.setAttribute('d', far)
    this.root.querySelector('.near')?.setAttribute('d', near)
    const head = this.root.querySelector('.head')
    head?.setAttribute('cx', f(pose.head[0]))
    head?.setAttribute('cy', f(pose.head[1]))
  }
}
