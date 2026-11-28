// Launches the built Electron app with JL_SMOKE=1; the renderer runs src/smoke.ts and reports back.
import { spawn } from 'node:child_process'
import electron from 'electron'

const child = spawn(electron, ['.'], { env: { ...process.env, JL_SMOKE: '1' } })
let out = ''
child.stdout.on('data', d => { out += d; process.stdout.write(d) })
child.stderr.on('data', d => process.stderr.write(d))
child.on('close', code => {
  if (!out.includes('SMOKE_RESULT')) console.error('No smoke result received')
  console.log(code === 0 ? '✔ smoke test passed' : `✘ smoke test failed (exit ${code})`)
  process.exit(code ?? 1)
})
