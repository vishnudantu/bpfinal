import { defineConfig } from '@playwright/test'

// Browser verification against the PRODUCTION build, served the way staging serves it:
// `next start` behind a TLS-terminating reverse proxy that preserves Host and drops
// X-Forwarded-Host. The development config (playwright.config.ts) stays as it is; this one
// exists because behaviour differs in production, where the session and MFA cookies are Secure
// and the CSP forbids evaluation, so neither can be exercised over plain HTTP.
//
//   ACA_E2E_BASE_URL   https://<tenant>.btp.test:<port>, the proxy's loopback address
//   ACA_E2E_CA         the local certificate the browser must trust (a throwaway for the test host)
// The runner (scripts/test-browser.cjs, --production) starts, and stops, both servers.

const database = process.env.ACA_E2E_DATABASE
const tenant = process.env.ACA_E2E_TENANT
const server = process.env.ACA_E2E_PG_URL
const baseURL = process.env.ACA_E2E_BASE_URL
// As in the development config: only against the throwaway database and tenant the runner made.
if (!database || !/^aca_e2e_[0-9a-f]{32}$/.test(database)
  || !tenant || !/^[0-9a-f]{8}$/.test(tenant)
  || !server
  || process.env.DATABASE_URL !== server.replace(/\/postgres\/?(\?.*)?$/, '/' + database)
  || !process.env.ACA_E2E_PASSWORD
  || !baseURL || !/^https:\/\/[0-9a-f]{8}\.btp\.test:\d+$/.test(baseURL)) {
  throw new Error('Run: node scripts/test-browser.cjs --production')
}

const hostname = `${tenant}.btp.test`

export default defineConfig({
  testDir: './tests/browser',
  // One worker, sequentially: the run must fit beside the production server in memory.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // Failures keep their trace until the cause is fixed; the runner reports where they are.
  outputDir: 'test-results/production',
  reporter: [['list'], ['html', { outputFolder: 'test-results/production-report', open: 'never' }]],
  use: {
    baseURL,
    // The original viewport of the suite. It is a real laptop size and stays: a control that
    // cannot be reached here is a defect to fix, not a number to raise.
    viewport: { width: 1280, height: 720 },
    ignoreHTTPSErrors: true,
    // Playwright's Chromium, mapped to loopback for the private test hostname: the suite stays
    // off the hosts file and every proxy on the machine. One flag: the last occurrence of a
    // repeated Chromium flag replaces the earlier ones.
    launchOptions: { args: [`--host-resolver-rules=MAP ${hostname} 127.0.0.1, MAP btp.test 127.0.0.1`] },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
})
