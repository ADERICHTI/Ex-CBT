// Code questions: calling the code runner (../runner, a private Cloud Run
// service) and comparing what a program printed with what was expected.
// Expected outputs stay here: the runner, where candidates' code runs, is
// only given the inputs.
import { defineString } from 'firebase-functions/params';

// The runner's address (functions/.env). http://127.0.0.1:8099 locally.
const CODE_RUNNER_URL = defineString('CODE_RUNNER_URL', { default: '' });

export const MAX_SOURCE = 20_000; // characters in one answer (or one box, for HTML and CSS)
const MAX_CHECKS = 20;
const BUSY_WAITS = [500, 1500, 3000];

export const LANGUAGES = ['python', 'java', 'c', 'cpp', 'javascript', 'web'];
export const isCode = (q) => q?.type === 'code';
const isWeb = (q) => q.language === 'web';
const text = (v) => (typeof v === 'string' ? v : '');

// An answer to a code question as stored: a program, or { html, css }.
// null = left blank.
export function cleanSource(q, answer) {
  if (isWeb(q)) {
    const html = text(answer?.html).slice(0, MAX_SOURCE);
    const css = text(answer?.css).slice(0, MAX_SOURCE);
    return html.trim() || css.trim() ? { html, css } : null;
  }
  const source = text(answer).slice(0, MAX_SOURCE);
  return source.trim() ? source : null;
}

// Line endings, spaces at the ends of lines and blank lines at the end
// don't count; everything else (capitals too) does.
export function sameOutput(actual, expected) {
  const tidy = (s) =>
    text(s)
      .replace(/\r\n?/g, '\n')
      .split('\n')
      .map((line) => line.trimEnd())
      .join('\n')
      .replace(/\n+$/, '');
  return tidy(actual) === tidy(expected);
}

let client;
async function post(url, body) {
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(110_000) };
  if (!/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(url)) {
    if (!client) {
      const { GoogleAuth } = await import('google-auth-library');
      client = await new GoogleAuth().getIdTokenClient(url);
    }
    options.headers.Authorization = `Bearer ${await client.idTokenProvider.fetchIdToken(url)}`;
  }
  return fetch(`${url}/run`, { ...options, body: JSON.stringify(body) });
}

// Throws when the runner can't be reached: that must never count as a
// wrong answer.
async function callRunner(job) {
  const url = CODE_RUNNER_URL.value().replace(/\/$/, '');
  if (!url) throw new Error('CODE_RUNNER_URL is not set');
  for (let i = 0; ; i++) {
    const res = await post(url, job);
    if (res.ok) return res.json();
    if (![429, 503].includes(res.status) || i >= BUSY_WAITS.length) throw new Error(`Runner answered ${res.status}`);
    await new Promise((done) => setTimeout(done, BUSY_WAITS[i] * (0.5 + Math.random())));
  }
}

// Runs an answer against checks ([{ input, output }], or web checks).
//   → { compile: null | { status, stderr }, runs: [{ pass, status, actual, stderr }] }
export async function runChecks(q, source, checks) {
  const list = (checks ?? []).slice(0, MAX_CHECKS);
  if (isWeb(q)) {
    const { runs } = await callRunner({
      language: 'web',
      source,
      checks: list.map((c) => ({ kind: text(c.kind), selector: text(c.selector), name: text(c.name), expected: text(c.expected) })),
    });
    return { compile: null, runs: runs.map((r) => ({ pass: r.pass === true, status: r.status, actual: r.actual, stderr: '' })) };
  }
  const { compile, runs } = await callRunner({ language: q.language, source, inputs: list.map((c) => text(c.input)) });
  if (compile) return { compile, runs: list.map(() => ({ pass: false, status: 'compile', actual: '', stderr: '' })) };
  return {
    compile: null,
    runs: runs.map((r, i) => ({
      pass: r.status === 'ok' && sameOutput(r.stdout, list[i].output),
      status: r.status,
      actual: r.stdout,
      stderr: r.stderr,
    })),
  };
}

// Part marks: the share of checks passed, out of 1. `status` says why
// marks were lost, without the hidden inputs or what was printed.
export function markOf(runs) {
  const total = runs.length;
  const passed = runs.filter((r) => r.pass).length;
  const failed = runs.find((r) => !r.pass);
  return {
    passed,
    total,
    points: total ? roundMark(passed / total) : 0,
    status: !failed ? 'passed' : failed.status === 'ok' ? 'wrong' : failed.status,
  };
}

export const roundMark = (n) => Math.round(n * 100) / 100;
