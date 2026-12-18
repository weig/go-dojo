import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, play, forbidden } from '../server/rules.ts'
import { Game } from '../server/games.ts'
import { prompt, type Config } from '../server/agents.ts'

const config: Config = {
  gameType: 'gomoku',
  engineId: 'codex',
  aiColor: 'W',
  size: 15,
  allowOnlineKifu: false,
}
function game(sequence: string) {
  return sequence.split(' ').reduce((p, m) => play(p, m), initial(15, 'gomoku'))
}

test('five in any direction, including a gap filled to make six', () => {
  for (const line of [
    'A1 B1 C1 D1 E1',
    'P15 P14 P13 P12 P11',
    'A1 B2 C3 D4 E5',
    'L5 M4 N3 O2 P1',
    'F8 G8 J8 K8 L8 H8',
  ]) {
    const stones = line.split(' ')
    const moves = stones.flatMap((m, i) => [m, ['B12', 'D12', 'F12', 'H12', 'K12'][i]]).slice(0, -1)
    const p = game(moves.join(' '))
    assert.equal(p.result?.winner, 'B')
    assert.deepEqual(p.result?.winningLine?.toSorted(), stones.toSorted())
    assert.throws(() => play(p, 'C8'), /FINISHED/)
  }
})

test('no wrapping, captures, suicide ban, passing or duplicate stones', () => {
  assert.equal(game('N15 B3 O15 C3 P15 D3 A14 E3 B14').result, undefined)
  const p = game('A1 B1 C2 A2')
  assert.equal(p.board[14][0], 'B')
  assert.deepEqual(p.captures, { B: 0, W: 0 })
  const surrounded = game('C2 B1 D3 A2')
  assert.deepEqual(forbidden(surrounded), {})
  assert.equal(play(surrounded, 'A1').board[14][0], 'B')
  assert.throws(() => play(p, 'A1'), /OCCUPIED/)
  assert.throws(() => play(p, 'PASS'), /PASS_NOT_ALLOWED/)
  for (const m of ['I9', 'Q2', 'A16', 'P0']) assert.throws(() => play(p, m), /OUT_OF_BOUNDS/)
  assert.deepEqual(play(p, 'RESIGN').result, { winner: 'W' })
})

test('full board without five is a draw', () => {
  const p = initial(15, 'gomoku')
  const board = p.board.map((row, y) =>
    [...row].map((_, x) => ((x + 2 * y) % 4 < 2 ? 'B' : 'W')).join(''),
  )
  board[0] = '.' + board[0].slice(1)
  assert.deepEqual(play({ ...p, board }, 'A15').result, { winner: null })
})

test('gomoku AI receives its own rules and timeline, retries illegal moves and wins as white', async () => {
  const instructions = prompt(config)
  assert.match(instructions, /五子棋/)
  assert.match(instructions, /白棋（W）/)
  assert.match(instructions, /ABCDEFGHJKLMNOP/)
  assert.doesNotMatch(instructions, /\{\{|围棋|贴目|提子|kifuReferences/)
  assert.match(prompt({ ...config, aiColor: 'B' }), /黑棋（B）/)
  const inputs: any[] = []
  const moves = ['PASS', 'A1', 'H8', 'H9', 'H10', 'H11', 'H12']
  let searches = 0
  const g = new Game(
    config,
    () => ({
      async ask(input) {
        inputs.push(JSON.parse(input))
        return JSON.stringify({ move: moves.shift() })
      },
      close() {},
    }),
    async () => {
      searches++
      return []
    },
  )
  for (const m of ['A1', 'A2', 'A3', 'A4', 'C2']) {
    g.submit(m, g.revision, m)
    await new Promise((resolve) => setImmediate(resolve))
  }
  assert.equal(searches, 0)
  assert.deepEqual(inputs[2].rejected, [
    { move: 'PASS', reason: 'PASS_NOT_ALLOWED' },
    { move: 'A1', reason: 'OCCUPIED' },
  ])
  assert.equal(inputs.at(-1).timeline.length, 9)
  assert.deepEqual(inputs.at(-1).lastOpponentMove, { n: 9, color: 'B', move: 'C2' })
  assert.doesNotMatch(JSON.stringify(inputs), /capture|kifu|forbiddenEmpty|consecutivePasses/)
  assert.equal(g.phase, 'FINISHED')
  assert.equal(g.position.result?.winner, 'W')
})
