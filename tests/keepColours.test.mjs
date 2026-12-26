import assert from 'node:assert/strict'
import test from 'node:test'
import { keepColour, keepSummary, keepText, visibleHere } from '../src/lib/keep.js'

test('kept colours work as in PeraForm: from any app, typed as a hex, and described', () => {
  assert.deepEqual(JSON.parse(keepColour('F0A').payload), { hex: '#ff00aa' })
  assert.equal(keepColour('not a colour'), null)
  assert.equal(keepText('#4f46e5').kind, 'color')
  assert.equal(keepText('hello').kind, 'text')
  assert.equal(visibleHere({ kind: 'color', app: 'quickdesign' }), true)
  assert.equal(visibleHere({ kind: 'object', app: 'motionview' }), false)
  assert.equal(keepSummary(keepColour('#4f46e5')), 'Colour · #4F46E5')
})
