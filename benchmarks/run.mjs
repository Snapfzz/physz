import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { pairStep } from '../evals/thermal.mjs'

const root = new URL('../', import.meta.url)
const { version } = JSON.parse(readFileSync(new URL('packages/sdk/package.json', root)))
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const checkout = existsSync(new URL('.git', root))
const commit = checkout ? git('rev-parse', 'HEAD') : process.env.BENCH_COMMIT || null
if (commit && !/^[0-9a-f]{40}$/.test(commit)) throw Error('Expected a full Git SHA')
const dirty = checkout ? Boolean(git('status', '--porcelain')) : null
const protocol = { version: 1, hz: 60, ticks: 300, warmup: 10, samples: 100 }
const { hz, ticks, warmup, samples: count } = protocol
const report = {
  schemaVersion: 2, version, commit, dirty, protocol, backend: 'js-reference',
  node: process.version, os: process.platform, arch: process.arch, date: new Date().toISOString(),
}
console.log('PhysZ', version, report.backend, 'protocol', protocol.version, commit ?? 'unknown revision',
  dirty === null ? '(unverified tree)' : dirty ? '(dirty)' : '(clean)')
const budgets = JSON.parse(readFileSync(new URL('budgets.json', import.meta.url)))
const step = pairStep(100, 100, 10, 1 / hz)
const results = [20, budgets.referencePairs, 500].map(pairs => {
  const t = new Float64Array(2 * pairs)
  const samples = []
  for (let run = 0; run < warmup + count; run++) {
    for (let i = 0; i < t.length; i++) t[i] = i % 2 ? 250 : 350
    const start = performance.now()
    for (let tick = 0; tick < ticks; tick++) step(t)
    const ms = (performance.now() - start) / ticks
    if (!(Math.abs(t.at(-2) - 318.393972) <= 0.01)) throw Error('Incorrect benchmark result')
    if (run >= warmup) samples.push(ms)
  }
  samples.sort((a,b) => a-b)
  return { pairs, p50BatchMeanMsPerTick: samples[Math.ceil(count * 0.5) - 1], p95BatchMeanMsPerTick: samples[Math.ceil(count * 0.95) - 1] }
})
report.results = results
writeFileSync(new URL('latest.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
console.table(results)
