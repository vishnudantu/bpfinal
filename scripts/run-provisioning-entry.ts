/**
 * ts-node entrypoint for `scripts/run-provisioning.cjs`. Kept as a plain .ts file so ts-node
 * compiles it on demand; the .cjs wrapper handles environment loading and process exit codes.
 */
import { processDueJobs } from '../src/lib/provisioning-runner'

async function main(): Promise<void> {
  const outcomes = await processDueJobs()
  for (const outcome of outcomes) {
    console.log(
      `[provisioning] tenant=${outcome.tenantId} job=${outcome.jobId} ${outcome.from} -> ${outcome.to}` +
      (outcome.failed ? ' (failed; will retry with backoff)' : ''),
    )
  }
  console.log(`[provisioning] processed ${outcomes.length} due job(s)`)
}

main().catch((error) => {
  console.error('[provisioning] run failed:', error)
  process.exitCode = 1
})
