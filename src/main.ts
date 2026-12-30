import { FtmsSource, type BleDiagnosticEntry, type BleScanMode } from './ble/connection'
import { MockSource } from './sim/mockRower'
import {
  COURSES, PACE_TIERS, courseGroups, projectedDistance, courseRangeLabel,
  VENUES, venueById, pickVenue,
  type Course, type PaceTier, type Venue,
} from './game/courses'
import { Session, AUTO_PACE_AT_SEC, BASE_SPLIT_MIN, BASE_SPLIT_MAX, BASE_SPLIT_STEP, type Metrics, type PaceSync, type Phase, type StallReason } from './game/state'
import { HeartRateSensor } from './ble/heartRate'
import { describeRowerData } from './ble/rowerData'
import { buildFeedback } from './game/feedback'
import { saveRecord, thinCurve, personalBest, loadHistory, lifetimeTotals, type SessionRecord } from './game/history'
import { FeedbackModal } from './ui/feedbackModal'
import { renderHistory } from './ui/historyScreen'
import { RaceHud } from './ui/raceHud'
import { deltaChipHtml, renderSplitChart, sparklineSvg } from './ui/charts'
import { duelSummary, regattaSummary } from './game/modeSummary'
import { View } from './three/view'
import type { RigBody } from './three/rig'
import { formatSplit, formatSplitShort, formatClock, SPLIT_DISPLAY_MAX } from './game/physics'
import { isScaled, paceUnit, recordScale } from './game/paceScale'
import { RideLog, loadRideLogs, storeRideLog } from './diag/rideLog'
import { RowingMetronome } from './audio/metronome'
import { AudioCues } from './audio/cues'
import { AMBIENT_AUDIO_ATTRIBUTION_URL, AmbientSoundscape } from './audio/ambience'
import { SharkScore } from './audio/sharkScore'
import { loadGhost } from './game/ghost'
import { createCoursePath, type CoursePath } from './game/coursePath'
import {
  DUEL_SEC, GAME_MODES, REGATTA_BOATS, gameModeById, josa, particle, type GameModeId, type ModeEvent,
} from './game/modes'
import type { RowerSource } from './types'
import { Arcade } from './ui/arcade'
import { CoxVoice } from './audio/coxVoice'
import { activeDaily, friendGhostFor, loadSharedGhostFromUrl, renderArcadeSelect, setGarageTier } from './ui/garage'
import { renderArcadeSummary } from './ui/arcadeSummary'
import { ghostTrackFrom } from './game/friendGhost'
import { loadWallet, playerRigColors } from './game/wallet'
import { COLORS_PLAYER } from './three/rig'
import { LogUplink } from './diag/uplink'
import { apiUrl, isLegacyHost, CANONICAL_ORIGIN } from './apiBase'
import {
  CORE_CHOICES, EXTRA_BLOCKS, SQUAT_CHOICES, buildPrepSteps, hasPrep, loadPrepPlan, loadPrepTempos, prepEstimateSec, prepLabel, savePrepPlan, tempoKeyOf,
  type PrepPlan, type PrepSummary,
} from './game/prep'
import { PrepScreen } from './ui/prepScreen'
import { venueIcon } from './ui/venueIcons'
import { PrepCues } from './audio/prepCues'
import { mountNoteBox, renderJournal } from './ui/journalScreen'
import { dayMarks, dayTitle, loadJournal } from './game/journal'
import { loadPrepLog } from './game/prep'
import { kstDateKey } from './game/daily'
import { buildBoost, type BoostModel } from './game/progress'
import { personalPace } from './game/personalPace'
import { animateBoost, countUp, renderBoost } from './ui/summaryBoost'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

/** 빌드 식별자(커밋 해시·빌드 일시). 화면과 복사 로그에 함께 찍어 보고가 어느 빌드인지 바로 가린다 */
const BUILD = typeof __BUILD__ === 'string' ? __BUILD__ : 'dev'
$('build-stamp').textContent = `빌드 ${BUILD}`
/** 운동 로그 — 타는 동안 기기 값과 화면 값을 나란히 적는다 (diag/rideLog.ts). 진단 로그가 사건을 여기에도 적으므로 맨 위에 둔다 */
const rideLog = new RideLog()
let rideLogStartedAt = 0
let nextRideLogSaveAt = 20
/** 0.25초 넘게 걸린 프레임 수 — 운동 로그의 state 줄에 적고 지운다 (소리·움직임이 끊겼다는 보고를 되짚는다) */
let slowFrames = 0
$('ble-log-build').textContent = BUILD
const show = (id: string) => {
  for (const s of document.querySelectorAll('.screen')) s.classList.remove('active')
  $(id).classList.add('active')
}

let source: RowerSource | null = null
/** 지금 연결된 기기의 페이스 눈금 배율 — 이번 연결의 레이스에서 잰 값. 아직 안 탔으면 null (knownPaceScale이 기록에서 찾는다) */
let devicePaceScale: number | null = null
let session: Session | null = null
let view: View | null = null
let selectedCourse: Course = COURSES[0]!
/**
 * 맞춤 티어 — 페이스 보트의 기준을 고정 숫자가 아니라 내 페이스에서 잡는다 (game/personalPace.ts).
 * 지난 기록이 있으면 최근 세 번의 평균, 없으면 스테디로 출발해 1분 30초에 그동안의 내 페이스로 맞춘다 (Session.autoPaceAt).
 * 달리는 동안에도 페이스 보트가 화면에서 벗어날 만큼 벌어지면 다시 맞춰 옆으로 데려온다 (Session.followPace) —
 * 젓는 손으로는 단추를 누를 수 없으니, 맞춤에서는 페이스 보트가 스스로 따라온다.
 */
const AUTO_TIER_ID = 'auto'
/** 맞춤인데 참고할 기록이 없을 때 출발하는 스플릿 — 스테디 티어와 같다 */
const AUTO_TIER_FALLBACK = PACE_TIERS[1]!
const TIER_KEY = 'makeRowing.tier.v1'
const AUTO_TIER_FOLLOWS = '멀어지면 페이스 보트가 다시 옆으로 따라옵니다'
/**
 * 지금 연결된 기기의 페이스 눈금 배율 (화면 페이스의 1m가 물 위에서 몇 m인지). 같은 자면 1, 아직 모르면 null.
 * 이번 연결에서 잰 값이 먼저고, 없으면 같은 이름의 기기로 탄 가장 최근 기록에서 읽는다.
 */
function knownPaceScale(): number | null {
  if (devicePaceScale !== null) return devicePaceScale
  const name = source?.name
  if (!name) return null
  const last = loadHistory().filter(r => r.device === name).sort((a, b) => b.at.localeCompare(a.at))[0]
  return last ? recordScale(last) : null
}
/** 내 페이스 — 지금 기기와 눈금이 같은 기록에서만 낸다 */
function myPace() { return personalPace(loadHistory(), undefined, knownPaceScale()) }

/**
 * 이 티어로 출발할 기준 스플릿(화면 페이스)과 눈금 배율.
 * 페이스를 5~10분대로 보내는 기기에서는 고정 티어의 숫자(2:15)가 그 화면에서 뜻이 없다 —
 * 같은 눈금의 내 기록이 있으면 그 페이스로 출발하고, 없으면 티어 숫자를 그 눈금으로 옮겨 출발해 달리면서 내 페이스로 맞춘다
 * (measure — 출발 1분 30초에. 그 전에도 1.6배 넘게 어긋나면 Session의 눈금 지킴이가 10초쯤에 맞춘다).
 */
function racePlan(tier: PaceTier = selectedTier): { base: number; scale: number; measure: boolean } {
  const known = knownPaceScale()
  const personal = myPace()
  const auto = tier.id === AUTO_TIER_ID
  const scale = known !== null && isScaled(known) ? known : auto && personal ? personal.scale : 1
  if (scale === 1) return { base: tier.split, scale, measure: auto && !personal?.measured }
  if (personal) return { base: personal.split, scale, measure: !personal.measured }
  return { base: Math.min(BASE_SPLIT_MAX, Math.round(tier.split * scale)), scale, measure: true }
}
/** 지금 기기가 페이스를 거리와 다른 자로 보내는지 — 그러면 고정 단계의 숫자 대신 내 페이스로 출발한다고 알린다 */
function scaledDeviceHint(): string | null {
  return racePlan().scale === 1 ? null : '이 로잉머신은 페이스를 거리와 다른 눈금으로 보냅니다 — 어떤 단계를 골라도 로잉머신 화면에 나오는 내 페이스에 맞춰 출발합니다.'
}

function autoTier(): PaceTier {
  const personal = myPace()
  if (!personal) {
    return { id: AUTO_TIER_ID, label: '맞춤', split: AUTO_TIER_FALLBACK.split, hint: `첫 로잉 — 출발 1분 30초에 그동안의 내 페이스를 재서 페이스 보트를 옆에 둡니다. ${AUTO_TIER_FOLLOWS}` }
  }
  return {
    id: AUTO_TIER_ID, label: '맞춤', split: personal.split,
    hint: personal.measured
      ? `${formatSplitShort(personal.split)} · 최근 기록의 내 페이스로 출발합니다. ${AUTO_TIER_FOLLOWS}`
      : `${formatSplitShort(personal.split)} · 최근 기록의 내 페이스로 출발해 1분 30초에 오늘 페이스로 다시 맞춥니다. ${AUTO_TIER_FOLLOWS}`,
  }
}
/** 맞춤 티어가 내 기록에서 나온 값인지 (아니면 달리면서 잰다) */
function autoTierHasHistory(): boolean { return myPace() !== null }
function loadTier(): PaceTier {
  let id: string | null = null
  try { id = localStorage.getItem(TIER_KEY) } catch { /* 저장소 미지원 */ }
  return PACE_TIERS.find(t => t.id === id) ?? autoTier()
}
function saveTier(id: string) {
  try { localStorage.setItem(TIER_KEY, id) } catch { /* 저장소 미지원 — 이번 세션만 */ }
}
let selectedTier: PaceTier = loadTier()
/** 아바타 체형. 이 브라우저에 저장되어 다음에도 유지된다 */
const AVATAR_KEY = 'makeRowing.avatar.v1'
const AVATARS: { id: RigBody; label: string; hint: string }[] = [
  { id: 'female', label: '여자', hint: '뒤로 묶은 머리' },
  { id: 'male', label: '남자', hint: '모자' },
]
let avatarBody: RigBody = loadAvatarBody()
/**
 * 장소(풍경). 코스(운동 구성)와 따로 고른다. 'auto'면 탈 때마다 직전과 다른 곳이 나온다.
 * 개발 중에는 `?venue=sahara`처럼 붙여 고정할 수 있다.
 */
const VENUE_KEY = 'makeRowing.venue.v1'
const LAST_VENUE_KEY = 'makeRowing.venue.last.v1'
let selectedVenueId: string = loadVenueChoice()
function loadVenueChoice(): string {
  try { return venueById(localStorage.getItem(VENUE_KEY))?.id ?? 'auto' } catch { return 'auto' }
}
function saveVenueChoice(id: string) {
  try { localStorage.setItem(VENUE_KEY, id) } catch { /* 저장소 미지원 — 이번 세션만 */ }
}
/** 이번 레이스의 장소. seed가 있으면(오늘의 도전) 누구에게나 같은 곳이 나온다 */
function venueForRace(seed: string | null): Venue {
  const forced = venueById(new URLSearchParams(location.search).get('venue')) ?? venueById(selectedVenueId)
  if (forced) return forced
  if (seed) {
    let hash = 0
    for (let i = 0; i < seed.length; i++) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0
    return VENUES[hash % VENUES.length]!
  }
  let last: string | null = null
  try { last = localStorage.getItem(LAST_VENUE_KEY) } catch { /* 저장소 미지원 */ }
  const venue = pickVenue(Math.random(), last)
  try { localStorage.setItem(LAST_VENUE_KEY, venue.id) } catch { /* 저장소 미지원 */ }
  return venue
}
/** 플레이 모드. 아바타처럼 이 브라우저에 저장된다 */
const MODE_KEY = 'makeRowing.mode.v1'
let selectedMode: GameModeId = loadMode()
/** 로잉 전 운동(스쿼트·코어) 선택. 이 브라우저에 저장된다 */
let prepPlan: PrepPlan = loadPrepPlan()
/** 방금 끝낸 준비 운동 — 이어서 타는 로잉 기록에 붙인다 */
let pendingPrep: PrepSummary | null = null

function loadAvatarBody(): RigBody {
  try { return localStorage.getItem(AVATAR_KEY) === 'female' ? 'female' : 'male' } catch { return 'male' }
}
function saveAvatarBody(body: RigBody) {
  try { localStorage.setItem(AVATAR_KEY, body) } catch { /* 저장소 미지원 — 이번 세션만 유지 */ }
}
function loadMode(): GameModeId {
  try { return gameModeById(localStorage.getItem(MODE_KEY)).id } catch { return 'classic' }
}
function saveMode(mode: GameModeId) {
  try { localStorage.setItem(MODE_KEY, mode) } catch { /* 저장소 미지원 */ }
}
let wakeLock: WakeLockSentinel | null = null
/** 늦게 끝난 화면 잠금 요청이 종료된 레이스의 잠금을 되살리지 않게 하는 세대 번호 */
let wakeLockGeneration = 0

// Bluetooth 진단은 화면을 이동해도 남아 있어, 나중에 복사해서 확인할 수 있다.
const bleLog: BleDiagnosticEntry[] = []
const BLE_LOG_LIMIT = 120

/**
 * @param quiet 화면을 건드리지 않고 기록만 한다 — 자동 전송 결과·스크립트 오류처럼 사용자가 한 일이 아닌 항목.
 *              (패널이 저절로 열리거나 "연결 기록 보기" 버튼이 생기지 않는다)
 */
function appendBleLog(entry: BleDiagnosticEntry, quiet = false) {
  rideLog.event(rideWall(), entry.code, entry.message)
  bleLog.push(entry)
  if (bleLog.length > BLE_LOG_LIMIT) bleLog.shift()

  const panel = $('ble-log-panel')
  const open = $('btn-log-open')
  if (!quiet) open.hidden = false
  $('ble-log-count').textContent = String(bleLog.length)
  if (!quiet && ($('screen-connect').classList.contains('active') || entry.level === 'warning' || entry.level === 'error')) {
    panel.hidden = false
  }
  const list = $('ble-log-list')
  const item = document.createElement('li')
  item.className = `ble-entry ${entry.level}`

  const meta = document.createElement('div')
  meta.className = 'ble-entry-meta'
  const time = document.createElement('time')
  time.textContent = new Date(entry.at).toLocaleTimeString('ko-KR', { hour12: false })
  const code = document.createElement('code')
  code.textContent = entry.errorName ? `${entry.code} · ${entry.errorName}` : entry.code
  meta.append(time, code)

  const message = document.createElement('div')
  message.className = 'ble-entry-msg'
  message.textContent = entry.message
  item.append(meta, message)
  if (entry.detail) {
    const detail = document.createElement('div')
    detail.className = 'ble-entry-detail'
    detail.textContent = entry.detail
    item.append(detail)
  }
  list.append(item)
  while (list.children.length > BLE_LOG_LIMIT) list.firstElementChild?.remove()
  list.scrollTop = list.scrollHeight
  if (!quiet) $('ble-log-state').textContent = entry.message
}

function bleLogText() {
  return [`build ${BUILD} ${navigator.userAgent}`, ...bleLog.map(entry => {
    const at = new Date(entry.at).toISOString()
    const error = entry.errorName ? ` ${entry.errorName}` : ''
    const detail = entry.detail ? `\n  ${entry.detail}` : ''
    return `[${at}] ${entry.level.toUpperCase()} ${entry.code}${error}\n  ${entry.message}${detail}`
  })].join('\n')
}

/** 지금 보이는 화면 id — 진단 로그에 남긴다 */
function activeScreenId(): string {
  return document.querySelector('.screen.active')?.id ?? '-'
}

/** 브라우저·주소·연결 상태·선택값. "어디서 어떻게 열었는지"가 문제의 절반이다 (iPad Chrome에는 Web Bluetooth가 없다) */
function envText(): string {
  let historyCount = -1
  try { historyCount = loadHistory().length } catch { /* 무시 */ }
  const wallet = loadWallet()
  const standalone = (navigator as { standalone?: boolean }).standalone === true
    || (typeof matchMedia === 'function' && matchMedia('(display-mode: standalone)').matches)
  // 줄마다 따로 감싼다 — 앱이 초기화 도중 죽었을 때(아래쪽 변수가 아직 없다)도 나머지 줄은 서버에 닿아야 한다
  const line = (make: () => string) => { try { return make() } catch (e) { return `env (읽기 실패: ${e instanceof Error ? e.message : String(e)})` } }
  return [
    line(() => `env url=${location.origin}${location.pathname}${location.search} ref=${document.referrer || '-'}`),
    line(() => `env bluetooth=${'bluetooth' in navigator} secure=${window.isSecureContext} online=${navigator.onLine} visible=${document.visibilityState} standalone=${standalone}`),
    line(() => `env viewport=${window.innerWidth}x${window.innerHeight} screen=${screen.width}x${screen.height} dpr=${window.devicePixelRatio} lang=${navigator.language} touch=${navigator.maxTouchPoints}`),
    line(() => `env source=${source ? (source instanceof MockSource ? 'sim' : 'ble') : 'none'} name=${source?.name ?? '-'} status=${source?.status ?? '-'} hrSensor=${hrSensor?.status ?? 'none'} rowerHr=${rowerHr?.bpm ?? '-'}`),
    line(() => `env select course=${selectedCourse.id} tier=${selectedTier.id} mode=${selectedMode} avatar=${avatarBody} prep=${prepLabel(prepPlan) || '-'}`),
    line(() => `env history=${historyCount} coins=${wallet.coins} streak=${wallet.streak} screen=${activeScreenId()} muted=${metronome.isMuted}`),
    // 일지는 개수만 — 느낀 점의 내용은 서버로 보내지 않는다
    line(() => `env preps=${loadPrepLog().length} journalDays=${Object.keys(loadJournal()).length}`),
  ].join('\n')
}

/** 이 브라우저에 저장된 최근 기록 요약 — 기록이 어디서부터 남았는지(곡선의 첫 점)를 서버에서 볼 수 있게 한다 */
function historyDigestText(): string {
  try {
    const all = loadHistory()
    if (!all.length) return 'history (없음)'
    const rows = all.slice(0, 6).map(r => {
      const pts = r.curve ?? []
      const valid = pts.filter(p => isFinite(p.split) && p.split > 0 && p.split <= SPLIT_DISPLAY_MAX)
      return `history ${r.at} ${r.courseId} mode=${r.mode ?? 'classic'} elapsed=${Math.round(r.elapsed)} dist=${Math.round(r.distance)}`
        + ` avg=${isFinite(r.avgSplit) ? r.avgSplit.toFixed(1) : '-'} done=${r.completed} gap=${Math.round(r.gap)}`
        + ` curve=${valid.length}/${pts.length} first=${valid[0]?.t ?? '-'} last=${valid[valid.length - 1]?.t ?? '-'} coins=${r.coins ?? '-'}`
    })
    const curve = (all[0]!.curve ?? []).map(p => `${p.t}:${isFinite(p.split) ? p.split : '-'}`).join(' ')
    return [...rows, `history latest curve ${curve}`].join('\n')
  } catch (e) {
    return `history (읽기 실패: ${e instanceof Error ? e.message : String(e)})`
  }
}

/** 친구 고스트와 타는 중이면 그 이름 — 궤적의 ghost= 표시에 쓴다 */
let raceFriendName: string | null = null

/**
 * 세션 궤적 요약. 출발 뒤 30초는 초마다(출발·기록 시작이 어긋나는 문제를 본다), 그 뒤는 5초마다 한 줄.
 * 페이스 보트·고스트와의 차이, 속도 출처, 기기가 보낸 필드별 횟수를 같이 남겨 실기기 문제를 나중에 되짚는다.
 * @param s 요약 화면에서는 세션을 이미 내려놓았으므로 끝난 세션을 넘겨받는다
 */
function sessionTraceText(s: Session | null = session): string {
  if (!s) return '(세션 없음)'
  const m = s.metrics()
  const d = s.diagnostics()
  const raw = s.lastRaw
  const num = (v: number, digits = 1) => isFinite(v) ? v.toFixed(digits) : '-'
  const ghost = s.ghost ? (raceFriendName ? `friend:${raceFriendName}` : 'pb') : 'none'
  // d는 기기 거리, sd는 화면 속도 적분 거리 — 둘이 벌어지면 콘솔의 페이스와 거리가 서로 다른 모델이라는 뜻이다
  const head = [
    `session course=${s.course.id} mode=${s.mode} base=${s.baseSplit}s phase=${s.phase} elapsed=${m.elapsed.toFixed(1)} remaining=${m.remaining.toFixed(0)} duration=${s.durationSec} ext=${s.extensions} sim=${source instanceof MockSource}`,
    `session dist=${m.distance.toFixed(1)} speedDist=${s.speedDistance.toFixed(1)} paceBoat=${s.paceDistance.toFixed(1)} gap=${m.gap.toFixed(1)} gapTotal=${m.gapTotal.toFixed(1)} follow=${s.followPace ? 'on' : 'off'} ghost=${ghost} ghostGap=${m.ghostGap === null ? '-' : m.ghostGap.toFixed(1)}`
      + ` split=${num(m.split)} target=${num(m.targetSplit)} avg=${num(m.avgSplit)} spm=${m.spm.toFixed(1)} hr=${m.heartRate ?? '-'}`,
    `session speedSource=${m.speedSource} paceDistrusted=${m.paceDistrusted} paceScale=${m.paceScale.toFixed(3)} unit=${m.paceUnit} stalled=${m.stallReason ?? 'no'} strokes=${m.strokeCount}`
      + ` samples=${d.samples} rate=${d.hz.toFixed(2)}Hz fields=${Object.entries(d.fields).map(([k, v]) => `${k}:${v}`).join(',')}`,
    `session lastRaw=${raw ? describeRowerData(raw) : '-'}`,
  ]
  const rows = s.track
    .filter(x => x.t < 30 || x.t % 5 === 0)
    .map(x => `${x.t}\t${x.d.toFixed(0)}\t${x.sd.toFixed(0)}\t${num(x.split)}\t${x.spm.toFixed(1)}\t${x.power.toFixed(0)}\t${x.gap.toFixed(1)}\t${x.hr || '-'}`)
  return [...head, 't\td\tsd\tsplit\tspm\tW\tgap\thr', ...rows].join('\n')
}

/**
 * 진단 로그 + 환경 + 세션 궤적을 서버(/api/log → Vercel Blob)에 올린다.
 * 실기기는 집에 있고 확인은 다른 곳에서 하므로, 버튼을 누르지 않아도 로그가 남게 한다 (src/diag/uplink.ts).
 */
const uplink = new LogUplink(apiUrl('/api/log'))
/**
 * 자동 전송 여부. 개발 서버와 자동화 브라우저(테스트)는 운영 로그를 채우지 않는다 — `?diag=1`을 붙이면 켠다.
 * "서버로 보내기" 버튼은 언제나 보낸다.
 */
const AUTO_DIAG = new URLSearchParams(location.search).get('diag') === '1'
  || (!import.meta.env.DEV && !navigator.webdriver)

function diagBody(reason: string, traceOf: Session | null = session): string {
  const withHistory = reason === 'open' || reason === 'manual' || reason === 'finished' || reason === 'quit'
  return `${bleLogText()}\n\n--- ${reason} @ ${new Date().toISOString()} ---\n${envText()}\n${sessionTraceText(traceOf)}`
    + (withHistory ? `\n${historyDigestText()}` : '')
    // 끝난 운동은 기기가 보낸 값과 화면의 값을 나란히 적은 운동 로그도 같이 보낸다
    + (reason === 'finished' || reason === 'quit' ? `\n--- ride log ---\n${rideLog.text()}` : '')
}

/**
 * @param auto    앱이 스스로 보내는 경우 (AUTO_DIAG가 꺼져 있으면 건너뛴다). 성공은 기록하지 않는다 — 진단 로그 자리를 차지한다
 * @param traceOf 궤적을 남길 세션. 기본은 지금 세션
 */
async function uploadBleLog(reason: string, auto = false, traceOf: Session | null = session): Promise<boolean> {
  if (auto && !AUTO_DIAG) return false
  const r = await uplink.send(diagBody(reason, traceOf), reason)
  if (r.error === 'busy') return false
  if (!r.ok) {
    const last = bleLog[bleLog.length - 1]
    if (!auto || last?.code !== 'log.upload.failed') {
      appendBleLog({
        at: Date.now(), level: 'info', code: 'log.upload.failed',
        message: `서버 전송 실패 (${reason} · ${r.status ?? '네트워크'} ${r.error ?? ''}) — 다음에 앱을 열 때 다시 보냅니다`, detail: r.hint,
      }, auto)
    }
    return false
  }
  if (!auto) appendBleLog({ at: Date.now(), level: 'info', code: 'log.upload.ok', message: `진단 로그를 서버에 보냈습니다 (${reason})`, detail: r.url })
  return true
}

// 앱을 여는 순간: 지난번에 못 보낸 로그를 먼저 보내고, 어떤 브라우저·주소로 열었는지와 최근 기록 요약을 남긴다.
window.setTimeout(async () => {
  if (!AUTO_DIAG) return
  await uplink.flushOutbox()
  await uploadBleLog('open', true)
}, 1_500)

// 화면이 가려지거나 닫히는 순간 레이스 중이면 궤적을 보낸다 (fetch는 끊기므로 sendBeacon)
function beaconIfRiding(reason: string) {
  if (!AUTO_DIAG || !session || session.phase === 'idle' || session.phase === 'finished') return
  const body = diagBody(reason)
  // 방금(15초 안) 보냈으면 보관함에만 넣는다 — 화면을 껐다 켤 때마다 서버에 쌓이지 않게. 못 보낸 꼬리는 다음에 열 때 올라간다
  if (Date.now() - uplink.lastAttemptAt < 15_000) uplink.stash(body, reason)
  else uplink.beacon(body, reason)
}
window.addEventListener('pagehide', () => beaconIfRiding('pagehide'))
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') beaconIfRiding('hidden') })

// 스크립트 오류도 진단 로그에 남기고 서버로 보낸다 — 화면에는 띄우지 않는다
let jsErrorCount = 0
let jsErrorUploads = 0
let jsErrorTimer: number | null = null
function recordJsError(kind: 'error' | 'rejection', message: string, detail?: string) {
  if (jsErrorCount >= 20) return
  jsErrorCount++
  appendBleLog({ at: Date.now(), level: 'info', code: `js.${kind}`, message: message.slice(0, 300), detail: detail?.slice(0, 1_200) }, true)
  if (jsErrorUploads >= 3 || jsErrorTimer !== null) return
  jsErrorTimer = window.setTimeout(() => {
    jsErrorTimer = null
    jsErrorUploads++
    void uploadBleLog('js-error', true)
  }, 4_000)
}
window.addEventListener('error', e => {
  recordJsError('error', e.message || 'error', `${e.filename ?? ''}:${e.lineno ?? 0}:${e.colno ?? 0}\n${e.error instanceof Error ? e.error.stack ?? '' : ''}`)
})
window.addEventListener('unhandledrejection', e => {
  const reason: unknown = e.reason
  recordJsError('rejection', reason instanceof Error ? `${reason.name}: ${reason.message}` : String(reason), reason instanceof Error ? reason.stack : undefined)
})

$('btn-log-send').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('btn-log-send')
  button.disabled = true
  button.textContent = '보내는 중…'
  const ok = await uploadBleLog('manual')
  button.textContent = ok ? '보냈습니다' : '전송 실패'
  window.setTimeout(() => { button.textContent = '서버로 보내기'; button.disabled = false }, 1_600)
})

$('btn-log-copy').addEventListener('click', async () => {
  const button = $<HTMLButtonElement>('btn-log-copy')
  try {
    await navigator.clipboard.writeText(bleLogText())
    button.textContent = '복사됨'
  } catch {
    button.textContent = '복사 실패'
  }
  window.setTimeout(() => { button.textContent = '복사' }, 1_400)
})

/** 클립보드에 넣는다. 권한이 없거나 오래된 브라우저면 숨은 글상자를 골라 복사한다 */
async function copyText(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true } catch { /* 아래로 */ }
  try {
    const box = document.createElement('textarea')
    box.value = text
    box.setAttribute('readonly', '')
    box.style.cssText = 'position:fixed;left:0;top:0;opacity:0'
    document.body.append(box)
    box.select()
    box.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    box.remove()
    return ok
  } catch { return false }
}

// '운동 로그 복사' — 방금(또는 가장 최근에) 탄 운동의 기기 값·화면 값 기록. 요약 화면과 진단 패널에 하나씩 있다
for (const id of ['btn-sum-log', 'btn-ride-log-copy']) {
  $(id).addEventListener('click', async () => {
    const button = $<HTMLButtonElement>(id)
    const label = button.textContent
    const text = rideLog.active ? rideLog.text() : loadRideLogs(localStorage)[0]?.text
    button.textContent = !text ? '운동 로그 없음' : await copyText(text) ? '복사됨 — 채팅에 붙여넣기' : '복사 실패'
    window.setTimeout(() => { button.textContent = label }, 1_800)
  })
}

$('btn-log-clear').addEventListener('click', () => {
  bleLog.length = 0
  $('ble-log-list').replaceChildren()
  $('ble-log-state').textContent = '로그를 지웠습니다'
  $('ble-log-count').textContent = '0'
  $('btn-log-open').hidden = true
})

$('btn-log-open').addEventListener('click', () => { $('ble-log-panel').hidden = false })
$('btn-log-close').addEventListener('click', () => { $('ble-log-panel').hidden = true })

// ── 연결 화면 ───────────────────────────────────────────────
// 옛 배포 주소(chatgpt.site)는 직접 다시 배포해야만 갱신된다. 거기서 열었으면 늘 최신인 새 주소를 알려 준다.
if (isLegacyHost()) {
  $('old-host').hidden = false
  $('old-host-go').addEventListener('click', () => { location.href = `${CANONICAL_ORIGIN}/` })
}
const note = $('connect-note')
const isIPad = /iPad/i.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
if (!navigator.bluetooth) {
  // 12-14 실기기 로그: iPad Chrome(CriOS)에서 연결 버튼을 8번 눌렀다 — iPad의 Chrome·Safari에는 Web Bluetooth가 없다.
  // 아래쪽 회색 메모는 안 읽히므로 연결 버튼을 숨기고 그 자리에 안내 카드를 세운다. 시뮬레이터·기록은 그대로 쓸 수 있다.
  const ua = navigator.userAgent
  const browser = /CriOS/.test(ua) ? 'Chrome' : /FxiOS/.test(ua) ? 'Firefox' : /EdgiOS/.test(ua) ? 'Edge' : isIPad ? 'Safari' : '이 브라우저'
  const url = `${location.origin}${location.pathname}`
  $('btn-ble').hidden = true
  $('btn-ble-all').hidden = true
  $('ble-help').hidden = true
  $('no-ble').hidden = false
  $('no-ble-title').textContent = isIPad
    ? `iPad ${browser}에서는 로잉머신에 연결할 수 없습니다`
    : '이 브라우저는 Web Bluetooth를 지원하지 않습니다'
  if (!isIPad) $('no-ble-body').textContent = '데스크톱은 Chrome 또는 Edge로 이 주소를 열면 연결됩니다. iPad는 Bluefy 앱을 쓰세요.'
  $('no-ble-url').textContent = url
  $('no-ble-copy').addEventListener('click', async () => {
    const button = $<HTMLButtonElement>('no-ble-copy')
    try { await navigator.clipboard.writeText(url); button.textContent = '복사됨' } catch { button.textContent = '길게 눌러 복사' }
    window.setTimeout(() => { button.textContent = '주소 복사' }, 1_600)
  })
  note.innerHTML = '시뮬레이터는 어디서든 동작합니다. 로잉머신 연결은 Bluefy(iPad) 또는 Chrome/Edge(데스크톱)에서만 됩니다.'
} else if (!window.isSecureContext) {
  note.innerHTML = '현재 <b>HTTPS가 아닙니다.</b> Web Bluetooth는 secure context에서만 동작합니다.<br>' +
    '<code>npm run tunnel</code>로 HTTPS 주소를 만들어 접속하세요.'
} else {
  note.innerHTML = (isIPad
    ? '<b>정상 동작:</b> 연결 버튼을 누르면 주변 Bluetooth 기기 선택창이 떠야 합니다.<br>' +
      'Bluefy 주소창에서 직접 연 뒤, iPad 설정 → 개인정보 보호 및 보안 → Bluetooth에서 Bluefy 권한을 허용하세요.<br>'
    : '') +
    '로잉머신 전원을 켜고 다른 앱과의 블루투스 연결을 먼저 해제하세요. ' +
    '목록에 로잉머신이 없으면 <b>주변 Bluetooth 기기 전체 보기</b>를 눌러보세요.'
}
const audioCredits = document.createElement('a')
audioCredits.href = AMBIENT_AUDIO_ATTRIBUTION_URL
audioCredits.target = '_blank'
audioCredits.rel = 'noopener'
audioCredits.textContent = '주변음 출처 및 라이선스'
note.append(document.createElement('br'), audioCredits)

async function connectBle(scanMode: BleScanMode) {
  const err = $('connect-err')
  const primary = $<HTMLButtonElement>('btn-ble')
  const allDevices = $<HTMLButtonElement>('btn-ble-all')
  const button = scanMode === 'all' ? allDevices : primary
  const originalLabel = button.textContent ?? '로잉머신 연결'
  err.textContent = ''
  $('ble-log-panel').hidden = false
  primary.disabled = true
  allDevices.disabled = true
  button.textContent = '연결 확인 중…'
  const src = new FtmsSource()
  src.onDiagnostic(appendBleLog)
  // 로잉머신이 심박 서비스를 따로 내보내면 그 값을 쓴다. 따로 연결한 벨트가 살아 있으면 그쪽이 우선이다.
  src.onHeartRate((bpm, at) => {
    if (source !== src && source !== null) return
    rowerHr = { bpm, at }
    if (hrSensor?.status === 'connected') return
    session?.setExternalHeartRate(bpm, at)
    if ($('screen-course').classList.contains('active')) syncHrRow()
  })
  src.onStatus((s, d) => {
    if (s === 'error') {
      err.textContent = d ?? '연결에 실패했습니다'
      $('ble-log-panel').hidden = false   // 실패했으면 로그를 다시 펼쳐 원인을 보여준다
    }
    // 자동 재연결이 생기면서 예기치 않은 끊김은 'disconnected'가 아니라 'reconnecting'으로 온다.
    // 이걸 안 잡으면 연결이 끊겨도 화면에 아무것도 안 뜬다.
    if (s === 'reconnecting') {
      err.textContent = '연결이 끊어져 다시 연결하는 중입니다…'
      $('ble-log-panel').hidden = false
      if ($('screen-race').classList.contains('active')) {
        const alert = $('ble-race-alert')
        alert.textContent = '로잉머신 연결이 끊어졌습니다. 자동으로 다시 연결하는 중입니다.'
        alert.classList.add('on')
      }
    }
    if (s === 'connected') {
      err.textContent = ''
      $('ble-race-alert').classList.remove('on')
    }
    if (s === 'disconnected') {
      err.textContent = '로잉머신 연결이 끊어졌습니다'
      if ($('screen-race').classList.contains('active')) {
        const alert = $('ble-race-alert')
        alert.textContent = '로잉머신 연결이 끊어졌습니다. 연결 화면의 진단 로그에서 원인을 확인할 수 있습니다.'
        alert.classList.add('on')
      }
    }
  })
  try {
    await src.connect(scanMode)
    source = src
    devicePaceDistrusted = false
    devicePaceScale = null
    $('simctl').classList.remove('on')
    $('ble-log-panel').hidden = true
    goCourseSelect()
    // 첫 패킷 몇 개(기기가 어떤 필드를 어떤 값으로 보내는지)와 심박 서비스 유무가 찍힌 뒤에 서버로 보낸다
    window.setTimeout(() => { if (source === src) void uploadBleLog('connected', true) }, 8_000)
  } catch (error) {
    if (scanMode === 'ftms' && error instanceof DOMException && error.name === 'NotFoundError') {
      err.textContent = 'FTMS 목록에서 찾지 못했습니다. 아래 “주변 Bluetooth 기기 전체 보기”로 다시 시도하세요.'
    }
    // 연결 실패도 서버에 남긴다 (연달아 누르면 20초에 한 번만)
    if (Date.now() - uplink.lastAttemptAt > 20_000) void uploadBleLog('connect-failed', true)
  }
  finally {
    primary.disabled = false
    allDevices.disabled = false
    button.textContent = originalLabel
  }
}

// iPad/Bluefy는 광고 필터 호환성 차이가 있어 처음부터 전체 선택창을 여는 편이 안정적이다.
$('btn-ble').addEventListener('click', () => void connectBle(isIPad ? 'all' : 'ftms'))
$('btn-ble-all').addEventListener('click', () => void connectBle('all'))

$('btn-sim').addEventListener('click', async () => {
  // 개발용: `?simquirk=excider`면 페이스 눈금이 거리와 다른 콘솔을 흉내 낸다
  const src = new MockSource(new URLSearchParams(location.search).get('simquirk') === 'excider' ? 'excider' : null)
  await src.connect()
  source = src
  devicePaceDistrusted = false
  devicePaceScale = null
  $('simctl').classList.add('on')
  goCourseSelect()
})

// ── 심박 센서 (선택) ────────────────────────────────────────
// 로잉머신이 FTMS로 심박을 안 보내면 HUD의 심박 칸이 '—'로 남는다. 벨트·시계를 따로 붙이면 그 값이 우선한다.
let hrSensor: HeartRateSensor | null = null
let lastHr: { bpm: number; at: number } | null = null
/** 로잉머신 자신의 심박 서비스에서 받은 마지막 값 */
let rowerHr: { bpm: number; at: number } | null = null

function syncHrRow() {
  const row = $('hr-row')
  if (!navigator.bluetooth) { row.hidden = true; $('hr-help').hidden = true; return }
  row.hidden = false
  $('hr-help').hidden = false
  const status = hrSensor?.status ?? 'idle'
  const title = $('hr-title')
  const sub = $('hr-sub')
  const button = $<HTMLButtonElement>('btn-hr')
  const name = hrSensor?.name || '심박 센서'
  button.disabled = status === 'connecting'
  row.classList.toggle('live', status === 'connected' && lastHr !== null)
  if (lastHr) row.style.setProperty('--beat', `${(60 / lastHr.bpm).toFixed(2)}s`)
  switch (status) {
    case 'connecting':
      title.textContent = '심박 센서'
      sub.textContent = '기기 선택창에서 벨트나 시계를 고르세요'
      button.textContent = '연결 중…'
      break
    case 'connected':
      title.textContent = `${name} · 연결됨`
      sub.textContent = lastHr ? `${lastHr.bpm} bpm` : '심박을 기다리는 중 — 벨트가 피부에 닿아 있어야 합니다'
      button.textContent = '해제'
      break
    case 'reconnecting':
      title.textContent = `${name} · 다시 연결하는 중`
      sub.textContent = '벨트가 멀어졌거나 꺼졌습니다'
      button.textContent = '해제'
      break
    default:
      title.textContent = '심박 센서'
      sub.textContent = status === 'error'
        ? '연결하지 못했습니다. 벨트가 다른 앱에 붙어 있으면 먼저 떼어 주세요'
        : rowerHr
          ? `로잉머신에서 심박을 받는 중 · ${rowerHr.bpm} bpm`
          : '로잉머신이 심박을 보내지 않으면 심박 벨트나 시계를 따로 연결하세요'
      button.textContent = '연결'
  }
}

$('btn-hr').addEventListener('click', async () => {
  if (hrSensor && (hrSensor.status === 'connected' || hrSensor.status === 'reconnecting')) {
    await hrSensor.disconnect()
    hrSensor = null
    lastHr = null
    syncHrRow()
    return
  }
  const sensor = new HeartRateSensor()
  hrSensor = sensor
  let firstReading = true
  sensor.onStatus((status, detail) => {
    // 심박 센서(벨트·시계·Apple Watch 방송 앱)의 연결 경과도 진단 로그에 남긴다 — 화면은 건드리지 않는다
    appendBleLog({ at: Date.now(), level: 'info', code: `hr.${status}`, message: `심박 센서 ${sensor.name || '(선택 전)'}: ${status}`, detail }, true)
    if (hrSensor === sensor) syncHrRow()
  })
  sensor.onReading((bpm, at) => {
    if (hrSensor !== sensor) return
    if (firstReading) {
      firstReading = false
      appendBleLog({ at: Date.now(), level: 'info', code: 'hr.first', message: `심박 센서 ${sensor.name}: 첫 값 ${bpm} bpm` }, true)
    }
    lastHr = { bpm, at }
    session?.setExternalHeartRate(bpm, at)
    if ($('screen-course').classList.contains('active')) syncHrRow()
  })
  try {
    await sensor.connect(isIPad ? 'all' : 'hr')
  } catch {
    // 상태 콜백이 이미 문구를 바꿨다. 사용자가 선택창을 닫은 것도 여기로 온다.
    if (hrSensor === sensor) hrSensor = null
    syncHrRow()
  }
})

// ── 코스 선택 ───────────────────────────────────────────────
function goCourseSelect() {
  renderAvatars()
  renderTiers()
  renderModes()
  renderVenues()
  renderCourses()
  syncHrRow()
  // 오늘의 도전·친구 고스트·내 보트(코인 해금)·별명·최대 심박 — src/ui/garage.ts
  setGarageTier(selectedTier.id)
  renderArcadeSelect(selectHooks)
  renderPrepPick()
  show('screen-course')
}

/** 로잉 전 운동 고르기 — 스쿼트 개수와 코어 라운드. 고르면 시작 버튼이 운동 안내부터 연다 */
function renderPrepPick() {
  const chip = (label: string, selected: boolean, onPick: () => void) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'prep-chip' + (selected ? ' sel' : '')
    b.setAttribute('aria-pressed', String(selected))
    b.textContent = label
    b.addEventListener('click', () => { onPick(); savePrepPlan(prepPlan); renderPrepPick() })
    return b
  }
  // 아령은 스쿼트에 붙는 선택이다 — 켜면 같은 세트를 아령을 들고 한다. 스쿼트가 없으면 고를 수 없다
  const dumbbellChip = chip('아령 들고', prepPlan.dumbbell === true && prepPlan.squats > 0, () => {
    const { dumbbell: was, ...rest } = prepPlan
    prepPlan = was ? rest : { ...rest, dumbbell: true }
  })
  dumbbellChip.disabled = prepPlan.squats === 0
  dumbbellChip.title = '스쿼트를 아령을 가슴 앞에 들고 합니다 (무게는 자세가 무너지지 않는 만큼)'
  $('prep-squats').replaceChildren(...SQUAT_CHOICES.map(n =>
    chip(n === 0 ? '없음' : `${n}개`, prepPlan.squats === n, () => { prepPlan = { ...prepPlan, squats: n } })), dumbbellChip)
  $('prep-core').replaceChildren(...CORE_CHOICES.map(c =>
    chip(c.label, prepPlan.core === c.id, () => { prepPlan = { ...prepPlan, core: c.id } })))
  // 추가 운동은 여러 개를 함께 고를 수 있다 — 다시 누르면 빠진다
  const extras = prepPlan.extras ?? []
  $('prep-extras').replaceChildren(...EXTRA_BLOCKS.map(b => {
    const el = chip(b.label, extras.includes(b.id), () => {
      prepPlan = { ...prepPlan, extras: extras.includes(b.id) ? extras.filter(x => x !== b.id) : [...extras, b.id] }
    })
    el.title = b.hint
    return el
  }))
  const on = hasPrep(prepPlan)
  if (on) {
    const steps = buildPrepSteps(prepPlan)
    const tempos = loadPrepTempos()
    const minutes = Math.max(1, Math.round(prepEstimateSec(steps, s => tempos[tempoKeyOf(s)] ?? s.tempo) / 60))
    $('prep-hint').textContent = `${prepLabel(prepPlan)} · 약 ${minutes}분. 시작을 누르면 운동 안내가 먼저 나오고, 끝나면 로잉으로 넘어갑니다. 횟수는 박자에 맞춰 자동으로 셉니다.`
  } else {
    $('prep-hint').textContent = '고르면 로잉 전에 운동 안내가 먼저 나옵니다. 스쿼트는 20개씩 세트로 나눠 20초씩 쉬고(6세트는 와이드 스쿼트) "아령 들고"를 켜면 아령을 든 채로 합니다. 추가 운동(하체·상체·전신)은 여러 개를 함께 고를 수 있습니다.'
  }
  $('btn-start').textContent = on ? '운동 후 로잉 시작' : '시작'
}

/** 코스 선택 화면의 재미 요소(오늘의 도전·친구 고스트)가 선택을 바꿀 때 쓰는 고리 */
const selectHooks = {
  current: () => ({ courseId: selectedCourse.id, tierId: selectedTier.id, mode: selectedMode }),
  pick: (sel: { courseId?: string; tierId?: string; mode?: GameModeId }) => {
    if (sel.courseId) selectedCourse = COURSES.find(c => c.id === sel.courseId) ?? selectedCourse
    if (sel.tierId) { selectedTier = PACE_TIERS.find(t => t.id === sel.tierId) ?? selectedTier; saveTier(selectedTier.id) }
    if (sel.mode) { selectedMode = sel.mode; saveMode(sel.mode) }
    goCourseSelect()
  },
}

function renderVenues() {
  const el = $('venues')
  el.innerHTML = ''
  const options = [{ id: 'auto', label: '자동', hint: '탈 때마다 바뀜' }, ...VENUES.map(v => ({ id: v.id, label: v.label, hint: v.location }))]
  for (const o of options) {
    const b = document.createElement('button')
    b.className = 'tier venue' + (o.id === selectedVenueId ? ' sel' : '')
    b.setAttribute('aria-pressed', String(o.id === selectedVenueId))
    b.innerHTML = `${venueIcon(o.id)}<b>${o.label}</b><span>${o.hint}</span>`
    b.addEventListener('click', () => { selectedVenueId = o.id; saveVenueChoice(o.id); renderVenues(); renderCourses() })
    el.appendChild(b)
  }
}

function renderModes() {
  const el = $('modes')
  el.innerHTML = ''
  for (const m of GAME_MODES) {
    const b = document.createElement('button')
    b.className = 'tier mode' + (m.id === selectedMode ? ' sel' : '')
    b.setAttribute('aria-pressed', String(m.id === selectedMode))
    b.innerHTML = `<b>${m.label}</b><span>${m.hint}</span>`
    b.addEventListener('click', () => { selectedMode = m.id; saveMode(m.id); renderModes(); renderArcadeSelect(selectHooks) })
    el.appendChild(b)
  }
  $('mode-hint').textContent = gameModeById(selectedMode).description
}

function renderAvatars() {
  const el = $('avatars')
  el.innerHTML = ''
  for (const a of AVATARS) {
    const b = document.createElement('button')
    b.className = 'tier avatar' + (a.id === avatarBody ? ' sel' : '')
    b.setAttribute('aria-pressed', String(a.id === avatarBody))
    b.innerHTML = `<b>${a.label}</b><span>${a.hint}</span>`
    b.addEventListener('click', () => { avatarBody = a.id; saveAvatarBody(a.id); renderAvatars() })
    el.appendChild(b)
  }
}

function renderTiers() {
  const el = $('tiers')
  el.innerHTML = ''
  // 맞춤은 기록이 쌓일 때마다 값이 달라지므로 그릴 때마다 다시 계산한다
  const auto = autoTier()
  if (selectedTier.id === AUTO_TIER_ID) selectedTier = auto
  for (const t of [auto, ...PACE_TIERS]) {
    const b = document.createElement('button')
    b.className = 'tier' + (t.id === selectedTier.id ? ' sel' : '')
    b.setAttribute('aria-pressed', String(t.id === selectedTier.id))
    const sub = t.id === AUTO_TIER_ID && !autoTierHasHistory() ? '달리면서 측정' : formatSplitShort(t.split)
    // 강도 눈금: 가볍게 1칸 … 전력 5칸. 색도 위로 갈수록 짙어진다 (index.html .tier[data-tier])
    const level = PACE_TIERS.findIndex(p => p.id === t.id) + 1
    b.dataset.tier = t.id
    const pips = level > 0 ? `<i class="tier-pips" aria-hidden="true">${'<u class="on"></u>'.repeat(level)}${'<u></u>'.repeat(PACE_TIERS.length - level)}</i>` : ''
    b.innerHTML = `${pips}<b>${t.label}</b><span>${sub}</span>`
    b.addEventListener('click', () => { selectedTier = t; saveTier(t.id); renderTiers(); renderCourses(); setGarageTier(t.id); renderArcadeSelect(selectHooks) })
    el.appendChild(b)
  }
  $('tier-hint').textContent = scaledDeviceHint() ?? selectedTier.hint
}

/** 이 코스에 지난 기록이 있으면 카드에 보여준다 — 달리는 동안 '내 최고' 칩이 이 기록과 견준다는 신호이기도 하다 */
function pbLine(c: Course): string {
  const pb = personalBest(c.id)
  if (!pb) return ''
  return `<div class="pb">내 최고 ${(pb.distance / 1000).toFixed(2)} km · ${formatSplitShort(pb.avgSplit)}/500m</div>`
}

function renderCourses() {
  const el = $('courses')
  el.innerHTML = ''
  for (const group of courseGroups()) {
    const h = document.createElement('div')
    h.className = `group-head ${group.tone}`
    h.textContent = group.label
    el.appendChild(h)

    const note = document.createElement('div')
    note.className = 'group-note'
    note.textContent = group.note
    el.appendChild(note)

    const grid = document.createElement('div')
    grid.className = 'course-grid'
    for (const c of group.courses) {
      const plan = racePlan()
      const dist = projectedDistance(c, plan.base) * plan.scale
      const b = document.createElement('button')
      b.className = `course ${group.tone}` + (c.id === selectedCourse.id ? ' sel' : '')
      b.innerHTML = `
        <div class="chead">
          <div>
            <div class="nm">${c.name}</div>
            <div class="loc">${venueById(selectedVenueId)?.location ?? '장소 자동'}</div>
          </div>
          <div class="ctags">
            <div class="dur">${Math.round(c.durationSec / 60)}분</div>
            <div class="tag">${c.type}</div>
          </div>
        </div>
        ${sparklineSvg(c)}
        <div class="range">페이스 ${courseRangeLabel(c)}</div>
        ${pbLine(c)}
        <div class="desc">${c.description}</div>
        <div class="est">
          <b class="num">${(dist / 1000).toFixed(2)}<i>km</i></b>
          <span>${selectedTier.label} 기준 예상</span>
        </div>`
      b.addEventListener('click', () => { selectedCourse = c; renderCourses(); renderArcadeSelect(selectHooks) })
      grid.appendChild(b)
    }
    el.appendChild(grid)
  }
}

$('btn-back').addEventListener('click', async () => {
  await source?.disconnect()
  source = null
  rowerHr = null
  show('screen-connect')
})

$('btn-start').addEventListener('click', () => {
  if (hasPrep(prepPlan)) startPrep()
  else { pendingPrep = null; startRace() }
})

// ── 기록 화면 ───────────────────────────────────────────────
function goHistory(back: () => void) {
  // 성장 그래프는 폭을 재서 그린다 — 화면을 먼저 보이게 해야 첫 프레임부터 그려져 있다
  show('screen-history')
  renderHistory(back)
}
$('btn-history').addEventListener('click', () => goHistory(() => show('screen-connect')))
$('btn-history-2').addEventListener('click', () => goHistory(() => show('screen-course')))
$('btn-sum-history').addEventListener('click', () => goHistory(() => show('screen-summary')))

// ── 운동 일지 ───────────────────────────────────────────────
/** 요약 화면의 느낀 점 상자에 쓰던 글을 저장하는 함수 — 화면을 떠나기 전에 부른다 */
let flushSummaryNote: (() => void) | null = null
function goJournal(back: () => void) {
  flushSummaryNote?.()
  renderJournal(back)
  show('screen-journal')
}
$('btn-journal').addEventListener('click', () => goJournal(() => show('screen-connect')))
$('btn-journal-2').addEventListener('click', () => goJournal(() => show('screen-course')))
$('btn-sum-journal').addEventListener('click', () => goJournal(() => show('screen-summary')))

// ── 레이스 ──────────────────────────────────────────────────
const cv = $<HTMLCanvasElement>('cv')
let unsub: (() => void) | null = null
const feedbackModal = new FeedbackModal()
const metronome = new RowingMetronome()
const cues = new AudioCues(metronome)
const ambience = new AmbientSoundscape(metronome)
/** 상어 추격 모드의 배경 음악 — 달리는 동안 켜지고 요약·종료·화면 이탈에서 멈춘다 */
const sharkScore = new SharkScore(metronome)
const hud = new RaceHud()
/** 로잉 전 운동 안내 화면 */
const prepScreen = new PrepScreen(new PrepCues(metronome))

/** 로잉 전 운동을 시작한다. 끝나면 완료 카드의 '로잉 시작'이 레이스로 넘긴다 */
function startPrep() {
  if (!source) return
  // 첫 await 전에 — iPad가 Web Audio를 사용자 제스처로 인정한다 (횟수 소리가 여기서 나야 한다)
  void metronome.unlock()
  pendingPrep = null
  void requestWakeLock()
  show('screen-prep')
  prepScreen.start(prepPlan, {
    onRow: summary => { pendingPrep = summary; void startRace() },
    onExit: () => { pendingPrep = null; releaseWakeLock(); goCourseSelect() },
  })
  void uploadBleLog('prep-start', true)
}
/** 재미 요소 — 리듬 콤보·파워 구간·랜드마크 체크포인트·백조·날씨 보너스·심박 존·코인, 그리고 콕스 음성 (src/ui/arcade.ts) */
const coxVoice = new CoxVoice(metronome)
const arcade = new Arcade(hud, coxVoice, ambience)
let racePath: CoursePath = createCoursePath(selectedCourse.id)
let raceTotal = 1

function syncSoundButton() {
  const button = $<HTMLButtonElement>('btn-sound')
  button.textContent = metronome.isMuted ? '×♪' : '♪'
  button.setAttribute('aria-pressed', String(metronome.isMuted))
  button.title = metronome.isMuted ? '모든 운동 소리 켜기' : '모든 운동 소리 끄기'
  button.setAttribute('aria-label', button.title)
}
syncSoundButton()

$('btn-sound').addEventListener('click', () => {
  if (metronome.toggleMuted()) cues.stopSpeech()
  syncSoundButton()
})

/**
 * 피드백 주기 (초). 기본 5분.
 * 개발 중에는 `?checkpoint=20` 처럼 붙여서 짧게 돌려볼 수 있다.
 */
const CHECKPOINT = (() => {
  const q = Number(new URLSearchParams(location.search).get('checkpoint'))
  return q > 0 ? q : 5 * 60
})()
/** 남은 시간이 이보다 적으면 띄우지 않는다 — 곧 요약이 나온다 */
const MIN_TAIL = 45
let lastCheckpoint = 0
let unsubStatus: (() => void) | null = null
/** 구간이 바뀔 때만 소리를 내기 위한 직전 구간 이름 */
let lastStepLabel: string | null = null
/** 끊김 배너를 원인까지 바뀔 때 갱신하기 위한 직전 값 */
let lastStallReason: StallReason = null
/** 구간 전환이 강해지는 방향인지 판단하기 위한 직전 강도 */
let lastStepIntensity = 1
/** 출발 대기 → 출발 전환을 잡기 위한 직전 세션 상태 */
let lastPhase: Phase | null = null
/** 다음 자동 업로드 시각 (세션 시계, 초). 출발 90초 뒤 처음, 그 뒤 5분마다 */
let nextRaceUploadAt = 90
/** 다음 보관함 저장 시각 (세션 시계, 초) — 탭이 죽어도 궤적이 남게 30초마다 */
let nextStashAt = 30
const RACE_UPLOAD_EVERY = 300
/** 기기 페이스를 버리고 거리로 잰 속도로 바꾼 사실을 진단 로그에 한 번만 남기기 위한 직전 값 */
let lastPaceDistrusted = false
/**
 * 지금 연결된 기기의 페이스를 못 믿는다고 판정했는지 — 다음 레이스가 물려받는다 (세션은 레이스마다 새로 만들어진다).
 * 안 물려주면 페이스가 틀린 기기는 매 레이스 처음 6~10초를 엉터리 페이스로 시작한다. 기기를 다시 연결하면 지운다.
 */
let devicePaceDistrusted = false
/** 눈금 판정이 바뀐 순간을 진단 로그에 한 번만 남기기 위한 직전 값 */
let lastPaceScaled = false
/** 재미 요소 층에서 예외가 났을 때 세션당 한 번만 기록하고 끄기 위한 표시 */
let arcadeErrorLogged = false

// ── "10분 더 타실래요?" ─────────────────────────────────────
// 코스를 다 타면 바로 요약으로 넘기지 않고 묻는다. 묻는 동안에도 세션은 계속 달린다 — 사용자는 아직 젓고 있다.
// 완주 순간의 지표를 따로 잡아 두므로(baseSnapshot) 코스 기록·개인 최고·고스트 비교는 연장과 섞이지 않는다.
/** 한 번에 늘리는 시간 (초) */
const EXTEND_SEC = 600
/** 물어보고 기다리는 시간 (ms). 답이 없으면 끝낸다 — 자리를 떴을 수 있다 */
const EXTEND_PROMPT_MS = 20_000
/** 연장할 수 있는 횟수. 강둑을 그만큼(20분)만 더 깔아 둔다 (world.ts maxStation) */
const EXTEND_MAX = 2
/** 코스를 완주한 순간의 지표와 그때까지의 궤적 길이 */
let baseSnapshot: { m: Metrics; trackLength: number } | null = null
/** 질문이 떠 있으면 닫힐 시각 (performance.now 기준 ms). 떠 있지 않으면 null */
let extendDeadline: number | null = null

function openExtendPrompt() {
  if (!session) return
  const minutes = Math.round(session.durationSec / 60)
  // 처음 끝에 닿았을 때만 코스 완주로 잡는다. 연장을 마친 뒤 다시 물을 때는 그대로 둔다
  if (!baseSnapshot) {
    baseSnapshot = { m: session.metrics(), trackLength: session.track.length }
    cues.finish()
  } else {
    coxVoice.sfx('good')
  }
  $('extend-title').textContent = session.extensions === 0 ? `${minutes}분 완주!` : `${minutes}분째 — 연장 완료!`
  $('extend-sub').textContent = `${EXTEND_SEC / 60}분 더 타실래요?`
  $('extend-prompt').hidden = false
  extendDeadline = performance.now() + EXTEND_PROMPT_MS
  // 막대가 20초에 걸쳐 줄어든다
  const bar = $('extend-bar')
  bar.style.transition = 'none'
  bar.style.transform = 'scaleX(1)'
  void bar.offsetWidth
  bar.style.transition = `transform ${EXTEND_PROMPT_MS}ms linear`
  bar.style.transform = 'scaleX(0)'
}

function closeExtendPrompt() {
  extendDeadline = null
  $('extend-prompt').hidden = true
}

/** 매 프레임: 질문을 띄우고, 남은 시간을 쓰고, 시간이 다 되면 끝낸다 */
function tickExtendPrompt(now: number) {
  if (!session) return
  if (session.reachedEnd && extendDeadline === null) openExtendPrompt()
  if (extendDeadline === null) return
  const left = Math.max(0, Math.ceil((extendDeadline - now) / 1000))
  const hint = `누르지 않으면 ${left}초 뒤 끝납니다 · 완주 기록은 그대로 남아요`
  if ($('extend-hint').textContent !== hint) $('extend-hint').textContent = hint
  if (now >= extendDeadline) {
    closeExtendPrompt()
    session.finish()
  }
}

$('extend-yes').addEventListener('click', () => {
  if (!session || extendDeadline === null) return
  closeExtendPrompt()
  session.extend(EXTEND_SEC)
  // 더는 연장할 수 없으면 다음 끝에서는 묻지 않고 끝낸다
  if (session.extensions >= EXTEND_MAX) session.holdAtEnd = false
  raceTotal = session.projectedTotal()
  hud.setDuration(session.durationSec)
  hud.setTotal(raceTotal)
  arcade.extend(session)
  showModeToast(`${EXTEND_SEC / 60}분 더!`, '완주 기록은 저장됐어요 · 여기부터는 보너스', 'win')
  coxVoice.sfx('good')
})
$('extend-no').addEventListener('click', () => {
  if (!session || extendDeadline === null) return
  closeExtendPrompt()
  session.finish()
})

window.addEventListener('resize', () => { view?.resize(); if (view) hud.resize() })
window.addEventListener('orientationchange', () => setTimeout(() => { view?.resize(); if (view) hud.resize() }, 150))

// ── 운동 로그 (diag/rideLog.ts) ─────────────────────────────
function rideWall(): number { return (performance.now() - rideLogStartedAt) / 1000 }
function saveRideLog() {
  if (!rideLog.active) return
  try { storeRideLog(localStorage, { id: rideLog.id, text: rideLog.text() }) } catch { /* 저장소 미지원 */ }
}
function startRideLog(s: Session, plan: { base: number; scale: number; measure: boolean }) {
  rideLogStartedAt = performance.now()
  nextRideLogSaveAt = 20
  slowFrames = 0
  rideLog.start(new Date().toISOString(), {
    build: BUILD, ua: navigator.userAgent,
    device: source?.name, sim: source instanceof MockSource,
    course: s.course.id, tier: selectedTier.id, mode: s.mode, duration: s.durationSec,
    base: plan.base, presetScale: plan.scale, autoPaceAt: s.autoPaceAt, follow: s.followPace,
    history: loadHistory().length, muted: metronome.isMuted, audio: metronome.audioNodes?.ctx.state ?? 'none',
    viewport: `${window.innerWidth}x${window.innerHeight}`,
  })
}
function tickRideLog(s: Session, m: Metrics) {
  if (!rideLog.active) return
  const wall = rideWall()
  rideLog.tick({
    wall, t: m.elapsed, phase: m.stalled ? `stall-${m.stallReason ?? ''}` : s.phase, raw: s.lastRaw,
    split: m.split, target: m.targetSplit, avg: m.avgSplit, distance: m.distance, gap: m.gap,
    spm: m.spm, power: m.power, hr: m.heartRate ?? null, source: m.speedSource, scale: m.paceScale,
  })
  if (wall >= nextRideLogSaveAt) {
    nextRideLogSaveAt = wall + 20
    rideLog.event(wall, 'state', `audio=${metronome.audioNodes?.ctx.state ?? 'none'} muted=${metronome.isMuted} visible=${document.visibilityState} slowFrames=${slowFrames} base=${s.baseSplit} K=${m.paceScale.toFixed(3)} strokes=${m.strokeCount}`)
    slowFrames = 0
    saveRideLog()
  }
}
document.addEventListener('visibilitychange', () => {
  rideLog.event(rideWall(), 'visibility', document.visibilityState)
  if (document.visibilityState === 'hidden') saveRideLog()
})

async function startRace() {
  if (!source) return
  // 첫 await 전에 호출되어야 iPad가 Web Audio를 사용자 제스처로 인정한다.
  void metronome.unlock()
  cues.primeSpeech()
  metronome.stop()
  // 링크로 받은 친구 고스트가 이 코스 것이면 내 최고 기록 대신 친구 기록과 견준다 (보트로 그리지는 않는다 — 옆 보트는 하나뿐)
  const friend = friendGhostFor(selectedCourse.id)
  const ghost = friend ? ghostTrackFrom(friend) : loadGhost(selectedCourse.id)
  // 개발 중에는 `?weather=seed`로 날씨 일정을 고정해 같은 하늘을 다시 볼 수 있다.
  // 오늘의 도전은 날짜가 seed라 상어·파워 구간·백조·날씨까지 모두 같은 레이스다.
  const daily = activeDaily({ courseId: selectedCourse.id, tierId: selectedTier.id, mode: selectedMode })
  const weatherSeed = new URLSearchParams(location.search).get('weather') ?? daily?.seed ?? null
  const plan = racePlan()
  // 코스는 운동 구성만 정하고, 풍경은 고른 장소(자동이면 직전과 다른 곳)를 입힌다
  const raceCourse: Course = { ...selectedCourse, venue: venueForRace(daily?.seed ?? null) }
  session = new Session(
    raceCourse, plan.base, ghost,
    weatherSeed ? `${selectedCourse.id}:${weatherSeed}` : undefined, selectedMode,
  )
  nextRaceUploadAt = 90
  nextStashAt = 30
  raceFriendName = friend?.name ?? null
  // 끝에 닿으면 "10분 더 타실래요?"를 묻는다 (tickExtendPrompt)
  session.holdAtEnd = true
  baseSnapshot = null
  closeExtendPrompt()
  arcadeErrorLogged = false
  hideModeToast()
  const knownHr = (hrSensor?.status === 'connected' ? lastHr : null) ?? rowerHr
  if (knownHr) session.setExternalHeartRate(knownHr.bpm, knownHr.at)
  if (devicePaceDistrusted) session.presetPaceDistrust(true)
  lastPaceDistrusted = devicePaceDistrusted
  if (plan.scale !== 1) session.presetPaceScale(plan.scale)
  lastPaceScaled = plan.scale !== 1
  // 맞춤인데 참고할 기록이 없거나, 있어도 화면 페이스로 잰 기록이 아니면(예전 빌드의 기록) 달리면서 잰다 —
  // 출발 1분 30초에 내 페이스로 기준을 잡는다
  const autoSelected = selectedTier.id === AUTO_TIER_ID
  session.autoPaceAt = plan.measure ? AUTO_PACE_AT_SEC : null
  // 맞춤(클래식)에서는 페이스 보트가 스스로 따라온다. 레가타·결투에서는 보이지 않는 그 페이스 보트가 90m 벌어지면
  // (목표가 내 페이스와 한참 어긋났다 — 화면 페이스가 세션 중에 크게 변하는 기기) 목표를 다시 잡아 배들·도전자가 내 페이스에서 겨루게 한다.
  // 상어·추월은 예전 그대로 목표를 다시 잡지 않는다
  session.followPace = autoSelected && (selectedMode === 'classic' || selectedMode === 'regatta' || selectedMode === 'duel')
  syncPaceButtons()
  ambience.reset(`${session.weatherSeed}:ambience`)
  void ambience.prepare()
  unsub?.()
  unsub = source.onSample(s => session?.onSample(s))

  // 레이스 중 연결 상태를 세션에 그대로 물려준다 — 끊기면 시계가 멈춘다
  unsubStatus?.()
  unsubStatus = source.onStatus(st => {
    session?.setLinkDown(st !== 'connected')
  })
  // onStatus는 다음 변화부터 알려주므로 현재 상태도 즉시 반영한다.
  session.setLinkDown(source.status !== 'connected')

  lastStepLabel = null
  lastStallReason = null
  lastCheckpoint = 0
  feedbackModal.reset()
  $('ble-race-alert').classList.remove('on')
  racePath = createCoursePath(selectedCourse.id)
  raceTotal = session.projectedTotal()
  startRideLog(session, plan)
  show('screen-race')
  // 코스 띠는 폭을 재서 그리므로 화면이 보인 뒤에 만든다
  hud.start(raceCourse, racePath, raceTotal, ghost !== null, selectedMode)
  arcade.start({
    session, course: raceCourse, total: raceTotal, tierId: selectedTier.id, mode: selectedMode, daily,
    friendGhostName: friend?.name ?? null,
    hasHr: knownHr !== null || hrSensor?.status === 'connected',
  })
  view?.dispose()
  view = new View(cv, session, avatarBody, playerRigColors(loadWallet(), COLORS_PLAYER))
  // 상어 모드에서만 화면을 나눈다 — 가로는 왼쪽 절반, 세로는 위쪽 띠가 상어 시점. HUD는 .split로 오른쪽에 모인다
  const split = selectedMode === 'shark'
  $('shark-view').classList.toggle('on', split)
  $('hud').classList.toggle('split', split)
  view.attachSharkView(split ? $('shark-view') : null)
  // 클래식·추월에서는 내가 앞설 때 페이스 보트·내 최고가 뒤로 사라진다 — 뒤 보기 창이 그때만 켜진다
  view.attachMirrorView(split ? null : $('mirror-view'))
  view.resize()
  if (import.meta.env.DEV) (window as unknown as { __rowing: unknown }).__rowing = { session, view, metronome, sharkScore }

  // 화면 잠금 요청이 늦게 끝나는 동안에도 ✕로 나갈 수 있다. await 전에 이 세션을 잡아 둬야
  // 종료된 화면 위에 카운트다운을 띄우거나 null 세션을 건드리지 않는다.
  const mine = session
  const generation = ++countdownGeneration
  const cancelled = () => session !== mine || mine.phase === 'finished' || generation !== countdownGeneration
  await requestWakeLock()
  if (cancelled()) return

  // 카운트다운 중에 ✕로 나가거나 다른 코스를 다시 시작할 수 있다 — 그 세션은 여기서 건드리면 안 된다
  await runCountdown(generation)
  if (cancelled()) return
  // 카운트다운이 끝나도 사용자가 젓기 전엔 아무도 출발하지 않는다
  mine.arm()
  lastPhase = mine.phase
  // 이미 젓는 중이라 바로 출발했다면 오버레이가 "노를 저으면"이라고 우기면 안 된다
  if (mine.phase === 'running') $('cd-sub').textContent = ''
}

/**
 * 시작 카운트다운.
 *
 * 화면이 뜨자마자 숫자가 넘어가면 손잡이 잡을 틈이 없다. '준비'를 먼저 잠깐 보여준 뒤
 * 3·2·1을 각각 1초씩 세고, '시작'이 뜨는 순간 세션이 시작된다.
 * '시작' 글자는 세션을 막지 않고 잠깐 남았다가 사라진다.
 */
const COUNTDOWN_READY_MS = 1100
const COUNTDOWN_STEP_MS = 1000
const COUNTDOWN_GO_MS = 550
/** 진행 중인 카운트다운의 세대. 새 카운트다운이 시작되거나 운동이 끝나면 올라가고, 옛 것은 멈춘다. */
let countdownGeneration = 0
/** 오버레이가 떠 있는 동안엔 출발 안내를 겹쳐 띄우지 않는다 */
let countdownVisible = false

function hideCountdown() {
  countdownVisible = false
  $('countdown').style.display = 'none'
}

async function runCountdown(generation: number) {
  const cd = $('countdown')
  const num = $('cd-num')
  const sub = $('cd-sub')
  const wrap = $('cd-wrap')
  const show = (text: string, hint: string, ready = false) => {
    num.textContent = text
    sub.textContent = hint
    cd.classList.toggle('ready', ready)
    cd.classList.toggle('go', text === '시작')
    // 애니메이션을 숫자마다 처음부터 다시 돌린다 — 숫자와 1초 링이 함께 다시 시작한다
    num.classList.remove('pop')
    wrap.classList.remove('pop')
    void num.offsetWidth
    num.classList.add('pop')
    wrap.classList.add('pop')
  }
  const alive = () => generation === countdownGeneration
  countdownVisible = true
  cd.style.display = 'flex'
  show('준비', '손잡이를 잡고 캐치 자세로', true)
  await sleep(COUNTDOWN_READY_MS)
  for (const n of ['3', '2', '1']) {
    if (!alive()) return
    show(n, '')
    cues.countdown()
    await sleep(COUNTDOWN_STEP_MS)
  }
  if (!alive()) return
  show('시작', '노를 저으면 출발합니다')
  cues.go()
  setTimeout(() => { if (alive()) hideCountdown() }, COUNTDOWN_GO_MS)
}

$('btn-quit').addEventListener('click', () => {
  metronome.stop()
  ambience.stop()
  sharkScore.stop()
  // 카운트다운 중이었다면 남은 숫자와 '시작' 소리를 끊는다
  countdownGeneration++
  hideCountdown()
  session?.finish()
  showSummary()
})

let camToastAt = 0
$('btn-cam').addEventListener('click', () => {
  if (!view) return
  const name = view.cycleCamera()
  const t = $('cam-toast')
  t.textContent = name
  t.style.opacity = '1'
  camToastAt = performance.now()
  setTimeout(() => { if (performance.now() - camToastAt >= 1400) t.style.opacity = '0' }, 1500)
})
$('sim-drop').addEventListener('click', () => {
  if (source instanceof MockSource) source.simulateDropout(7000)
})

// ── 레이스 중 목표 페이스 조절 ──────────────────────────────
// 기준 스플릿을 5초씩 옮긴다. 구간 강도는 그대로 곱해지므로 코스의 오르내림은 유지되고,
// 페이스 보트는 관성으로 새 속도에 붙는다. 결승선(예상 완주 거리)은 남은 시간을 새 페이스로 다시 계산해 옮긴다.
function syncPaceButtons() {
  const base = session?.baseSplit ?? selectedTier.split
  $<HTMLButtonElement>('pg-slower').disabled = !session || base >= BASE_SPLIT_MAX
  $<HTMLButtonElement>('pg-faster').disabled = !session || base <= BASE_SPLIT_MIN
}

function adjustBaseSplit(delta: number) {
  if (!session || session.phase === 'finished') return
  const before = session.baseSplit
  // 한 번에 5초 — 목표가 4:00보다 느린 기기에서는 눈금만큼 크게 (8:00이면 40초)
  const applied = session.setBaseSplit(before + delta * paceUnit(before))
  syncPaceButtons()
  if (applied === before) return
  raceTotal = session.projectedTotal()
  hud.setTotal(raceTotal)
  hud.pulseTarget()
}

/** 페이스 보트를 내 페이스에 맞춘 뒤 화면을 따라 맞춘다 — 결승선(예상 완주 거리)·목표 숫자·조절 단추·알림 */
function applyPaceSync(r: PaceSync) {
  if (!session) return
  syncPaceButtons()
  raceTotal = session.projectedTotal()
  hud.setTotal(raceTotal)
  const target = `목표 ${formatSplitShort(r.base)}/500m`
  const side = '지금부터 나란히 갑니다'
  // 상어·추월·결투에는 페이스 보트가 없다 — 바뀐 것은 목표 페이스(상어·라이벌·도전자의 속도 기준)뿐이다.
  // 레가타의 배들은 맞지 않던 목표로 달려 벌어진 만큼을 버리고 내 옆에서 다시 겨룬다 (RegattaRace.regroup).
  // 목표가 그대로면(쉬다 돌아와 보이지 않는 페이스 보트의 자리만 옮긴 따라오기) 이 모드들에서는 달라진 것이 없으니 알리지 않는다
  const silent = session.mode !== 'classic' && r.split === null
  const [title, sub] = r.kind === 'scale'
    ? ['목표를 로잉머신 페이스에 맞췄어요', `${target} · 로잉머신 화면과 같은 페이스로 봅니다`]
    : session.mode === 'regatta'
    ? ['목표 페이스를 내 페이스에 맞췄어요', `${target} · 세 척도 옆에서 다시 겨룹니다`]
    : session.mode !== 'classic'
    ? ['목표 페이스를 내 페이스에 맞췄어요', target]
    : r.kind === 'calibrate'
      ? ['페이스 보트를 내 페이스에 맞췄어요', `${target} · ${side}`]
      : r.kind === 'manual'
        ? ['페이스 보트를 옆으로 불렀어요', `${target} · ${side}`]
        : r.split === null
          ? ['페이스 보트가 다시 옆으로 왔어요', `${target} 그대로 · ${side}`]
          : r.gap > 0
            ? ['페이스 보트를 따돌렸어요!', `${target}로 맞춰 다시 옆에 붙습니다`]
            : ['페이스 보트가 기다려 줬어요', `${target} · ${side}`]
  if (!silent) {
    hud.pulseTarget()
    showModeToast(title, sub, 'win')
  }
  appendBleLog({
    at: Date.now(), level: 'info', code: r.kind === 'scale' ? 'pace.scale-guard' : r.kind === 'calibrate' ? 'pace.auto' : r.kind === 'follow' ? 'pace.follow' : 'pace.sync',
    message: `base=${r.base}s measured=${r.split === null ? '-' : `${r.split.toFixed(1)}s`} gap=${r.gap.toFixed(0)}m t=${session.elapsed.toFixed(0)}`,
  }, true)
}

// '내 페이스로 맞추기' — 페이스 보트가 멀어졌을 때 HUD가 띄우는 단추 (raceHud가 보이고 숨긴다)
$('pace-sync').addEventListener('click', () => {
  if (!session || session.phase !== 'running') return
  const r = session.syncPace()
  if (r) { applyPaceSync(r); return }
  // 쉬는 중이라 페이스를 잴 수 없으면 목표는 그대로 두고 옆으로만 부른다
  session.recenterPace()
  showModeToast('페이스 보트를 옆으로 불렀어요', '목표 페이스는 그대로입니다', 'win')
  appendBleLog({ at: Date.now(), level: 'info', code: 'pace.recenter', message: `base=${session.baseSplit}s t=${session.elapsed.toFixed(0)}` }, true)
})

$('pg-slower').addEventListener('click', () => adjustBaseSplit(BASE_SPLIT_STEP))
$('pg-faster').addEventListener('click', () => adjustBaseSplit(-BASE_SPLIT_STEP))
$('sim-intensity').addEventListener('input', e => {
  if (source instanceof MockSource) {
    source.intensity = Number((e.target as HTMLInputElement).value) / 100
  }
})

// ── 렌더 루프 ───────────────────────────────────────────────
let last = performance.now()
/** 세션 시계를 한 번에 진행하는 최대 폭 (초) — 프레임이 밀렸을 때 이 단위로 나눠 진행한다 */
const SESSION_STEP = 0.1
/** 프레임 사이가 이보다 길면(앱 전환 등) 그 너머는 세지 않는다 */
const SESSION_MAX_GAP = 1

/**
 * 프레임 루프. 한 프레임에서 예외가 나도 다음 프레임은 반드시 예약한다 —
 * 예외 하나로 루프가 끊기면 화면이 얼어붙고 세션 시계·기록·로그 전송이 전부 멈춘다. 오류는 진단 로그로 서버에 간다.
 */
function frame(now: number) {
  try {
    frameBody(now)
  } catch (e) {
    recordJsError('error', `frame: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`, e instanceof Error ? e.stack : undefined)
  }
  requestAnimationFrame(frame)
}

function frameBody(now: number) {
  const realDt = Math.min(SESSION_MAX_GAP, Math.max(0, (now - last) / 1000))
  if (realDt > 0.25) slowFrames++
  // 애니메이션은 튀지 않게 0.1초로 자른다
  const dt = Math.min(0.1, realDt)
  last = now

  // 로잉 전 운동: 횟수·초는 실제 흐른 시간으로 센다
  if (prepScreen.active) prepScreen.update(realDt)

  if (session && view && $('screen-race').classList.contains('active')) {
    // 세션 시계·페이스 보트는 실제 흐른 시간만큼 간다. 내 거리는 기기가 실제 시간으로 쌓으므로,
    // 3D가 무거워 프레임이 0.1초를 넘길 때마다 잘라 버리면 시계와 페이스 보트만 늦게 가서
    // 목표 페이스로 저어도 페이스 보트가 뒤로 처진다.
    for (let left = realDt; left > 1e-6; left -= SESSION_STEP) session.update(Math.min(SESSION_STEP, left))
    const strokeCue = metronome.update(
      session.stroke.phase,
      session.stroke.spm,
      session.stroke.driveFraction,
      session.phase === 'running',
    )
    view.render(session, now / 1000, dt)
    const metrics = session.metrics()
    ambience.update({
      elapsedSec: metrics.elapsed,
      active: session.phase === 'running' && !metrics.stalled,
      strokeCue,
      presence: view.getAmbientPresence(),
    })
    updateHud(dt)
    // 재미 요소는 HUD 뒤에 — 미니맵 표식은 다음 프레임에 그려진다.
    // 게임 층의 예외가 레이스 루프·기록·로그 업로드를 멈추면 안 된다. 한 번만 진단 로그에 남기고 계속 간다.
    try {
      arcade.frame(session, dt)
      view.setSplashBoost(1 + arcade.comboLevel * 0.22)
    } catch (e) {
      if (!arcadeErrorLogged) {
        arcadeErrorLogged = true
        appendBleLog({
          at: Date.now(), level: 'warning', code: 'arcade.frame.error',
          message: '재미 요소 처리 중 오류가 나서 이번 세션에서는 건너뜁니다 (레이스는 계속됩니다).',
          detail: e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ''}`.slice(0, 1200) : String(e),
        })
        arcade.stop()
      }
    }
    checkFeedback()
    tickExtendPrompt(now)
    if (session.phase === 'finished') {
      // 완주 소리는 끝에 닿았을 때(질문을 띄울 때) 이미 났다. 연장을 끝까지 탔으면 한 번 더 울린다
      if (!baseSnapshot) { if (session.metrics().progress >= 0.999) cues.finish() }
      else if (session.extensions > 0 && session.metrics().progress >= 0.999) coxVoice.sfx('good')
      showSummary()
    }
  }
}
requestAnimationFrame(frame)

/** 5분마다 최근 구간을 평가해서 모달을 띄운다 */
function checkFeedback() {
  if (!session || session.phase !== 'running') return
  const elapsed = session.elapsed
  const due = lastCheckpoint + CHECKPOINT
  if (elapsed < due) return
  lastCheckpoint = due

  // 코스가 곧 끝나면 건너뛴다
  if (session.durationSec - elapsed < MIN_TAIL) return

  const w = session.windowStats(due - CHECKPOINT, due)
  if (!w) return

  const idx = Math.round(due / CHECKPOINT) - 1
  // 다음 구간이 이번 구간과 다르면 예고해준다
  const m = session.metrics()
  const now = m.step.label
  const soon = session.stepLabelAt(elapsed + 60)
  // 카드의 거리 타일은 모드의 상대와의 차이다 — 상어까지의 거리, 라이벌 대비 ±, 레가타는 지금 겨루는 배와의 ±
  const gap = m.shark ? m.shark.gap : m.rival ? m.rival.gap : m.regatta ? m.regatta.target.gap : m.duel ? m.duel.gap : m.gap
  const actor = m.regatta ? m.regatta.target.name : gameModeById(session.mode).actor
  const fb = buildFeedback(w, gap, idx, soon !== now ? soon : undefined, due, actor)
  // 타일은 세 칸이다 — 레가타는 마지막 칸의 이름에 순위를 붙이고, 결투는 도전자가 없을 때가 많으니 거리 대신 전적을 적는다
  const last = fb.stats.length - 1
  if (m.regatta) fb.stats[last] = [`${m.regatta.rank}위 · ${actor}`, fb.stats[last]![1]]
  if (m.duel) fb.stats[last] = ['결투', `${m.duel.wins}승 ${m.duel.losses}패`]
  feedbackModal.show(fb)
  // 제목을 음성으로 읽지 않는다 — 톤에 맞는 효과음만 (잘함 / 중간 / 못함)
  coxVoice.sfx(fb.tone === 'great' || fb.tone === 'good' ? 'good' : fb.tone === 'onpace' ? 'mid' : 'bad')
}

// ── 모드 사건 알림 ──────────────────────────────────────────
let modeToastTimer: number | null = null

function showModeToast(title: string, sub: string, tone: 'warn' | 'danger' | 'win') {
  const el = $('mode-toast')
  $('mode-toast-t').textContent = title
  $('mode-toast-s').textContent = sub
  el.className = `mode-toast ${tone}`
  // 연달아 뜨면 애니메이션을 처음부터 다시
  void el.offsetWidth
  el.classList.add('on')
  if (modeToastTimer !== null) window.clearTimeout(modeToastTimer)
  modeToastTimer = window.setTimeout(() => { el.classList.remove('on'); modeToastTimer = null }, 2600)
}

function hideModeToast() {
  if (modeToastTimer !== null) window.clearTimeout(modeToastTimer)
  modeToastTimer = null
  $('mode-toast').classList.remove('on')
}

/** 세션이 내보낸 모드 사건을 알림과 소리로 바꾼다 */
function handleModeEvent(e: ModeEvent) {
  switch (e.kind) {
    case 'shark-warn':
      showModeToast('상어가 다가옵니다!', '몇 스트로크 세게 당기세요', 'warn')
      cues.sharkWarn()
      break
    case 'shark-surge':
      cues.sharkSurge()
      break
    case 'shark-bite':
      showModeToast('잡혔다!', `${e.caught}번째 · 상어가 잠깐 물러납니다`, 'danger')
      cues.sharkBite()
      break
    case 'rival-contest':
      showModeToast(`${josa(e.name, '이', '가')} 버팁니다!`, '10초만 더 밀어붙이세요', 'warn')
      cues.rivalContest(josa(e.name, '이', '가'))
      break
    case 'rival-overtake':
      showModeToast(`추월! ${e.passed}명째`, `다음 라이벌 ‘${e.next}’${josa(e.next, '이', '가')} 앞에 나타났습니다`, 'win')
      cues.overtake(e.passed)
      break
    case 'regatta-rank':
      if (e.rank < e.previous) {
        showModeToast(`${e.rank}위로 올라섰어요!`, `‘${e.name}’${particle(e.name, '을', '를')} 제쳤습니다`, 'win')
        cues.rankUp(e.rank)
      } else {
        showModeToast(`${e.rank}위로 밀렸어요`, `‘${e.name}’${particle(e.name, '이', '가')} 앞질렀습니다 · 몇 스트로크만 세게`, 'danger')
        cues.rankDown(e.rank)
      }
      break
    case 'regatta-surge':
      showModeToast(`‘${e.name}’${particle(e.name, '이', '가')} 스퍼트합니다!`, '여기서부터가 승부예요 · 자리를 지키세요', 'warn')
      cues.fleetSurge(josa(e.name, '이', '가'))
      break
    case 'duel-ready':
      showModeToast(`도전! ‘${e.name}’`, `옆에 서면 ${DUEL_SEC}초 스프린트가 시작됩니다`, 'warn')
      cues.duelReady()
      break
    case 'duel-go':
      showModeToast('출발!', `${DUEL_SEC}초 뒤에 앞서 있으면 승리`, 'warn')
      cues.duelGo()
      break
    case 'duel-result': {
      const margin = Math.abs(e.margin).toFixed(1)
      if (e.won) {
        showModeToast(`승리! ${e.wins}승 ${e.losses}패`, `‘${e.name}’${particle(e.name, '을', '를')} ${margin}m 차로 이겼어요 · 다음 도전자는 더 빠릅니다`, 'win')
        cues.duelWon(e.wins)
      } else {
        showModeToast(`아쉽다! ${e.wins}승 ${e.losses}패`, `${margin}m 차 · 숨을 고르세요, 다음 도전자는 조금 느립니다`, 'danger')
        cues.duelLost()
      }
      break
    }
  }
}

/** 레가타 배들의 이름표 (REGATTA_BOATS 순서) */
const FLEET_NAMES = REGATTA_BOATS.map(b => b.name)

let lmShownAt = -1

function updateHud(dt: number) {
  if (!session || !view) return
  const m = session.metrics()

  // 출발 대기: 첫 스트로크를 기다리는 동안 안내를 띄우고, 들어오는 순간 소리로 알린다
  const waiting = session.waitingForStroke
  const hint = $('start-hint')
  // 오버레이의 '시작' 글자가 사라진 뒤에 띄운다 — 같은 문장이 두 겹으로 보이면 안 된다
  hint.hidden = !waiting || countdownVisible
  if (waiting) {
    // 대기 중 연결이 끊겼거나 데이터가 안 오면 "노를 저으라"고만 하면 안 된다 — 죽은 연결에 대고 젓게 된다
    const [title, sub] = m.stallReason === 'link'
      ? ['연결이 끊어졌습니다', '다시 연결되면 노를 저어 출발하세요']
      : m.stallReason === 'nodata'
        ? ['로잉머신 데이터가 오지 않습니다', '콘솔을 깨우고 손잡이를 당겨보세요 · 계속 안 되면 연결 화면에서 다시 연결하세요']
        : ['노를 저으면 출발합니다', gameModeById(session.mode).waitHint]
    hint.querySelector('b')!.textContent = title
    hint.querySelector('span')!.textContent = sub
  }
  if (lastPhase === 'armed' && session.phase === 'running') cues.launch()
  lastPhase = session.phase

  // 모드 사건: 상어 경고·물림, 라이벌 버팀·추월. 상어 모드의 배경 음악은 가까울수록 빨라진다
  for (const e of session.drainModeEvents()) handleModeEvent(e)
  // 자동 맞춤이 방금 일어났으면 결승선·목표 숫자를 따라 맞추고 알린다
  const paceSynced = session.takePaceSync()
  if (paceSynced) applyPaceSync(paceSynced)
  if (m.shark) sharkScore.update(m.shark.danger, m.shark.state, session.phase === 'running')
  // 자동 업로드: 출발 90초 뒤와 그 뒤 5분마다 (시뮬레이터 세션도 — 무엇으로 탔는지가 진단의 절반이다).
  // 그 사이 30초마다 보관함에만 넣어 둔다.
  if (session.phase === 'running' && m.elapsed >= nextRaceUploadAt) {
    nextRaceUploadAt = m.elapsed + RACE_UPLOAD_EVERY
    void uploadBleLog(`race-${Math.round(m.elapsed)}s`, true)
  } else if (AUTO_DIAG && session.phase === 'running' && m.elapsed >= nextStashAt) {
    nextStashAt = m.elapsed + 30
    uplink.stash(diagBody('stash'), 'stash')
  }

  // 숫자·게이지·코스 띠·미니맵
  hud.update(m, session.stroke, session.phase === 'running', dt)
  // 보트 머리 위 이름표: 목표 페이스 / 내 최고 / 라이벌 이름
  hud.setBoatTags(view.actorTags(), m.rival?.name ?? m.duel?.name ?? null, m.regatta ? FLEET_NAMES : [])

  // 기기 페이스가 거리와 어긋나 버린 순간을 진단 로그에 남긴다 — 다음에 "페이스가 안 나온다"는 보고가 오면 여기서 단위를 읽는다.
  // 레이스 중 패널이 튀어나오지 않게 info로 남긴다 (warning은 패널을 연다).
  if (m.paceDistrusted !== lastPaceDistrusted) {
    lastPaceDistrusted = m.paceDistrusted
    devicePaceDistrusted = m.paceDistrusted
    const raw = session.lastRaw
    appendBleLog({
      at: Date.now(), level: 'info',
      code: m.paceDistrusted ? 'pace.distrusted' : 'pace.trusted',
      message: m.paceDistrusted
        ? '기기가 보고한 페이스·파워가 거리와 맞지 않아 거리로 계산한 속도를 씁니다.'
        : '기기 페이스가 다시 거리와 맞아 그대로 씁니다.',
      detail: raw ? `${describeRowerData(raw)} | 거리로 잰 속도 ${m.speed.toFixed(2)} m/s (${formatSplitShort(m.split)}/500m)` : undefined,
    })
  }

  // 기기의 페이스와 거리가 다른 자라고 판정한 순간 (페이스는 기기 값 그대로 보이고, 보트·결승선만 배율로 맞춘다)
  if (m.paceScaled !== lastPaceScaled) {
    lastPaceScaled = m.paceScaled
    const raw = session.lastRaw
    appendBleLog({
      at: Date.now(), level: 'info',
      code: m.paceScaled ? 'pace.scaled' : 'pace.unscaled',
      message: m.paceScaled
        ? `기기 페이스와 거리의 눈금이 달라(${m.paceScale.toFixed(2)}배) 페이스는 기기 값 그대로 보이고 거리 비교만 배율로 맞춥니다.`
        : '기기 페이스가 다시 거리와 맞습니다.',
      detail: raw ? describeRowerData(raw) : undefined,
    }, true)
  }
  if (session.phase === 'running' && m.elapsed > 30) devicePaceScale = m.paceScale
  // 배율은 타는 동안 조금씩 다듬어진다 — 결승선(예상 완주 거리)이 0.5% 넘게 달라지면 따라 옮긴다
  if (m.paceScaled) {
    const total = session.projectedTotal()
    if (Math.abs(total - raceTotal) > raceTotal * 0.005) { raceTotal = total; hud.setTotal(raceTotal) }
  }
  tickRideLog(session, m)

  // 구간이 바뀌면 소리로 알린다 — 화면을 안 봐도 되게
  if (lastStepLabel !== null && m.step.label !== lastStepLabel) {
    cues.segment(m.step.label, m.intensity > lastStepIntensity)
  }
  lastStepLabel = m.step.label
  lastStepIntensity = m.intensity

  // 연결 끊김 배너
  if (m.stallReason !== lastStallReason) {
    const wasStalled = lastStallReason !== null
    lastStallReason = m.stallReason
    const bar = $('linkbar')
    bar.classList.toggle('on', m.stalled)
    if (m.stalled) {
      $('link-txt').textContent = m.stallReason === 'link'
        ? '로잉머신 연결이 끊어졌습니다'
        : '로잉머신 데이터가 오지 않습니다'
      $('link-sub').textContent = m.stallReason === 'link'
        ? '자동으로 다시 연결하는 중 · 기록 시간은 멈춰 있습니다'
        : '손잡이를 한 번 당겨보세요 · 기록 시간은 멈춰 있습니다'
      if (!wasStalled) cues.linkLost()
    } else if (wasStalled) {
      cues.linkBack()
    }
  }

  // 랜드마크 이름 — 지나갈 때만 잠깐
  const lm = view.nearestLandmark(session)
  const el = $('landmark')
  if (lm && Math.abs(lm.dist) < 70) {
    el.textContent = lm.name
    el.style.opacity = String(Math.max(0, 1 - Math.abs(lm.dist) / 70))
    lmShownAt = m.elapsed
  } else if (m.elapsed - lmShownAt > 0.5) {
    el.style.opacity = '0'
  }
}

// ── 요약 ────────────────────────────────────────────────────
function showSummary() {
  if (!session) return
  metronome.stop()
  ambience.stop()
  sharkScore.stop()
  closeExtendPrompt()
  // 코스를 완주했으면 그 순간의 지표가 기록·비교의 기준이다. 그 뒤에 더 탄 만큼(연장)은 따로 남긴다
  const final = session.metrics()
  const base = baseSnapshot
  baseSnapshot = null
  const m = base ? base.m : final
  const s = session
  /** 연장해서 30초 넘게 더 탔을 때만 '연장'으로 친다 — 질문에 답하느라 흐른 몇 초는 버린다 */
  const extra = base && s.extensions > 0 && final.elapsed - m.elapsed >= 30
    ? { seconds: Math.round(final.elapsed - m.elapsed), distance: Math.max(0, final.distance - m.distance) }
    : null
  /** 코스 구간의 궤적 (연장분 제외) */
  const baseTrack = base ? s.track.slice(0, base.trackLength) : s.track
  session = null
  unsub?.(); unsub = null
  unsubStatus?.(); unsubStatus = null
  $('linkbar').classList.remove('on')
  cues.stopSpeech()
  view?.dispose(); view = null
  feedbackModal.reset()
  hideModeToast()
  hud.hideBoatTags()
  releaseWakeLock()

  const completed = base !== null || m.progress >= 0.999
  // 코인을 지갑에 넣고 요약 재료를 받는다. 레이스 화면의 레일은 치운다
  const arc = arcade.finish(s, completed)
  arcade.stop()
  $('sum-title').textContent = completed ? '완주 성공!' : '수고했어요!'

  // 끝난 직후엔 숫자보다 기분이 먼저다 — 진 경우에도 해낸 것(저은 거리·시간)부터 말하고 다음 목표를 준다
  const km = (m.distance / 1000).toFixed(2)
  const minutes = Math.max(1, Math.round(m.elapsed / 60))
  // 페이스 보트 대비는 세션 전체의 합이다 — 달리는 중에 다시 옆으로 데려온 적이 있으면 그때까지의 차이가 들어 있다
  const paceGap = m.gapTotal
  const gapM = Math.abs(Math.round(paceGap))
  // 중간에 그만둔 날에 '끝까지 해냈다'고 하면 빈말이 된다 — 그날은 앉아서 저은 것을 알아봐 준다
  const effort = `<b>${minutes}분</b> 동안 <b>${km}km</b>를 저었어요. ${completed ? '끝까지 해낸 것 자체가 오늘의 승리예요.' : '오늘도 자리에 앉아 노를 잡은 것부터가 승리예요.'}`
  // 레가타·스프린트 결투는 첫 줄·제목·칩·점수를 한곳에서 정한다 (game/modeSummary.ts)
  const modeSum = m.regatta ? regattaSummary(m.regatta, s.course.name, completed, effort)
    : m.duel ? duelSummary(m.duel, completed, effort) : null
  const lines = [
    m.shark
      ? (m.shark.caught === 0
        ? `<b>${s.course.name}</b>에서 상어를 한 번도 안 잡히고 따돌렸어요! 최대 <b>${Math.round(m.shark.maxLead)}m</b>까지 벌렸어요.`
        : m.shark.caught <= 2
          ? `상어에게 <b>${m.shark.caught}번</b> 잡혔지만 그때마다 다시 떨쳐냈어요. 최대 <b>${Math.round(m.shark.maxLead)}m</b>까지 벌렸어요.`
          : `상어에게 <b>${m.shark.caught}번</b> 잡혔어요. ${effort}`)
      : m.rival
        ? (m.rival.passed > 0
          ? `<b>${s.course.name}</b>에서 라이벌 <b>${m.rival.passed}명</b>을 추월했어요! 마지막 상대 ‘${m.rival.name}’${m.rival.gap >= 0 ? '도 지나쳤어요.' : `까지 <b>${Math.round(-m.rival.gap)}m</b> 남았었어요.`}`
          : `‘${m.rival.name}’까지 <b>${Math.round(Math.max(0, -m.rival.gap))}m</b>. ${effort}`)
        : modeSum
          ? modeSum.line
        // 페이스 보트를 옆으로 부른 직후에 끝내면 차이가 0m다 — '0m 따돌렸어요'라고 하지 않는다
        : gapM === 0
          ? `페이스 보트와 <b>나란히</b> 달렸어요. ${effort}`
          : paceGap >= 0
            ? `<b>${s.course.name}</b>에서 페이스 보트를 <b>${gapM}m</b> 따돌렸어요! 오늘 노 젓기, 정말 멋졌어요.`
            : gapM <= 30
              ? `페이스 보트와 단 <b>${gapM}m</b> 차이! 거의 나란히 들어왔어요. 다음엔 분명 앞설 거예요.`
              : effort,
  ]
  if (completed && m.shark && m.shark.caught === 0) $('sum-title').textContent = '무사히 탈출!'
  if (completed && m.rival && m.rival.passed > 0) $('sum-title').textContent = `${m.rival.passed}명 추월!`
  if (modeSum?.title) $('sum-title').textContent = modeSum.title

  // 고스트(지난 최고 기록) 대비.
  // ⚠️ 이번 세션을 저장하기 전에 비교해야 한다 — 저장 후엔 이번 기록이 최고가 되어버린다
  // 친구 고스트와 탔으면 그건 내 최고가 아니다 — 친구와의 차이만 말하고 기록 갱신으로 치지 않는다
  const friendName = arc.friendGhostName
  const prevBest = friendName ? null : (s.ghost?.record ?? null)
  let newRecord = false
  if (friendName && s.ghost && completed) {
    const diff = m.distance - s.ghost.record.distance
    lines.push(diff >= 0
      ? `친구 <b>${friendName}</b>보다 <b>${Math.round(diff)}m</b> 앞서 들어왔어요. 링크를 돌려주면 설욕전이 시작돼요.`
      : `친구 <b>${friendName}</b>까지 <b>${Math.abs(Math.round(diff))}m</b>. 다음엔 따라잡을 거예요.`)
  }
  // 못 미친 만큼과 연장은 아래 '다음 목표'·배지가 말한다 — 여기서는 넘었을 때만 한 줄 보탠다
  if (prevBest && completed) {
    const diff = m.distance - prevBest.distance
    if (diff >= 0) {
      lines.push(`내 최고 기록을 <b>${Math.round(diff)}m</b> 넘었어요. 새 기록 달성!`)
      newRecord = true
      $('sum-title').textContent = '새 최고 기록!'
    }
  } else if (completed && !personalBest(s.course.id)) {
    // 친구 고스트와 탔어도 내 기록이 있으면 첫 완주가 아니다 — 내 기록 목록으로 판단한다 (아직 저장 전이다)
    lines.push('이 코스 첫 완주예요. 다음부터는 달리는 동안 오늘 기록과 몇 m 차이인지 보여 드려요.')
  }
  $('screen-summary').classList.toggle('pb', newRecord)
  $('sum-verdict').innerHTML = lines.join('<br>')

  const n = baseTrack.length
  const avgSpm = n ? baseTrack.reduce((a, x) => a + x.spm, 0) / n : 0
  const avgPow = n ? baseTrack.reduce((a, x) => a + x.power, 0) / n : 0

  // 아주 짧게 끝난 세션은 기록으로 남기지 않는다 (실수로 시작한 경우)
  let savedRecord: SessionRecord | null = null
  const lifetimeBefore = lifetimeTotals()
  if (m.elapsed >= 60 && m.distance > 50) {
    const rec: SessionRecord = {
      id: `${Date.now()}-${Math.floor(Math.random() * 1e6)}`,
      at: new Date().toISOString(),
      courseId: s.course.id,
      courseName: s.course.name,
      courseType: s.course.type,
      venue: s.course.venue.location,
      durationSec: s.course.durationSec,
      baseSplit: s.baseSplit,
      elapsed: m.elapsed,
      distance: m.distance,
      avgSplit: m.avgSplit,
      avgSpm,
      avgPower: avgPow,
      strokeCount: m.strokeCount,
      gap: paceGap,
      completed,
      curve: thinCurve(baseTrack),
    }
    if (source) rec.device = source.name
    if (extra) rec.extra = extra
    // 화면 페이스의 평균 — 다음 '맞춤' 페이스의 재료 (game/personalPace.ts)
    const lastRow = baseTrack[baseTrack.length - 1]
    if (lastRow && lastRow.t >= 60 && lastRow.sd > 50) rec.paceSplit = Math.round(((500 * lastRow.t) / lastRow.sd) * 10) / 10
    if (s.mode !== 'classic') {
      rec.mode = s.mode
      rec.modeScore = m.shark ? m.shark.caught : m.rival ? m.rival.passed : modeSum ? modeSum.score : 0
    }
    if (arc.coinsTotal > 0) rec.coins = arc.coinsTotal
    if (arc.comboBest > 0) rec.comboBest = arc.comboBest
    if (pendingPrep) rec.prep = { label: pendingPrep.label, seconds: pendingPrep.seconds, squats: pendingPrep.squats }
    saveRecord(rec)
    savedRecord = rec
  }
  const prepDone = pendingPrep
  pendingPrep = null

  // 배지·레벨·이번 주·다음 목표·같은 코스 추이 — 저장된 기록에서 계산한다. 저장하지 않은 짧은 세션엔 없다
  let boost: BoostModel | null = null
  if (savedRecord) {
    try {
      const history = loadHistory()
      boost = buildBoost({
        rec: savedRecord, history, marks: dayMarks(history, loadPrepLog(), loadJournal()), today: kstDateKey(),
        lifetimeBefore, lifetimeAfter: lifetimeTotals(history), track: baseTrack,
      })
    } catch (e) {
      // 동기부여 블록이 요약 전체를 막으면 안 된다 — 기록·차트는 그대로 보여 준다
      recordJsError('error', `summary-boost: ${e instanceof Error ? e.message : String(e)}`, e instanceof Error ? e.stack : undefined)
    }
  }
  // 제목은 그날 가장 큰 소식 하나 — 날마다 같은 '완주 성공!'이면 금방 닳는다
  if (boost && $('sum-title').textContent === '완주 성공!') {
    if (boost.level.leveledUp) $('sum-title').textContent = `레벨 업! Lv.${boost.level.after.level}`
    else if (boost.streak >= 3) $('sum-title').textContent = `연속 ${boost.streak}일째 완주!`
  }
  const boostHosts = { badges: $('sum-badges'), progress: $('sum-progress'), trend: $('sum-trend') }
  const totalMeters = m.distance + (extra?.distance ?? 0)
  renderBoost(boostHosts, boost, totalMeters)
  $('sum-when').textContent = `${dayTitle(kstDateKey())} · ${Math.max(1, Math.round(final.elapsed / 60))}분 로잉`

  // 거리는 한 번만 크게 — 나머지는 타일. 비교는 칩으로 (글리프 + 글자, 색만으로 뜻을 나르지 않는다)
  // 큰 숫자는 오늘 저은 전부(연장 포함). 코스 기록과 연장을 아래에 나눠 적는다
  $('sum-dist').textContent = (totalMeters / 1000).toFixed(2)
  $('sum-course').textContent = `${s.course.name} · ${s.course.venue.location}${s.mode !== 'classic' ? ` · ${gameModeById(s.mode).label}` : ''}`
    + (extra ? ` · 코스 ${(m.distance / 1000).toFixed(2)} km + 연장 ${(extra.distance / 1000).toFixed(2)} km` : '')
  const chips = m.shark
    ? [
      `<span class="delta ${m.shark.caught === 0 ? 'good' : 'bad'}"><i>${m.shark.caught === 0 ? '●' : '▼'}</i><b class="num">${m.shark.caught}회</b><span>상어에게 잡힘</span></span>`,
      deltaChipHtml(m.shark.maxLead, 'm', '상어와 최대 거리'),
    ]
    : m.rival
      ? [
        `<span class="delta ${m.rival.passed > 0 ? 'good' : 'flat'}"><i>${m.rival.passed > 0 ? '▲' : '●'}</i><b class="num">${m.rival.passed}명</b><span>라이벌 추월</span></span>`,
        deltaChipHtml(m.rival.gap, 'm', `${m.rival.name} 대비`),
      ]
      : modeSum
        ? [
          `<span class="delta ${modeSum.chip.tone}"><i>${modeSum.chip.glyph}</i><b class="num">${modeSum.chip.value}</b><span>${modeSum.chip.label}</span></span>`,
          ...(m.regatta ? [deltaChipHtml(m.regatta.target.gap, 'm', `${m.regatta.target.name} 대비`)] : []),
        ]
        : [deltaChipHtml(paceGap, 'm', '페이스 보트 대비')]
  // 목표 스플릿 대비는 페이스 보트와 같은 말이라 '평균 스플릿' 타일로 내렸고, 내 최고 대비는 배지(넘었을 때)와 다음 목표(못 미쳤을 때)가 말한다
  if (friendName && s.ghost && completed) chips.push(deltaChipHtml(m.distance - s.ghost.record.distance, 'm', `친구 ${friendName} 대비`))
  if (prepDone) chips.push(`<span class="delta flat"><i>●</i><b>${prepDone.label}</b><span>로잉 전 운동 · ${formatClock(prepDone.seconds)}</span></span>`)
  if (extra) chips.push(`<span class="delta good"><i>▲</i><b class="num">+${Math.round(extra.seconds / 60)}분</b><span>연장 · ${(extra.distance / 1000).toFixed(2)} km</span></span>`)
  $('sum-chips').innerHTML = chips.join('')

  const avgSpeed = m.elapsed > 0 ? (m.distance / m.elapsed) * 3.6 : 0
  const splitDelta = isFinite(m.avgSplit) && m.distance > 50 ? deltaChipHtml(m.avgSplit - s.baseSplit, 's', '목표 대비', false) : ''
  // 페이스와 거리의 눈금이 다른 기기에서는 거리로 낸 평균 속도가 페이스와 다른 이야기를 한다 — 그 자리에 가장 빨랐던 30초의 페이스를 적는다
  const bestSplit = Math.min(...thinCurve(baseTrack, 30).map(p => p.split).filter(v => isFinite(v) && v > 0))
  const cells: [string, string, string?][] = [
    ['시간', extra ? `${formatClock(final.elapsed)}<span>연장 포함</span>` : formatClock(m.elapsed)],
    ['평균 스플릿', `${formatSplit(m.avgSplit)}<span>/500m</span>`, splitDelta],
    m.paceScaled && isFinite(bestSplit)
      ? ['최고 페이스', `${formatSplit(bestSplit)}<span>/500m</span>`]
      : ['평균 속도', `${avgSpeed.toFixed(1)}<span>km/h</span>`],
    ['평균 SPM', avgSpm.toFixed(1)],
    ['평균 파워', `${Math.round(avgPow)}<span>W</span>`],
    ['스트로크', String(m.strokeCount)],
  ]
  $('sumgrid').innerHTML = cells
    .map(([k, v, extraHtml]) => `<div class="tile"><div class="k">${k}</div><div class="v">${v}</div>${extraHtml ?? ''}</div>`)
    .join('')

  // 끝난 세션의 궤적을 통째로 보낸다 (세션은 위에서 내려놓았으므로 넘겨준다)
  rideLog.event(rideWall(), completed ? 'finished' : 'quit', `elapsed=${m.elapsed.toFixed(0)} dist=${m.distance.toFixed(0)} avg=${isFinite(m.avgSplit) ? m.avgSplit.toFixed(1) : '-'} strokes=${m.strokeCount} K=${m.paceScale.toFixed(3)}`)
  saveRideLog()
  void uploadBleLog(completed ? 'finished' : 'quit', true, s)
  // 코인 내역·콤보·체크포인트·순위표 올리기·친구 고스트 링크
  renderArcadeSummary($('sum-arcade'), arc, { record: savedRecord, completed, build: BUILD })
  // 오늘의 느낀 점 — 일지와 같은 곳에 저장된다
  flushSummaryNote = mountNoteBox($('sum-notebox'), kstDateKey())
  show('screen-summary')
  // 차트는 폭을 재서 그리므로 화면이 보인 뒤에 그린다
  // 차트는 연장분까지 그린다 — 코스 길이 뒤로 이어진다
  const curve = thinCurve(s.track, 30)
  requestAnimationFrame(() => {
    renderSplitChart($('sum-chart'), {
      id: 'sum', curve, baseSplit: s.baseSplit, course: s.course, durationSec: extra ? s.durationSec : s.course.durationSec,
    })
    // 큰 숫자는 0에서 올라가고, 레벨 막대는 오늘 번 만큼 자라고, 드문 날엔 색종이가 한 번 떨어진다
    countUp($('sum-dist'), totalMeters / 1000)
    animateBoost(boostHosts, boost, $('screen-summary'))
  })
}


$('btn-again').addEventListener('click', () => { flushSummaryNote?.(); goCourseSelect() })

// ── 화면 꺼짐 방지 ──────────────────────────────────────────
async function requestWakeLock() {
  const generation = ++wakeLockGeneration
  try {
    const acquired = await navigator.wakeLock?.request('screen') ?? null
    if (generation !== wakeLockGeneration) {
      await acquired?.release().catch(() => {})
      return null
    }
    wakeLock = acquired
    return acquired
  } catch {
    return null // 미지원 또는 권한 거부
  }
}
function releaseWakeLock() {
  // 아직 pending인 request도 무효화한다. 나중에 resolve되면 requestWakeLock이 곧바로 해제한다.
  wakeLockGeneration++
  wakeLock?.release().catch(() => {})
  wakeLock = null
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && $('screen-prep').classList.contains('active')) {
    // 준비 운동 중 화면이 돌아오면 다시 깨워 둔다 (소리도)
    requestWakeLock()
    void metronome.unlock()
  }
  if (document.visibilityState === 'visible' && $('screen-race').classList.contains('active')) {
    requestWakeLock()
    void metronome.unlock()
    cues.primeSpeech()
    void ambience.prepare()
  } else if (document.visibilityState !== 'visible') {
    metronome.stop()
    ambience.stop()
    sharkScore.stop()
  }
})

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))

// 친구 고스트 링크(?ghost=id)로 들어왔으면 기록을 받아 둔다 — 코스 선택 화면이 열려 있으면 배너를 다시 그린다
void loadSharedGhostFromUrl(() => {
  if ($('screen-course').classList.contains('active')) renderArcadeSelect(selectHooks)
})
