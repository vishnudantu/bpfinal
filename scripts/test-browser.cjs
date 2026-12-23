const { randomUUID } = require('node:crypto')
const { spawn, spawnSync } = require('node:child_process')
const path = require('node:path')

// Browser verification against a throwaway database and tenant.
//
//   node scripts/test-browser.cjs                     development server (compiles on demand)
//   node scripts/test-browser.cjs --production        the production build behind a TLS proxy
//
// Environment:
//   ACA_E2E_PG_URL    how to reach a DISPOSABLE local PostgreSQL server's `postgres` database
//                     (the role needs CREATEDB). Required: there is no default, so the suite can
//                     never land on a development, staging or production database by accident.
//   ACA_E2E_PSQL      optional psql executable, default `psql` on PATH. A path ending in .js/.cjs
//                     is run with this Node, so a script that forwards psql into a container works.
//
// Production mode additionally needs, both optional with defaults:
//   ACA_E2E_CADDY_IMAGE   default caddy:2-alpine, the reverse proxy in front of the application
//   ACA_E2E_TLS_DIR       default <os temp>/btp-e2e-tls, where a throwaway certificate is made

const root = path.resolve(__dirname, '..')
const production = process.argv.includes('--production')
const server = process.env.ACA_E2E_PG_URL
if (!server) {
  console.error('Set ACA_E2E_PG_URL to a disposable local PostgreSQL server (for example postgresql://tester@127.0.0.1:55480/postgres).')
  process.exit(1)
}
// The runner's own flag is not a Playwright argument.
const playwrightArguments = process.argv.slice(2).filter((argument) => argument !== '--production')

const database = 'aca_e2e_' + randomUUID().replaceAll('-', '')
const tenant = randomUUID().slice(0, 8)
const hostname = `${tenant}.btp.test`
const distDir = '.next/browser-e2e-prod'
const psqlScript = process.env.ACA_E2E_PSQL && /\.(c?js|mjs)$/i.test(process.env.ACA_E2E_PSQL) ? process.env.ACA_E2E_PSQL : null
const psql = psqlScript ? process.execPath : (process.env.ACA_E2E_PSQL || 'psql')

// Application port and proxy port. The application is reached only through the proxy.
const appPort = 53941
const proxyPort = 53944
const baseURL = `https://${hostname}:${proxyPort}`

const env = {
  ...process.env,
  DATABASE_URL: server.replace(/\/postgres\/?(\?.*)?$/, '/' + database),
  ACA_E2E_DATABASE: database,
  ACA_E2E_PASSWORD: randomUUID(),
  ACA_E2E_TENANT: tenant,
  ACA_E2E_BASE_URL: baseURL,
  ACA_E2E_HOSTNAME: hostname,
  JWT_SECRET: randomUUID() + randomUUID(),
  NEXT_DIST_DIR: production ? distDir : '.next/browser-e2e',
  ENABLE_EMAIL: 'false',
  ENABLE_SMS: 'false',
  ENABLE_WHATSAPP: 'false',
}
delete env.DIRECT_URL
delete env.NODE_ENV
delete env.PGPASSWORD
delete env.PGSERVICE

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { cwd: root, env, stdio: 'inherit', ...options })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`${path.basename(String(command))} ${args[0] === 'exec' ? '' : ''}failed with ${result.signal || result.status}`)
}

function databaseCommand(sql) {
  const address = new URL(server)
  const args = ['-X', '-h', address.hostname, '-p', address.port || '5432', '-U', decodeURIComponent(address.username), '-d', address.pathname.slice(1), '-w', '-v', 'ON_ERROR_STOP=1', '-c', sql]
  run(psql, psqlScript ? [psqlScript, ...args] : args)
}

/* ---------------------------------- production servers ---------------------------------- */

/** Started processes and containers, stopped in reverse order at the end whatever happens. */
const started = []
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(url, what, timeoutMs, headers = {}) {
  const deadline = Date.now() + timeoutMs
  let last = ''
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: 'manual', headers })
      // Any answer at all means the server is up: the login page is public and answers 200.
      if (response.status < 500) return
      last = 'status ' + response.status
    } catch (error) {
      last = error.cause ? String(error.cause.code || error.cause.message) : String(error.message)
      last = last.slice(0, 80)
    }
    await sleep(500)
  }
  throw new Error(`${what} did not answer within ${timeoutMs / 1000}s (${last})`)
}

/**
 * Waits for the TLS proxy to complete a handshake for `serverName`.
 *
 * A plain HTTP fetch is the wrong tool here: the proxy holds a certificate for the private
 * hostname only, so a request to a loopback address is refused and would look like a failure.
 * The handshake names the host, as every browser request does. Whether the proxy forwards
 * correctly is what the browser tests establish; this only establishes that it is listening.
 */
function waitForTls(port, serverName, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  const attempt = () => new Promise((resolve, reject) => {
    const socket = require('node:tls').connect({ host: '127.0.0.1', port, servername: serverName, rejectUnauthorized: false })
    socket.once('secureConnect', () => { socket.end(); resolve() })
    socket.once('error', reject)
  })
  const retry = async () => {
    for (;;) {
      try { await attempt(); return } catch (error) {
        if (Date.now() >= deadline) throw new Error(`the TLS proxy did not answer within ${timeoutMs / 1000}s (${String(error.code || error.message).slice(0, 60)})`)
        await sleep(500)
      }
    }
  }
  return retry()
}

/**
 * Assembles the runnable production tree exactly as the Dockerfile's runner stage does:
 * the standalone server, then the static assets and the public directory beside it.
 * The database is read from the environment at run time, so the tree is reused between runs.
 */
function assembleStandalone() {
  const fileSystem = require('node:fs')
  const source = path.join(root, distDir)
  const target = path.join(source, 'e2e-standalone')
  fileSystem.cpSync(path.join(source, 'standalone'), target, { recursive: true })
  // The build's own dist directory sits inside the standalone tree; assets go to the same place.
  const assets = path.join(target, '.next', path.basename(distDir))
  fileSystem.cpSync(path.join(source, 'static'), path.join(assets, 'static'), { recursive: true })
  if (fileSystem.existsSync(path.join(root, 'public'))) fileSystem.cpSync(path.join(root, 'public'), path.join(target, 'public'), { recursive: true })
  return target
}

/** A throwaway certificate for the private test host, made once and reused. */
function ensureCertificate(directory) {
  const { mkdirSync, existsSync } = require('node:fs')
  const certificate = path.join(directory, 'btp.test.crt')
  const key = path.join(directory, 'btp.test.key')
  if (existsSync(certificate) && existsSync(key)) return { certificate, key }
  mkdirSync(directory, { recursive: true })
  const result = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3',
    '-keyout', key, '-out', certificate, '-subj', '/CN=btp.test',
    '-addext', 'subjectAltName=DNS:btp.test,DNS:*.btp.test',
    '-addext', 'basicConstraints=critical,CA:TRUE',
    '-addext', 'keyUsage=critical,digitalSignature,keyEncipherment,keyCertSign'], { stdio: 'ignore' })
  if (result.status !== 0) throw new Error('openssl could not create the test certificate')
  return { certificate, key }
}

/**
 * Starts the production application and a TLS proxy in front of it, as staging runs it.
 *
 * The application is the standalone build the Docker image ships, run the way the image runs
 * it. It reads the database from the environment at run time, so one build serves every run
 * and the build itself needs no database. The proxy is the official Caddy image with the same
 * site shape as deploy/behindplay-staging.caddy: Host preserved, X-Forwarded-Host dropped,
 * the application reached on a port nothing else publishes.
 */
async function startProductionServers() {
  if (!require('node:fs').existsSync(path.join(root, distDir, 'BUILD_ID'))) {
    throw new Error(`No production build in ${distDir}: run "npx next build" with NEXT_DIST_DIR=${distDir} first`)
  }
  const tlsDirectory = process.env.ACA_E2E_TLS_DIR || path.join(require('node:os').tmpdir(), 'btp-e2e-tls')
  // Caddy reads the certificate from the mounted directory; this only makes sure one exists.
  ensureCertificate(tlsDirectory)
  const caddyDirectory = path.join(tlsDirectory, 'caddy')
  const { mkdirSync, writeFileSync } = require('node:fs')
  mkdirSync(caddyDirectory, { recursive: true })
  // The site mirrors the staging site file. Differences, all for a test machine: a private
  // hostname, a local certificate, no public issuance, and the container's route to the host.
  writeFileSync(path.join(caddyDirectory, 'Caddyfile'), `{
\tauto_https disable_redirects
\tadmin off
}

${hostname}, btp.test {
\ttls /certs/btp.test.crt /certs/btp.test.key

\treverse_proxy host.docker.internal:${appPort} {
\t\theader_up -X-Forwarded-Host
\t\theader_up X-Forwarded-Proto {scheme}
\t}

\theader {
\t\t-Server
\t}
}
`)

  const mounts = ['--mount', `type=bind,source=${caddyDirectory},target=/etc/caddy,readonly`,
    '--mount', `type=bind,source=${tlsDirectory},target=/certs,readonly`]
  const image = process.env.ACA_E2E_CADDY_IMAGE || 'caddy:2-alpine'
  run('docker', ['run', '--rm', '-d', '--name', 'btp-e2e-proxy', '-p', `127.0.0.1:${proxyPort}:443`, ...mounts, image])
  started.push({ name: 'proxy', stop: () => spawnSync('docker', ['stop', 'btp-e2e-proxy'], { stdio: 'ignore' }) })

  // The application runs as the image runs it: `node server.js` on the assembled standalone tree.
  // (`next start` is not meant for output: standalone and says so.)
  const application = spawn(process.execPath, ['server.js'], {
    cwd: assembleStandalone(), env: { ...env, NODE_ENV: 'production', TRUSTED_HOSTS: 'btp.test', HOSTNAME: '0.0.0.0', PORT: String(appPort) },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  application.stdout.on('data', (chunk) => process.stdout.write('[app] ' + chunk))
  application.stderr.on('data', (chunk) => process.stderr.write('[app] ' + chunk))
  started.push({ name: 'application', stop: () => { application.kill(); return { status: 0 } } })

  // The application's check goes to a loopback address, because Node cannot resolve the private
  // hostname: the request names the host in its Host header instead, exactly as the browser's
  // request arrives after the proxy has forwarded it. The application is checked first, so a
  // failure says which of the two is at fault.
  const asBrowser = { Host: `${hostname}:${proxyPort}` }
  await waitFor(`http://127.0.0.1:${appPort}/login`, 'the production application', 120_000, asBrowser)
  await waitForTls(proxyPort, hostname, 60_000)
}

function stopServers() {
  for (const item of started.reverse()) {
    try { item.stop() } catch (error) { console.error(`Could not stop the ${item.name}: ${error.message}`) }
  }
  started.length = 0
}

/* --------------------------------------- the run --------------------------------------- */

async function main() {
  let created = false
  try {
    databaseCommand('CREATE DATABASE ' + database)
    created = true
    run(process.execPath, ['node_modules/prisma/build/index.js', 'migrate', 'deploy'])
    if (production) await startProductionServers()
    run(process.execPath, ['node_modules/@playwright/test/cli.js', 'test',
      ...(production ? ['--config', 'playwright.production.config.ts'] : []), ...playwrightArguments])
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  } finally {
    stopServers()
    if (created) {
      try {
        databaseCommand('DROP DATABASE ' + database)
      } catch (error) {
        console.error('Could not remove temporary database ' + database + ': ' + error.message)
        process.exitCode = 1
      }
    }
  }
}

main().then(() => process.exit(process.exitCode || 0))
