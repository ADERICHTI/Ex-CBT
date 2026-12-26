// The runner itself:  npm run test:runner
// C and C++ need gcc/g++ and are skipped where those aren't installed.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { after, test } from 'node:test'
import { runProgram } from '../run.js'
import { server } from '../server.js'
import { webDoc } from '../webDoc.js'

if (!process.env.CHROME_BIN) {
  const local = ['C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  process.env.CHROME_BIN = local.find(existsSync) ?? ''
}
const { closeBrowser, runWeb } = await import('../web.js')
after(async () => {
  await closeBrowser()
  server.close()
})
const has = (cmd) => !spawnSync(cmd, ['--version']).error
const out = (r) => r.runs.map((x) => x.stdout.trim())

const ADD = {
  python: 'a, b = map(int, input().split())\nprint(a + b)',
  javascript: "const [a, b] = require('fs').readFileSync(0, 'utf8').split(' ').map(Number); console.log(a + b)",
  java: 'import java.util.*;\n// class Fake\npublic class Sum {\n  static int add(int a, int b) { return a + b; }\n  public static void main(String[] args) { Scanner s = new Scanner(System.in); System.out.println(add(s.nextInt(), s.nextInt())); }\n}',
  c: '#include <stdio.h>\nint main(void) { int a, b; scanf("%d %d", &a, &b); printf("%d\\n", a + b); }',
  cpp: '#include <iostream>\nint main() { int a, b; std::cin >> a >> b; std::cout << a + b << "\\n"; }',
}
const NEEDS = { java: 'javac', c: 'gcc', cpp: 'g++' }
for (const [language, source] of Object.entries(ADD)) {
  test(`${language}: reads input, prints output`, { skip: NEEDS[language] && !has(NEEDS[language]) && 'compiler not installed' }, async () => {
    assert.deepEqual(out(await runProgram({ language, source, inputs: ['2 3\n', '10 -4\n'] })), ['5', '6'])
  })
}

test('java: a helper class before the one with main', { skip: !has('javac') }, async () => {
  const source = 'class Helper { int two() { return 2; } }\nclass App { public static void main(String[] a) { System.out.println(new Helper().two()); } }'
  assert.deepEqual(out(await runProgram({ language: 'java', source, inputs: [''] })), ['2'])
})
test('java: a compile error is reported, nothing runs', { skip: !has('javac') }, async () => {
  const r = await runProgram({ language: 'java', source: 'class A { void x() { int y = "a"; } }', inputs: [''] })
  assert.match(r.compile.stderr, /incompatible types/)
  assert.equal(r.runs.length, 0)
})
test('an endless loop is stopped', async () => {
  const r = await runProgram({ language: 'python', source: 'while True: pass', inputs: [''] })
  assert.equal(r.runs[0].status, 'timeout')
})
test('endless printing is stopped and cut', async () => {
  const r = await runProgram({ language: 'python', source: 'while True: print("x" * 1000)', inputs: [''] })
  assert.equal(r.runs[0].status, 'too-much-output')
  assert.ok(r.runs[0].stdout.length <= 64 * 1024)
})
test('a crash gives its error', async () => {
  const r = await runProgram({ language: 'python', source: 'print(1 / 0)', inputs: [''] })
  assert.equal(r.runs[0].status, 'error')
  assert.match(r.runs[0].stderr, /ZeroDivisionError/)
})

const noChrome = !process.env.CHROME_BIN && 'Chrome not installed'
const web = async (source, checks) => (await runWeb({ source: { html: '', css: '', ...source }, checks })).runs
test('web: every kind of check', { skip: noChrome }, async () => {
  const runs = await web(
    { html: '<h1 class="t">Hello  World</h1><ul><li>a</li><li>b</li></ul><img alt="cat">', css: '.t { color: #f00; font-size: 2em; transition: all 5s } ul { display: flex }' },
    [
      { kind: 'style', selector: 'h1', name: 'color', expected: 'red' },
      { kind: 'style', selector: 'h1', name: 'color', expected: 'blue' },
      { kind: 'style', selector: 'h1', name: 'font-size', expected: '2em' },
      { kind: 'style', selector: 'ul', name: 'display', expected: 'flex' },
      { kind: 'count', selector: 'li', expected: '2' },
      { kind: 'exists', selector: 'table' },
      { kind: 'text', selector: 'h1', expected: 'hello world' },
      { kind: 'attr', selector: 'img', name: 'alt', expected: '' },
      { kind: 'attr', selector: 'img', name: 'src', expected: '' },
      { kind: 'style', selector: 'h1', name: 'colour', expected: 'red' },
      { kind: 'exists', selector: 'h1[' },
    ],
  )
  assert.deepEqual(runs.map((r) => r.pass), [true, false, true, true, true, false, true, true, false, false, false])
  assert.deepEqual(runs.slice(-2).map((r) => r.status), ['bad-check', 'bad-check'])
})
test('web: scripts don’t run, whole pages work', { skip: noChrome }, async () => {
  const runs = await web(
    { html: '<!DOCTYPE html><html><head><title>x</title></head><body><p>one</p><script>document.body.innerHTML = "<b>hacked</b>"</script></body></html>', css: 'p { margin: 0 }' },
    [{ kind: 'exists', selector: 'b' }, { kind: 'style', selector: 'p', name: 'margin-top', expected: '0' }],
  )
  assert.deepEqual(runs.map((r) => r.pass), [false, true])
})
test('webDoc: CSS can’t close its own style tag', () => {
  assert.equal(webDoc({ css: '</style><b>x</b>' }).match(/<\/style>/g).length, 1)
})
test('server: refuses bad jobs, runs good ones', async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r))
  const send = (body) => fetch(`http://127.0.0.1:${server.address().port}/run`, { method: 'POST', body: JSON.stringify(body) })
  assert.equal((await send({ language: 'bash', source: 'ls', inputs: [''] })).status, 400)
  const both = await Promise.all([1, 2].map(() => send({ language: 'python', source: 'print(input())', inputs: ['hi'] })))
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 429])
})
