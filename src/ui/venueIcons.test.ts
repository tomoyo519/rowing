import { describe, expect, it } from 'vitest'
import { VENUES } from '../game/courses'
import { venueIcon } from './venueIcons'

describe('장소 단추 그림', () => {
  const ids = ['auto', ...VENUES.map(v => v.id)]

  it('자동과 모든 장소에 그림이 있고, 서로 다르다', () => {
    const icons = ids.map(venueIcon)
    for (const [i, svg] of icons.entries()) {
      expect(svg.startsWith('<svg'), ids[i]).toBe(true)
      expect(svg.endsWith('</svg>'), ids[i]).toBe(true)
      expect(svg, ids[i]).not.toMatch(/undefined|NaN/)
    }
    expect(new Set(icons).size).toBe(ids.length)
  })

  it('그 장소의 하늘·물 색을 쓰고, 그라디언트 id가 장소마다 달라 한 화면에 함께 놓아도 섞이지 않는다', () => {
    for (const v of VENUES) {
      const svg = venueIcon(v.id)
      expect(svg).toContain(v.palette.skyTop)
      expect(svg).toContain(v.palette.water)
      expect(svg).toContain(`id="va-sky-${v.id}"`)
      expect(svg).toContain(`url(#va-water-${v.id})`)
    }
  })

  it('모르는 장소는 그림 없이 빈 문자열', () => {
    expect(venueIcon('moon')).toBe('')
  })
})
