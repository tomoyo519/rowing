import { describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import { BIOMES } from './biome'

type Rgb = [number, number, number]

const hex = (value: string): Rgb => {
  const n = parseInt(value.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const rgba = (value: string): [Rgb, number] => {
  const m = value.match(/^rgba\((\d+),(\d+),(\d+),([\d.]+)\)$/)
  if (!m) throw new Error(`rgba(…) 형식이 아니다: ${value}`)
  return [[+m[1]!, +m[2]!, +m[3]!], +m[4]!]
}
const linear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4 }
const luminance = ([r, g, b]: Rgb) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
/** WCAG 대비 */
const contrast = (a: Rgb, b: Rgb) => {
  const x = luminance(a), y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}
const oklab = ([r, g, b]: Rgb) => {
  const R = linear(r), G = linear(g), B = linear(b)
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B)
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B)
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
/** 눈에 보이는 색 차이 (OKLab ΔE × 100) — 2 안팎이 겨우 구별되는 차이 */
const difference = (a: Rgb, b: Rgb) => {
  const p = oklab(a), q = oklab(b)
  return 100 * Math.hypot(p[0]! - q[0]!, p[1]! - q[1]!, p[2]! - q[2]!)
}
const over = (top: Rgb, alpha: number, bottom: Rgb): Rgb =>
  [0, 1, 2].map(i => top[i]! * alpha + bottom[i]! * (1 - alpha)) as Rgb

/** 미니맵 테두리 안쪽의 어두운 바탕 (index.html .mini-bezel) */
const BEZEL: Rgb = [15, 26, 37]

describe('미니맵 색', () => {
  it('강은 어느 장소에서나 땅과 구별된다 — 먼 쪽(위)부터 내 보트 옆(아래)까지', () => {
    for (const [biome, spec] of Object.entries(BIOMES)) {
      const [landColor, landAlpha] = rgba(spec.mini.land)
      const land = over(landColor, landAlpha, BEZEL)
      const [far, farAlpha] = rgba(spec.mini.river[0])
      const [near, nearAlpha] = rgba(spec.mini.river[1])
      // raceHud.ts: 강은 위(0)에서 아래(1)로 가는 그러데이션. 내 보트는 0.8 높이에 있다
      for (const t of [0.1, 0.5, 0.8]) {
        const color = far.map((c, i) => c + (near[i]! - c) * t) as Rgb
        const river = over(color, farAlpha + (nearAlpha - farAlpha) * t, land)
        expect(contrast(river, land), `${biome} t=${t} 대비`).toBeGreaterThanOrEqual(1.5)
        expect(difference(river, land), `${biome} t=${t} 색 차이`).toBeGreaterThanOrEqual(12)
      }
    }
  })

  it('강을 건너는 떼의 점은 강도색(호박색)과 헷갈리지 않는다', () => {
    // 미니맵의 구간 경계·파워 구간 선이 쓰는 강도색 (README 'HUD 색 규칙')
    const intensity = ['--int-1', '--int-2', '--int-3'].map(name => {
      const m = indexHtml.match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
      expect(m, name).not.toBeNull()
      return hex(m![1]!)
    })
    for (const [biome, spec] of Object.entries(BIOMES)) {
      expect(spec.crossing.dot, biome).toMatch(/^#[0-9a-f]{6}$/)
      for (const line of intensity) {
        expect(difference(hex(spec.crossing.dot), line), `${biome} ${spec.crossing.dot}`).toBeGreaterThanOrEqual(12)
      }
    }
  })
})
