export type Color = 'B' | 'W'
export type GameType = 'go' | 'gomoku'
export const gomokuSize = 15
export const other = (c: Color): Color => (c === 'B' ? 'W' : 'B')
export const columns = 'ABCDEFGHJKLMNOPQRST'
export type Turn = { n: number; color: Color; move: string; captured: string[] }
export type Result = {
  winner: Color | null
  winningLine?: string[]
  margin?: number
  points?: Record<Color, number>
  territory?: string[]
}
export type Position = {
  gameType: GameType
  size: number
  board: string[]
  toPlay: Color
  captures: Record<Color, number>
  timeline: Turn[]
  consecutivePasses: number
  history: Set<string>
  result?: Result
}
export function initial(size: number, gameType: GameType = 'go'): Position {
  const board = Array(size).fill('.'.repeat(size))
  return {
    gameType,
    size,
    board,
    toPlay: 'B',
    captures: { B: 0, W: 0 },
    timeline: [],
    consecutivePasses: 0,
    history: new Set([board.join('')]),
  }
}
export const coord = (i: number, n: number) => columns[i % n] + (n - Math.floor(i / n))
function neighbors(i: number, n: number) {
  return [i - n, i + n, ...(i % n ? [i - 1] : []), ...(i % n === n - 1 ? [] : [i + 1])].filter(
    (j) => j >= 0 && j < n * n,
  )
}
function group(board: string[], i: number, n: number) {
  const chain = new Set([i]),
    edge = new Set<string>()
  for (const point of chain)
    for (const j of neighbors(point, n)) {
      if (board[j] === board[i]) chain.add(j)
      else edge.add(board[j])
    }
  return { chain, edge }
}
const rows = (flat: string[], n: number) =>
  Array.from({ length: n }, (_, i) => flat.slice(i * n, i * n + n).join(''))
function place(p: Position, i: number) {
  const { size: n, toPlay: c } = p
  const flat = p.board.join('').split('')
  if (flat[i] !== '.') throw Error('OCCUPIED')
  flat[i] = c
  const taken = new Set<number>()
  for (const j of neighbors(i, n)) {
    if (flat[j] !== other(c) || taken.has(j)) continue
    const { chain, edge } = group(flat, j, n)
    if (!edge.has('.')) for (const k of chain) taken.add(k)
  }
  for (const k of taken) flat[k] = '.'
  if (!group(flat, i, n).edge.has('.')) throw Error('SUICIDE')
  if (p.history.has(flat.join(''))) throw Error('SUPERKO')
  return { board: rows(flat, n), captured: [...taken].map((k) => coord(k, n)) }
}
export function forbidden(p: Position) {
  const out: Record<string, string> = {}
  if (p.gameType === 'gomoku') return out
  for (const [i, stone] of [...p.board.join('')].entries())
    if (stone === '.') {
      try {
        place(p, i)
      } catch (e) {
        if (!(e instanceof Error) || !['SUICIDE', 'SUPERKO'].includes(e.message)) throw e
        out[coord(i, p.size)] = e.message
      }
    }
  return out
}
function count(p: Position) {
  const flat = p.board.join('').split(''),
    territory = flat.map(() => '.'),
    visited = new Set<number>()
  const points = { B: 0, W: 7.5 }
  for (const [i, value] of flat.entries()) {
    if (value === 'B' || value === 'W') {
      points[value]++
      continue
    }
    if (visited.has(i)) continue
    const { chain, edge } = group(flat, i, p.size)
    const owner = edge.size === 1 ? (edge.has('B') ? 'B' : 'W') : '.'
    for (const j of chain) {
      visited.add(j)
      territory[j] = owner
    }
    if (owner !== '.') points[owner] += chain.size
  }
  return { points, territory: rows(territory, p.size) }
}
export const score = (p: Position) => count(p).points

function gomokuResult(board: string[], x: number, y: number, color: Color): Result | undefined {
  const n = board.length
  // Only a line through the new stone can end the game.
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
    [1, 1],
    [1, -1],
  ]) {
    const line = [coord(y * n + x, n)]
    for (const sign of [-1, 1]) {
      let col = x + sign * dx,
        row = y + sign * dy
      while (board[row]?.[col] === color) {
        const point = coord(row * n + col, n)
        if (sign < 0) line.unshift(point)
        else line.push(point)
        col += sign * dx
        row += sign * dy
      }
    }
    if (line.length >= 5) return { winner: color, winningLine: line }
  }
  if (board.every((row) => !row.includes('.'))) return { winner: null }
}

export function play(p: Position, move: string, actor = p.toPlay): Position {
  if (p.result) throw Error('FINISHED')
  if (actor !== p.toPlay && move !== 'RESIGN') throw Error('WRONG_TURN')
  const n = p.size
  let board = p.board,
    captured: string[] = [],
    history = p.history,
    result: Result | undefined
  const consecutivePasses = move === 'PASS' ? p.consecutivePasses + 1 : 0
  if (move === 'RESIGN') result = { winner: other(actor) }
  else if (move === 'PASS') {
    if (p.gameType === 'gomoku') throw Error('PASS_NOT_ALLOWED')
    if (consecutivePasses === 2) {
      const tally = count(p),
        diff = tally.points.B - tally.points.W
      result = { ...tally, winner: diff > 0 ? 'B' : 'W', margin: Math.abs(diff) }
    }
  } else {
    const x = columns.indexOf(move[0]),
      y = n - Number(move.slice(1))
    if (!/^[A-HJ-T][1-9]\d?$/.test(move) || x < 0 || x >= n || y < 0 || y >= n)
      throw Error('OUT_OF_BOUNDS')
    if (p.gameType === 'gomoku') {
      const row = board[y]
      if (row[x] !== '.') throw Error('OCCUPIED')
      board = board.with(y, row.slice(0, x) + actor + row.slice(x + 1))
      result = gomokuResult(board, x, y, actor)
    } else {
      ;({ board, captured } = place(p, y * n + x))
      history = new Set(history).add(board.join(''))
    }
  }
  return {
    ...p,
    board,
    history,
    result,
    toPlay: other(actor),
    consecutivePasses,
    captures: { ...p.captures, [actor]: p.captures[actor] + captured.length },
    timeline: [...p.timeline, { n: p.timeline.length + 1, color: actor, move, captured }],
  }
}
