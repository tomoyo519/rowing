// 공용 CORS 처리. 파일 이름이 밑줄로 시작하면 Vercel이 함수로 배포하지 않는다.
// 앱이 다른 주소(옛 chatgpt.site 배포 등)에서 떠 있어도 로그·순위표·고스트 API를 쓸 수 있게 한다.
// 받는 건 진단 텍스트·별명·기록 숫자뿐이고 쿠키·인증을 쓰지 않으므로 출처를 가리지 않는다. 읽기는 여전히 키가 필요하다.
export function cors(req, res) {
  res.setHeader('access-control-allow-origin', '*')
  res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS')
  res.setHeader('access-control-allow-headers', 'content-type, x-makerowing')
  res.setHeader('access-control-max-age', '86400')
  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return true
  }
  return false
}

/** 앱이 보낸 요청인지 — 헤더(fetch) 또는 쿼리 m=1(sendBeacon은 헤더를 못 붙인다) */
export function fromApp(req) {
  return req.headers['x-makerowing'] === '1' || req.query?.m === '1'
}
