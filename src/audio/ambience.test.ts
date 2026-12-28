import { describe, expect, it } from 'vitest'
import {
  AMBIENT_LEVELS, AmbientEventScheduler, MAX_CLIP_BOOST, clipGain, extractVariants, panCompensation, peakOf,
  type AmbientEventKind,
} from './ambience'
import { CLICK_GAIN_PULL, CLICK_GAIN_RETURN } from './metronome'

const near = {
  duck: { distance: 9, pan: -0.65 },
  spectator: { distance: 17, pan: 0.72 },
}
const far = {
  duck: { distance: 99, pan: 0 },
  spectator: { distance: 99, pan: 0 },
}

function timeline(seed: string) {
  const scheduler = new AmbientEventScheduler(seed)
  const events: { at: number; kind: AmbientEventKind; pan: number }[] = []
  for (let at = 0; at <= 260; at++) {
    const event = scheduler.update({
      elapsedSec: at,
      active: true,
      strokeCue: at % 2 === 0 ? 'pull' : null,
      presence: near,
    })
    if (event) events.push({ at, kind: event.kind, pan: event.pan })
  }
  return events
}

describe('주변음 스케줄러', () => {
  it('같은 세션 seed에서 같은 드문 소리 타임라인을 만든다', () => {
    const first = timeline('session-42')
    expect(timeline('session-42')).toEqual(first)
    expect(first.some(event => event.kind === 'splash')).toBe(true)
    expect(first.some(event => event.kind === 'duck')).toBe(true)
    expect(first.some(event => event.kind === 'cheer')).toBe(true)

    for (const kind of ['splash', 'duck', 'cheer'] as const) {
      const times = first.filter(event => event.kind === kind).map(event => event.at)
      const minimum = kind === 'splash' ? 9 : kind === 'duck' ? 45 : 60
      for (let i = 1; i < times.length; i++) {
        expect(times[i]! - times[i - 1]!).toBeGreaterThanOrEqual(minimum)
      }
    }
  })

  it('오리와 관중이 멀리 있으면 소리를 미루고 가까워진 뒤에만 재생한다', () => {
    const scheduler = new AmbientEventScheduler('proximity')
    for (let at = 0; at < 100; at++) {
      expect(scheduler.update({
        elapsedSec: at, active: true, strokeCue: null, presence: far,
      })).toBeNull()
    }
    const heard = new Set<AmbientEventKind>()
    for (let at = 100; at < 120; at++) {
      const event = scheduler.update({
        elapsedSec: at, active: true, strokeCue: null, presence: near,
      })
      if (event) heard.add(event.kind)
    }
    expect(heard).toEqual(new Set<AmbientEventKind>(['duck', 'cheer']))
  })

  it('물 첨벙 소리는 예정 시간이 지나도 당김 시작에서만 난다', () => {
    const scheduler = new AmbientEventScheduler('stroke-cue')
    for (let at = 0; at < 30; at++) {
      expect(scheduler.update({
        elapsedSec: at, active: true, strokeCue: 'return', presence: far,
      })).toBeNull()
    }
    expect(scheduler.update({
      elapsedSec: 30, active: true, strokeCue: 'pull', presence: far,
    })?.kind).toBe('splash')
  })
})

describe('주변음 음량 맞추기', () => {
  it('세 소리 모두 메트로놈의 두 소리보다 작고, 물 첨벙 > 오리 > 함성 순서다', () => {
    expect(AMBIENT_LEVELS.splash).toBeCloseTo(0.75 * CLICK_GAIN_RETURN, 12)
    for (const kind of ['splash', 'duck', 'cheer'] as const) {
      expect(AMBIENT_LEVELS[kind]).toBeGreaterThan(0)
      expect(AMBIENT_LEVELS[kind]).toBeLessThan(CLICK_GAIN_RETURN)
      expect(AMBIENT_LEVELS[kind]).toBeLessThan(CLICK_GAIN_PULL)
    }
    expect(AMBIENT_LEVELS.splash).toBeGreaterThan(AMBIENT_LEVELS.duck)
    expect(AMBIENT_LEVELS.duck).toBeGreaterThan(AMBIENT_LEVELS.cheer)
  })

  it('세 소리 사이의 비율은 예전 게인 0.085 : 0.072 : 0.055 그대로다', () => {
    expect(AMBIENT_LEVELS.duck / AMBIENT_LEVELS.splash).toBeCloseTo(0.072 / 0.085, 12)
    expect(AMBIENT_LEVELS.cheer / AMBIENT_LEVELS.splash).toBeCloseTo(0.055 / 0.085, 12)
  })

  it('구간의 피크가 목표 음량에 오도록 게인을 정한다', () => {
    const level = AMBIENT_LEVELS.splash
    expect(clipGain(1, level)).toBeCloseTo(level, 12)
    expect(clipGain(0.5, level)).toBeCloseTo(2 * level, 12)
    // 어떤 피크든 게인을 곱한 결과는 목표 음량이다.
    for (const peak of [0.06, 0.18, 0.47, 0.98, 1.3]) {
      expect(peak * clipGain(peak, level)).toBeCloseTo(level, 12)
    }
  })

  it('무음에 가깝거나 피크를 잴 수 없는 구간은 상한까지만 키운다', () => {
    const level = AMBIENT_LEVELS.cheer
    for (const peak of [0, 1e-9, 0.001, level / MAX_CLIP_BOOST / 2, Number.NaN, -0.5]) {
      expect(clipGain(peak, level)).toBe(MAX_CLIP_BOOST)
    }
    // 상한 바로 위의 피크부터는 다시 목표 음량에 맞는다.
    expect(clipGain(level / MAX_CLIP_BOOST * 2, level)).toBeCloseTo(MAX_CLIP_BOOST / 2, 12)
    // 피크가 얼마든 게인은 0보다 크고 상한을 넘지 않는다.
    let lowest = Infinity
    let highest = 0
    for (let peak = 0; peak <= 2; peak += 0.001) {
      for (const kind of ['splash', 'duck', 'cheer'] as const) {
        const gain = clipGain(peak, AMBIENT_LEVELS[kind])
        lowest = Math.min(lowest, gain)
        highest = Math.max(highest, gain)
      }
    }
    expect(lowest).toBeGreaterThan(0)
    expect(highest).toBe(MAX_CLIP_BOOST)
  })

  it('피크는 모든 채널에서 부호와 상관없이 가장 큰 진폭이다', () => {
    const left = new Float32Array([0, 0.2, -0.1, 0.05])
    const right = new Float32Array([0.1, -0.7, 0.3, 0])
    expect(peakOf([left, right])).toBeCloseTo(0.7, 6)
    expect(peakOf([right, left])).toBeCloseTo(0.7, 6)
    expect(peakOf([left])).toBeCloseTo(0.2, 6)
    expect(peakOf([new Float32Array(8), new Float32Array(8)])).toBe(0)
    expect(peakOf([new Float32Array(0)])).toBe(0)
    expect(peakOf([])).toBe(0)
  })

  it('발췌 구간마다 그 구간의 피크를 따로 재서 같은 크기로 맞춘다', () => {
    // Web Audio 없이 돌리기 위한 최소한의 가짜 버퍼.
    const fakeBuffer = (channels: Float32Array[], sampleRate: number) => ({
      numberOfChannels: channels.length,
      length: channels[0]!.length,
      sampleRate,
      duration: channels[0]!.length / sampleRate,
      getChannelData: (channel: number) => channels[channel]!,
    }) as unknown as AudioBuffer
    const fakeContext = {
      createBuffer: (channels: number, length: number, sampleRate: number) =>
        fakeBuffer(Array.from({ length: channels }, () => new Float32Array(length)), sampleRate),
    } as unknown as AudioContext

    // 3초짜리 스테레오 녹음: 0~1초는 피크 0.5(오른쪽), 1~2초는 피크 0.05(왼쪽), 2~3초는 무음.
    const rate = 1000
    const left = new Float32Array(3 * rate)
    const right = new Float32Array(3 * rate)
    left[300] = 0.2
    right[400] = -0.5
    left[1500] = 0.05
    const level = 0.2
    const variants = extractVariants(fakeContext, fakeBuffer([left, right], rate), {
      url: '', level, duration: 1, offsets: [0, 1, 2],
    })

    expect(variants.map(variant => variant.buffer.length)).toEqual([rate, rate, rate])
    // 원본이 아니라 복사한 구간을 잰다 — 복사본의 피크에 게인을 곱하면 목표 음량이다.
    const peaks = variants.map(variant => peakOf([
      variant.buffer.getChannelData(0), variant.buffer.getChannelData(1),
    ]))
    expect(peaks[0]).toBeCloseTo(0.5, 6)
    expect(peaks[1]).toBeCloseTo(0.05, 6)
    expect(peaks[0]! * variants[0]!.gain).toBeCloseTo(level, 6)
    expect(peaks[1]! * variants[1]!.gain).toBeCloseTo(level, 6)
    // 무음 구간은 상한에서 멈춘다.
    expect(peaks[2]).toBe(0)
    expect(variants[2]!.gain).toBe(MAX_CLIP_BOOST)
  })
})

describe('좌우로 보낸 주변음의 크기', () => {
  /** StereoPanner가 스테레오 입력에 하는 일(Web Audio 명세) — 두 채널이 같은 소리일 때 두 스피커의 진폭. */
  const pannedSpeakers = (pan: number) => {
    const x = (pan <= 0 ? pan + 1 : pan) * Math.PI / 2
    return pan <= 0
      ? { left: 1 + Math.cos(x), right: Math.sin(x) }
      : { left: Math.cos(x), right: 1 + Math.sin(x) }
  }

  it('가운데서는 그대로 두고, 끝까지 보낸 소리는 1/√2로 줄인다', () => {
    expect(panCompensation(0)).toBe(1)
    expect(panCompensation(1)).toBeCloseTo(Math.SQRT1_2, 12)
    expect(panCompensation(-1)).toBeCloseTo(Math.SQRT1_2, 12)
    // 범위를 벗어나거나 숫자가 아닌 팬은 끝·가운데로 본다.
    expect(panCompensation(3)).toBeCloseTo(Math.SQRT1_2, 12)
    expect(panCompensation(-3)).toBeCloseTo(Math.SQRT1_2, 12)
    expect(panCompensation(Number.NaN)).toBe(1)
  })

  it('팬이 어디든 두 스피커를 합친 세기는 가운데와 같고, 한 스피커의 피크는 목표의 √2배를 넘지 않는다', () => {
    const centre = pannedSpeakers(0)
    const centrePower = centre.left ** 2 + centre.right ** 2
    let previous = Infinity
    for (let step = -20; step <= 20; step++) {
      const pan = step / 20
      const k = panCompensation(pan)
      const { left, right } = pannedSpeakers(pan)
      expect((left * k) ** 2 + (right * k) ** 2).toBeCloseTo(centrePower, 10)
      expect(Math.max(left, right) * k).toBeLessThanOrEqual(Math.SQRT2 + 1e-12)
      // 좌우 대칭이고, 가운데서 멀어질수록 더 줄인다.
      expect(k).toBeCloseTo(panCompensation(-pan), 12)
      if (pan > 0) expect(k).toBeLessThan(previous)
      if (pan >= 0) previous = k
    }
  })

  it('끝까지 보낸 오리와 함성도 한 스피커의 피크가 메트로놈의 딱보다 작다', () => {
    // 두 채널이 완전히 같을 때가 가장 크다 — 한 스피커에 목표의 두 배가 모인다.
    for (const kind of ['duck', 'cheer'] as const) {
      expect(AMBIENT_LEVELS[kind] * 2 * panCompensation(1)).toBeLessThan(CLICK_GAIN_RETURN)
      // 보정이 없으면 오리는 딱을 넘는다 — 보정을 지우면 이 줄이 알려 준다.
      if (kind === 'duck') expect(AMBIENT_LEVELS[kind] * 2).toBeGreaterThan(CLICK_GAIN_RETURN)
    }
  })
})
