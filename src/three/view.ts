import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { World, type AmbientPresence } from './world'
import { markReflective, PlanarReflection } from './reflection'
import { initialQuality, QUALITY_PRESETS, QualityGovernor, type QualitySettings, type QualityTier } from './quality'
import { applyAnisotropy } from './textures'
import { DIMS, Rig, COLORS_PLAYER, COLORS_PACE, COLORS_RIVALS, type RigBody, type RigColors } from './rig'
import { Shark } from './shark'
import { splitToSpeed } from '../game/physics'
import { StrokeEngine } from '../game/stroke'
import {
  createCoursePath,
  FLEET_LANE_OFFSETS,
  localPathPoint,
  PACE_LANE_OFFSET,
  PLAYER_LANE_OFFSET,
  SHARK_LANE_OFFSET,
  type CoursePath,
} from '../game/coursePath'
import type { Session } from '../game/state'
import { SHARK_BITE_REACH } from '../game/modes'

/**
 * 상대 보트를 그리는 범위 (m). 앞은 안개 끝(맑은 날 380m) 가까이까지 — 뒤처져도 "그림자"가 사라지지 않고 점으로라도 보인다.
 * 뒤는 뒤 보기 창에 들어오는 만큼. 카메라가 두 보트를 가운데 잡는 범위(FRAME_M)는 예전처럼 가까울 때만이다.
 */
const ACTOR_AHEAD_M = 320
const ACTOR_BEHIND_M = 160
export const FRAME_M = 90
/**
 * 상대 보트를 한 화면에 넣으려고 카메라를 옆으로 미는 비율 (0~1). 1이면 두 보트의 한가운데를 잡는다.
 *
 * 카메라에서 내 보트까지의 깊이가 D, 상대까지가 d일 때 두 보트를 화면 가운데에서 같은 각도로 벌려 놓는 이동량은 z·D/(D+d)다 —
 * 나란히(d = D)면 z/2, 멀리 앞서면 거의 0. 예전엔 90m 안의 상대는 거리와 상관없이 z/2만큼 밀었는데, 굽은 강에서는 80m 앞의
 * 보트가 옆으로 17m 떨어져 있어 카메라가 8m 넘게 미끄러졌고 **내 보트가 화면 밖으로 나갔다**. 멀리 있는 보트는 원근 때문에
 * 밀지 않아도 화면 가운데 근처에 보인다.
 * 나보다 카메라에 가까운 상대(뒤로 처지는 중)는 카메라까지 거리의 절반을 지날 때까지 예전 그대로 한가운데를 잡는다 — 추격 카메라에서
 * 옆 레인 보트의 로어가 화면 끝에 걸리는 자리가 거기다. 그 뒤로는 카메라 평면에서 0이 되게 줄인다: 이미 화면을 벗어난 보트를 좇아
 * 내 보트를 한쪽으로 밀어 둘 이유가 없다 (뒤 보기 창이 맡는다).
 * @param playerDepth 카메라에서 내 보트까지 (m, 시선 방향)
 * @param actorDepth  카메라에서 상대까지 (m, 시선 방향). 0 이하면 카메라 뒤
 */
export function frameShiftWeight(playerDepth: number, actorDepth: number): number {
  if (!(playerDepth > 0) || !(actorDepth > 0)) return 0
  if (actorDepth < playerDepth) return Math.min(1, (2 * actorDepth) / playerDepth)
  return (2 * playerDepth) / (playerDepth + actorDepth)
}

/** 뒤 보기 창은 상대가 이만큼(m) 넘게 뒤에 있을 때 켜진다 — 바로 옆은 본 화면에 보인다 */
const MIRROR_FROM_M = 3
/** 이름표를 띄울 높이 (m) — 로어 머리(약 1.1m) 바로 위 */
const TAG_HEIGHT = 1.4

/** 보트 머리 위 이름표의 화면 좌표 (CSS px, 캔버스 좌상단 기준) */
export interface TagPoint { x: number; y: number }
export interface ActorTags {
  pace: TagPoint | null
  /** 추월 레이스의 라이벌 또는 스프린트 결투의 도전자 */
  rival: TagPoint | null
  /** 레가타의 상대 세 척 (REGATTA_BOATS 순서). 다른 모드면 빈 배열 */
  fleet: (TagPoint | null)[]
}

/**
 * 레가타의 상대 세 척 (REGATTA_BOATS 순서: 메트로놈·돌풍·추격자). 초록·진홍·보라 —
 * 플레이어의 흰색·페이스 보트의 회색과 겹치지 않고 서로도 한눈에 갈린다.
 * 진홍·보라는 추월 레이스의 라이벌 색을 빌리되 배는 셋 다 레이싱 셸이다 — 같은 배로 겨루는 순위 싸움이라서.
 */
const COLORS_FLEET: RigColors[] = [
  {
    hull: '#1d5a44', trim: '#d6efe2', jersey: '#3fb984', shorts: '#16332a', skin: '#c98f66',
    hair: '#2a1a12', cap: '#1d5a44', oar: '#17302a', blade: '#3fb984',
  },
  { ...COLORS_RIVALS[0]!, shape: 'shell' },
  { ...COLORS_RIVALS[1]!, shape: 'shell' },
]

const _tag = new THREE.Vector3()
/**
 * 상어 시점(상어 모드) 카메라가 보는 레이어. 반사 레이어(1)와 겹치지 않게 2.
 * 추격 카메라는 앞만 보므로 뒤에서 오는 상어는 물릴 때까지 안 보인다 — 가로 화면에서는 왼쪽 절반,
 * 세로 화면에서는 위쪽 띠에 상어 뒤를 따라가는 카메라를 하나 더 그린다.
 * 하늘·물·강둑·나무·언덕·구름·내 보트·상어만 그려서 응원객·소품·랜드마크 몫의 드로우콜을 아낀다.
 */
const SHARK_VIEW_LAYER = 2

interface ViewportRect { x: number; y: number; w: number; h: number }

/** 페이스 보트가 나란히 달리는 옆 레인 간격 (m) */
export const PACE_LANE_Z = PACE_LANE_OFFSET - PLAYER_LANE_OFFSET

const TURN_LOOK_AHEAD_M = 42
const FULL_TURN_YAW = THREE.MathUtils.degToRad(8)
const PLAYER_YAW_MAX = THREE.MathUtils.degToRad(2.2)
const PLAYER_LEAN_MAX = THREE.MathUtils.degToRad(1.7)
const CAMERA_BANK_MAX = THREE.MathUtils.degToRad(3.5)
const CAMERA_OUTSIDE_MAX = 0.9
const CAMERA_LOOK_INSIDE_MAX = 1.5

export interface TurnEffects {
  playerYaw: number
  playerLean: number
  cameraBank: number
  cameraLateral: number
  cameraLookZ: number
}

/** 오브젝트(와 자식)를 보조 카메라 레이어에도 올린다. 메인 카메라에는 그대로 보인다 */
function enableLayer(object: THREE.Object3D, layer: number) {
  object.traverse(node => node.layers.enable(layer))
}

/** 42m 앞의 진행 방향을 기준으로 -1..1 범위의 커브 강도를 만든다. */
export function turnStrengthAt(path: CoursePath, distance: number) {
  const ahead = localPathPoint(
    path, distance, TURN_LOOK_AHEAD_M, PLAYER_LANE_OFFSET, PLAYER_LANE_OFFSET,
  )
  return THREE.MathUtils.clamp(ahead.yaw / FULL_TURN_YAW, -1, 1)
}

/** 커브 강도를 보트의 선회/기울기와 카메라 움직임으로 변환한다. */
export function turnEffects(strength: number): TurnEffects {
  const t = THREE.MathUtils.clamp(strength, -1, 1)
  return {
    playerYaw: -t * PLAYER_YAW_MAX,
    playerLean: t * PLAYER_LEAN_MAX,
    cameraBank: -t * CAMERA_BANK_MAX,
    cameraLateral: -t * CAMERA_OUTSIDE_MAX,
    cameraLookZ: t * CAMERA_LOOK_INSIDE_MAX,
  }
}

/**
 * 페이스 보트의 스트로크 레이트.
 * 구간 강도에 따라 오르내리고, 기준 스플릿이 빠를수록 기본 레이트도 높다 —
 * 1:45 페이스를 24spm으로 젓는 배는 없다.
 */
export function paceStrokeRate(intensity: number, baseSplit = 145) {
  const base = 24 + (145 - baseSplit) * 0.2
  return Math.max(18, Math.min(38, base + (intensity - 1) * 45))
}

/**
 * 카메라 프리셋. 기본값은 첨부 레퍼런스처럼 선미 뒤 중앙에서 따라가는 시점이다.
 */
export interface CamPreset {
  name: string
  pos: [number, number, number]
  look: [number, number, number]
  fov: number
  /** 세로 화면에서 쓸 화각 */
  fovPortrait: number
}

export const CAMERAS: CamPreset[] = [
  { name: '추격', pos: [-11.5, 2.65, 0], look: [2.0, 0.62, 0], fov: 44, fovPortrait: 66 },
  { name: '쿼터', pos: [-9.0, 3.2, 6.5], look: [2.0, 0.55, 0], fov: 48, fovPortrait: 68 },
  // 정면: 뱃머리 쪽에서 뒤를 돌아본다 — 로어의 뒤통수가 보인다.
  // 로어는 진행 반대편을 보고 앉으므로, 뒤통수를 보려면 카메라가 앞에 있어야 하고
  // 그 대가로 보이는 풍경은 '앞으로 올 코스'가 아니라 '지나온 코스'가 된다.
  // 퍼들과 강둑이 뒤로 멀어지면서 속도감을 만든다.
  { name: '정면', pos: [12.4, 2.8, 0], look: [-1.0, 0.8, 0], fov: 42, fovPortrait: 72 },
  { name: '사이드', pos: [-4.4, 4.8, 11.0], look: [0, 0.62, 0], fov: 50, fovPortrait: 70 },
]

/**
 * 상대 하나가 카메라를 옆으로 당기는 양 (m). 카메라는 0(내 보트)과 상대들이 당기는 범위의 가운데를 잡는다.
 * @param along 내 보트 기준 앞(+)/뒤(−) m
 * @param z     상대의 옆 위치 (내 보트 기준 m)
 */
export function framePull(cam: CamPreset, along: number, z: number): number {
  // 프리셋이 보는 쪽(+X 또는 −X)으로 잰 깊이 — 정면 카메라는 뒤를 보므로 앞선 보트가 카메라에 더 가깝다
  const dir = Math.sign(cam.look[0] - cam.pos[0]) || 1
  const playerDepth = Math.abs(cam.pos[0])
  return z * frameShiftWeight(playerDepth, playerDepth + dir * along)
}

/**
 * 페이스 보트가 카메라를 당기는 양 (m). 카메라가 두 보트를 함께 잡는 범위(FRAME_M) 밖이면 0.
 * 출발 전에는 나란히 선 자리로 잡아 둔다 — 카운트다운 중에 미리 저으면 내 보트만 앞으로 나가 페이스 보트가 뒤로 처지지만,
 * 출발하는 순간 다시 나란히 선다. 그 사이 카메라가 가운데로 돌아갔다가 출발과 함께 옆으로 미끄러지면 안 된다.
 * @param started 출발했는지 (달리는 중이거나 끝남)
 * @param gap     내가 앞선 거리 (m, 뒤처졌으면 음수)
 * @param z       페이스 보트의 옆 위치 (내 보트 기준 m)
 */
export function paceFramePull(cam: CamPreset, started: boolean, gap: number, z: number): number {
  if (!started) return framePull(cam, 0, PACE_LANE_Z)
  return Math.abs(gap) < FRAME_M ? framePull(cam, -gap, z) : 0
}

/**
 * 카메라를 프리셋 자리에 둔다.
 * @param frameZ 상대 보트를 함께 잡으려고 옆으로 옮긴 양 (m)
 * @param speedK 0~1. 빨라질수록 카메라가 조금 물러난다
 * @param shake  드라이브에 맞춰 밀렸다 당겨지는 양 (-0.25~1)
 */
export function placeCamera(
  camera: THREE.PerspectiveCamera, cam: CamPreset, frameZ: number, turn: TurnEffects, speedK: number, shake: number,
) {
  // 보트가 어느 쪽에 있든 멀어지는 방향으로 물러난다
  const away = Math.sign(cam.pos[0] || 1)
  camera.position.set(
    cam.pos[0] + speedK * 0.5 * away + shake * 0.10 * -away,
    cam.pos[1] + shake * 0.04,
    cam.pos[2] + frameZ + speedK * 0.25 * Math.sign(cam.pos[2] || 1)
      + turn.cameraLateral,
  )
  camera.lookAt(
    cam.look[0], cam.look[1] + shake * 0.025,
    cam.look[2] + frameZ + turn.cameraLookZ,
  )
  // lookAt 이후 카메라 로컬 전방축을 기준으로 뱅킹해야 곡선에서 화면이 기운다.
  camera.rotateZ(turn.cameraBank)
  camera.updateMatrixWorld()
}

export class View {
  readonly renderer: THREE.WebGLRenderer
  private camera: THREE.PerspectiveCamera
  private world: World
  private player: Rig
  /** 클래식 모드의 페이스 보트. 상어·추월 모드에서는 상어·라이벌이 그 자리를 맡아 만들지 않는다 */
  private pace: Rig | null = null
  private total: number
  private paceStroke = new StrokeEngine(2)
  /** 상어 추격 모드 */
  private shark: Shark | null = null
  /** 마지막으로 본 물린 횟수 — 늘어나면 무는 연출을 시작한다 */
  private sharkCaught = 0
  /** 상어 시점 카메라 (상어 모드). 상어 뒤에서 상어와 그 앞의 내 보트를 본다 */
  private sharkCamera: THREE.PerspectiveCamera | null = null
  /** 상어 시점을 그릴 화면 영역 (CSS px, 좌상단 기준). HUD의 틀 요소를 재서 정한다 */
  private sharkRect: ViewportRect | null = null
  private sharkFrame: HTMLElement | null = null
  /**
   * 뒤 보기 (클래식·추월 모드). 추격 카메라는 앞만 보므로 내가 앞서는 순간 페이스 보트·내 최고·지나간 라이벌이 화면에서 사라진다.
   * 그중 가장 가까운 것이 뒤에 있을 때만 뱃머리 위에서 뒤를 보는 작은 창을 그린다 (상어 모드는 상어 시점이 대신한다).
   */
  private mirrorCamera: THREE.PerspectiveCamera | null = null
  private mirrorFrame: HTMLElement | null = null
  private mirrorRect: ViewportRect | null = null
  private mirrorOn = false
  /**
   * 메인 카메라가 차지하는 영역. 가로 화면의 좌우 분할에서는 오른쪽 절반이고,
   * null이면 캔버스 전체다 (세로 화면에서는 상어 시점이 위쪽 띠로 덮일 뿐이다).
   */
  private mainRect: ViewportRect | null = null
  /**
   * 추월 레이스의 라이벌 두 벌. 추월하면 지나간 배는 제 속도로 뒤로 멀어지고
   * 다른 벌이 새 라이벌로 앞에 선다 — 한 벌로 순간이동시키면 눈에 띈다.
   * 스프린트 결투의 도전자도 이 두 벌을 결투마다 번갈아 쓴다.
   */
  private rivals: Rig[] = []
  private rivalStrokes: StrokeEngine[] = []
  private rivalSpeeds: number[] = []
  /** 지금 라이벌(도전자)이 쓰는 벌 (0/1). 추월할 때마다, 결투마다 바뀐다 */
  private rivalSlot = 0
  /** 마지막으로 본 라이벌 번호 (결투에서는 도전자의 차례) */
  private rivalIndex = -1
  /** 레가타의 상대 세 척 — 제 레인(FLEET_LANE_OFFSETS)에서 끝까지 함께 달린다 */
  private fleet: Rig[] = []
  private fleetStrokes: StrokeEngine[] = []
  private fleetSpeeds: number[] = []
  private camShake = 0
  private frameZ = 0
  private turnStrength = 0
  private camIndex = 0
  private path: CoursePath
  /** 수면 평면 반사 — 메인 렌더 전에 장면을 한 번 더 그린다 */
  private reflection: PlanarReflection
  /** 프레임 시간을 보고 품질 티어를 내린다 */
  private governor: QualityGovernor
  private quality: QualitySettings
  /** 블룸·SMAA 후처리 체인. low 티어에서는 없고 렌더러가 화면에 직접 그린다 */
  private composer: EffectComposer | null = null
  private composerTarget: THREE.WebGLRenderTarget | null = null

  /** @param body 플레이어 아바타 체형 */
  /** @param playerColors 내 보트·노 색 — 코인으로 해금한 색(wallet.ts)을 main이 넘긴다 */
  constructor(canvas: HTMLCanvasElement, session: Session, body: RigBody = 'male', playerColors: RigColors = COLORS_PLAYER) {
    this.renderer = new THREE.WebGLRenderer({
      canvas, antialias: true, powerPreference: 'high-performance',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.05
    // 보트·로어·나무가 수면과 강둑에 그림자를 떨어뜨린다. 그림자 카메라는 보트 주변 ±30m만 덮는다.
    this.renderer.shadowMap.enabled = true
    // 부드러운 그림자 가장자리 — 딱딱한 계단 그림자는 장난감처럼 보인다 (반경은 sun.shadow.radius)
    this.renderer.shadowMap.type = THREE.PCFShadowMap
    // 드로우콜·삼각형 통계를 반사·메인·후처리 패스를 합쳐 프레임 단위로 센다 (render()에서 reset)
    this.renderer.info.autoReset = false
    // 반사 패스와 메인 패스가 같은 그림자 맵을 쓴다 — 프레임마다 한 번만 굽는다 (render()에서 needsUpdate)
    this.renderer.shadowMap.autoUpdate = false

    this.camera = new THREE.PerspectiveCamera(52, 1, 0.1, 500)

    this.world = new World(session.course, session.weatherSeed)
    this.world.attachWeatherToCamera(this.camera)
    this.reflection = new PlanarReflection(this.renderer)
    const initial = initialQuality()
    this.governor = new QualityGovernor(initial.tier, initial.locked, tier => this.applyQuality(QUALITY_PRESETS[tier]))
    this.quality = this.governor.settings
    // 물 위의 거리다 — 페이스 눈금이 거리와 다른 기기에서는 배율이 곱해져 있다 (Session.paceScale)
    this.total = session.projectedTotal()
    this.path = createCoursePath(session.course.id)

    this.player = new Rig(playerColors, 1, 0, body)
    this.world.scene.add(this.player.group)

    if (session.mode === 'classic') {
      this.pace = new Rig(COLORS_PACE, 0.82, 1.7)
      this.pace.group.position.z = PACE_LANE_Z
      this.world.scene.add(this.pace.group)
      this.paceStroke.onSample(24, undefined, 0)
      this.paceStroke.spm = 24
      this.paceStroke.phase = 0.45
    } else if (session.mode === 'shark') {
      this.shark = new Shark()
      this.world.scene.add(this.shark.group)
      // 상어 시점: 상어 뒤 위에서 상어와 그 앞의 내 보트를 함께 본다. 자리는 render()에서 매 프레임 상어를 따라간다.
      // 먼 평면은 하늘 돔(반지름 400)을 넘겨야 한다
      this.sharkCamera = new THREE.PerspectiveCamera(48, 1, 0.1, 700)
      this.sharkCamera.layers.set(SHARK_VIEW_LAYER)
      this.world.enableLayer(SHARK_VIEW_LAYER)
      enableLayer(this.player.group, SHARK_VIEW_LAYER)
      enableLayer(this.shark.group, SHARK_VIEW_LAYER)
    } else if (session.mode === 'chase' || session.mode === 'duel') {
      // 라이벌(결투에서는 도전자)은 체형도 번갈아 다르다 — 추월할 때마다, 결투마다 다른 사람이 나타난다
      for (let i = 0; i < 2; i++) {
        const rig = new Rig(COLORS_RIVALS[i]!, 1, 5.3 + i * 1.8, i === 0 ? 'female' : 'male')
        rig.group.visible = false
        this.world.scene.add(rig.group)
        this.rivals.push(rig)
        const stroke = new StrokeEngine(11 + i)
        stroke.onSample(26, undefined, 0)
        stroke.spm = 26
        stroke.phase = 0.3 + i * 0.45
        this.rivalStrokes.push(stroke)
        this.rivalSpeeds.push(0)
      }
    } else if (session.mode === 'regatta') {
      // 바깥 레인은 물가까지 간다 — 노가 닿는 폭에 드는 유빙·잔교·나룻배·오리는 숨긴다
      this.world.keepLanesClear([PLAYER_LANE_OFFSET, ...FLEET_LANE_OFFSETS], DIMS.oarReach)
      // 세 척이 출발선부터 나란히 선다. 젓는 위상을 서로 어긋나게 둬야 한 몸처럼 보이지 않는다
      for (let i = 0; i < FLEET_LANE_OFFSETS.length; i++) {
        const rig = new Rig(COLORS_FLEET[i % COLORS_FLEET.length]!, 1, 9.1 + i * 1.8, i === 1 ? 'female' : 'male')
        this.world.scene.add(rig.group)
        this.fleet.push(rig)
        const stroke = new StrokeEngine(21 + i)
        stroke.onSample(26, undefined, 0)
        stroke.spm = 26
        stroke.phase = 0.15 + i * 0.3
        this.fleetStrokes.push(stroke)
        this.fleetSpeeds.push(0)
      }
    }

    // 내 보트 옆을 달리는 "그림자"는 하나뿐이다 (클래식은 페이스 보트). 지난 최고 기록·친구 기록은 보트로 그리지 않고
    // HUD의 숫자(내 최고 대비)로만 견준다 — 보트가 둘이면 어느 쪽을 따라가야 하는지 헷갈린다.

    if (session.mode !== 'shark') {
      // 뒤 보기 — 상어 시점과 같은 가벼운 레이어(하늘·물·강둑·나무·언덕·구름·보트)만 그린다
      this.mirrorCamera = new THREE.PerspectiveCamera(50, 2, 0.1, 700)
      this.mirrorCamera.layers.set(SHARK_VIEW_LAYER)
      this.world.enableLayer(SHARK_VIEW_LAYER)
      enableLayer(this.player.group, SHARK_VIEW_LAYER)
      if (this.pace) enableLayer(this.pace.group, SHARK_VIEW_LAYER)
      for (const rival of this.rivals) enableLayer(rival.group, SHARK_VIEW_LAYER)
      for (const boat of this.fleet) enableLayer(boat.group, SHARK_VIEW_LAYER)
    }

    // 보트들은 수면에 비친다 — 강 장면이 진짜로 보이는 가장 큰 단서
    markReflective(this.player.group)
    if (this.pace) markReflective(this.pace.group)
    if (this.shark) markReflective(this.shark.group)
    for (const rival of this.rivals) markReflective(rival.group)
    for (const boat of this.fleet) markReflective(boat.group)
    applyAnisotropy(this.renderer)
    this.applyQuality(this.quality)
  }

  get qualityTier(): QualityTier { return this.quality.tier }

  /** 품질 티어를 적용한다 — 픽셀 비율, 그림자 해상도, 반사 해상도, 풀포기 밀도, 후처리 체인 */
  private applyQuality(settings: QualitySettings) {
    this.quality = settings
    // 고해상도 iPad에서도 투명 날씨 효과가 프레임을 과도하게 채우지 않게 제한한다.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, settings.pixelRatioCap))
    this.world.setShadowMapSize(settings.shadowMapSize)
    this.world.setVegetationScale(settings.vegetation)
    this.reflection.enabled = settings.reflectionScale > 0
    this.reflection.scale = Math.max(0.1, settings.reflectionScale)
    this.world.water.setReflection(this.reflection.enabled ? this.reflection : null)
    this.buildComposer(settings)
    this.resize()
  }

  /**
   * 후처리 체인: 장면(HDR) → 블룸 → 톤매핑·sRGB 출력 → SMAA.
   * 블룸은 문턱이 높아 햇빛 반짝임과 태양 주변만 번진다. SMAA가 꺼진 티어는 렌더 타깃 MSAA로 대신한다.
   */
  private buildComposer(settings: QualitySettings) {
    this.composer?.dispose()
    this.composerTarget?.dispose()
    this.composer = null
    this.composerTarget = null
    if (!settings.bloom && !settings.smaa) return
    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2())
    this.composerTarget = new THREE.WebGLRenderTarget(size.x, size.y, {
      type: THREE.HalfFloatType, samples: settings.smaa ? 0 : 4,
    })
    const composer = new EffectComposer(this.renderer, this.composerTarget)
    composer.addPass(new RenderPass(this.world.scene, this.camera))
    // 문턱 1.0: 톤매핑 전 HDR에서 1을 넘는 곳(해·햇빛 반짝임)만 번진다. 더 낮추면 해를 마주 볼 때 화면이 날아간다
    if (settings.bloom) composer.addPass(new UnrealBloomPass(size.clone(), 0.22, 0.45, 1.0))
    composer.addPass(new OutputPass())
    if (settings.smaa) composer.addPass(new SMAAPass())
    this.composer = composer
  }

  resize() {
    const c = this.renderer.domElement
    const w = c.clientWidth || 1, h = c.clientHeight || 1
    this.renderer.setSize(w, h, false)
    this.composer?.setSize(w, h)
    this.reflection.resize(this.renderer)
    this.measureViews(w, h)
  }

  /**
   * 상어 시점을 그릴 자리를 HUD 틀 요소로 알려준다 (상어 모드가 아니면 무시된다).
   * 캔버스가 화면 전체를 덮으므로 요소의 화면 좌표가 곧 캔버스 좌표다.
   */
  attachSharkView(frame: HTMLElement | null) {
    this.sharkFrame = frame
    const c = this.renderer.domElement
    this.measureViews(c.clientWidth || 1, c.clientHeight || 1)
  }

  /**
   * 뒤 보기를 그릴 자리를 HUD 틀 요소로 알려준다 (상어 모드면 무시된다).
   * 틀은 visibility로만 숨기므로 꺼져 있어도 자리를 잴 수 있다. 켜고 끄는 건 render()가 .on 클래스로 한다.
   */
  attachMirrorView(frame: HTMLElement | null) {
    this.mirrorFrame?.classList.remove('on')
    this.mirrorFrame = frame
    this.mirrorOn = false
    const c = this.renderer.domElement
    this.measureViews(c.clientWidth || 1, c.clientHeight || 1)
  }

  /**
   * 메인 카메라와 상어 시점 카메라의 화면 영역을 정한다.
   *
   * 상어 시점 틀이 캔버스 높이를 거의 다 차지하면(가로 화면) 좌우 분할이다 — 메인 카메라는 나머지 오른쪽을 맡는다.
   * 메인 렌더(반사·블룸·SMAA 체인)는 캔버스 전체에 그대로 그리되, setViewOffset으로 투영을 옮겨
   * 오른쪽 영역에 '그 영역 비율의 카메라가 본 그림'이 정확히 들어오게 한다. 왼쪽에 그려진 것은 상어 시점이 덮는다.
   * 그렇지 않으면(세로 화면의 위쪽 띠) 메인은 캔버스 전체고 띠만 덮어 그린다.
   */
  private measureViews(w: number, h: number) {
    const cam = CAMERAS[this.camIndex]!
    this.sharkRect = null
    this.mainRect = null
    if (this.sharkCamera && this.sharkFrame) {
      const r = this.sharkFrame.getBoundingClientRect()
      if (r.width >= 8 && r.height >= 8) {
        // 틀의 테두리(2px) 안쪽에 그린다
        const inset = 2
        this.sharkRect = { x: r.left + inset, y: r.top + inset, w: r.width - inset * 2, h: r.height - inset * 2 }
        const sideBySide = r.height >= h * 0.9
        if (sideBySide) {
          const x = r.left + r.width
          this.mainRect = { x, y: 0, w: Math.max(1, w - x), h }
        }
        this.sharkCamera.aspect = this.sharkRect.w / this.sharkRect.h
        this.sharkCamera.fov = this.sharkCamera.aspect < 1 ? 62 : 44
        this.sharkCamera.updateProjectionMatrix()
      }
    }
    this.mirrorRect = null
    if (this.mirrorCamera && this.mirrorFrame) {
      const r = this.mirrorFrame.getBoundingClientRect()
      if (r.width >= 8 && r.height >= 8) {
        const inset = 2
        this.mirrorRect = { x: r.left + inset, y: r.top + inset, w: r.width - inset * 2, h: r.height - inset * 2 }
        this.mirrorCamera.aspect = this.mirrorRect.w / this.mirrorRect.h
        this.mirrorCamera.updateProjectionMatrix()
      }
    }
    if (this.mainRect) {
      const m = this.mainRect
      this.camera.aspect = m.w / m.h
      this.camera.setViewOffset(m.w, m.h, -m.x, -m.y, w, h)
    } else {
      this.camera.aspect = w / h
      this.camera.clearViewOffset()
    }
    // 세로(또는 반쪽) 화면에서는 화각을 넓혀 보트가 잘리지 않게 한다
    this.camera.fov = this.camera.aspect < 1 ? cam.fovPortrait : cam.fov
    this.camera.updateProjectionMatrix()
  }

  /** 상어 시점 카메라를 상어 뒤 위에 둔다 — 상어가 앞에, 내 보트가 그 너머에 들어온다 */
  private placeSharkCamera() {
    if (!this.sharkCamera || !this.shark) return
    const s = this.shark.group.position
    // 상어가 내 보트 쪽(원점)으로 가는 방향이 +X다. 옆으로 조금 비켜서 지느러미가 날로 보이지 않게 한다
    this.sharkCamera.position.set(s.x - 9.5, 3.4, s.z + 2.6)
    this.sharkCamera.lookAt(s.x + 9, 0.2, s.z * 0.5)
  }

  /**
   * 뒤 보기 창을 켜고 카메라를 둔다. 뱃머리 위에서 뒤를 보되, 뒤따르는 보트 쪽으로 조금 돌려 내 선미와 그 보트가 함께 들어온다.
   * @param behind 가장 가까운 뒤의 상대 — 내가 앞선 거리(m)와 그 보트의 z. 없으면 창을 끈다
   */
  private setMirror(behind: { gap: number; z: number } | null) {
    const on = behind !== null && this.mirrorCamera !== null && this.mirrorFrame !== null
    if (on !== this.mirrorOn) {
      this.mirrorOn = on
      this.mirrorFrame?.classList.toggle('on', on)
    }
    if (!on || !behind || !this.mirrorCamera) return
    const z = behind.z
    this.mirrorCamera.position.set(7.5, 2.6, z * 0.35)
    this.mirrorCamera.lookAt(-Math.min(60, 12 + behind.gap * 0.6), 0.3, z * 0.75)
  }

  /** 뒤 보기 — 메인 렌더 뒤에 작은 창에 한 번 더 그린다. 평면 반사는 메인 카메라 기준이라 여기선 끈다 */
  private renderMirrorView() {
    if (!this.mirrorOn || !this.mirrorCamera || !this.mirrorRect) return
    const renderer = this.renderer
    const size = renderer.getSize(new THREE.Vector2())
    const { x, y, w, h } = this.mirrorRect
    const vy = size.y - y - h
    renderer.setScissorTest(true)
    renderer.setScissor(x, vy, w, h)
    renderer.setViewport(x, vy, w, h)
    this.world.water.setReflection(null)
    renderer.render(this.world.scene, this.mirrorCamera)
    this.world.water.setReflection(this.reflection.enabled ? this.reflection : null)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, size.x, size.y)
  }

  /** 상어 시점 — 메인 렌더 뒤에 왼쪽 절반(또는 위쪽 띠)에 한 번 더 그린다. 평면 반사는 메인 카메라 기준이라 여기선 끈다 */
  private renderSharkView() {
    if (!this.sharkCamera || !this.sharkRect) return
    const renderer = this.renderer
    const size = renderer.getSize(new THREE.Vector2())
    const { x, y, w, h } = this.sharkRect
    // WebGL 뷰포트 원점은 좌하단
    const vy = size.y - y - h
    renderer.setScissorTest(true)
    renderer.setScissor(x, vy, w, h)
    renderer.setViewport(x, vy, w, h)
    this.world.water.setReflection(null)
    renderer.render(this.world.scene, this.sharkCamera)
    this.world.water.setReflection(this.reflection.enabled ? this.reflection : null)
    renderer.setScissorTest(false)
    renderer.setViewport(0, 0, size.x, size.y)
  }

  render(session: Session, timeSec: number, dt: number) {
    const m = session.metrics()
    const pose = session.stroke.pose()

    this.player.apply(pose, dt, session.boat.worldSpeed)
    const turnTarget = turnStrengthAt(this.path, m.distance)
    this.turnStrength = THREE.MathUtils.damp(
      this.turnStrength, turnTarget, 4, Math.min(dt, 0.1),
    )
    const turn = turnEffects(this.turnStrength)
    this.player.setCourseAttitude(turn.playerYaw, turn.playerLean)

    // 출발 전(대기)과 종료 후에는 페이스 보트가 노를 놓고 기다린다.
    // 사용자가 첫 스트로크를 넣어야 함께 출발한다.
    const running = session.phase === 'running'

    // 화면에 들어오는 상대들이 카메라를 옆으로 당기는 양 (m) — 0은 내 보트. 카메라는 이 범위의 가운데를 잡는다.
    // 당기는 양은 상대의 옆 위치 × 거리에 따른 비율(frameShiftWeight)이다: 나란하면 그대로, 멀리 앞서거나 카메라 뒤면 거의 0
    const cam = CAMERAS[this.camIndex]!
    const pulls = [0]
    /** @param along 내 보트 기준 앞(+)/뒤(−) m */
    const pull = (along: number, z: number) => { pulls.push(framePull(cam, along, z)) }

    // ── 페이스 보트 (클래식) ─────────────────────────────────
    if (this.pace) {
      // 페이스 보트는 플레이어와 다른 위상으로 젓는다 — 실루엣이 한 몸처럼 겹치지 않는다
      if (running) this.paceStroke.onSample(paceStrokeRate(m.intensity, session.worldBaseSplit), undefined, timeSec * 1000)
      else this.paceStroke.coast()
      this.paceStroke.update(dt)
      this.pace.apply(this.paceStroke.pose(), dt, running ? m.paceSpeed : 0)
      const pacePoint = localPathPoint(this.path, m.distance, -m.gap, PACE_LANE_OFFSET, PLAYER_LANE_OFFSET)
      this.pace.group.position.x = pacePoint.x
      this.pace.group.position.z = pacePoint.z
      this.pace.group.rotation.y = -pacePoint.yaw
      this.pace.group.visible = m.gap > -ACTOR_AHEAD_M && m.gap < ACTOR_BEHIND_M
      pulls.push(paceFramePull(cam, running || session.phase === 'finished', m.gap, this.pace.group.position.z))
    }

    // ── 상어 (상어 추격) ─────────────────────────────────────
    if (this.shark && m.shark) {
      const sv = m.shark
      if (sv.caught > this.sharkCaught) this.shark.bite()
      this.sharkCaught = sv.caught
      this.shark.update(dt, running ? sv.speed : 0, sv.state)
      // 그룹 원점이 코끝: 선미(보트 중심 − SHARK_BITE_REACH)에서 gap만큼 뒤
      const along = -(sv.gap + SHARK_BITE_REACH)
      const point = localPathPoint(this.path, m.distance, along, SHARK_LANE_OFFSET, PLAYER_LANE_OFFSET)
      this.shark.group.position.x = point.x
      this.shark.group.position.z = point.z
      this.shark.group.rotation.y = -point.yaw
      this.shark.group.visible = sv.gap < ACTOR_BEHIND_M
      if (sv.gap < FRAME_M) pull(along, this.shark.group.position.z)
      this.placeSharkCamera()
    }

    /**
     * 상대 보트 한 척을 제 속도로 젓게 하고 내 보트 기준 자리에 둔다 (라이벌·도전자·레가타의 배들).
     * @param speeds 평활한 속도를 담아 두는 배열과 그 안의 칸(index)
     * @param gap    내 중심 − 이 배 중심 (m). 음수면 이 배가 앞
     * @param lane   강 중심 기준 레인 (m)
     * @param pullMin·pullMax 카메라를 당길 때 이 배의 옆 위치로 쳐 주는 범위 (내 보트 기준 m). 기본은 있는 그대로
     */
    const drive = (
      rig: Rig, stroke: StrokeEngine, speeds: number[], index: number, gap: number, speed: number, lane: number,
      pullMin = -Infinity, pullMax = Infinity,
    ) => {
      // 출발·추월 직후의 속도 변화는 평활한다 — 물결·항적이 튀지 않게
      const prev = speeds[index] ?? 0
      const v = prev + (speed - prev) * (1 - Math.exp(-dt / 0.6))
      speeds[index] = v
      if (running && v > 0.3) {
        stroke.onSample(paceStrokeRate(v / splitToSpeed(session.worldBaseSplit), session.worldBaseSplit), undefined, timeSec * 1000)
      } else {
        stroke.coast()
      }
      stroke.update(dt)
      rig.apply(stroke.pose(), dt, v)
      const point = localPathPoint(this.path, m.distance, -gap, lane, PLAYER_LANE_OFFSET)
      rig.group.position.x = point.x
      rig.group.position.z = point.z
      rig.group.rotation.y = -point.yaw
      rig.group.visible = gap > -ACTOR_AHEAD_M && gap < ACTOR_BEHIND_M
      if (Math.abs(gap) < FRAME_M) pull(-gap, Math.min(pullMax, Math.max(pullMin, rig.group.position.z)))
    }

    // ── 라이벌 (추월 레이스) ─────────────────────────────────
    if (this.rivals.length && m.rival) {
      const rv = m.rival
      if (rv.index !== this.rivalIndex) {
        // 새 라이벌 — 다른 벌을 쓴다. 지나간 벌은 previous로 뒤에 남는다
        if (this.rivalIndex >= 0) this.rivalSlot = 1 - this.rivalSlot
        this.rivalIndex = rv.index
        this.rivalSpeeds[this.rivalSlot] = 0
      }
      const place = (slot: number, gap: number, speed: number) => {
        drive(this.rivals[slot]!, this.rivalStrokes[slot]!, this.rivalSpeeds, slot, gap, speed, PACE_LANE_OFFSET)
      }
      place(this.rivalSlot, rv.gap, running ? rv.speed : 0)
      const other = 1 - this.rivalSlot
      if (rv.previous) place(other, rv.previous.gap, rv.previous.speed)
      else this.rivals[other]!.group.visible = false
    }

    // ── 도전자 (스프린트 결투) ───────────────────────────────
    // 결투마다 다른 벌을 쓴다. 도전자가 없는 동안(rest)에는 둘 다 숨긴다
    if (this.rivals.length && m.duel) {
      const dv = m.duel
      const slot = dv.round % 2
      if (dv.round !== this.rivalIndex) {
        // 새 도전자는 내 속도에 맞춰 뒤에서 올라온다 — 0에서 올리면 첫 순간 노를 놓은 것처럼 보인다
        this.rivalIndex = dv.round
        this.rivalSlot = slot
        this.rivalSpeeds[slot] = dv.speed
      }
      this.rivals[1 - slot]!.group.visible = false
      if (dv.state === 'rest') this.rivals[slot]!.group.visible = false
      else drive(this.rivals[slot]!, this.rivalStrokes[slot]!, this.rivalSpeeds, slot, dv.gap, running ? dv.speed : 0, PACE_LANE_OFFSET)
    }

    // ── 레가타: 상대 세 척이 제 레인에서 ─────────────────────
    // 카메라는 클래식처럼 옆 레인(페이스 레인)까지만 따라간다. 네 척이 노 끝까지 차지하는 폭(25m)은 추격 카메라의 화면
    // (화각 44°, 1194×834에서 내 보트 깊이에 약 13.6m)에 다 안 들어가서, 바깥 레인까지 가운데로 잡으면 내 보트가 화면 끝으로 밀려난다.
    // 바깥 레인의 배는 앞서 있을 때 원근으로 화면에 들어오고, 뒤에 있을 때는 뒤 보기 창이 맡는다.
    if (this.fleet.length && m.regatta) {
      const boats = m.regatta.boats
      for (let i = 0; i < this.fleet.length; i++) {
        const boat = boats[i]
        if (!boat) { this.fleet[i]!.group.visible = false; continue }
        drive(
          this.fleet[i]!, this.fleetStrokes[i]!, this.fleetSpeeds, i, boat.gap, running ? boat.speed : 0,
          FLEET_LANE_OFFSETS[i]!, PACE_LANE_Z, 0,
        )
      }
    }

    // ── 뒤 보기: 가장 가까운 상대가 뒤에 있을 때만 ──────────
    let behind: { gap: number; z: number } | null = null
    const consider = (gap: number, z: number) => {
      if (gap > MIRROR_FROM_M && gap < ACTOR_BEHIND_M && (!behind || gap < behind.gap)) behind = { gap, z }
    }
    if (running) {
      if (this.pace) consider(m.gap, this.pace.group.position.z)
      if (m.rival?.previous && this.rivals.length) consider(m.rival.previous.gap, this.rivals[1 - this.rivalSlot]!.group.position.z)
      // 도전자는 뒤에서 올라오고(ready), 결투가 끝나면 힘을 빼고 뒤로 처진다(leave) — 그동안 뒤 보기에 잡힌다
      if (m.duel && m.duel.state !== 'rest' && this.rivals.length) consider(m.duel.gap, this.rivals[this.rivalSlot]!.group.position.z)
      if (m.regatta) {
        for (let i = 0; i < this.fleet.length; i++) {
          const boat = m.regatta.boats[i]
          if (boat) consider(boat.gap, this.fleet[i]!.group.position.z)
        }
      }
    }
    this.setMirror(behind)

    this.world.update(timeSec, m.elapsed, m.distance, this.total, 0)
    this.world.setSegmentBoundary(m.distance, running ? m.boundaryAlong : null)

    // ── 카메라 ──────────────────────────────────────────────
    // 드라이브에 맞춰 아주 약간 밀렸다 당겨진다
    const surge = pose.inWater ? Math.sin(pose.driveProgress * Math.PI) : -0.25
    this.camShake += (surge - this.camShake) * (1 - Math.exp(-dt / 0.12))
    const speedK = Math.min(1, session.boat.worldSpeed / 5)
    // 보이는 보트들이 당기는 범위의 가운데를 잡아야 모두 프레임에 들어온다.
    const targetFrameZ = (Math.min(...pulls) + Math.max(...pulls)) / 2
    this.frameZ += (targetFrameZ - this.frameZ) * (1 - Math.exp(-dt / 0.35))

    placeCamera(this.camera, cam, this.frameZ, turn, speedK, this.camShake)

    // ── 렌더 ────────────────────────────────────────────────
    this.renderer.info.reset()
    this.governor.update(dt)
    // 하늘 환경맵은 날씨가 바뀔 때만 다시 굽는다
    this.world.updateEnvironment(this.renderer)
    // 그림자 맵은 프레임당 한 번 — 먼저 오는 패스(반사 또는 메인)가 굽고 나머지는 재사용한다
    this.renderer.shadowMap.needsUpdate = true
    this.reflection.render(this.renderer, this.world.scene, this.camera)
    if (this.composer) this.composer.render(dt)
    else this.renderer.render(this.world.scene, this.camera)
    this.renderSharkView()
    this.renderMirrorView()
  }

  /** 다음 카메라 프리셋으로. 이름을 돌려준다. */
  cycleCamera(): string {
    this.camIndex = (this.camIndex + 1) % CAMERAS.length
    this.resize()
    return CAMERAS[this.camIndex]!.name
  }

  get cameraName(): string { return CAMERAS[this.camIndex]!.name }

  /**
   * 상대 보트 머리 위 이름표 자리 — 옆 보트가 무엇인지(목표 페이스·라이벌 이름) 화면에서 바로 읽힌다.
   * 본 화면에 안 보이는 보트(숨김·카메라 뒤·화면 밖·상어 시점이 덮는 왼쪽 절반)는 null.
   * render() 뒤에 부른다 — 그때의 카메라 행렬을 쓴다.
   */
  actorTags(): ActorTags {
    return {
      pace: this.pace ? this.tagPoint(this.pace.group) : null,
      rival: this.rivals.length ? this.tagPoint(this.rivals[this.rivalSlot]!.group) : null,
      fleet: this.fleet.map(boat => this.tagPoint(boat.group)),
    }
  }

  private tagPoint(group: THREE.Object3D): TagPoint | null {
    if (!group.visible) return null
    _tag.set(group.position.x, TAG_HEIGHT, group.position.z).project(this.camera)
    // 좌우는 화면 밖 15%까지 봐준다 — 로어 머리는 막 벗어났어도 선체와 노는 아직 화면에 걸쳐 있다 (이름표는 hud가 안쪽으로 민다)
    if (_tag.z < -1 || _tag.z > 1 || Math.abs(_tag.x) > 1.15 || Math.abs(_tag.y) > 1) return null
    const c = this.renderer.domElement
    const x = (_tag.x * 0.5 + 0.5) * (c.clientWidth || 1)
    const y = (1 - (_tag.y * 0.5 + 0.5)) * (c.clientHeight || 1)
    if (this.mainRect && x < this.mainRect.x) return null
    return { x, y }
  }

  /** 내 보트 물보라 배율 — 리듬 콤보 단계에 따라 커진다 (1 = 기본) */
  setSplashBoost(boost: number) {
    this.player.splashBoost = Math.max(1, boost)
  }

  nearestLandmark(session: Session) {
    return this.world.nearestLandmark(session.boat.distance, this.total)
  }

  getAmbientPresence(): Readonly<AmbientPresence> {
    return this.world.getAmbientPresence()
  }

  dispose() {
    this.mirrorFrame?.classList.remove('on')
    this.composer?.dispose()
    this.composerTarget?.dispose()
    this.shark?.dispose()
    this.reflection.dispose()
    this.world.dispose()
    this.renderer.dispose()
  }
}
