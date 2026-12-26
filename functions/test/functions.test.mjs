// Calls HyperCBT's Cloud Functions directly (no functions emulator needed)
// against the Firestore emulator:
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8080 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9099 GCLOUD_PROJECT=demo-hypercbt node test/functions.test.mjs
// (from functions/). FUNCTIONS_EMULATOR=true skips the App Check check.
process.env.FUNCTIONS_EMULATOR = 'true'
const { getFirestore } = await import('firebase-admin/firestore')
const fns = await import('../index.js')
const db = getFirestore('hypercbt')

const OWNER = 'owner@example.com'
const STUDENT = 'student@example.com'
const req = (email, data, verified = true) => ({ auth: email ? { uid: email, token: { email, email_verified: verified } } : undefined, data })

let passed = 0
let failed = 0
async function check(name, fn) {
  try {
    await fn()
    passed++
    console.log('ok  ', name)
  } catch (err) {
    failed++
    console.log('FAIL', name, '-', err.message)
  }
}
const expectError = async (promise, code) => {
  try {
    await promise
  } catch (err) {
    if (err.code === code || err.httpErrorCode?.canonicalName?.toLowerCase().replace('_', '-') === code) return
    throw new Error(`expected ${code}, got ${err.code}: ${err.message}`)
  }
  throw new Error(`expected ${code}, but it succeeded`)
}
const equal = (a, b) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`)
}

const id = `fn-test-${Date.now()}`
const testRef = db.doc(`tests/${id}`)
await testRef.set({
  createdBy: OWNER,
  displayName: 'Functions test',
  status: 'draft',
  restrictAccess: true,
  minutes: 5,
  questions: [
    { id: 'a', question: '2 + 2?', options: ['3', '4'] },
    { id: 'b', question: 'Capital of France?', options: ['Paris', 'Rome'] },
  ],
  submissionCount: 0,
})
await db.doc(`tests/${id}/answerKey/data`).set({ answers: ['4', 'Paris'] })
await db.doc(`tests/${id}/roster/data`).set({ allowedUsers: [{ name: 'Ada Lovelace', studentId: 'S-1' }] })

await check('startTest refuses a draft', () =>
  expectError(fns.startTest.run(req(STUDENT, { testId: id, name: 'Ada Lovelace', studentId: 'S-1' })), 'not-found'),
)
await testRef.update({ status: 'open' })
await check('startTest refuses someone not on the list', () =>
  expectError(fns.startTest.run(req(STUDENT, { testId: id, name: 'Bob', studentId: 'S-9' })), 'permission-denied'),
)
let attemptId
await check('startTest lets a listed candidate in (any capitals/spaces)', async () => {
  const res = await fns.startTest.run(req(STUDENT, { testId: id, name: ' ada LOVELACE ', studentId: 's-1' }))
  attemptId = res.attemptId
  equal(attemptId, 's-1')
})
await check('submitTest grades on the server', async () => {
  const res = await fns.submitTest.run(req(STUDENT, { testId: id, attemptId, answers: ['4', 'Rome'] }))
  equal(res, { score: 1, total: 2 })
})
await check('a second attempt with the same Student ID is refused', () =>
  expectError(fns.startTest.run(req(STUDENT, { testId: id, name: 'Ada Lovelace', studentId: 'S-1' })), 'already-exists'),
)
await check('submission count went up', async () => equal((await testRef.get()).data().submissionCount, 1))
await testRef.update({ status: 'closed' })
await check('startTest refuses a closed test', () =>
  expectError(fns.startTest.run(req('x@example.com', { testId: id, name: 'Ada Lovelace', studentId: 'S-1' })), 'not-found'),
)
await check('startTest records whether the email was verified', async () => {
  const sub = (await db.doc(`tests/${id}/submissions/s-1`).get()).data()
  equal(sub.emailVerified, true)
})
await check('owner signed in unverified can’t delete the test', () =>
  expectError(fns.deleteTest.run(req(OWNER, { testId: id }, false)), 'failed-precondition'),
)
await check('only the owner can delete the test', () =>
  expectError(fns.deleteTest.run(req(STUDENT, { testId: id })), 'permission-denied'),
)
// ── Release scores ──
await db.doc(`tests/${id}/answerKey/data`).set({ answers: ['4', 'Paris'], explanations: ['2 + 2 = 4', 'Paris is France’s capital.'] }, { merge: true })
await check('a candidate can’t release scores', () =>
  expectError(fns.releaseTestScores.run(req(STUDENT, { testId: id })), 'not-found'))
await check('owner releases: the result gets the review and is marked released', async () => {
  const res = await fns.releaseTestScores.run(req(OWNER, { testId: id }))
  equal(res.released, 1)
  const sub = (await db.doc(`tests/${id}/submissions/s-1`).get()).data()
  equal([sub.released, sub.total, sub.review], [true, 2, [
    { correct: '4', explanation: '2 + 2 = 4' },
    { correct: 'Paris', explanation: 'Paris is France’s capital.' },
  ]])
})
await check('owner hides scores again', async () => {
  equal(await fns.releaseTestScores.run(req(OWNER, { testId: id, release: false })), { released: 0, hidden: 1 })
  const sub = (await db.doc(`tests/${id}/submissions/s-1`).get()).data()
  equal([sub.released, sub.review], [false, undefined])
})

// ── Share window: invites, editors, emailing the link ──
// (Uses the Auth emulator for getUserByEmail: FIREBASE_AUTH_EMULATOR_HOST.)
const NEW = `new-${Date.now()}@example.com`
await check('owner invites someone without an account', async () => {
  equal(await fns.manageEditors.run(req(OWNER, { action: 'add', testId: id, email: NEW })), { status: 'invited' })
  const list = await fns.manageEditors.run(req(OWNER, { action: 'list', testId: id }))
  equal([list.isOwner, list.invites], [true, [NEW]])
})
await check('a non-owner can’t add people', () =>
  expectError(fns.manageEditors.run(req(STUDENT, { action: 'add', testId: id, email: 'x@example.com' })), 'not-found'))
await check('an unverified account can’t claim an invite', async () => {
  equal(await fns.acceptTestInvites.run({ auth: { uid: 'u-new', token: { email: NEW, email_verified: false } } }), { joined: 0 })
})
await check('signing in with the invited email (verified) makes them an editor', async () => {
  equal(await fns.acceptTestInvites.run({ auth: { uid: 'u-new', token: { email: NEW, email_verified: true } } }), { joined: 1 })
  equal((await testRef.get()).data().editorIds, ['u-new'])
  equal((await db.doc(`invites/${NEW}`).get()).exists, false)
})
await check('an editor sees the list but can’t remove people', async () => {
  const asEditor = { auth: { uid: 'u-new', token: { email: NEW, email_verified: true } }, data: { action: 'list', testId: id } }
  equal((await fns.manageEditors.run(asEditor)).isOwner, false)
  await expectError(fns.manageEditors.run({ ...asEditor, data: { action: 'remove', testId: id, uid: 'u-new' } }), 'permission-denied')
})
await check('emailing the link needs the test open', () =>
  expectError(fns.emailTestLink.run(req(OWNER, { testId: id, to: 'a@example.com' })), 'failed-precondition'))
await check('owner removes the editor', async () => {
  equal(await fns.manageEditors.run(req(OWNER, { action: 'remove', testId: id, uid: 'u-new' })), { status: 'removed' })
  equal((await testRef.get()).data().editorIds, [])
})

await check('deleteTest removes the test and everything under it', async () => {
  equal(await fns.deleteTest.run(req(OWNER, { testId: id })), { deleted: true })
  const left = await Promise.all(
    [`tests/${id}`, `tests/${id}/answerKey/data`, `tests/${id}/roster/data`, `tests/${id}/submissions/s-1`].map(
      async (p) => (await db.doc(p).get()).exists,
    ),
  )
  equal(left, [false, false, false, false])
})

// ── Roles: viewer, editor, owner ──
{
  const { getAuth } = await import('firebase-admin/auth')
  const rid = `${id}-roles`
  const ref = db.doc(`tests/${rid}`)
  const uid = `u-role-${Date.now()}`
  const PAL = `${uid}@example.com`
  await getAuth().createUser({ uid, email: PAL, emailVerified: false })
  await ref.set({ createdBy: OWNER, displayName: 'Roles', status: 'draft', questions: [], submissionCount: 1 })
  await ref.collection('submissions').doc('s1').set({ testOwnerEmail: OWNER, testTaken: true, userEmail: STUDENT })
  const pal = (data) => ({ auth: { uid, token: { email: PAL, email_verified: true } }, data: { testId: rid, ...data } })
  const own = (data) => req(OWNER, { testId: rid, ...data })
  const now = async () => {
    const { createdBy, editorIds = [], viewerIds = [] } = (await ref.get()).data()
    return [createdBy, editorIds, viewerIds]
  }
  await check('add someone as a viewer', async () => {
    equal(await fns.manageEditors.run(own({ action: 'add', email: PAL, role: 'viewer' })), { status: 'added' })
    equal(await now(), [OWNER, [], [uid]])
  })
  await check('a viewer sees who has access', async () => {
    const list = await fns.manageEditors.run(pal({ action: 'list' }))
    equal([list.isOwner, list.members.map((m) => m.role)], [false, ['owner', 'viewer']])
  })
  await check('a viewer can’t delete a result', () => expectError(fns.deleteSubmission.run(pal({ attemptId: 's1' })), 'permission-denied'))
  await check('a viewer can’t release scores', () => expectError(fns.releaseTestScores.run(pal({})), 'not-found'))
  await check('a viewer can’t change roles', () => expectError(fns.manageEditors.run(pal({ action: 'setRole', uid, role: 'owner' })), 'not-found'))
  await check('viewer to editor and back', async () => {
    await fns.manageEditors.run(own({ action: 'setRole', uid, role: 'editor' }))
    equal(await now(), [OWNER, [uid], []])
    await fns.manageEditors.run(own({ action: 'setRole', uid, role: 'viewer' }))
    equal(await now(), [OWNER, [], [uid]])
  })
  await check('a role needs existing access', () => expectError(fns.manageEditors.run(own({ action: 'setRole', uid: 'stranger', role: 'editor' })), 'not-found'))
  await check('no ownership without a verified email', () => expectError(fns.manageEditors.run(own({ action: 'setRole', uid, role: 'owner' })), 'failed-precondition'))
  await check('invited as a viewer, joins as a viewer', async () => {
    const late = `late-${uid}`
    const email = `${late}@example.com`
    await fns.manageEditors.run(own({ action: 'add', email }))
    await fns.manageEditors.run(own({ action: 'setRole', email, role: 'viewer' }))
    equal((await fns.manageEditors.run(own({ action: 'list' }))).viewerInvites, [email])
    await fns.acceptTestInvites.run({ auth: { uid: late, token: { email, email_verified: true } }, data: {} })
    equal((await now())[2], [uid, late])
    await fns.manageEditors.run(own({ action: 'remove', uid: late }))
    equal((await now())[2], [uid])
  })
  await check('handing the test over: roles and results move', async () => {
    await getAuth().updateUser(uid, { emailVerified: true })
    await fns.manageEditors.run(own({ action: 'setRole', uid, role: 'owner' }))
    equal(await now(), [PAL, [OWNER], []])
    equal((await ref.collection('submissions').doc('s1').get()).data().testOwnerEmail, PAL)
  })
  await check('the old owner can’t change access any more', () => expectError(fns.manageEditors.run(own({ action: 'setRole', uid, role: 'viewer' })), 'permission-denied'))
}

// ── Code questions (with the real runner, on this computer) ──
{
  const { server } = await import('../../runner/server.js')
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const RUNNER = `http://127.0.0.1:${server.address().port}`
  process.env.CODE_RUNNER_URL = RUNNER
  const cid = `${id}-code`
  const ref = db.doc(`tests/${cid}`)
  const sub = (a) => ref.collection('submissions').doc(a)
  const checks = [{ input: '2', output: '4', shown: true }, { input: '3', output: '9' }, { input: '4', output: '16' }, { input: '5', output: '25' }]
  await ref.set({
    createdBy: OWNER, displayName: 'Code', status: 'open', minutes: 5, submissionCount: 0,
    questions: [
      { id: 'a', question: '2 + 2?', options: ['3', '4'] },
      { id: 'b', question: 'Square it', type: 'code', language: 'python', starter: '', options: [], samples: [checks[0]] },
    ],
  })
  await ref.collection('answerKey').doc('data').set({ answers: ['4', ''], code: [null, { checks }] })
  const start = (s) => fns.startTest.run(req(STUDENT, { testId: cid, name: 'Ada', studentId: s }))
  const submit = (s, code) => fns.submitTest.run(req(STUDENT, { testId: cid, attemptId: s, answers: ['4', code] }))
  const jobsOf = async (s) => (await ref.collection('marking').where('attemptId', '==', s).get()).docs
  const mark = async (snap) => fns.markTestCode.run({ params: { testId: cid, jobId: snap.id }, data: { after: snap } })
  const run = (data, email = STUDENT) => fns.runTestCode.run(req(email, { testId: cid, index: 1, ...data }))
  const HALF = 'n = int(input())\nprint(n * n if n < 4 else 0)'

  await start('c1')
  await check('Run: a candidate sees only the shown example', async () => {
    const r = await run({ attemptId: 'c1', source: HALF, all: true })
    equal(r.runs.map((x) => [x.pass, x.actual.trim()]), [[true, '4']])
    equal(r.mark, undefined)
  })
  await check('Run: a candidate’s own input', async () => {
    const r = await run({ attemptId: 'c1', source: HALF, input: '3' })
    equal(r.runs.map((x) => [x.pass, x.actual.trim()]), [[null, '9']])
  })
  await check('Run: not someone else’s attempt', () => expectError(run({ attemptId: 'c1', source: HALF }, 'x@example.com'), 'permission-denied'))
  await check('Run: not without an attempt, unless it’s shared with you', () => expectError(run({ source: HALF }), 'not-found'))
  await check('Preview: the owner marks against every check', async () => {
    equal((await run({ source: HALF, all: true }, OWNER)).mark, { passed: 2, total: 4, points: 0.5, status: 'wrong' })
  })
  await check('Try: a question that isn’t saved yet, against its own checks', async () => {
    const draft = { language: 'python', checks: checks.slice(1, 3) }
    const r = await fns.runTestCode.run(req(OWNER, { draft, source: HALF }))
    equal(r.runs.map((x) => x.pass), [true, false])
    await expectError(fns.runTestCode.run(req(OWNER, { draft: { language: 'bash', checks }, source: 'ls' })), 'invalid-argument')
  })
  await check('submit saves the code and waits for marking', async () => {
    await submit('c1', HALF)
    const s = (await sub('c1').get()).data()
    equal([s.testTaken, s.score, s.marking, s.codeLeft, s.answers[1]], [true, 1, 'pending', 1, HALF])
  })
  await check('Run: not after submitting', () => expectError(run({ attemptId: 'c1', source: HALF }), 'failed-precondition'))
  await check('scores being marked aren’t released', async () => {
    equal((await fns.releaseTestScores.run(req(OWNER, { testId: cid }))).released, 0)
  })
  const [job] = await jobsOf('c1')
  await check('no runner: nothing is lost, it tries again', async () => {
    process.env.CODE_RUNNER_URL = 'http://127.0.0.1:1'
    let threw = false
    await mark(job).catch(() => (threw = true))
    process.env.CODE_RUNNER_URL = RUNNER
    equal([threw, (await sub('c1').get()).data().marking, (await jobsOf('c1')).length], [true, 'pending', 1])
  })
  await check('after an hour it’s stuck, and Mark again restarts it', async () => {
    await job.ref.update({ at: Date.now() - 2 * 3_600_000 })
    process.env.CODE_RUNNER_URL = 'http://127.0.0.1:1'
    await mark(await job.ref.get())
    process.env.CODE_RUNNER_URL = RUNNER
    equal((await sub('c1').get()).data().marking, 'stuck')
    await expectError(fns.remarkTestCode.run(req('x@example.com', { testId: cid })), 'not-found')
    equal(await fns.remarkTestCode.run(req(OWNER, { testId: cid })), { restarted: 1 })
    equal((await sub('c1').get()).data().marking, 'pending')
  })
  await check('marking gives part marks, once, even if told twice', async () => {
    const snap = await job.ref.get()
    await mark(snap)
    await mark(snap)
    const s = (await sub('c1').get()).data()
    equal([s.score, s.marking, s.codeLeft, s.codeResults['1'].points, s.codeResults['1'].passed], [1.5, null, 0, 0.5, 2])
    equal((await jobsOf('c1')).length, 0)
  })
  await check('a blank code answer needs no marking', async () => {
    await start('c2')
    await submit('c2', '   ')
    const s = (await sub('c2').get()).data()
    equal([s.score, s.marking, s.codeResults['1'].status], [1, null, 'blank'])
  })
  await check('deleting a result drops its waiting code', async () => {
    await start('c3')
    await submit('c3', HALF)
    await fns.deleteSubmission.run(req(OWNER, { testId: cid, attemptId: 'c3' }))
    equal((await jobsOf('c3')).length, 0)
  })
  await fns.deleteTest.run(req(OWNER, { testId: cid }))
  server.close()
}

console.log(`\n${passed} passed, ${failed} failed`)
process.exit(failed ? 1 : 0)
