import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { defineBoolean } from 'firebase-functions/params';
import { setGlobalOptions } from 'firebase-functions/v2';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { onCall as onCallBase, HttpsError } from 'firebase-functions/v2/https';

const app = initializeApp();
// HyperCBT's named database in the Quality Tools project (quality-toolsx) -
// the same one the client points at (src/lib/firebase.js). The project's
// other databases belong to the other Quality Tools apps.
const db = getFirestore(app, 'hypercbt');

// Same region as the database and PeraForm's functions.
setGlobalOptions({ region: 'europe-west1' });

// App Check is enforced project-wide on quality-toolsx. Set
// ENFORCE_APP_CHECK=true in functions/.env once the site's reCAPTCHA key is
// in place; the emulators never need it.
const ENFORCE_APP_CHECK = defineBoolean('ENFORCE_APP_CHECK', { default: false });
const EMULATED = process.env.FUNCTIONS_EMULATOR === 'true';
function requireApp(request) {
  if (ENFORCE_APP_CHECK.value() && !EMULATED && !request.app) {
    throw new HttpsError('failed-precondition', 'This request didn’t come from HyperCBT.');
  }
}

// Test makers need a verified email (same rule as firestore.rules →
// isMaker): ownership is by email. Candidates don't.
function requireVerifiedMaker(request) {
  if (request.auth?.token?.email_verified !== true) {
    throw new HttpsError('failed-precondition', 'Verify your email to manage tests.');
  }
}

import { LANGUAGES, cleanSource, isCode, markOf, roundMark, runChecks } from './code.js';
import { SMTP_PASS, appBase, emailHtml, sendMail } from './mail.js';

// Function names are shared by every app in the quality-toolsx project
// (PeraForm's functions live there too): give new ones a name PeraForm
// doesn't use, or a deploy replaces PeraForm's (acceptInvites and
// releaseScores are PeraForm's; ours are acceptTestInvites and
// releaseTestScores).
// Every callable starts with the App Check check.
function onCall(handler, options = {}) {
  return onCallBase(options, (request) => {
    requireApp(request);
    return handler(request);
  });
}

function normalize(value) {
  return (value ?? '').toString().trim().toLowerCase();
}

// The attempt (submission doc) id is derived from the Student ID (not
// id+timestamp), which
// makes "does this student already have an attempt" a plain get().
function normalizeStudentId(studentId) {
  return normalize(studentId).replace(/\s+/g, '-');
}

// The only roster check - the roster lives in the owner-only
// tests/{testId}/roster/data doc, which test-takers can't read, so there's
// no client-side copy of this any more. Trimmed, case-insensitive match on
// both name and Student ID. Older tests never wrote restrictAccess, so a
// non-empty list means "restricted" for them.
function isRosterAllowed(allowedUsers, restrictAccess, name, studentId) {
  const restricted = restrictAccess ?? Boolean(allowedUsers?.length);
  if (!restricted) return true;
  const n = normalize(name);
  const s = normalize(studentId);
  return (allowedUsers ?? []).some((u) => normalize(u.name) === n && normalize(u.studentId) === s);
}

// Only place the answer key and a student's picks ever meet - everything
// downstream of this function only ever sees the resulting score, never the
// key itself. Mirrors the case-insensitive exact-match grading that used to
// run client-side in TestInterface.jsx's gradeAndBuildAnswers.
function gradeAnswers(studentAnswers, correctAnswers) {
  return correctAnswers.reduce((total, correct, i) => {
    const picked = normalize(studentAnswers[i]);
    return picked && picked === normalize(correct) ? total + 1 : total;
  }, 0);
}

// Replaces the old direct client write for starting an attempt - the only
// code path that may create a tests/{testId}/submissions/{id} doc now (see
// firestore.rules: submissions writes are `if false`, functions-only).
// Folds in what used to be three separate steps: the roster check
// (now enforced only here), the dedupe check
// (findActiveSubmission), and the write itself.
export const startTest = onCall(async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Sign in required.');

  const { testId, name, studentId } = request.data ?? {};
  if (!testId || !name?.trim() || !studentId?.trim()) {
    throw new HttpsError('invalid-argument', 'testId, name and studentId are required.');
  }

  const testSnap = await db.doc(`tests/${testId}`).get();
  if (!testSnap.exists || testSnap.data().status !== 'open' || !testSnap.data().questions?.length) {
    throw new HttpsError('not-found', 'This test is not available.');
  }
  const test = testSnap.data();

  const rosterSnap = await db.doc(`tests/${testId}/roster/data`).get();
  const allowedUsers = rosterSnap.exists ? rosterSnap.data().allowedUsers : [];

  if (!isRosterAllowed(allowedUsers, test.restrictAccess, name, studentId)) {
    throw new HttpsError('permission-denied', "You're not on the approved list for this test.");
  }

  const attemptId = normalizeStudentId(studentId);
  const submissionRef = db.doc(`tests/${testId}/submissions/${attemptId}`);
  const existing = await submissionRef.get();
  if (existing.exists && existing.data().testTaken) {
    throw new HttpsError('already-exists', 'A submission already exists for this Student ID.');
  }

  await submissionRef.set({
    testId,
    testOwnerEmail: test.createdBy,
    studentId: studentId.trim(),
    name: name.trim(),
    userEmail: email,
    // Shown to the teacher as "email not verified" when false: the email is
    // the candidate's sign-in, not proof of who they are.
    emailVerified: request.auth.token.email_verified === true,
    startedAt: FieldValue.serverTimestamp(),
    testTaken: false,
    submittedAt: null,
    answers: null,
    score: null,
  });

  return { attemptId };
});

export const submitTest = onCall(async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Sign in required.');

  const { testId, attemptId, answers } = request.data ?? {};
  if (!testId || !attemptId || !Array.isArray(answers)) {
    throw new HttpsError('invalid-argument', 'testId, attemptId and answers are required.');
  }

  const submissionRef = db.doc(`tests/${testId}/submissions/${attemptId}`);
  const answerKeyRef = db.doc(`tests/${testId}/answerKey/data`);

  const testRef = db.doc(`tests/${testId}`);
  const [submissionSnap, answerKeySnap, testSnap] = await Promise.all([submissionRef.get(), answerKeyRef.get(), testRef.get()]);

  if (!submissionSnap.exists) throw new HttpsError('not-found', 'No such attempt.');
  const submission = submissionSnap.data();
  if (submission.userEmail !== email) throw new HttpsError('permission-denied', 'Not your attempt.');
  if (submission.testTaken) throw new HttpsError('failed-precondition', 'Already submitted.');

  const key = answerKeySnap.data() ?? {};
  const correctAnswers = key.answers ?? [];
  const score = gradeAnswers(answers, correctAnswers);

  // Code answers are saved now and marked in the background (markTestCode),
  // one job per question with its own copy of the checks: the answers are
  // safe even if the runner is busy, and later edits can't mix them up.
  const batch = db.batch();
  const codeResults = {};
  let codeLeft = 0;
  (testSnap.data()?.questions ?? []).forEach((q, i) => {
    if (!isCode(q)) return;
    const checks = key.code?.[i]?.checks ?? [];
    answers[i] = cleanSource(q, answers[i]);
    if (answers[i] === null || !checks.length) {
      codeResults[i] = { passed: 0, total: checks.length, points: 0, status: 'blank' };
      return;
    }
    codeLeft++;
    batch.set(testRef.collection('marking').doc(`${attemptId}__${i}`), {
      attemptId,
      index: i,
      language: q.language,
      source: answers[i],
      checks,
      at: Date.now(),
    });
  });

  batch.update(submissionRef, {
    testTaken: true,
    submittedAt: FieldValue.serverTimestamp(),
    answers,
    score,
    ...(codeLeft || Object.keys(codeResults).length ? { codeResults, codeLeft, marking: codeLeft ? 'pending' : null } : {}),
  });
  batch.update(testRef, {
    submissionCount: FieldValue.increment(1),
    lastSubmissionAt: FieldValue.serverTimestamp(),
  });
  batch.set(db.doc(`users/${email}`), { testsTaken: { [testId]: true } }, { merge: true });
  await batch.commit();

  return { score, total: correctAnswers.length };
});

// ── Code questions ──────────────────────────────────────────
// Marks one code answer (a tests/{testId}/marking doc, server only). A
// failure to reach the runner is retried, for up to an hour; after that
// the result says 'stuck' and the teacher can press Mark again.
const GIVE_UP_MS = 60 * 60_000;
export const markTestCode = onDocumentWritten(
  { document: 'tests/{testId}/marking/{jobId}', database: 'hypercbt', retry: true, timeoutSeconds: 180, maxInstances: 5, concurrency: 4 },
  async (event) => {
    const snap = event.data?.after;
    if (!snap?.exists) return; // the job was finished or removed
    const job = snap.data();
    const submissionRef = db.doc(`tests/${event.params.testId}/submissions/${job.attemptId}`);

    let mark;
    try {
      mark = markOf((await runChecks(job, job.source, job.checks)).runs);
    } catch (err) {
      logger.error('Marking failed', { testId: event.params.testId, err: err.message });
      if (Date.now() - job.at < GIVE_UP_MS) throw err;
      await submissionRef.update({ marking: 'stuck' }).catch(() => {});
      return;
    }

    await db.runTransaction(async (tx) => {
      const [jobNow, submission] = await tx.getAll(snap.ref, submissionRef);
      if (!jobNow.exists) return; // already marked (events can arrive twice)
      tx.delete(snap.ref);
      if (!submission.exists) return; // the result was deleted meanwhile
      const s = submission.data();
      const codeLeft = Math.max(0, (s.codeLeft ?? 1) - 1);
      tx.update(submissionRef, {
        [`codeResults.${job.index}`]: mark,
        score: roundMark((s.score ?? 0) + mark.points),
        codeLeft,
        ...(codeLeft ? {} : { marking: null }),
      });
    });
  },
);

// Mark again: restarts marking that got stuck. Owner and editors.
export const remarkTestCode = onCall(async (request) => {
  requireVerifiedMaker(request);
  const { testId } = request.data ?? {};
  const { ref } = await editableTest(testId, request);
  const jobs = (await ref.collection('marking').get()).docs;
  const attempts = [...new Set(jobs.map((j) => j.data().attemptId))];
  const writer = db.bulkWriter();
  writer.onWriteError((err) => err.failedAttempts < 3);
  for (const id of attempts) writer.update(ref.collection('submissions').doc(id), { marking: 'pending' }).catch(() => {});
  for (const j of jobs) writer.update(j.ref, { at: Date.now() }).catch(() => {}); // finished meanwhile
  await writer.close();
  return { restarted: attempts.length };
});

const CUT = 4000;
const cut = (s) => (s.length > CUT ? `${s.slice(0, CUT)}\n…` : s);

// The Run button. A candidate mid-attempt runs the visible examples, or
// their own input; hidden checks never run here. `all: true` (preview, for
// people the test is shared with) marks against every check. `draft` tries a
// question that isn't saved yet (Dawn's sample answers) against its checks.
export const runTestCode = onCall(
  async (request) => {
    const email = request.auth?.token?.email;
    if (!email) throw new HttpsError('unauthenticated', 'Sign in required.');
    const { testId, attemptId, index, source: raw, input, draft, all = false } = request.data ?? {};
    const drafted = draft && typeof draft === 'object';
    if (!drafted && (typeof testId !== 'string' || !testId || !Number.isInteger(index))) throw new HttpsError('invalid-argument', 'No question.');

    let test;
    if (drafted) {
      requireVerifiedMaker(request);
      if (!LANGUAGES.includes(draft.language) || !Array.isArray(draft.checks) || !draft.checks.length) throw new HttpsError('invalid-argument', 'No question.');
    } else if (typeof attemptId === 'string' && attemptId) {
      const attempt = (await db.doc(`tests/${testId}/submissions/${attemptId}`).get()).data();
      if (attempt?.userEmail !== email) throw new HttpsError('permission-denied', 'Not your attempt.');
      if (attempt.testTaken) throw new HttpsError('failed-precondition', 'Already submitted.');
      test = (await db.doc(`tests/${testId}`).get()).data();
    } else {
      requireVerifiedMaker(request);
      ({ test } = await editableTest(testId, request, { viewers: true }));
    }
    const q = drafted ? { type: 'code', language: draft.language } : test?.questions?.[index];
    if (!isCode(q)) throw new HttpsError('not-found', 'That isn’t a code question.');
    const source = cleanSource(q, raw);
    if (source === null) throw new HttpsError('invalid-argument', 'Write some code first.');
    if (!(await allow(`run:${request.auth.uid}`, 20, 60_000))) {
      throw new HttpsError('resource-exhausted', 'That’s a lot of runs. Wait a minute, then run it again.');
    }

    const marking = drafted || (all === true && !attemptId);
    const own = !marking && typeof input === 'string' && q.language !== 'web';
    const checks = drafted
      ? draft.checks.filter((c) => c && typeof c === 'object')
      : marking
      ? ((await db.doc(`tests/${testId}/answerKey/data`).get()).data()?.code?.[index]?.checks ?? [])
      : own
        ? [{ input: input.slice(0, 10_000), output: '' }]
        : (q.samples ?? []);
    if (!checks.length && q.language === 'web') return { compile: null, runs: [], mark: markOf([]) };

    let result;
    try {
      // No examples: still run it once, so they can see it work.
      result = await runChecks(q, source, checks.length ? checks : [{ input: '', output: '' }]);
    } catch (err) {
      logger.error('Run failed', { testId, err: err.message });
      throw new HttpsError('unavailable', 'The code runner is busy. Your code is safe here - try again in a moment.');
    }
    const compared = checks.length > 0 && !own;
    return {
      compile: result.compile && { ...result.compile, stderr: cut(result.compile.stderr) },
      runs: result.runs.map((r) => ({ ...r, pass: compared ? r.pass : null, actual: cut(r.actual), stderr: cut(r.stderr) })),
      ...(marking ? { mark: markOf(checks.length ? result.runs : []) } : {}),
    };
  },
  { timeoutSeconds: 150 },
);

export const deleteSubmission = onCall(async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Sign in required.');

  requireVerifiedMaker(request);

  const { testId, attemptId } = request.data ?? {};
  if (!testId || !attemptId) {
    throw new HttpsError('invalid-argument', 'testId and attemptId are required.');
  }

  const testRef = db.doc(`tests/${testId}`);
  const testSnap = await testRef.get();
  if (!testSnap.exists || !isEditor(testSnap.data(), request.auth)) {
    throw new HttpsError('permission-denied', 'Only the test’s owner and editors can delete results.');
  }

  const submissionRef = db.doc(`tests/${testId}/submissions/${attemptId}`);
  const submissionSnap = await submissionRef.get();
  if (!submissionSnap.exists) return { deleted: false };
  const submission = submissionSnap.data();

  const batch = db.batch();
  batch.delete(submissionRef);
  // Code still waiting to be marked must not count towards a retake.
  const jobs = await testRef.collection('marking').where('attemptId', '==', attemptId).get();
  jobs.docs.forEach((j) => batch.delete(j.ref));
  if (submission.testTaken === true) {
    batch.update(testRef, { submissionCount: FieldValue.increment(-1) });
    if (submission.userEmail) {
      batch.set(db.doc(`users/${submission.userEmail}`), { testsTaken: { [testId]: false } }, { merge: true });
    }
  }
  await batch.commit();

  return { deleted: true };
});

// Deleting a test takes its answer key, approved list and every submission
// with it - submissions can't be deleted from a browser (firestore.rules),
// and Firestore doesn't remove subcollections along with their parent.
export const deleteTest = onCall(async (request) => {
  const email = request.auth?.token?.email;
  if (!email) throw new HttpsError('unauthenticated', 'Sign in required.');

  requireVerifiedMaker(request);

  const { testId } = request.data ?? {};
  if (!testId) throw new HttpsError('invalid-argument', 'testId is required.');

  const testRef = db.doc(`tests/${testId}`);
  const testSnap = await testRef.get();
  if (!testSnap.exists) return { deleted: false };
  if (testSnap.data().createdBy !== email) {
    throw new HttpsError('permission-denied', 'Only the test owner can delete it.');
  }

  await db.recursiveDelete(testRef);
  return { deleted: true };
});

// ── Sharing (as in PeraForm's Share window) ─────────────────
// tests/{id}.editorIds and .viewerIds: uids (not emails: candidates can
// read the test doc). Editors change the test and see results; viewers see
// both but change nothing. Only the owner (createdBy) adds or removes
// people, changes roles (or hands the test over) and deletes the test.
// People without an account yet are invited by email: tests/{id}/sharing/data
// .invitedEmails (the owner's list; .invitedViewers: those of them invited
// as viewers) and invites/{email}.testIds (claimed by
// acceptTestInvites once they sign in with that email, verified). Both are
// Admin-only (firestore.rules).
function isEditor(test, auth) {
  return test.createdBy === auth?.token?.email || (test.editorIds ?? []).includes(auth?.uid);
}

function isViewer(test, auth) {
  return (test.viewerIds ?? []).includes(auth?.uid);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function editableTest(testId, request, { ownerOnly = false, viewers = false } = {}) {
  if (typeof testId !== 'string' || !testId) throw new HttpsError('invalid-argument', 'No test.');
  const ref = db.doc(`tests/${testId}`);
  const test = (await ref.get()).data();
  if (!test || !(isEditor(test, request.auth) || (viewers && isViewer(test, request.auth)))) throw new HttpsError('not-found', 'Test not found.');
  if (ownerOnly && test.createdBy !== request.auth.token.email) {
    throw new HttpsError('permission-denied', 'Only the test’s owner can change who has access.');
  }
  return { ref, test };
}

// At most `limit` uses of `key` per `windowMs` (counts `n` at once).
async function allow(key, limit, windowMs, n = 1) {
  const ref = db.doc(`rate/${key}`);
  return db.runTransaction(async (tx) => {
    const now = Date.now();
    const d = (await tx.get(ref)).data();
    const fresh = !d || now - d.start > windowMs;
    const count = (fresh ? 0 : d.count) + n;
    if (count > limit) return false;
    tx.set(ref, { start: fresh ? now : d.start, count });
    return true;
  });
}

// Hands the test to someone who already has access; the old owner stays on
// as an editor. Results carry the owner's email (testOwnerEmail), so they
// move too.
async function transferTest(ref, uid, request) {
  const next = await getAuth().getUser(uid).catch(() => null);
  if (!next?.email) throw new HttpsError('not-found', 'That person no longer has an account.');
  if (!next.emailVerified) {
    throw new HttpsError('failed-precondition', 'They need to verify their email address before they can own a test.');
  }
  const newOwner = normalize(next.email);
  await db.runTransaction(async (tx) => {
    const test = (await tx.get(ref)).data();
    if (test?.createdBy !== request.auth.token.email) {
      throw new HttpsError('permission-denied', 'Only the test’s owner can change who has access.');
    }
    const editors = test.editorIds ?? [];
    const viewers = test.viewerIds ?? [];
    if (!editors.includes(uid) && !viewers.includes(uid)) throw new HttpsError('not-found', 'They don’t have access to this test.');
    tx.update(ref, {
      createdBy: newOwner,
      editorIds: [...new Set([...editors.filter((id) => id !== uid), request.auth.uid])],
      viewerIds: viewers.filter((id) => id !== uid && id !== request.auth.uid),
    });
  });
  const { docs } = await ref.collection('submissions').get();
  // A batch holds at most 500 writes: move big classes in chunks.
  for (let i = 0; i < docs.length; i += 400) {
    const batch = db.batch();
    for (const d of docs.slice(i, i + 400)) batch.update(d.ref, { testOwnerEmail: newOwner });
    await batch.commit();
  }
}

// action: 'list' | 'add' | 'setRole' | 'remove' | 'cancelInvite'
export const manageEditors = onCall(
  async (request) => {
    requireVerifiedMaker(request);
    const { action, testId } = request.data ?? {};

    if (action === 'list') {
      const { ref, test } = await editableTest(testId, request, { viewers: true });
      const owner = await getAuth().getUserByEmail(test.createdBy).catch(() => null);
      const editors = test.editorIds ?? [];
      const viewers = test.viewerIds ?? [];
      const ids = [...editors, ...viewers];
      const { users } = ids.length ? await getAuth().getUsers(ids.map((uid) => ({ uid }))) : { users: [] };
      const byUid = new Map(users.map((u) => [u.uid, u]));
      const person = (u, uid, role) => ({
        uid,
        email: u?.email ?? '',
        name: u?.displayName ?? '',
        photo: u?.photoURL ?? '',
        role,
      });
      const sharing = (await ref.collection('sharing').doc('data').get()).data();
      return {
        isOwner: test.createdBy === request.auth.token.email,
        members: [
          person(owner ?? { email: test.createdBy }, owner?.uid ?? '', 'owner'),
          ...editors.map((uid) => person(byUid.get(uid), uid, 'editor')),
          ...viewers.map((uid) => person(byUid.get(uid), uid, 'viewer')),
        ],
        invites: sharing?.invitedEmails ?? [],
        viewerInvites: sharing?.invitedViewers ?? [],
      };
    }

    const { ref, test } = await editableTest(testId, request, { ownerOnly: true });
    const title = test.displayName || 'Untitled test';

    if (action === 'add') {
      const email = normalize(request.data.email);
      const viewer = request.data.role === 'viewer';
      if (!EMAIL_RE.test(email)) throw new HttpsError('invalid-argument', 'That doesn’t look like an email address.');
      if (email === test.createdBy) return { status: 'already' };
      if (!(await allow(`share:${request.auth.uid}`, 50, 86_400_000))) {
        throw new HttpsError('resource-exhausted', 'You’ve added a lot of people today. Try again tomorrow.');
      }
      const user = await getAuth().getUserByEmail(email).catch(() => null);
      if (user && [...(test.editorIds ?? []), ...(test.viewerIds ?? [])].includes(user.uid)) return { status: 'already' };
      if (user) {
        await ref.update({ [viewer ? 'viewerIds' : 'editorIds']: FieldValue.arrayUnion(user.uid) });
      } else {
        const batch = db.batch();
        batch.set(
          ref.collection('sharing').doc('data'),
          {
            invitedEmails: FieldValue.arrayUnion(email),
            invitedViewers: viewer ? FieldValue.arrayUnion(email) : FieldValue.arrayRemove(email),
          },
          { merge: true },
        );
        batch.set(db.doc(`invites/${email}`), { testIds: FieldValue.arrayUnion(testId) }, { merge: true });
        await batch.commit();
      }

      const inviter = request.auth.token.name || request.auth.token.email;
      const app = appBase(request);
      const href = user ? `${app}/tests/${testId}/questions` : `${app}/signin`;
      const body = user
        ? `${inviter} added you as ${viewer ? 'a viewer' : 'an editor'} of “${title}” on HyperCBT.`
        : `${inviter} invited you to ${viewer ? 'view' : 'edit'} “${title}” on HyperCBT. Sign in or create an account with this email address (${email}) to get access.`;
      try {
        await sendMail({
          to: email,
          subject: `${inviter} shared “${title}” with you`,
          text: `${body}\n\n${href}`,
          html: emailHtml({ heading: 'A test was shared with you', body, cta: user ? 'Open the test' : 'Get started', href }),
        });
      } catch (err) {
        logger.error('Invite email failed', { testId, err: err.message });
      }
      return { status: user ? 'added' : 'invited' };
    }

    if (action === 'setRole') {
      const { role } = request.data;
      const uid = String(request.data.uid ?? '');
      if (role === 'owner' && uid) {
        await transferTest(ref, uid, request);
        return { status: 'changed' };
      }
      if (role !== 'viewer' && role !== 'editor') throw new HttpsError('invalid-argument', 'Unknown role.');
      if (!uid) {
        // Someone invited who hasn't signed up yet.
        const email = normalize(request.data.email);
        const sharing = ref.collection('sharing').doc('data');
        if (!((await sharing.get()).data()?.invitedEmails ?? []).includes(email)) {
          throw new HttpsError('not-found', 'That invite is no longer there.');
        }
        await sharing.update({ invitedViewers: role === 'viewer' ? FieldValue.arrayUnion(email) : FieldValue.arrayRemove(email) });
        return { status: 'changed' };
      }
      if (![...(test.editorIds ?? []), ...(test.viewerIds ?? [])].includes(uid)) {
        throw new HttpsError('not-found', 'They don’t have access to this test.');
      }
      await ref.update({
        editorIds: role === 'editor' ? FieldValue.arrayUnion(uid) : FieldValue.arrayRemove(uid),
        viewerIds: role === 'viewer' ? FieldValue.arrayUnion(uid) : FieldValue.arrayRemove(uid),
      });
      return { status: 'changed' };
    }

    if (action === 'remove') {
      const gone = FieldValue.arrayRemove(String(request.data.uid ?? ''));
      await ref.update({ editorIds: gone, viewerIds: gone });
      return { status: 'removed' };
    }

    if (action === 'cancelInvite') {
      const email = normalize(request.data.email);
      const batch = db.batch();
      const gone = FieldValue.arrayRemove(email);
      batch.set(ref.collection('sharing').doc('data'), { invitedEmails: gone, invitedViewers: gone }, { merge: true });
      batch.set(db.doc(`invites/${email}`), { testIds: FieldValue.arrayRemove(testId) }, { merge: true });
      await batch.commit();
      return { status: 'cancelled' };
    }

    throw new HttpsError('invalid-argument', 'Unknown action.');
  },
  { secrets: [SMTP_PASS] },
);

// Called after sign-in: turns invites for this (verified) email into
// access. Unverified emails can't claim them, or anyone could sign up with
// someone else's address.
export const acceptTestInvites = onCall(async (request) => {
  const token = request.auth?.token;
  if (!token?.email || token.email_verified !== true) return { joined: 0 };
  const email = normalize(token.email);
  const inviteRef = db.doc(`invites/${email}`);
  const testIds = (await inviteRef.get()).data()?.testIds ?? [];
  if (!testIds.length) return { joined: 0 };
  let joined = 0;
  const batch = db.batch();
  for (const testId of testIds) {
    const ref = db.doc(`tests/${testId}`);
    if (!(await ref.get()).exists) continue; // deleted since
    const sharing = ref.collection('sharing').doc('data');
    const viewer = ((await sharing.get()).data()?.invitedViewers ?? []).includes(email);
    const gone = FieldValue.arrayRemove(email);
    batch.update(ref, { [viewer ? 'viewerIds' : 'editorIds']: FieldValue.arrayUnion(request.auth.uid) });
    batch.set(sharing, { invitedEmails: gone, invitedViewers: gone }, { merge: true });
    joined++;
  }
  batch.delete(inviteRef);
  await batch.commit();
  return { joined };
});

// "Email the test link": up to 25 people at a time, 100 a day per person.
export const emailTestLink = onCall(
  async (request) => {
    requireVerifiedMaker(request);
    const { testId, to, subject, message } = request.data ?? {};
    const { test } = await editableTest(testId, request);
    if (test.status !== 'open') {
      throw new HttpsError('failed-precondition', 'Publish the test before emailing its link to candidates.');
    }
    const raw = typeof to === 'string' ? to.split(/[,;\s]+/) : [];
    const emails = [...new Set(raw.map(normalize).filter(Boolean))];
    const bad = emails.filter((e) => !EMAIL_RE.test(e));
    if (bad.length) throw new HttpsError('invalid-argument', `Check this address: ${bad[0]}`);
    if (!emails.length) throw new HttpsError('invalid-argument', 'Add at least one email address.');
    if (emails.length > 25) throw new HttpsError('invalid-argument', 'You can send to at most 25 people at a time.');
    if (!(await allow(`email:${request.auth.uid}`, 100, 86_400_000, emails.length))) {
      throw new HttpsError('resource-exhausted', 'Daily email limit reached (100 a day). Try again tomorrow.');
    }

    const title = test.displayName || 'Untitled test';
    const sender = request.auth.token.name || request.auth.token.email;
    const note = typeof message === 'string' ? message.trim().slice(0, 2000) : '';
    const href = `${appBase(request)}/test/${testId}`;
    const count = (test.questions ?? []).length;
    const body = `${note ? `${note}\n\n` : ''}${sender} invited you to take this test on HyperCBT. It has ${count} question${count === 1 ? '' : 's'} and a ${test.minutes ?? 15}-minute time limit.`;
    const footer = `You got this email because ${sender} sent you a HyperCBT test link.`;
    const mail = {
      subject: (typeof subject === 'string' && subject.trim().slice(0, 200)) || `Your test: ${title}`,
      text: `${body}\n\nStart the test: ${href}\n\n---\n${footer}`,
      html: emailHtml({ heading: title, body, cta: 'Start the test', href, footer }),
    };
    let sent = 0;
    for (const recipient of emails) {
      try {
        if (await sendMail({ to: recipient, ...mail })) sent++;
      } catch (err) {
        logger.error('emailTestLink send failed', { testId, err: err.message });
      }
    }
    if (!sent) throw new HttpsError('unavailable', 'The email couldn’t be sent. Try again later, or copy the link instead.');
    return { sent, total: emails.length };
  },
  { secrets: [SMTP_PASS] },
);

// ── Release scores (as in PeraForm) ─────────────────────────
// The owner or an editor releases finished attempts: each gets `review`
// (per question, by position: the correct answer and the explanation,
// copied from the owner-only answer key, so the candidate can read them in
// their own result) and `released: true`, and the candidate gets an email
// with a link to their result. release: false hides them again. Only the
// attempts named (or every finished one); later ones wait for the teacher
// (nothing is released by itself).
export const releaseTestScores = onCall(
  async (request) => {
    requireVerifiedMaker(request);
    const { testId, attemptIds, release = true } = request.data ?? {};
    const { test } = await editableTest(testId, request);
    const key = (await db.doc(`tests/${testId}/answerKey/data`).get()).data() ?? {};
    const subs = db.collection(`tests/${testId}/submissions`);
    const snaps = Array.isArray(attemptIds)
      ? await Promise.all(attemptIds.filter((id) => typeof id === 'string' && id).slice(0, 500).map((id) => subs.doc(id).get()))
      : (await subs.where('testTaken', '==', true).get()).docs;
    // Code still being marked waits: its score isn't final.
    const done = snaps.filter((s) => s.exists && s.data().testTaken && !(release && s.data().marking));

    const total = (test.questions ?? []).length;
    const review = (test.questions ?? []).map((_, i) => ({
      correct: String(key.answers?.[i] ?? ''),
      explanation: String(key.explanations?.[i] ?? ''),
    }));
    // A batch holds at most 500 writes: save big classes in chunks.
    for (let i = 0; i < done.length; i += 400) {
      const batch = db.batch();
      for (const s of done.slice(i, i + 400)) {
        batch.update(
          s.ref,
          release
            ? { released: true, releasedAt: FieldValue.serverTimestamp(), review, total }
            : { released: false, releasedAt: FieldValue.delete(), review: FieldValue.delete() },
        );
      }
      await batch.commit();
    }
    if (!release) return { released: 0, hidden: done.length };

    const title = test.displayName || 'Untitled test';
    const href = `${appBase(request)}/test/${testId}/submitted`;
    let emailed = 0;
    for (const s of done) {
      const d = s.data();
      if (d.released || !d.userEmail) continue; // already told
      const body = `Your result for “${title}” is ready: ${d.score ?? 0} out of ${total} (${total ? Math.round(((d.score ?? 0) / total) * 100) : 0}%). Open it to see which answers were right, with your teacher’s explanations.`;
      try {
        if (
          await sendMail({
            to: d.userEmail,
            subject: `Your result: ${title}`,
            text: `${body}\n\n${href}`,
            html: emailHtml({
              heading: 'Your result is ready',
              body,
              cta: 'See my result',
              href,
              footer: `You got this email because you took “${title}” on HyperCBT.`,
            }),
          })
        )
          emailed++;
      } catch (err) {
        logger.error('Result email failed', { testId, err: err.message });
      }
    }
    return { released: done.length, emailed };
  },
  { secrets: [SMTP_PASS] },
);
