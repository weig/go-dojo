import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { session } from '../server/agents.ts'
import { detect, findBinary } from '../server/engines.ts'
import { lookup } from '../server/records.ts'
import { initial } from '../server/rules.ts'

test('isolated CLI protocol fixtures, session IDs, tool rejection', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dojo-fixtures-'))
  const path = process.env.PATH
  t.after(() => {
    process.env.PATH = path
    rmSync(dir, { recursive: true, force: true })
  })
  process.env.PATH = dir
  assert.equal(findBinary('codex', { home: dir, path: dir }), undefined)
  const fixtures = {
    claude: `assert(args.includes('--safe-mode')&&arg('--tools')==='')
 send({session_id:arg(args.includes('--resume')?'--resume':'--session-id'),result:reply})`,
    codex: `assert(args.includes('web_search="disabled"'))
 if(args.includes('resume'))assert.equal(arg('resume'),'thread')
 send({type:'thread.started',thread_id:'thread'})
 send({type:'item.completed',item:{type:'agent_message',text:reply}})
 send({type:'turn.completed'})`,
    agy: `assert.equal(JSON.parse(arg('--settings')).toolPermission,'strict')
 if(args.includes('--conversation'))assert.equal(arg('--conversation'),'id')
 send({event:'init',init:{permission_mode:'strict'}})
 if(arg('-p').endsWith('tool'))send({event:'step_update',step_update:{step_type:'command'}})
 send({event:'result',result:{conversation_id:'id',status:'SUCCESS',response:reply}})`,
  }
  for (const [id, body] of Object.entries(fixtures)) {
    writeFileSync(
      join(dir, id),
      '#!' +
        process.execPath +
        '\n' +
        `
 const assert=require('node:assert/strict')
 const args=process.argv.slice(2)
 const arg=k=>args[args.indexOf(k)+1]
 const send=o=>console.log(JSON.stringify(o))
 const reply=JSON.stringify({move:'E5'})
 if(args.includes('--version'))console.log('1.2.3')
 else if(args.includes('--help'))console.error('--tools --safe-mode --strict-mcp-config --resume --system-prompt --ignore-user-config --sandbox --json --conversation --settings --disable-slash-commands stream-json')
 else{${body}}
 `,
      { mode: 0o700 },
    )
  }
  for (const e of await detect()) {
    assert.equal(e.version, '1.2.3')
    assert.equal(e.reason, '')
    const a = session(
      { gameType: 'go', engineId: e.id, aiColor: 'B', size: 13, allowOnlineKifu: false },
      e.binary,
    )
    try {
      const signal = new AbortController().signal
      for (let i = 0; i < 2; i++) assert.equal(await a.ask('{}', signal), '{"move":"E5"}')
      if (e.id === 'agy') await assert.rejects(a.ask('tool', signal), /不允许的工具/)
    } finally {
      a.close()
    }
  }
})
test('load requested 13x13 collection once, extract moves only', async (t) => {
  const mocked = t.mock.method(
    globalThis,
    'fetch',
    async () => new Response('(;SZ[13]C[IGNORE];B[gg];W[dd])'),
  )
  const p = initial(13)
  assert.deepEqual(await lookup(p, {}), [{ move: 'G7', count: 8 }])
  assert.deepEqual(await lookup(p, { G7: 'SUICIDE' }), [])
  assert.equal(mocked.mock.callCount(), 8)
})
