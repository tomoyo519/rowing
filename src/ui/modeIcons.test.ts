import { describe, expect, it } from 'vitest'
import { GAME_MODES } from '../game/modes'
import { modeIcon } from './modeIcons'

describe('플레이 모드 단추 그림', () => {
  it('모든 모드에 그림이 있고, 서로 다르다', () => {
    const icons = GAME_MODES.map(m => modeIcon(m.id))
    for (const [i, svg] of icons.entries()) {
      expect(svg.startsWith('<svg'), GAME_MODES[i]!.id).toBe(true)
      expect(svg.endsWith('</svg>'), GAME_MODES[i]!.id).toBe(true)
      expect(svg, GAME_MODES[i]!.id).not.toMatch(/undefined|NaN/)
    }
    expect(new Set(icons).size).toBe(GAME_MODES.length)
  })

  it('그라디언트 id가 겹치지 않고, 쓰는 id는 그 그림 안에 있다', () => {
    const seen = new Set<string>()
    for (const m of GAME_MODES) {
      const svg = modeIcon(m.id)
      const ids = [...svg.matchAll(/ id="([^"]+)"/g)].map(x => x[1]!)
      for (const id of ids) { expect(seen.has(id), id).toBe(false); seen.add(id) }
      for (const [, ref] of svg.matchAll(/url\(#([^)]+)\)/g)) expect(ids).toContain(ref)
    }
  })

  it('모르는 모드는 그림 없이 빈 문자열', () => {
    expect(modeIcon('polo')).toBe('')
  })
})
