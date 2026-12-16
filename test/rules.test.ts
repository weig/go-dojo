import { test } from 'node:test'
import assert from 'node:assert/strict'
import { initial, play, score, forbidden } from '../server/rules.ts'

function replay(sequence: string) {
  return sequence.split(' ').reduce((p, m) => play(p, m), initial(9))
}
test('prompt example, no changes after rejection', () => {
  const p = replay('B1 A1 A2')
  assert.deepEqual(p.timeline.at(-1)?.captured, ['A1'])
  assert.equal(p.captures.B, 1)
  assert.deepEqual(forbidden(p), { A1: 'SUICIDE' })
  for (const [move, reason] of [
    ['A1', 'SUICIDE'],
    ['B1', 'OCCUPIED'],
    ['K3', 'OUT_OF_BOUNDS'],
    ['A0', 'OUT_OF_BOUNDS'],
    ['I1', 'OUT_OF_BOUNDS'],
  ]) {
    assert.throws(() => play(p, move), new RegExp(reason))
  }
  assert.equal(p.timeline.length, 3)
  assert.equal(p.toPlay, 'W')
})
test('two disconnected groups captured together', () => {
  const p = replay('A3 A2 B2 B1 C1 J9 A1')
  assert.deepEqual(p.timeline.at(-1)?.captured.sort(), ['A2', 'B1'])
})
test('ko, recapture after exchange, older repeats', () => {
  const p = replay('A3 B3 C3 A2 B4 C2 J8 B1 B2')
  assert.deepEqual(p.timeline.at(-1)?.captured, ['B3'])
  assert.throws(() => play(p, 'B3'), /SUPERKO/)
  const q = play(play(p, 'H8'), 'J9')
  assert.deepEqual(play(q, 'B3').timeline.at(-1)?.captured, ['B2'])
  const prior = play(p, 'D4')
  assert.throws(
    () => play({ ...p, history: new Set([...p.history, prior.board.join('')]) }, 'D4'),
    /SUPERKO/,
  )
})
test('pass, scoring and resignation', () => {
  const p = replay('A1 J9 PASS A2')
  assert.equal(p.consecutivePasses, 0)
  assert.deepEqual(score(p), { B: 1, W: 9.5 })
  const done = replay('A1 PASS PASS')
  assert.equal(done.result?.winner, 'B')
  assert.equal(done.result?.margin, 73.5)
  assert.throws(() => play(done, 'C3'), /FINISHED/)
  assert.equal(replay('RESIGN').result?.winner, 'W')
  assert.deepEqual(score(initial(9)), { B: 0, W: 7.5 })
})
