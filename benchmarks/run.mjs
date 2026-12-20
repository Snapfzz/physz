import { readFileSync, writeFileSync } from 'node:fs'
import { pairStep } from '../evals/thermal.mjs'

const budgets = JSON.parse(readFileSync(new URL('budgets.json', import.meta.url)))
const step = pairStep(100, 100, 10, 1 / 60)
const results = [20, budgets.referencePairs, 500].map(pairs => {
  const t = new Float64Array(2 * pairs)
  const samples = []
  for (let run = 0; run < 110; run++) {
    for (let i = 0; i < t.length; i++) t[i] = i % 2 ? 250 : 350
    const start = performance.now()
    for (let tick = 0; tick < 300; tick++) step(t)
    const ms = (performance.now() - start) / 300
    if (!(Math.abs(t.at(-2) - 318.393972) <= 0.01)) throw Error('Incorrect benchmark result')
    if (run >= 10) samples.push(ms)
  }
  samples.sort((a,b) => a-b)
  return { pairs, p50BatchMeanMsPerTick: samples[49], p95BatchMeanMsPerTick: samples[94] }
})
const report = { backend: 'js-reference', node: process.version, os: process.platform,
  arch: process.arch, date: new Date().toISOString(), results }
writeFileSync(new URL('latest.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')
console.table(results)
