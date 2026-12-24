import { exec, spawn } from 'node:child_process'
import { promisify } from 'node:util'

const seconds = (since) => `${((Date.now() - since) / 1000).toFixed(1)}s`

// Runs a command quietly and gives back what it printed. A failure prints all of it.
export function run(name, command) {
  const start = Date.now()
  return new Promise((resolve, reject) => {
    const child = spawn(command, { shell: true, stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        console.log(`✓ ${name} ${seconds(start)}`)
        resolve(output.trim())
      } else {
        console.error(`✗ ${name} ${seconds(start)}\n${output}`)
        reject(new Error(`${name} failed`))
      }
    })
  })
}

// For short questions, with nothing printed
export const quiet = async (command) => (await promisify(exec)(command)).stdout.trim()

// Waits for all of them, so every failure shows, then stops if any failed
export async function all(jobs) {
  const failed = (await Promise.allSettled(jobs)).filter((r) => r.status === 'rejected')
  if (failed.length) throw new Error(failed.map((r) => r.reason.message).join(', '))
}

export const checks = () => [
  run('typecheck', 'npm run typecheck'),
  run('format', 'npm run format:check'),
  run('tests', 'npm test'),
  run('build', 'npm run build'),
]

export function main(job) {
  const start = Date.now()
  job().then(
    () => console.log(`Done in ${seconds(start)}`),
    (e) => {
      console.error(e.message)
      process.exit(1)
    },
  )
}
