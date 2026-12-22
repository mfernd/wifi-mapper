// Local stand-in for speed.cloudflare.com. `GET /pace?mbps=50` sets the download speed.
import { createServer } from 'node:http'
import { setTimeout as sleep } from 'node:timers/promises'

const CHUNK = Buffer.alloc(16 * 1024)
let mbps = 50

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  response.setHeader('Access-Control-Allow-Origin', '*')
  response.setHeader('Access-Control-Allow-Headers', '*')
  response.setHeader('Timing-Allow-Origin', '*')
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('Server-Timing', 'cfRequestDuration;dur=1')

  if (url.pathname === '/pace') {
    mbps = Number(url.searchParams.get('mbps'))
  } else if (mbps === 429 && request.method !== 'OPTIONS') {
    response.statusCode = 429
  } else if (url.pathname === '/__down') {
    const bytes = Number(url.searchParams.get('bytes'))
    const start = performance.now()
    response.setHeader('Content-Length', bytes)
    for (let sent = 0; sent < bytes && !response.destroyed;) {
      const size = Math.min(CHUNK.length, bytes - sent)
      response.write(CHUNK.subarray(0, size))
      sent += size
      const ahead = (sent * 8) / (mbps * 1000) - (performance.now() - start)
      if (ahead > 4) await sleep(ahead)
    }
  } else {
    for await (const _ of request);
  }
  response.end()
}).listen(4199)
