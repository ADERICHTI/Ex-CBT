// HyperCBT's code runner: a private Cloud Run service that runs candidates'
// programs. Only HyperCBT's functions may call it (Cloud Run checks that),
// it holds no secrets, and it is never told the expected outputs.
//   POST /run { language, source, inputs: [text] }            programs
//   POST /run { language: 'web', source: { html, css }, checks } HTML & CSS
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { PROGRAM_LANGUAGES, isolationWorks, runProgram } from './run.js'
import { runWeb } from './web.js'

const MAX_BODY = 1024 * 1024
const inContainer = process.env.RUNNER_UID !== undefined
let busy = false

const isText = (v) => typeof v === 'string'
export function validJob(job) {
  if (job?.language === 'web') return isText(job.source?.html) && isText(job.source?.css) && Array.isArray(job.checks) && job.checks.length <= 40
  return PROGRAM_LANGUAGES.includes(job?.language) && isText(job.source) && Array.isArray(job.inputs) && job.inputs.length <= 40 && job.inputs.every(isText)
}

export const server = createServer((req, res) => {
  const reply = (code, body) => {
    res.writeHead(code, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(body))
  }
  if (req.method !== 'POST' || req.url !== '/run') return reply(404, { error: 'not-found' })
  const chunks = []
  let size = 0
  req.on('data', (c) => {
    size += c.length
    if (size > MAX_BODY) req.destroy()
    else chunks.push(c)
  })
  req.on('end', async () => {
    let job
    try {
      job = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    } catch {
      return reply(400, { error: 'bad-json' })
    }
    if (!validJob(job)) return reply(400, { error: 'bad-job' })
    // One at a time: also stops a candidate's program calling this server.
    if (busy) return reply(429, { error: 'busy' })
    busy = true
    try {
      reply(200, job.language === 'web' ? await runWeb(job) : await runProgram(job))
    } catch (err) {
      console.error('run failed', err.message)
      reply(500, { error: 'runner-error' })
    } finally {
      busy = false
    }
  })
})

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (inContainer && !isolationWorks()) {
    console.error('Isolation isn’t working here, so nothing will be run.')
    process.exit(1)
  }
  // Outside its container there is no isolation: this computer only.
  const host = inContainer ? '0.0.0.0' : '127.0.0.1'
  const port = Number(process.env.PORT || 8099)
  server.listen(port, host, () => console.log(`runner on http://${host}:${port}`))
}
