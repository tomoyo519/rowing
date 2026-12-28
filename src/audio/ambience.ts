import splashUrl from '../assets/audio/splash.mp3?url'
import duckUrl from '../assets/audio/duck.mp3?url'
import cheerUrl from '../assets/audio/cheer.mp3?url'
import attributionUrl from '../assets/audio/ATTRIBUTION.md?url'
import type { AmbientPresence } from '../three/world'
import type { StrokeCue } from './metronome'
import { CLICK_GAIN_RETURN, RowingMetronome } from './metronome'

export type AmbientEventKind = 'splash' | 'duck' | 'cheer'
export const AMBIENT_AUDIO_ATTRIBUTION_URL = attributionUrl

export interface AmbientSchedulerInput {
  elapsedSec: number
  active: boolean
  strokeCue: StrokeCue | null
  presence: Readonly<AmbientPresence>
}

export interface AmbientEvent {
  kind: AmbientEventKind
  pan: number
  /** 같은 파일 안에서 매번 조금 다른 구간을 고르는 재현 가능한 값. */
  variant: number
}

function hashString(value: string) {
  let hash = 2166136261
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function seededRandom(seed: string) {
  let state = hashString(seed)
  return () => {
    state += 0x6d2b79f5
    let n = state
    n = Math.imul(n ^ (n >>> 15), n | 1)
    n ^= n + Math.imul(n ^ (n >>> 7), n | 61)
    return ((n ^ (n >>> 14)) >>> 0) / 4294967296
  }
}

function range(random: () => number, min: number, max: number) {
  return min + random() * (max - min)
}

/**
 * DOM/Web Audio와 분리된 주변음 스케줄러.
 * 가까운 대상이 있을 때만 울리고 한 프레임에는 최대 한 소리만 고른다.
 */
export class AmbientEventScheduler {
  private random = seededRandom('rowing-ambience')
  private nextSplash = 0
  private nextDuck = 0
  private nextCheer = 0
  private quietUntil = 0

  constructor(seed = 'rowing-ambience') { this.reset(seed) }

  reset(seed: string) {
    this.random = seededRandom(seed)
    this.nextSplash = range(this.random, 4, 8)
    this.nextDuck = range(this.random, 15, 35)
    this.nextCheer = range(this.random, 25, 45)
    this.quietUntil = 0
  }

  update(input: AmbientSchedulerInput): AmbientEvent | null {
    const now = input.elapsedSec
    if (!input.active || !Number.isFinite(now) || now < this.quietUntil) return null

    const candidates: { kind: AmbientEventKind; due: number; pan: number }[] = []
    if (now >= this.nextSplash && input.strokeCue === 'pull') {
      candidates.push({ kind: 'splash', due: this.nextSplash, pan: 0 })
    }
    if (now >= this.nextDuck && input.presence.duck.distance <= 18) {
      candidates.push({
        kind: 'duck', due: this.nextDuck,
        pan: Math.max(-1, Math.min(1, input.presence.duck.pan)),
      })
    }
    if (now >= this.nextCheer && input.presence.spectator.distance <= 24) {
      candidates.push({
        kind: 'cheer', due: this.nextCheer,
        pan: Math.max(-1, Math.min(1, input.presence.spectator.pan)),
      })
    }
    if (candidates.length === 0) return null

    candidates.sort((a, b) => a.due - b.due)
    const selected = candidates[0]!
    switch (selected.kind) {
      case 'splash':
        this.nextSplash = now + range(this.random, 9, 16)
        this.quietUntil = now + 3.5
        break
      case 'duck':
        this.nextDuck = now + range(this.random, 45, 85)
        this.quietUntil = now + 5
        break
      case 'cheer':
        this.nextCheer = now + range(this.random, 60, 110)
        this.quietUntil = now + 7
        break
    }
    return { kind: selected.kind, pan: selected.pan, variant: this.random() }
  }
}

/**
 * 주변음의 목표 음량 — 재생별 게인 노드에서 본 발췌 구간의 최대 진폭이다(마스터 게인 전).
 *
 * 근거: 사용자 지시 2026-12-28 "메트로놈보다 조금 작은 크기까지 키운다".
 * 물 첨벙을 메트로놈의 작은 쪽 소리(딱, CLICK_GAIN_RETURN)의 0.75배에 두고,
 * 오리와 함성은 예전 게인의 비율 0.085 : 0.072 : 0.055를 그대로 지킨다.
 *
 * 예전에는 0.085·0.072·0.055를 녹음에 그대로 곱했다. 재생 피크를 재 보니 딱 소리보다
 * 오리·함성은 17~31 dB, 조용한 틈을 잘라 쓰던 물 첨벙은 42~65 dB 작아서 들리지 않았다.
 *
 * 이 값은 피크 기준이다. 클릭은 수 ms로 아주 짧아서 에너지(가장 큰 0.1초의 RMS, 마스터 뒤)로 견주면
 * 주변음(-21 ~ -28 dBFS)은 똑(-25 dBFS)과 비슷하고 딱(-30 dBFS)보다 크다. 귀로 들어 본 값이 아니므로
 * 실기기에서 크거나 작으면 0.75를 고친다 — 세 소리가 함께 움직인다.
 *
 * 좌우 팬(StereoPanner)은 이 게인 노드 뒤에 있어서 한쪽으로 보낸 소리는 panCompensation으로 따로 줄인다.
 */
const SPLASH_LEVEL = 0.75 * CLICK_GAIN_RETURN
export const AMBIENT_LEVELS: Readonly<Record<AmbientEventKind, number>> = {
  splash: SPLASH_LEVEL,
  duck: SPLASH_LEVEL * (0.072 / 0.085),
  cheer: SPLASH_LEVEL * (0.055 / 0.085),
}

/**
 * 발췌 구간에 곱하는 게인의 상한(배). 무음이거나 잘못 디코딩된 구간을 목표 음량까지 끌어올리면
 * 녹음의 바닥 잡음만 커지므로, 목표에 못 미치더라도 여기서 멈춘다.
 * 아래에서 고른 구간은 모두 1.1배 이하라 상한에 걸리지 않는다.
 */
export const MAX_CLIP_BOOST = 6

/** 모든 채널을 통틀어 가장 큰 진폭(|샘플|의 최댓값). 비었거나 무음이면 0이다. */
export function peakOf(channels: readonly Float32Array[]): number {
  let peak = 0
  for (const samples of channels) {
    for (let i = 0; i < samples.length; i++) {
      const value = Math.abs(samples[i]!)
      if (value > peak) peak = value
    }
  }
  return peak
}

/** 피크가 `peak`인 발췌 구간의 피크를 `level`에 맞추는 게인. MAX_CLIP_BOOST를 넘지 않는다. */
export function clipGain(peak: number, level: number): number {
  // 피크가 0이거나 숫자가 아니면 나눌 수 없다. 그런 구간도 상한까지만 키운다.
  if (!(peak > 0)) return MAX_CLIP_BOOST
  return Math.min(MAX_CLIP_BOOST, level / peak)
}

/**
 * 좌우로 보낸 소리에 곱하는 보정.
 *
 * StereoPanner는 스테레오 입력을 한쪽으로 보낼 때 반대쪽 채널을 그쪽에 더한다(왼쪽이면 L' = L + R·cos, R' = R·sin).
 * 세 녹음은 두 채널이 거의 같아서, 끝까지 보내면 한 스피커의 진폭이 두 배 가까이(재 보니 오리 +5.3 dB,
 * 함성 +4.4 dB) 되고 두 스피커를 합친 세기도 +3 dB가 된다. 오리와 응원객은 대개 강가(팬 ±1)에 있으므로
 * 그대로 두면 오리의 피크(0.44)가 딱(0.38)을 넘는다.
 * 두 스피커를 합친 세기가 팬과 상관없이 같도록 1/√(1 + sin(|팬|·π/2))을 곱한다. 끝까지 보낸 소리도
 * 한 스피커에서 목표의 √2배를 넘지 않아(오리 0.34 이하) 딱보다 작다.
 */
export function panCompensation(pan: number): number {
  if (!Number.isFinite(pan)) return 1
  const amount = Math.min(1, Math.abs(pan))
  return 1 / Math.sqrt(1 + Math.sin(amount * Math.PI / 2))
}

export interface ClipSpec {
  url: string
  /** 발췌 구간의 피크를 이 크기에 맞춰 재생한다(AMBIENT_LEVELS). */
  level: number
  duration: number
  offsets: number[]
}

/** 디코딩한 원본에서 잘라 낸 한 구간과, 그 구간의 피크를 목표 음량에 맞추는 게인. */
export interface ClipVariant {
  buffer: AudioBuffer
  gain: number
}

/**
 * 발췌 구간은 소리가 시작되기 이만큼 전에서 자른다.
 * mp3 디코더 지연이 브라우저마다 수십 ms 다를 수 있고, 재생할 때 25 ms 페이드인이 걸리기 때문이다.
 */
const CLIP_LEAD_SEC = 0.08
const beforeOnsets = (onsets: number[]) => onsets.map(onset => onset - CLIP_LEAD_SEC)

/**
 * 오프셋은 귀로 고른 값이 아니라 파형에서 잰 값이다. 감으로 다시 고르지 말 것 —
 * 예전 물 첨벙 오프셋 여섯 개는 전부 첨벙 사이의 조용한 틈(구간 피크 -52 ~ -29 dBFS)이었다.
 *
 * 재는 법: mp3를 44.1 kHz PCM으로 풀고(afconvert) 1 ms마다 최대 진폭을 구한다. 그 값이 문턱을
 * 처음 넘는 곳이 소리의 시작이고, 오프셋은 시작 - CLIP_LEAD_SEC다. 문턱은 물 첨벙이 -40 dBFS,
 * 꽥 사이가 덜 조용한 오리가 -25 dBFS다.
 * 고르는 조건: 구간 피크가 -15 dBFS 이상이고, 그 피크가 마지막 0.12초(페이드아웃)에 들지 않으며,
 * 구간마다 다른 소리로 시작할 것. 구간을 앞뒤로 30 ms 옮겨도 피크가 같을 것(디코더마다 시작이 조금 다르다).
 * 피크를 맞춘 뒤 같은 종류끼리 소리 크기(가장 큰 0.1초의 RMS)가 크게 벌어지지 않을 것 —
 * 지금은 물 첨벙 6 dB, 오리 2 dB, 함성 2 dB 안이다.
 *
 * - splash(48.2초, 첨벙 10번): 6.586·30.301초는 피크가 페이드아웃에 걸리고 12.358초는 피크가
 *   -15 dBFS에 못 미친다. 남은 일곱 가운데 소리가 가장 짧은(0.16초) 45.451초를 빼고 여섯을 쓴다.
 * - duck(3.5초, 꽥 4번 — 1.162·1.683·2.098·2.474초에 시작): 예전 0.08은 1.08초 동안 바닥 잡음만 나오다
 *   첫 꽥이 페이드아웃에 잘렸고, 1.55는 첫 꽥이 끝나기 전(-8 dBFS)에 시작했다. 이 둘을 둘째·셋째 꽥
 *   앞으로 옮겼다. 0.75는 0.4초 뒤 첫 꽥이 온전히 나오므로 그대로 둔다.
 * - cheer(37.4초, 끊이지 않는 박수): 24초까지는 손뼉 소리가 하나씩 튄다(피크가 가장 큰 0.1초의 RMS보다
 *   16~20 dB 크다). 그런 구간은 피크를 맞추면 소리 전체가 9 dB 작아진다 — 예전 13.5·20.5초가 그랬다.
 *   그래서 넷 모두 소리가 고르게 찬 24초 뒤(그 차이 10~12 dB)에서 고른다. 28.0초는 10 ms 앞에 더 큰 손뼉이
 *   있어 디코더가 조금만 늦어도 게인이 1.1 dB 달라지므로 28.05초로 옮겼다. 34.0초는 예전 그대로다.
 */
const CLIPS: Record<AmbientEventKind, ClipSpec> = {
  splash: {
    url: splashUrl, level: AMBIENT_LEVELS.splash, duration: 0.86,
    offsets: beforeOnsets([3.554, 17.059, 20.882, 25.037, 37.549, 42.131]),
  },
  duck: {
    url: duckUrl, level: AMBIENT_LEVELS.duck, duration: 1.35,
    offsets: [0.75, ...beforeOnsets([1.683, 2.098])],
  },
  cheer: {
    url: cheerUrl, level: AMBIENT_LEVELS.cheer, duration: 1.9,
    offsets: [24.6, 28.05, 32.0, 34.0],
  },
}

/** 원본에서 구간들을 복사하고, 구간마다 피크를 재서 게인을 정한다. */
export function extractVariants(context: AudioContext, source: AudioBuffer, spec: ClipSpec): ClipVariant[] {
  return spec.offsets.map(offsetSec => {
    const start = Math.min(
      Math.floor(offsetSec * source.sampleRate),
      Math.max(0, source.length - 1),
    )
    const requested = Math.floor(spec.duration * source.sampleRate)
    const length = Math.max(1, Math.min(requested, source.length - start))
    const clip = context.createBuffer(source.numberOfChannels, length, source.sampleRate)
    const channels: Float32Array[] = []
    for (let channel = 0; channel < source.numberOfChannels; channel++) {
      const samples = clip.getChannelData(channel)
      samples.set(source.getChannelData(channel).subarray(start, start + length))
      channels.push(samples)
    }
    // 같은 녹음 안에서도 구간마다 피크가 다르다(물 첨벙·함성은 5 dB까지). 구간별로 재야 어느 것이 뽑혀도 같은 크기에 맞는다.
    return { buffer: clip, gain: clipGain(peakOf(channels), spec.level) }
  })
}

/** RowingMetronome의 단일 iOS AudioContext를 공유하는 실제 샘플 재생기. */
export class AmbientSoundscape {
  private readonly scheduler = new AmbientEventScheduler()
  private buffers: Partial<Record<AmbientEventKind, ClipVariant[]>> = {}
  private preparePromise: Promise<boolean> | null = null
  private preparedContext: AudioContext | null = null
  private activeSources = new Set<AudioBufferSourceNode>()

  constructor(private readonly metronome: RowingMetronome) {}

  reset(seed: string) {
    this.stopSources()
    this.scheduler.reset(seed)
  }

  /** 사용자 시작 제스처에서 열린 컨텍스트에 세 샘플을 비동기로 미리 디코딩한다. */
  prepare(): Promise<boolean> {
    const nodes = this.metronome.audioNodes
    if (!nodes) return Promise.resolve(false)
    if (this.preparedContext === nodes.ctx && this.preparePromise) return this.preparePromise

    this.preparedContext = nodes.ctx
    this.buffers = {}
    this.preparePromise = (async () => {
      let loadedAny = false
      // 긴 원본 셋을 동시에 PCM으로 펼치지 않도록 하나씩 디코딩한다.
      for (const kind of Object.keys(CLIPS) as AmbientEventKind[]) {
        try {
          const response = await fetch(CLIPS[kind].url)
          if (!response.ok) continue
          const data = await response.arrayBuffer()
          const decoded = await nodes.ctx.decodeAudioData(data)
          // 긴 원본 전체를 계속 들고 있지 않고 실제 재생할 짧은 구간만 복사해 iPad 메모리를 아낀다.
          this.buffers[kind] = extractVariants(nodes.ctx, decoded, CLIPS[kind])
          loadedAny = true
        } catch {
          // 한 샘플이 실패해도 레이스와 나머지 소리는 계속 동작한다.
        }
      }
      return loadedAny
    })()
    return this.preparePromise
  }

  update(input: AmbientSchedulerInput): AmbientEvent | null {
    const event = this.scheduler.update(input)
    if (event && !this.metronome.isMuted) this.play(event)
    return event
  }

  stop() { this.stopSources() }

  /**
   * 재미 요소가 요청하는 즉석 효과음 — 파워 구간 성공의 함성, 백조 통과의 오리 소리.
   * 스케줄러를 거치지 않고 바로 낸다. 준비가 안 됐거나 음소거면 조용히 넘어간다.
   */
  cue(kind: AmbientEventKind, pan = 0) {
    if (this.metronome.isMuted) return
    this.play({ kind, pan, variant: Math.random() })
  }

  private play(event: AmbientEvent) {
    let source: AudioBufferSourceNode | null = null
    let gain: GainNode | null = null
    let panner: StereoPannerNode | null = null
    try {
      const nodes = this.metronome.audioNodes
      const variants = this.buffers[event.kind]
      if (!nodes || !variants?.length || nodes.ctx.state !== 'running') return

      const spec = CLIPS[event.kind]
      const index = Math.min(variants.length - 1, Math.floor(event.variant * variants.length))
      const variant = variants[index]!
      const buffer = variant.buffer
      const duration = Math.min(spec.duration, Math.max(0, buffer.duration))
      if (duration <= 0) return
      const now = nodes.ctx.currentTime
      source = nodes.ctx.createBufferSource()
      gain = nodes.ctx.createGain()
      try {
        if (typeof nodes.ctx.createStereoPanner === 'function') {
          panner = nodes.ctx.createStereoPanner()
          panner.pan.setValueAtTime(event.pan, now)
        }
      } catch {
        // 구형 Bluefy WebView는 StereoPanner가 선언만 있고 생성에 실패할 수 있다.
        panner = null
      }
      source.buffer = buffer
      // 팬 노드가 없으면 소리가 가운데서 나고, 모노 버퍼는 팬 노드가 채널을 더하지 않으므로 보정하지 않는다.
      const peakGain = panner && buffer.numberOfChannels > 1
        ? variant.gain * panCompensation(event.pan)
        : variant.gain
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(peakGain, now + 0.025)
      gain.gain.setValueAtTime(peakGain, now + Math.max(0.04, duration - 0.12))
      gain.gain.linearRampToValueAtTime(0.0001, now + duration)
      source.connect(gain)
      if (panner) {
        gain.connect(panner)
        panner.connect(nodes.master)
      } else {
        gain.connect(nodes.master)
      }
      const sourceNode = source
      const gainNode = gain
      const pannerNode = panner
      sourceNode.onended = () => {
        this.activeSources.delete(sourceNode)
        try { sourceNode.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
        try { gainNode.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
        try { pannerNode?.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
      }
      this.activeSources.add(sourceNode)
      sourceNode.start(now, 0, duration)
      sourceNode.stop(now + duration + 0.02)
    } catch {
      // 주변음 하나가 실패해도 requestAnimationFrame 게임 루프는 절대 중단하지 않는다.
      if (source) this.activeSources.delete(source)
      try { source?.stop() } catch { /* 시작 전이거나 이미 끝남 */ }
      try { source?.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
      try { gain?.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
      try { panner?.disconnect() } catch { /* 일부 WebView 구현 차이 */ }
    }
  }

  private stopSources() {
    for (const source of this.activeSources) {
      try { source.stop() } catch { /* 이미 끝난 소스 */ }
    }
    this.activeSources.clear()
  }
}
