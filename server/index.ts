import { createServer, type ServerResponse, type IncomingMessage } from 'node:http'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { detect, type Config } from './agents.ts'
import { Game, errors } from './games.ts'
import { execFile } from 'node:child_process'
import { pathToFileURL } from 'node:url'

function json(res: ServerResponse, data: unknown, status = 200) {
  res.writeHead(status, { 'content-type': 'application/json;charset=utf-8' })
  res.end(JSON.stringify(data))
}
async function read(req: IncomingMessage) {
  let data = ''
  for await (const chunk of req) {
    data += chunk
    if (data.length > 4096) throw Error('过长')
  }
  return JSON.parse(data)
}
const mime: Record<string, string> = {
  css: 'text/css',
  js: 'application/javascript',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  png: 'image/png',
  webp: 'image/webp',
}
export async function start(discover = detect, createGame = (config: Config) => new Game(config)) {
  const games = new Map<string, Game>()
  let engines = await discover()
  const token = randomBytes(32).toString('hex')
  let host = ''
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'",
    )
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host))
      return json(res, {}, 403)
    const url = req.url ?? '',
      get = req.method === 'GET'
    if (
      !get &&
      (req.method !== 'POST' ||
        req.headers['x-dojo'] !== token ||
        req.headers.origin !== 'http://' + host)
    )
      return json(res, {}, 403)
    try {
      if (get && (url === '/' || /^\/game\/[a-f0-9-]+$/.test(url))) {
        res.setHeader('content-type', 'text/html;charset=utf-8')
        return res.end(readFileSync('dist/index.html', 'utf8').replace('DOJO_TOKEN', token))
      }
      if (get && /^\/assets\/[a-zA-Z0-9_.-]+$/.test(url)) {
        const content = readFileSync('dist' + url)
        res.setHeader('content-type', mime[url.split('.').at(-1)!] ?? 'application/octet-stream')
        return res.end(content)
      }
      if (!get && url === '/api/engines/refresh') engines = await discover()
      if (get ? url === '/api/engines' : url === '/api/engines/refresh') return json(res, engines)
      if (!get && url === '/api/games') {
        const { engineId, aiColor, size, allowOnlineKifu = false }: Config = await read(req)
        if (
          !engines.some((e) => e.id === engineId && !e.reason) ||
          !['B', 'W'].includes(aiColor) ||
          ![9, 13, 19].includes(size) ||
          typeof allowOnlineKifu !== 'boolean'
        )
          return json(res, { error: '请选择可用的引擎和棋盘' }, 422)
        const game = createGame({ engineId, aiColor, size, allowOnlineKifu })
        games.set(game.id, game)
        return json(res, game.snapshot(), 201)
      }
      const parts = /^\/api\/games\/([a-z0-9-]+)(?:\/(moves|retry|events))?$/.exec(url)
      const g = parts && games.get(parts[1])
      if (!g || !parts) return json(res, { error: '找不到本局，请重新开局' }, 404)
      if (get && !parts[2]) return json(res, g.snapshot())
      if (get && parts[2] === 'events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
        const send = (s: unknown) => {
          res.write('data: ' + JSON.stringify(s) + '\n\n')
        }
        send(g.snapshot())
        g.listeners.add(send)
        const keep = setInterval(() => res.write(': ping\n\n'), 15000)
        res.on('close', () => {
          clearInterval(keep)
          g.listeners.delete(send)
        })
        return
      }
      if (!get && ['moves', 'retry'].includes(parts[2])) {
        const { requestId, expectedRevision, move } = await read(req)
        if (
          typeof requestId !== 'string' ||
          !requestId.length ||
          requestId.length > 80 ||
          !Number.isInteger(expectedRevision) ||
          (parts[2] === 'moves' && (typeof move !== 'string' || move === 'RETRY' || move.length > 8))
        )
          return json(res, { error: '操作格式有误' }, 422)
        try {
          g.submit(parts[2] === 'retry' ? 'RETRY' : move, expectedRevision, requestId)
        } catch (e) {
          const code = (e as Error).message
          return json(
            res,
            { error: errors[code] ?? '棋局已更新，请重试', state: g.snapshot() },
            code === 'STALE' ? 409 : 422,
          )
        }
        return json(res, g.snapshot())
      }
      return json(res, {}, 404)
    } catch {
      return json(res, { error: '请求失败，请检查输入或服务状态' }, 400)
    }
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw Error('服务未能启动')
  host = '127.0.0.1:' + addr.port
  return {
    url: 'http://' + host,
    server,
    close() {
      games.forEach((g) => g.close())
      server.close()
      server.closeAllConnections()
    },
  }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const app = await start()
  console.log('GoDojo  ' + app.url + '   Ctrl+C 退出')
  if (!process.env.NO_OPEN)
    execFile(process.platform === 'darwin' ? 'open' : 'xdg-open', [app.url], (e) => {
      if (e) console.log('请在浏览器打开以上地址')
    })
  for (const signal of ['SIGINT', 'SIGTERM'] as const)
    process.once(signal, () => {
      app.close()
      process.exit(0)
    })
}
