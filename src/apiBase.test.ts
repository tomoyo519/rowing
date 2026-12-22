import { describe, it, expect } from 'vitest'
import { apiBase, isLegacyHost, CANONICAL_ORIGIN } from './apiBase'

describe('API 주소', () => {
  it('Vercel·로컬·터널에서는 같은 출처를 쓴다', () => {
    for (const host of ['rowing-eight.vercel.app', 'localhost', '192.168.0.12', 'abc.trycloudflare.com', '']) {
      expect(apiBase(host)).toBe('')
      expect(isLegacyHost(host)).toBe(false)
    }
  })

  it('옛 chatgpt.site 배포에서는 Vercel로 보낸다', () => {
    expect(isLegacyHost('make-rowing.sunnyseed1.chatgpt.site')).toBe(true)
    expect(apiBase('make-rowing.sunnyseed1.chatgpt.site')).toBe(CANONICAL_ORIGIN)
  })
})
