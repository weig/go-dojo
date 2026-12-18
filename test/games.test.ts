import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Game } from '../server/games.ts'
import { parseMove, prompt, type Config } from '../server/agents.ts'
import { initial, play } from '../server/rules.ts'
import { match } from '../server/records.ts'

const config: Config = {
  gameType: 'go',
  engineId: 'claude',
  aiColor: 'W',
  size: 9,
  allowOnlineKifu: false,
}
const tick = () => new Promise((resolve) => setImmediate(resolve))
function bot(outputs: string[], inputs: any[] = []) {
  return () => ({
    ask: async (input: string) => {
      inputs.push(JSON.parse(input))
      return JSON.stringify({ move: outputs.shift() })
    },
    close() {},
  })
}
test('strict model reply and prompt policies', () => {
  for (const reply of [
    'D4',
    '{"move":"A1","move":"A1"}',
    '{"move":"A1","n":1}',
    '{"move":"A1"} ok',
    '{"move":123}',
  ])
    assert.equal(parseMove(reply), null)
  assert.equal(parseMove('{"move": "PASS"}'), 'PASS')
  assert.match(prompt(config), /禁止查询/)
  assert.match(prompt({ ...config, allowOnlineKifu: true }), /允许参考/)
  assert.doesNotMatch(prompt(config), /\{\{/)
})
test('human first, illegal retry, full captures, no lookup, idempotent submission', async () => {
  const requests: any[] = []
  let searches = 0
  const g = new Game(config, bot(['A1', 'A1', 'E5'], requests), async () => {
    searches++
    return []
  })
  assert.equal(requests.length, 0)
  const version = g.revision
  g.submit('B1', version, 'first')
  g.submit('B1', version, 'first')
  assert.throws(() => g.submit('B1', version, 'dupe'), /STALE/)
  await tick()
  assert.throws(() => g.submit('B1', g.revision, 'occupied'), /OCCUPIED/)
  g.submit('A2', g.revision, 'second')
  await tick()
  assert.equal(searches, 0)
  assert.equal(requests[1].timeline.length, 3)
  assert.equal(requests[1].kifuReferences, undefined)
  assert.deepEqual(requests[2].lastOpponentMove.captured, ['A1'])
  assert.equal(requests[2].forbiddenEmpty.A1, 'SUICIDE')
  assert.deepEqual(requests[2].rejected, [{ move: 'A1', reason: 'SUICIDE' }])
  assert.equal(g.snapshot().timeline.length, 4)
  assert.equal(g.phase, 'HUMAN_TURN')
})
test('AI black, one lookup per turn, scoring', async () => {
  const calls: any[] = []
  let searches = 0
  const g = new Game(
    { ...config, aiColor: 'B', allowOnlineKifu: true },
    bot(['Z9', 'E5', 'PASS'], calls),
    async () => {
      searches++
      return [{ move: 'E5', count: 5 }]
    },
  )
  await tick()
  assert.equal(searches, 1)
  assert.equal(calls[0].lastOpponentMove, null)
  assert.equal(calls[1].kifuReferences[0].count, 5)
  g.submit('PASS', g.revision, 'pass')
  await tick()
  assert.equal(g.phase, 'FINISHED')
  assert.equal(g.position.result?.winner, 'B')
  assert.equal(searches, 2)
})
test('lookup unavailable, three failures pause then retry with intact board', async () => {
  const calls: any[] = []
  const g = new Game(
    { ...config, allowOnlineKifu: true },
    bot(['A1', 'A1', 'A1', 'D4'], calls),
    async () => {
      throw Error()
    },
  )
  g.submit('A1', g.revision, 'a')
  await tick()
  assert.equal(g.phase, 'PAUSED')
  assert.equal(g.position.timeline.length, 1)
  assert.deepEqual(calls[0].kifuReferences, [])
  g.submit('RETRY', g.revision, 'b')
  await tick()
  assert.equal(g.snapshot().phase, 'HUMAN_TURN')
  assert.equal(calls.length, 4)
})
test('resign while thinking prevents late results', async () => {
  const g = new Game(config, bot(['D4']))
  g.submit('J9', g.revision, 'a')
  g.submit('RESIGN', g.revision, 'b')
  await tick()
  assert.equal(g.position.timeline.length, 2)
  assert.equal(g.position.result?.winner, 'W')
})
test('matching records including reflection and invalid-point filtering', () => {
  const p = play(initial(9), 'A9')
  assert.deepEqual(
    match(
      p,
      [
        [0, 1],
        [8, 7],
        [3, 4],
      ],
      {},
    ),
    [{ move: 'B9', count: 2 }],
  )
  assert.deepEqual(match(p, [[0, 1]], { B9: 'SUICIDE' }), [])
})
