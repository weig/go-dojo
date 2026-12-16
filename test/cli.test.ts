import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

test('start reuses one background server, stop notifies all pages, and restart works', async (t) => {
  const home = mkdtempSync('/tmp/dojo-cli-')
  const cli = async (action: string) =>
    (
      await promisify(execFile)('./godojo', [action], {
        env: {
          ...process.env,
          HOME: home,
          NO_OPEN: '',
          PATH: home + ':' + process.env.PATH,
        },
        timeout: 20000,
      })
    ).stdout
  // Avoid invoking any installed AI CLI or using a real account.
  for (const opener of ['open', 'xdg-open']) {
    writeFileSync(join(home, opener), '#!/bin/sh\necho "$1" >> "$HOME/urls"\n', { mode: 0o755 })
  }
  for (const engine of ['codex', 'claude', 'agy']) {
    writeFileSync(
      join(home, engine),
      '#!/bin/sh\necho "1.0.0 --ignore-user-config --sandbox --json resume"\n',
      { mode: 0o755 },
    )
  }
  t.after(async () => {
    try {
      await cli('stop')
    } finally {
      rmSync(home, { recursive: true, force: true })
    }
  })
  assert.match(await cli('stop'), /未运行/)
  const open = async () =>
    new URL((await cli('start')).match(/http:\/\/127\.0\.0\.1:\d+\/\S*/)?.[0] ?? '')
  const [first, second] = await Promise.all([open(), open()])
  assert.equal(first.origin, second.origin)
  assert.match(await cli('doctor'), /后台服务最近一次检测[\s\S]+Codex · 1.0.0 · 可用/)
  assert.notEqual(first.href, second.href)
  assert.deepEqual(
    readFileSync(join(home, 'urls'), 'utf8').trim().split('\n').sort(),
    [first.href, second.href].sort(),
  )
  const page = await (await fetch(first)).text()
  const token = page.match(/name="dojo" content="([^"]+)"/)?.[1]
  assert(token)
  const root = first.origin + '/api'
  const created = await fetch(root + '/games', {
    method: 'POST',
    headers: { origin: first.origin, 'x-dojo': token },
    body: JSON.stringify({ engineId: 'codex', size: 9, aiColor: 'W' }),
  })
  assert.equal(created.status, 201)
  const id = (await created.json()).id
  assert.equal((await open()).origin, first.origin)
  const streams = await Promise.all(
    ['/events', '/games/' + id + '/events'].map((p) =>
      fetch(root + p, { signal: AbortSignal.timeout(8000) }),
    ),
  )
  assert.match(await cli('stop'), /已停止/)
  for (const res of streams) assert.match(await res.text(), /event: shutdown/)
  await assert.rejects(fetch(first))
  assert.match(await cli('stop'), /未运行/)
  assert.equal((await fetch(await open())).status, 200)
})
