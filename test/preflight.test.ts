import { existsSync, readFileSync } from 'node:fs'
import { start } from '../server/index.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { mkdirSync, realpathSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { findBinary, loginResult, failureMessage } from '../server/engines.ts'
import { session } from '../server/agents.ts'

test('find Codex from fnm with an empty PATH and invoke that exact executable', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dojo-path-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = join(home, '.local/share/fnm/node-versions/v24.3.0/installation/bin')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'codex')
  writeFileSync(
    file,
    '#!/bin/sh\necho \'{"type":"thread.started","thread_id":"demo"}\'\necho \'{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}\'\necho \'{"type":"turn.completed"}\'\n',
    { mode: 0o755 },
  )
  assert.equal(findBinary('codex', { home, path: '' }), realpathSync(file))
  const agent = session(
    { gameType: 'go', engineId: 'codex', aiColor: 'B', size: 9, allowOnlineKifu: false },
    file,
  )
  try {
    assert.equal(await agent.ask('sample', new AbortController().signal), 'ok')
  } finally {
    agent.close()
  }
})
test('separate account status from an actual successful model request', () => {
  assert.equal(loginResult('claude', 0, '{"loggedIn":true,"loginExpiresAt":"2001-01-01"}'), 'expired')
  assert.equal(loginResult('claude', 0, '{"loggedIn":true,"loginExpiresAt":null}'), 'present')
  assert.equal(loginResult('claude', 1, '{"loggedIn":false}'), 'missing')
  assert.equal(loginResult('codex', 0, '', 'Logged in using ChatGPT'), 'present')
  assert.equal(loginResult('codex', 1, '', 'Not logged in'), 'missing')
  assert.equal(loginResult('agy', 0, '{"status":"SUCCESS"}'), 'present')
  assert.equal(loginResult('agy', 1, '', 'Network timeout'), 'unknown')
  assert.equal(loginResult('claude', 0, 'malformed'), 'unknown')
})
test('an ID, unrelated login text or an authentication flag cannot cause false auth failures', () => {
  assert.doesNotMatch(
    failureMessage('claude', '{"id":"a401-b","loginMethod":"oauth","authentication":true}'),
    /请.*登录/,
  )
  assert.match(failureMessage('claude', '{"error":"authentication_error"}'), /claude auth login/)
  assert.match(failureMessage('codex', 'HTTP 401 Unauthorized'), /codex login/)
  assert.match(failureMessage('claude', '429 rate limit, id=910401'), /额度/)
})

test('explicit engine selection, safe status and optional connection test via the same binary', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dojo-login-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const file = join(dir, 'custom codex')
  const marker = join(dir, 'model-called')
  writeFileSync(
    file,
    '#!' +
      process.execPath +
      '\n' +
      `
const fs=require('node:fs')
const args=process.argv.slice(2)
if(args.join(' ')==='login status'){
 console.error('Logged in using ChatGPT private@example.com')
}else{
 if(args[0]!=='exec')process.exit(1)
 fs.writeFileSync(${JSON.stringify(marker)},fs.readFileSync(0,'utf8'))
 console.log(JSON.stringify({type:'thread.started',thread_id:'test'}))
 console.log(JSON.stringify({type:'item.completed',item:{type:'agent_message',text:JSON.stringify({move:'E5'})}}))
 console.log(JSON.stringify({type:'turn.completed'}))
}
`,
    { mode: 0o755 },
  )
  const binary = findBinary('codex', { home: dir, path: '/usr/bin', env: { GODOJO_CODEX_BIN: file } })
  assert.equal(binary, realpathSync(file))
  assert.equal(
    findBinary('codex', {
      home: dir,
      path: '/usr/bin',
      env: { GODOJO_CODEX_BIN: 'relative-command' },
    }),
    undefined,
  )
  const app = await start(async () => [
    { id: 'codex', name: 'Codex', version: '1', reason: '', binary },
  ])
  t.after(() => app.close())
  const token = (await (await fetch(app.url)).text()).match(/name="dojo" content="([^"]+)"/)?.[1]
  assert(token)
  const url = app.url + '/api/engines'
  const post = async (path: string, gameType?: string) =>
    (
      await fetch(url + path, {
        method: 'POST',
        headers: { origin: app.url, 'x-dojo': token },
        body: JSON.stringify({ engineId: 'codex', binary: '/untrusted', gameType }),
      })
    ).json()
  assert(!(await (await fetch(url)).text()).includes('custom codex'))
  assert.deepEqual(await post('/login'), { status: 'present' })
  assert(!existsSync(marker))
  assert.deepEqual(await post('/test'), { status: 'verified' })
  assert.match(readFileSync(marker, 'utf8'), /围棋对弈/)
  assert.deepEqual(await post('/test', 'gomoku'), { status: 'verified' })
  const request = readFileSync(marker, 'utf8')
  assert.match(request, /五子棋对弈/)
  assert.doesNotMatch(request, /围棋|captures|kifuReferences/)
  assert.deepEqual(
    JSON.parse(request.trim().split('\n').at(-1)!).board,
    Array(15).fill('.'.repeat(15)),
  )
})
