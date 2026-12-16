import { createRequire } from 'node:module'
import { gunzipSync } from 'node:zlib'
import tar from 'tar-stream'
import { coord, initial, play, type Position } from './rules.ts'

type NodeSGF = { data: Record<string, string[]>; children: NodeSGF[] }
const sgf: { parse: (raw: string) => NodeSGF[] } = createRequire(import.meta.url)('@sabaki/sgf')
const root = 'https://homepages.cwi.nl/~aeb/go/games/'
export type Reference = { move: string; count: number }
const books = new Map<number, Promise<number[][]>>()
async function download(path: string) {
  const response = await fetch(root + path, { redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!response.ok || !response.body) throw Error('无法获取棋谱')
  const chunks: Buffer[] = []
  let total = 0
  for await (const part of response.body as any) {
    total += part.length
    if (total > 2000000) throw Error('棋谱文件过大')
    chunks.push(part)
  }
  return Buffer.concat(chunks)
}

async function archive(path: string) {
  const data = gunzipSync(await download(path), { maxOutputLength: 10000000 })
  const extract = tar.extract()
  const texts: string[] = []
  extract.end(data)
  for await (const entry of extract) {
    const { name, type, size } = entry.header
    if (type === 'file' && name.endsWith('.sgf') && (size ?? 0) < 200000 && texts.length < 1000) {
      let text = ''
      entry.setEncoding('utf8')
      for await (const chunk of entry) text += chunk
      texts.push(text)
    } else entry.resume()
  }
  return texts
}

function moves(text: string, n: number) {
  let node: NodeSGF | undefined = sgf.parse(text)[0]
  const moves: number[] = []
  if (!node || Number(node.data.SZ?.[0] ?? 19) !== n) return moves
  while (node && moves.length < 600) {
    const data: NodeSGF['data'] = node.data
    if (data.AB || data.AW || data.AE) break
    if (data.B || data.W) {
      const pt = data[moves.length % 2 ? 'W' : 'B']?.[0]
      if (!pt || pt.length !== 2) break
      const x = pt.charCodeAt(0) - 97,
        y = pt.charCodeAt(1) - 97
      if (x < 0 || x >= n || y < 0 || y >= n) break
      moves.push(y * n + x)
    }
    node = node.children[0]
  }
  return moves
}
async function load(n: number) {
  const texts =
    n === 13
      ? (
          await Promise.allSettled(
            Array.from({ length: 8 }, (_, i) =>
              download('games/other_sizes/13x13/2014/' + (i + 1) + '.sgf'),
            ),
          )
        ).flatMap((r) => (r.status === 'fulfilled' ? [r.value.toString()] : []))
      : await archive(n === 9 ? '9x9.tgz' : 'alphago.tgz')
  const games = texts.flatMap((s) => {
    try {
      return [moves(s, n)].filter((a) => a.length)
    } catch {
      return []
    }
  })
  if (!games.length) throw Error('无有效棋谱')
  return games
}
export function match(p: Position, games: number[][], illegal: Record<string, string>) {
  const n = p.size,
    counts = new Map<string, number>(),
    length = p.timeline.length
  if (p.timeline.some((t) => t.move === 'PASS')) return []
  // Compare the current position at the same ply, including all eight symmetries.
  const transforms = Array.from({ length: 8 }, (_, k) =>
    Array.from({ length: n * n }, (_, i) => {
      let x = i % n,
        y = Math.floor(i / n)
      if (k & 1) x = n - 1 - x
      if (k & 2) y = n - 1 - y
      return k & 4 ? x * n + y : y * n + x
    }),
  )
  const target = p.board.join('')
  for (const game of games) {
    if (game.length <= length) continue
    let state = initial(n)
    try {
      for (const point of game.slice(0, length)) state = play(state, coord(point, n))
    } catch {
      continue
    }
    const stones = state.board.join('')
    for (const map of transforms) {
      if (!map.every((j, i) => stones[i] === target[j])) continue
      const next = map[game[length]],
        move = coord(next, n)
      if (target[next] === '.' && !illegal[move]) counts.set(move, (counts.get(move) ?? 0) + 1)
      break
    }
  }
  return [...counts].map(([move, count]) => ({ move, count })).sort((a, b) => b.count - a.count)
}
export async function lookup(p: Position, illegal: Record<string, string>) {
  if (!books.has(p.size))
    books.set(
      p.size,
      load(p.size).catch((e) => {
        books.delete(p.size)
        throw e
      }),
    )
  return match(p, await books.get(p.size)!, illegal)
}
