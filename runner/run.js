// Runs one candidate's program against each input. Every process runs as
// the powerless `runner` user with no network, an empty environment and
// hard limits;
// afterwards anything it left running or wrote is removed, so nothing
// passes from one candidate to the next.
import { spawn, spawnSync } from 'node:child_process'
import { chownSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const LIMITS = { runMs: 5000, compileMs: 20_000, totalMs: 60_000, output: 64 * 1024 }
const IN_CONTAINER = process.env.RUNNER_UID !== undefined
const UID = Number(process.env.RUNNER_UID)
const PYTHON = process.env.PYTHON_BIN || (process.platform === 'win32' ? 'python' : 'python3')
// Its own empty network (no internet, no Google metadata, not even this
// server), then root is dropped for good.
const ISOLATE = ['--net', '--', 'setpriv', `--reuid=${UID}`, `--regid=${UID}`, '--clear-groups', '--no-new-privs', '--inh-caps=-all', '--bounding-set=-all', '--']
// Must hold before anything runs: checked once when the server starts, by
// trying to reach Google's metadata address (always there on Cloud Run).
export function isolationWorks() {
  const probe = 'id -u; (exec 3<>/dev/tcp/169.254.169.254/80) 2>/dev/null && echo open || echo shut'
  const r = spawnSync('unshare', [...ISOLATE, 'bash', '-c', probe], { encoding: 'utf8', timeout: 10_000 })
  const ok = r.status === 0 && r.stdout.trim().split(/\s+/).join() === `${UID},shut`
  if (!ok) console.error('Isolation check:', r.status, r.stdout, r.stderr, r.error?.message)
  return ok
}
const WRITABLE = ['/tmp', '/var/tmp', '/dev/shm']

// `limitMemory`: Java and Node reserve far more address space than they
// use, so they're capped with their own flags instead.
const LANGUAGES = {
  python: { file: () => 'main.py', run: () => [PYTHON, ['-I', '-B', '-X', 'utf8', 'main.py']], limitMemory: true },
  javascript: { file: () => 'main.js', run: () => ['node', ['--max-old-space-size=256', 'main.js']] },
  java: {
    file: (source) => `${javaClass(source)}.java`,
    compile: (file) => ['javac', ['-J-Xmx384m', '-encoding', 'UTF-8', '-d', '.', file]],
    run: (source) => ['java', ['-Xmx256m', '-Xss16m', '-XX:+UseSerialGC', '-XX:TieredStopAtLevel=1', '-Dfile.encoding=UTF-8', '-Dstdout.encoding=UTF-8', '-cp', '.', javaMain(source)]],
  },
  c: { file: () => 'main.c', compile: () => ['gcc', ['-std=c17', '-O1', '-o', 'main', 'main.c', '-lm']], run: () => ['./main', []], limitMemory: true },
  cpp: { file: () => 'main.cpp', compile: () => ['g++', ['-std=c++20', '-O1', '-o', 'main', 'main.cpp']], run: () => ['./main', []], limitMemory: true },
}
export const PROGRAM_LANGUAGES = Object.keys(LANGUAGES)

const noComments = (source) => source.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
// Java wants the file named after its public class.
function javaClass(source) {
  const code = noComments(source)
  return (/\bpublic\s+(?:final\s+|abstract\s+)*(?:class|record|enum|interface)\s+([A-Za-z_]\w*)/.exec(code) ?? /\bclass\s+([A-Za-z_]\w*)/.exec(code))?.[1] ?? 'Main'
}
// The class holding main(), with its package.
function javaMain(source) {
  const code = noComments(source)
  const main = code.search(/\bstatic\s+(?:final\s+)?void\s+main\s*\(/)
  const before = [...code.slice(0, main < 0 ? undefined : main).matchAll(/^\s*(?:public\s+|final\s+|abstract\s+)*(?:class|record|enum)\s+([A-Za-z_]\w*)/gm)]
  const name = before.at(-1)?.[1] ?? javaClass(source)
  const pkg = /^\s*package\s+([\w.]+)\s*;/m.exec(code)?.[1]
  return pkg ? `${pkg}.${name}` : name
}

function exec([cmd, args], { cwd, input = '', ms, limitMemory }) {
  return new Promise((resolve) => {
    let command = cmd
    let argv = args
    if (IN_CONTAINER) {
      const limits = ['--core=0', '--nproc=128', '--nofile=256', `--fsize=${32 * 1024 * 1024}`, `--cpu=${Math.ceil(ms / 1000) + 1}`]
      if (limitMemory) limits.push(`--as=${512 * 1024 * 1024}`)
      command = 'unshare'
      argv = [...ISOLATE, 'prlimit', ...limits, '--', cmd, ...args]
    }
    const child = spawn(command, argv, {
      cwd,
      env: IN_CONTAINER ? { PATH: process.env.PATH, HOME: cwd, LANG: 'C.UTF-8' } : process.env,
      detached: IN_CONTAINER, // its own process group, so its children die with it
      windowsHide: true,
    })
    const out = { stdout: [], stderr: [] }
    const size = { stdout: 0, stderr: 0 }
    let ended = null // 'timeout' | 'too-much-output'
    const stop = (why) => {
      ended ??= why
      try {
        if (IN_CONTAINER) process.kill(-child.pid, 'SIGKILL')
        else child.kill('SIGKILL')
      } catch {
        // already gone
      }
    }
    const timer = setTimeout(() => stop('timeout'), ms)
    for (const name of ['stdout', 'stderr']) {
      child[name].on('data', (chunk) => {
        const room = LIMITS.output - size[name]
        if (room > 0) out[name].push(chunk.subarray(0, room))
        size[name] += chunk.length
        if (size[name] > LIMITS.output) stop('too-much-output')
      })
    }
    child.stdin.on('error', () => {}) // the program may never read its input
    child.stdin.end(input)
    const finish = (status, extra = '') => {
      clearTimeout(timer)
      resolve({
        status: ended ?? status,
        stdout: Buffer.concat(out.stdout).toString('utf8'),
        stderr: Buffer.concat(out.stderr).toString('utf8') + extra,
      })
    }
    child.on('error', (err) => finish('runner-error', err.message))
    // 'exit', not 'close': a child it left behind could hold the pipes open.
    child.on('exit', (code) => setTimeout(() => finish(code === 0 ? 'ok' : 'error'), 20))
  })
}

function cleanUp(dir) {
  if (IN_CONTAINER) {
    spawnSync('pkill', ['-KILL', '-u', String(UID)])
    spawnSync('find', [...WRITABLE, '-mindepth', '1', '-user', String(UID), '-delete'])
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}

// → { compile: null | { status, stderr }, runs: [{ status, stdout, stderr }] }
//   status: 'ok' | 'error' | 'timeout' | 'too-much-output'
export async function runProgram({ language, source, inputs }) {
  const lang = LANGUAGES[language]
  const dir = mkdtempSync(path.join(tmpdir(), 'run-'))
  try {
    const file = lang.file(source)
    writeFileSync(path.join(dir, file), source)
    if (IN_CONTAINER) {
      chownSync(dir, UID, UID)
      chownSync(path.join(dir, file), UID, UID)
    }
    const tidy = (r) => {
      if (r.status === 'runner-error') throw new Error(r.stderr)
      return { ...r, stderr: r.stderr.replaceAll(dir + path.sep, '') }
    }
    if (lang.compile) {
      const { status, stderr } = tidy(await exec(lang.compile(file), { cwd: dir, ms: LIMITS.compileMs }))
      if (status !== 'ok') return { compile: { status, stderr }, runs: [] }
    }
    const runs = []
    const deadline = Date.now() + LIMITS.totalMs
    for (const input of inputs) {
      const ms = Math.min(LIMITS.runMs, deadline - Date.now())
      runs.push(ms > 0 ? tidy(await exec(lang.run(source), { cwd: dir, input, ms, limitMemory: lang.limitMemory })) : { status: 'timeout', stdout: '', stderr: '' })
    }
    return { compile: null, runs }
  } finally {
    cleanUp(dir)
  }
}
