import { defineConfig } from '@playwright/test'

const database = process.env.ACA_E2E_DATABASE
const tenant = process.env.ACA_E2E_TENANT
const server = process.env.ACA_E2E_PG_URL
// The suite only runs against the throwaway database and tenant the runner created for it,
// and only when the application is pointed at that same database.
if (!database || !/^aca_e2e_[0-9a-f]{32}$/.test(database)
  || !tenant || !/^[0-9a-f]{8}$/.test(tenant)
  || !server
  || process.env.DATABASE_URL !== server.replace(/\/postgres\/?(\?.*)?$/, '/' + database)
  || !process.env.ACA_E2E_PASSWORD) {
  throw new Error('Run npm run test:e2e to provision an isolated local test database and tenant.')
}

// The application is served on loopback but reached through the tenant's own hostname, so
// the browser's requests carry exactly the Host a real tenant user's would.
const port = 53940
const hostname = `${tenant}.btp.test`
const baseURL = `http://${hostname}:${port}`
// Only the platform domain is trusted: the tenant's host matches it as a subdomain. Listing the
// tenant host itself as well would make it the longest matching, i.e. platform, domain, and a
// tenant user is rightly refused on a platform host.
const trustedHosts = 'btp.test'

export default defineConfig({
  testDir: './tests/browser',
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL,
    // Playwright's Chromium rather than the system Chrome: only it takes the private hostname
    // mapping below, which keeps the test off the hosts file and every proxy on the machine.
    launchOptions: { args: [`--host-resolver-rules=MAP ${hostname} 127.0.0.1`] },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --hostname 127.0.0.1 --port ${port}`,
    // The readiness check is a plain request from Node, which cannot resolve the tenant's
    // private hostname. The public login page answers on loopback for any Host; the browser
    // itself then reaches the same server through the tenant hostname.
    url: `http://127.0.0.1:${port}/login`,
    env: { TRUSTED_HOSTS: trustedHosts },
    reuseExistingServer: false,
    timeout: 180_000,
  },
})
