import { createServer, type ServerResponse, type IncomingMessage } from 'node:http'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { parseMove, session, type Config } from './agents.ts'
import { checkLogin, detect, loginCommand, type Engine } from './engines.ts'
import { Game, errors, turnInput } from './games.ts'
import { initial, gomokuSize } from './rules.ts'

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
export async function start(
  discover = detect,
  createGame = (config: Config, binary?: string) => new Game(config, (c) => session(c, binary)),
  login = checkLogin,
) {
  const games = new Map<string, Game>()
  const streams = new Set<ServerResponse>()
  let stopping = false
  function subscribe(res: ServerResponse, game?: Game) {
    streams.add(res)
    res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
    const send = (s: unknown) => {
      res.write('data: ' + JSON.stringify(s) + '\n\n')
    }
    if (game) {
      send(game.snapshot())
      game.listeners.add(send)
    } else res.write(': ready\n\n')
    const keep = setInterval(() => res.write(': ping\n\n'), 15000)
    res.on('close', () => {
      clearInterval(keep)
      streams.delete(res)
      game?.listeners.delete(send)
    })
  }
  let engines = await discover()
  const tests = new Set<AbortController>()
  const verifiedAccounts = new WeakMap<Engine, number>()
  async function loginStatus(engine: Engine, refresh = false) {
    if (!refresh && engine.id === 'agy' && Date.now() - (verifiedAccounts.get(engine) ?? 0) < 30000)
      return 'present'
    const status = await login(engine)
    if (status === 'present') verifiedAccounts.set(engine, Date.now())
    else verifiedAccounts.delete(engine)
    return status
  }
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
    if (stopping) return json(res, {}, 503)
    const url = req.url?.split('?')[0] ?? '',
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
      if (get && url === '/api/events') return subscribe(res)
      if (!get && url === '/api/engines/refresh') engines = await discover()
      if (get ? url === '/api/engines' : url === '/api/engines/refresh')
        return json(
          res,
          engines.map(({ binary, ...engine }) => engine),
        )
      if (!get && (url === '/api/engines/login' || url === '/api/engines/test')) {
        const { engineId, gameType = 'go' } = await read(req)
        const engine = engines.find((e) => e.id === engineId && !e.reason)
        if (!engine || stopping) return json(res, { error: '引擎不可用，请重新检测' }, 422)
        if (url === '/api/engines/login') return json(res, { status: await loginStatus(engine, true) })
        if (tests.size || !engine.binary) return json(res, { error: '暂时无法测试，请稍后重试' }, 409)
        const controller = new AbortController()
        if (gameType !== 'go' && gameType !== 'gomoku') return json(res, { error: '请选择棋种' }, 422)
        const size = gameType === 'gomoku' ? gomokuSize : 9
        const agent = session(
          { engineId, gameType, size, aiColor: 'B', allowOnlineKifu: false },
          engine.binary,
        )
        tests.add(controller)
        res.once('close', () => controller.abort())
        try {
          const answer = await agent.ask(turnInput(initial(size, gameType), {}), controller.signal)
          if (!parseMove(answer)) return json(res, { error: '引擎有响应，但返回格式不正确' }, 422)
          return json(res, { status: 'verified' })
        } catch (e) {
          const message =
            e instanceof Error && /^(认证失败|引擎额度不足|AI 响应超时)/.test(e.message)
              ? e.message
              : '连接测试失败，请检查网络和引擎配置'
          return json(res, { error: message }, 422)
        } finally {
          tests.delete(controller)
          agent.close()
        }
      }
      if (!get && url === '/api/games') {
        const {
          engineId,
          aiColor,
          gameType = 'go',
          size,
          allowOnlineKifu = false,
        }: Config = await read(req)
        if (stopping) return json(res, {}, 503)
        const engine = engines.find((e) => e.id === engineId && !e.reason)
        if (
          !engine ||
          !['B', 'W'].includes(aiColor) ||
          (gameType === 'go'
            ? ![9, 13, 19].includes(size)
            : gameType !== 'gomoku' || size !== gomokuSize || allowOnlineKifu) ||
          typeof allowOnlineKifu !== 'boolean'
        )
          return json(res, { error: '请选择可用的引擎和棋盘' }, 422)
        const status = await loginStatus(engine)
        if (stopping) return json(res, {}, 503)
        if (status === 'missing' || status === 'expired')
          return json(res, { error: '请先在终端运行 ' + loginCommand[engineId] + '，再重新检测' }, 422)
        const game = createGame({ engineId, aiColor, gameType, size, allowOnlineKifu }, engine.binary)
        games.set(game.id, game)
        return json(res, game.snapshot(), 201)
      }
      const parts = /^\/api\/games\/([a-z0-9-]+)(?:\/(moves|retry|events))?$/.exec(url)
      const g = parts && games.get(parts[1])
      if (!g || !parts) return json(res, { error: '找不到本局，请重新开局' }, 404)
      if (get && !parts[2]) return json(res, g.snapshot())
      if (get && parts[2] === 'events') return subscribe(res, g)
      if (!get && ['moves', 'retry'].includes(parts[2])) {
        const { requestId, expectedRevision, move } = await read(req)
        if (stopping) return json(res, {}, 503)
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
    diagnostics: () => engines,
    close() {
      stopping = true
      for (const test of tests) test.abort()
      for (const res of streams) res.end('event: shutdown\ndata: {}\n\n')
      games.forEach((g) => g.close())
      return new Promise<void>((resolve) => {
        const timeout = setTimeout(() => server.closeAllConnections(), 1000)
        server.close(() => {
          clearTimeout(timeout)
          resolve()
        })
      })
    },
  }
}
