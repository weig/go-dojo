import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'

const run = promisify(execFile)

test('update from another directory, skip the same build and keep the old release after failures', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dojo update-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const env = { ...process.env, HOME: home, PATH: home + ':' + process.env.PATH }
  const fixture = join(home, 'release')
  const current = join(home, '.godojo/current')
  const installed = join(home, '.local/bin/godojo')
  mkdirSync(join(fixture, 'server'), { recursive: true })
  mkdirSync(join(fixture, 'dist'))
  for (const file of ['godojo', 'install.sh', 'package.json']) copyFileSync(file, join(fixture, file))
  writeFileSync(join(fixture, 'server/index.ts'), 'export {}')
  writeFileSync(
    join(home, 'curl'),
    `#!/bin/sh
set -eu
if [ -f "$HOME/offline" ]; then exit 22; fi
while [ "$#" -gt 0 ]; do
  case "$1" in
    https://codeload.github.com/weig/go-dojo/tar.gz/refs/heads/main) source_ok=yes ;;
    -o) shift; destination=$1 ;;
  esac
  shift
done
test "$source_ok" = yes
cp "$HOME/fixture.tgz" "$destination"
`,
    { mode: 0o755 },
  )
  writeFileSync(
    join(home, 'npm'),
    `#!/bin/sh
if [ -f "$HOME/build-failure" ]; then exit 1; fi
`,
    { mode: 0o755 },
  )
  async function release(version: string) {
    writeFileSync(join(fixture, 'dist/index.html'), version)
    await run('tar', ['-czf', 'fixture.tgz', 'release'], { cwd: home })
  }
  const update = () => run(installed, ['update'], { cwd: home, env })
  await release('first')
  await run('/bin/sh', [resolve('install.sh')], { cwd: home, env })
  const first = readlinkSync(current)
  assert.match((await run(installed, ['--help'], { env })).stdout, /godojo update/)
  assert.match((await update()).stdout, /已是最新版本/)
  assert.equal(readlinkSync(current), first)
  await release('second')
  assert.match((await update()).stdout, /升级完成/)
  const second = readlinkSync(current)
  assert.notEqual(second, first)
  assert.equal(readFileSync(join(current, 'dist/index.html'), 'utf8'), 'second')
  await release('third')
  for (const failure of ['build-failure', 'offline']) {
    writeFileSync(join(home, failure), '')
    await assert.rejects(update(), /升级失败/)
    assert.equal(readlinkSync(current), second)
    assert.equal(readdirSync(join(home, '.godojo/releases')).length, 2)
  }
})
