/**
 * API가 있는 곳.
 *
 * 서버 기능(진단 로그·순위표·친구 고스트)은 Vercel 배포(rowing-eight.vercel.app)의 /api 에만 있다.
 * 같은 빌드가 다른 주소(옛 chatgpt.site 배포)에서 떠 있어도 로그가 서버에 닿도록, 그런 주소에서는 Vercel로 보낸다.
 * 로컬 개발·터널·Vercel 자신은 같은 출처를 쓴다 (개발 중 로그가 운영 저장소에 섞이지 않는다).
 */
export const CANONICAL_ORIGIN = 'https://rowing-eight.vercel.app'

/** 옛 배포 주소인지 — 여기서 열면 새 주소 안내를 띄운다 */
export function isLegacyHost(hostname: string = typeof location === 'undefined' ? '' : location.hostname): boolean {
  return hostname.endsWith('.chatgpt.site')
}

export function apiBase(hostname: string = typeof location === 'undefined' ? '' : location.hostname): string {
  return isLegacyHost(hostname) ? CANONICAL_ORIGIN : ''
}

export function apiUrl(path: string): string {
  return `${apiBase()}${path}`
}

/** 공유 링크에 쓸 앱 주소 — 옛 주소에서 만든 링크도 새 주소를 가리킨다 */
export function appUrl(): string {
  if (typeof location === 'undefined') return `${CANONICAL_ORIGIN}/`
  return isLegacyHost() ? `${CANONICAL_ORIGIN}/` : `${location.origin}${location.pathname}`
}
