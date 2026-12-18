import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start } from '../server/index.ts'
import { Game } from '../server/games.ts'

test('loopback API protects writes and publishes authoritative events', async (t) => {
  let loggedIn = false
  const app = await start(
    async () => [{ id: 'codex', name: 'Codex', version: '1', reason: '' }],
    (c) => new Game(c, () => ({ ask: async () => '{"move":"E5"}', close() {} })),
    async () => (loggedIn ? 'present' : 'missing'),
  )
  t.after(() => app.close())
  const root = app.url + '/api'
  const token = (await (await fetch(app.url)).text()).match(/name="dojo" content="([^"]+)"/)?.[1]
  assert(token)
  const headers = { origin: app.url, 'x-dojo': token }
  const post = (url: string, data: object) =>
    fetch(url, { method: 'POST', headers, body: JSON.stringify(data) })
  assert.equal((await fetch(root + '/games', { method: 'POST' })).status, 403)
  assert.equal(
    (await fetch(root + '/engines', { headers: { origin: 'https://example.org' } })).status,
    403,
  )
  assert.equal((await post(root + '/engines/refresh', {})).status, 200)
  const config = { size: 9, aiColor: 'W', engineId: 'codex' }
  assert.deepEqual(await (await post(root + '/engines/login', config)).json(), { status: 'missing' })
  assert.equal((await post(root + '/engines/test', { engineId: 'invalid' })).status, 422)
  assert.match((await (await post(root + '/games', config)).json()).error, /codex login/)
  loggedIn = true
  assert.equal((await post(root + '/games', { ...config, allowOnlineKifu: 'true' })).status, 422)
  const gomoku = { ...config, gameType: 'gomoku', size: 15 }
  for (const invalid of [
    { ...config, gameType: 'unknown' },
    { ...config, size: 15 },
    { ...gomoku, size: 9 },
    { ...gomoku, allowOnlineKifu: true },
  ])
    assert.equal((await post(root + '/games', invalid)).status, 422)
  const five = await (await post(root + '/games', gomoku)).json()
  assert.equal(five.gameType, 'gomoku')
  assert.equal(five.config.allowOnlineKifu, false)
  const pass = await post(root + '/games/' + five.id + '/moves', {
    move: 'PASS',
    expectedRevision: five.revision,
    requestId: 'pass',
  })
  assert.equal(pass.status, 422)
  assert.equal((await pass.json()).state.timeline.length, 0)
  const created = await (await post(root + '/games', config)).json()
  assert.equal(created.gameType, 'go')
  assert.equal(created.config.allowOnlineKifu, false)
  const url = root + '/games/' + created.id
  const events = await fetch(url + '/events')
  const reader = events.body!.getReader()
  assert.match(new TextDecoder().decode((await reader.read()).value), /HUMAN_TURN/)
  const request = { move: 'A1', expectedRevision: created.revision, requestId: '1' }
  assert.equal((await post(url + '/moves', request)).status, 200)
  assert.match(new TextDecoder().decode((await reader.read()).value), /AI_THINKING/)
  await reader.cancel()
  assert.equal((await post(url + '/moves', { ...request, requestId: '2' })).status, 409)
  const current = await (await fetch(url)).json()
  assert.equal(current.timeline.length, 2)
  assert.equal(
    (await post(url + '/moves', { ...request, requestId: '3', expectedRevision: current.revision }))
      .status,
    422,
  )
})
