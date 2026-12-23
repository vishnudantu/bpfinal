import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { PrismaClient } from '@prisma/client'
import { Workbook } from 'exceljs'
import bcrypt from 'bcryptjs'
import { ownedByTenant, runWithTenantScope } from '../../src/lib/tenant-context'
import { tenantIsolationExtension } from '../../src/lib/tenant-prisma'

// The application's own tenant enforcement, so fixture rows are confined and stamped exactly
// as the application confines and stamps the rows a signed-in tenant user creates.
const base = new PrismaClient()
const prisma: PrismaClient = base.$extends(tenantIsolationExtension()) as unknown as PrismaClient
let tenantId: string
let officerId: string
const email = 'browser-tester@example.test'
const password = process.env.ACA_E2E_PASSWORD!

/** The test's own database work, in the tenant's scope. */
async function inTenant<T>(work: () => Promise<T>): Promise<T> {
  // The work is awaited INSIDE the scope: a Prisma promise handed straight back out would only
  // start once the scope had ended, and the extension would refuse it as unscoped.
  return runWithTenantScope({ kind: 'tenant', tenantId }, async () => work())
}

/** The test's own database work, as the platform does it: tenants and role definitions. */
async function asPlatform<T>(work: () => Promise<T>): Promise<T> {
  return runWithTenantScope({ kind: 'platform' }, async () => work())
}

test.beforeAll(async () => {
  // One tenant for the whole run, named by the runner. Its label is the hostname the browser
  // signs in on, so the tester is a tenant user signing in on their own tenant's subdomain.
  const tenantLabel = process.env.ACA_E2E_TENANT
  if (!tenantLabel || !/^[0-9a-f]{8}$/.test(tenantLabel)) throw new Error('Run npm run test:e2e: it names the test tenant')
  // Upserts, not creates: Playwright restarts a worker after a failure and runs this hook again
  // in the same database, and the rows below carry unique keys.
  const tenant = await asPlatform(() => prisma.tenant.upsert({
    where: { slug: tenantLabel },
    update: {},
    create: { name: 'Browser test ' + tenantLabel, slug: tenantLabel, domain: tenantLabel, branding: {} },
  }))
  tenantId = tenant.id

  const permissions = [
    'matches:read', 'requests:read', 'requests:write', 'approvals:read', 'approvals:decide',
    'allocations:read', 'allocations:confirm', 'distribution:read', 'distribution:issue',
    'inventory:read', 'quotas:read', 'quotas:write', 'reports:read', 'reports:export', 'users:read', 'users:write', 'users:assign_roles',
  ]
  const role = await asPlatform(() => prisma.role.upsert({ where: { name: 'BROWSER_TESTER' }, update: {}, create: {
    name: 'BROWSER_TESTER', displayName: 'Browser tester',
    permissions: { create: permissions.map((key) => ({
      permission: { create: { key, displayName: key, category: 'Browser tests' } },
    })) },
  } }))
  // The tester is a user of the tenant. The account and its role grant are written as the
  // platform would write them; the tenant is stated, so the user belongs to this tenant only.
  const passwordHash = await bcrypt.hash(password, 10)
  const user = await asPlatform(() => prisma.user.upsert({ where: { email }, update: {}, create: {
    email, fullName: 'Browser tester', passwordHash, tenantId,
    roleAssignments: { create: { roleId: role.id, scope: 'GLOBAL' } },
  } }))
  officerId = user.id
})

test.afterAll(async () => { await prisma.$disconnect() })

const shortLaptopTest = 'Edit inventory pool stays usable on a short laptop screen'
test.beforeEach(async ({ page }, testInfo) => {
  if (testInfo.title === shortLaptopTest) {
    const role = await asPlatform(() => prisma.role.findUniqueOrThrow({ where: { name: 'BROWSER_TESTER' } }))
    await asPlatform(() => prisma.role.update({ where: { id: role.id }, data: { permissions: { create: {
      permission: { create: { key: 'inventory:adjust', displayName: 'Adjust inventory', category: 'Browser tests' } },
    } } } }))
  }
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password', { exact: true }).fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page).toHaveURL(/\/dashboard(?:\?.*)?$/)
})

async function createFixture(stock = 10, approverId = officerId) {
  const key = randomUUID()
  // Each record is created on its own and linked by id, as the application creates them. With
  // tenant-scoped relations a parent cannot both state its tenant and nest the record it points
  // to: the database checks that a row and the row it references share one tenant. A nested
  // child states no tenant at all: it derives it from its parent through the composite key.
  const venue = await inTenant(() => prisma.venue.create({ data: ownedByTenant({
    name: 'Test venue ' + key, shortName: 'Test', city: 'Test', state: 'Test',
  }) }))
  const match = await inTenant(() => prisma.match.create({ data: ownedByTenant({
    title: 'Test match ' + key, format: 'T20', matchDate: new Date(Date.now() + 86_400_000), startTime: '10:00', venueId: venue.id,
  }) }))
  const category = await inTenant(() => prisma.ticketCategory.create({ data: ownedByTenant({ matchId: match.id, name: 'suite-5', displayName: 'Suite-5' }) }))
  const quota = await inTenant(() => prisma.quotaPool.create({ data: ownedByTenant({
    matchId: match.id, name: 'test-quota', displayName: 'Test quota', totalAllocation: 10,
    quotaAllocations: { create: { ticketCategoryId: category.id, allocatedQuantity: 10 } },
  }) }))
  const organisation = await inTenant(() => prisma.organisation.create({ data: ownedByTenant({
    name: 'Test organisation ' + key, category: 'OTHER', quotaPoolId: quota.id,
  }) }))
  const requester = await inTenant(() => prisma.requester.create({ data: ownedByTenant({
    fullName: 'Synthetic requester ' + key, mobileNumber: '+919000000001', requesterCategory: 'OTHER', organisationId: organisation.id,
  }) }))
  const pool = await inTenant(() => prisma.inventoryPool.create({ data: ownedByTenant({
    matchId: match.id, ticketCategoryId: category.id, standName: 'Suite-5', totalQuantity: stock, availableQuantity: stock,
  }) }))
  await inTenant(() => prisma.approvalWorkflow.create({ data: ownedByTenant({
    matchId: match.id, name: 'Test workflow', isDefault: true,
    steps: { create: { stepOrder: 1, name: 'Final approval', approverUserId: approverId } },
  }) }))
  return { match, category, quota, requester, pool }
}

type Fixture = Awaited<ReturnType<typeof createFixture>>

async function submitRequest(page: Page, fixture: Fixture, quantity = 5, explicitType?: 'COMPLIMENTARY' | 'PURCHASE') {
  await page.goto('/requests/new')
  await page.getByRole('combobox', { name: /^Match\s*\*?$/ }).selectOption(fixture.match.id)
  await page.getByRole('combobox', { name: /^Requester\s*\*?$/ }).selectOption(fixture.requester.id)
  await page.getByRole('combobox', { name: /^Category 1\s*\*?$/ }).selectOption(fixture.category.id)
  await page.getByRole('spinbutton', { name: /^Quantity\s*\*?$/ }).fill(String(quantity))
  const type = page.getByRole('combobox', { name: /^Ticket type/ })
  if (explicitType) await type.selectOption(explicitType)
  else await expect(type.locator('option:checked')).toContainText('From inventory')
  await page.getByRole('button', { name: 'Submit request' }).click()
  await expect(page).toHaveURL(/\/requests\/(?!new)[^/?]+$/)
  const id = new URL(page.url()).pathname.split('/').pop()!
  return inTenant(() => prisma.request.findUniqueOrThrow({ where: { id } }))
}

async function decide(page: Page, requestNumber: string, requestedQuantity = 5) {
  await page.goto('/approvals')
  await page.getByLabel('Filter approval steps on this page').fill(requestNumber)
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Approve request' })
  const quantity = dialog.getByRole('spinbutton', { name: 'Suite-5' })
  await expect(quantity).toHaveValue(String(requestedQuantity))
  await expect(quantity).not.toBeEditable()
  await dialog.getByLabel(/^Remarks\b/).fill('Verified by the browser test')
  // The dialog scrolls inside itself (max-h-[90vh] overflow-y-auto); on a 720px-high viewport the
  // footer sits below the fold, so bring it into the dialog's scroll port before clicking, as the
  // short-laptop scenario below does for its own save button.
  const confirm = dialog.getByRole('button', { name: 'Approve request', exact: true })
  await confirm.scrollIntoViewIfNeeded()
  await confirm.click()
  return dialog
}

async function approve(page: Page, request: Awaited<ReturnType<typeof submitRequest>>) {
  const dialog = await decide(page, request.requestNumber, request.totalRequested)
  await expect(dialog).toBeHidden()
  return inTenant(() => prisma.allocation.findFirstOrThrow({ where: { requestId: request.id }, include: { items: true } }))
}

async function expectBalances(fixture: Fixture, available: number, allocated: number, issued: number, consumed: number) {
  expect(await inTenant(() => prisma.inventoryPool.findUniqueOrThrow({ where: { id: fixture.pool.id } }))).toMatchObject({
    availableQuantity: available, allocatedQuantity: allocated, issuedQuantity: issued,
  })
  expect(await inTenant(() => prisma.quotaPool.findUniqueOrThrow({ where: { id: fixture.quota.id } }))).toMatchObject({ consumedQuantity: consumed })
  expect(await inTenant(() => prisma.quotaAllocation.findUniqueOrThrow({ where: { quotaPoolId_ticketCategoryId: {
    quotaPoolId: fixture.quota.id, ticketCategoryId: fixture.category.id,
  } } }))).toMatchObject({ consumedQuantity: consumed })
}

test('submitting a request leaves inventory and quota available', async ({ page }) => {
  const fixture = await createFixture()
  const request = await submitRequest(page, fixture)
  expect(request).toMatchObject({ status: 'UNDER_REVIEW', totalRequested: 5, totalAllocated: 0 })
  expect(await inTenant(() => prisma.allocation.count({ where: { requestId: request.id } }))).toBe(0)
  await expectBalances(fixture, 10, 0, 0, 0)
})

test('final approval creates a confirmed allocation and consumes stock and quota', async ({ page }) => {
  const fixture = await createFixture()
  const request = await submitRequest(page, fixture)
  const allocation = await approve(page, request)
  expect(allocation).toMatchObject({ status: 'CONFIRMED', totalQuantity: 5 })
  expect(await inTenant(() => prisma.request.findUniqueOrThrow({ where: { id: request.id } }))).toMatchObject({
    status: 'APPROVED', fulfilmentStatus: 'ALLOCATED', totalApproved: 5, totalAllocated: 5,
  })
  await page.goto('/allocations')
  const article = page.getByRole('article').filter({ hasText: request.requestNumber })
  await expect(article.getByText('Confirmed', { exact: true }).first()).toBeVisible()
  await expectBalances(fixture, 5, 5, 0, 5)
})

test('partial issuance leaves available stock and quota unchanged', async ({ page }) => {
  const fixture = await createFixture()
  const request = await submitRequest(page, fixture)
  const allocation = await approve(page, request)
  await page.goto('/distribution')
  await page.getByRole('button', { name: 'Issue tickets', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Issue tickets' })
  await dialog.getByLabel('Confirmed allocation item').selectOption(allocation.items[0].id)
  await dialog.getByLabel('Quantity').fill('2')
  await dialog.getByLabel('Recipient name').fill('Synthetic collector')
  await dialog.getByRole('button', { name: 'Issue tickets' }).click()
  await expect(dialog).toBeHidden()
  const issuance = await inTenant(() => prisma.ticketIssuance.findFirstOrThrow({ where: { allocationItemId: allocation.items[0].id } }))
  expect(issuance.quantity).toBe(2)
  expect(await inTenant(() => prisma.request.findUniqueOrThrow({ where: { id: request.id } }))).toMatchObject({
    totalIssued: 2, fulfilmentStatus: 'PARTIALLY_ISSUED',
  })
  await expectBalances(fixture, 5, 5, 2, 5)
  await page.goto('/reports')
  await page.getByRole('combobox', { name: 'Match', exact: true }).selectOption(fixture.match.id)
  const view = page.getByRole('combobox', { name: 'Report', exact: true })
  await view.selectOption('pools')
  const pool = page.getByRole('row').filter({ hasText: fixture.match.title })
  await expect(pool.getByRole('cell').nth(13)).toHaveText('5')
  await expect(pool.getByRole('cell').nth(15)).toHaveText('3')
  await expect(pool.getByRole('cell').nth(16)).toHaveText('2')
  await view.selectOption('allocations')
  const allocationRow = page.getByRole('row').filter({ hasText: request.requestNumber })
  await expect(allocationRow.getByRole('cell').first()).toHaveText(fixture.requester.fullName)
  await expect(allocationRow).not.toContainText('AUTO-')
  await expect(allocationRow.getByRole('cell').nth(7)).toHaveText('5')
  await expect(allocationRow.getByRole('cell').nth(8)).toHaveText('2')
  await view.selectOption('issuances')
  const issuedRow = page.getByRole('row').filter({ hasText: issuance.issuanceNumber })
  await expect(issuedRow).toContainText(request.requestNumber)
  await expect(issuedRow.getByRole('cell').nth(9)).toHaveText('2')
})

test('cancelling an unissued allocation releases inventory and quota', async ({ page }) => {
  const fixture = await createFixture()
  const request = await submitRequest(page, fixture)
  await approve(page, request)
  await expectBalances(fixture, 5, 5, 0, 5)
  await page.goto('/allocations')
  const article = page.getByRole('article').filter({ hasText: request.requestNumber })
  await expect(article.getByRole('heading').first()).toHaveText(fixture.requester.fullName)
  await expect(article).not.toContainText('AUTO-')
  await article.getByRole('button', { name: 'Cancel allocation' }).click()
  const dialog = page.getByRole('dialog', { name: 'Cancel allocation' })
  await expect(dialog).toHaveAccessibleDescription(
    `Cancel the allocation for ${fixture.requester.fullName} (${request.requestNumber}) and release its tickets and quota. This also cancels the request.`,
  )
  await expect(dialog).not.toContainText('AUTO-')
  await dialog.getByLabel('Reason').fill('Synthetic cancellation')
  await dialog.getByRole('button', { name: 'Cancel allocation' }).click()
  await expect(dialog).toBeHidden()
  await expect(article.getByText('Cancelled', { exact: true })).toBeVisible()
  expect(await inTenant(() => prisma.request.findUniqueOrThrow({ where: { id: request.id } }))).toMatchObject({
    status: 'CANCELLED', totalAllocated: 0,
  })
  await expectBalances(fixture, 10, 0, 0, 0)
})

test('insufficient stock is shown in the approval dialog without committing anything', async ({ page }) => {
  const fixture = await createFixture(2)
  const request = await submitRequest(page, fixture)
  const dialog = await decide(page, request.requestNumber)
  await expect(dialog.getByText(/shortage 3/i)).toBeVisible()
  expect(await inTenant(() => prisma.request.findUniqueOrThrow({ where: { id: request.id } }))).toMatchObject({
    status: 'UNDER_REVIEW', totalApproved: 0, totalAllocated: 0,
  })
  expect(await inTenant(() => prisma.allocation.count({ where: { requestId: request.id } }))).toBe(0)
  await expectBalances(fixture, 2, 0, 0, 0)
})


test('revises a complimentary request to purchase before approving 25 eligible tickets', async ({ page }) => {
  const fixture = await createFixture(25)
  await inTenant(() => prisma.inventoryPool.update({ where: { id: fixture.pool.id }, data: { ticketPurpose: 'PURCHASE' } }))
  const original = await submitRequest(page, fixture, 2, 'COMPLIMENTARY')
  await page.goto('/approvals')
  await page.getByLabel('Filter approval steps on this page').fill(original.requestNumber)
  await page.getByRole('button', { name: 'Approve', exact: true }).click()
  await expect(page.getByText('Category stock before stand and quota checks: 0 Complimentary / 25 Purchase')).toBeVisible()
  await page.getByRole('button', { name: 'Revise request' }).click()
  const dialog = page.getByRole('dialog', { name: 'Revise requested tickets' })
  const types = dialog.getByRole('group', { name: 'Revised ticket type' })
  await expect(types.getByRole('radio', { name: 'Complimentary' })).toBeChecked()
  const purchase = types.getByRole('radio', { name: 'Purchase' })
  await expect(purchase).toBeVisible()
  await purchase.check()
  await expect(purchase).toBeChecked()
  await dialog.getByRole('spinbutton', { name: 'Suite-5' }).fill('25')
  await dialog.getByLabel(/^Revision reason/).fill('Confirmed purchase quantity')
  await dialog.getByRole('button', { name: 'Save revision' }).click()
  await expect(dialog).toBeHidden()
  const revised = await inTenant(() => prisma.request.findUniqueOrThrow({ where: { id: original.id } }))
  expect(revised).toMatchObject({ totalRequested: 25, preferredType: 'PURCHASE', totalApproved: 0 })
  await expectBalances(fixture, 25, 0, 0, 0)
  await approve(page, revised)
  await expectBalances(fixture, 0, 25, 0, 0)
  const match = encodeURIComponent(fixture.match.id)
  const [inventory, quotas, reports] = await Promise.all([
    page.request.get(`/api/inventory?matchId=${match}`),
    page.request.get(`/api/quotas?matchId=${match}`),
    page.request.get(`/api/reports?matchId=${match}`),
  ])
  for (const response of [inventory, quotas, reports]) await expect(response).toBeOK()
  expect((await inventory.json()).summary).toMatchObject({ total: 25, available: 0, allocated: 25, issued: 0 })
  expect(await quotas.json()).toMatchObject({
    totals: { allocation: 10, consumed: 0 },
    inventoryByCategory: [{ categoryId: fixture.category.id, purchase: 25, complimentary: 0, unclassified: 0 }],
  })
  expect(await reports.json()).toMatchObject({
    summary: { requested: 25, approved: 25, allocated: 25, issued: 0, available: 0, quotaConsumed: 0 },
    categories: [{ id: fixture.category.id, approved: 25, allocated: 25, issued: 0, available: 0 }],
  })

  await page.goto('/inventory')
  const poolRow = page.getByRole('row').filter({ hasText: fixture.match.title })
  await expect(poolRow.getByText('Purchase', { exact: true })).toBeVisible()
  await expect(poolRow.getByRole('cell')).toHaveText([
    /Suite-5/, /Suite-5/, /Purchase/, /.*/, '25', '0', '25', '0', '0', '0 / 0',
  ])

  await page.goto('/quotas')
  await page.getByRole('combobox', { name: 'Match', exact: true }).selectOption(fixture.match.id)
  const purposeRow = page.getByRole('row').filter({ hasText: fixture.match.title })
  await expect(purposeRow.getByRole('cell')).toHaveText([fixture.match.title, 'Suite-5', '0', '25', '0', '0 / 0', '0 / 0'])
  const quotaTotals = page.getByRole('region', { name: 'Quota totals' })
  for (const [label, value] of [['Total allocation', '10'], ['Consumed', '0'], ['Remaining', '10']]) {
    await expect(quotaTotals.getByText(label, { exact: true }).locator('+ p')).toHaveText(value)
  }

  await page.goto('/reports')
  await page.getByRole('combobox', { name: 'Match', exact: true }).selectOption(fixture.match.id)
  await page.getByLabel('Report', { exact: true }).selectOption({ label: 'Category fulfilment' })
  const reportRow = page.getByRole('row').filter({ has: page.getByRole('cell', { name: 'Suite-5', exact: true }) })
  await expect(reportRow.getByRole('cell')).toHaveText(['Suite-5', '25', '25', '25', '0', '0'])
  await expect(page.getByText('0 of 10 tickets', { exact: true })).toBeVisible()
})


test('Suite-5 purchase inventory supplies the request type through final approval', async ({ page }) => {
  const fixture = await createFixture(25)
  await inTenant(() => prisma.inventoryPool.update({ where: { id: fixture.pool.id }, data: { ticketPurpose: 'PURCHASE' } }))
  const request = await submitRequest(page, fixture, 25)
  expect(request.preferredType).toBe('PURCHASE')
  await approve(page, request)
  await expectBalances(fixture, 0, 25, 0, 0)
})


test('Mixed inventory keeps purchase and complimentary balances through issuance', async ({ page }) => {
  test.setTimeout(180_000)
  const fixture = await createFixture(10)
  // Independent applicants draw on the same pool and organisation quota.
  const applicant = (label: string, mobileNumber: string) => inTenant(() => prisma.requester.create({ data: ownedByTenant({
    fullName: label + ' ' + randomUUID(), requesterCategory: 'OTHER',
    mobileNumber, organisationId: fixture.requester.organisationId,
  }) }))
  const complimentaryApplicant = await applicant('Complimentary applicant', '+919000000002')
  const overflowApplicant = await applicant('Overflow applicant', '+919000000003')
  await inTenant(() => prisma.inventoryPool.update({ where: { id: fixture.pool.id }, data: {
    ticketPurpose: 'MIXED', complimentaryQuantity: 4, purchaseQuantity: 6,
  } }))
  for (const [type, quantity] of [['PURCHASE', 6], ['COMPLIMENTARY', 3]] as const) {
    const requester = type === 'PURCHASE' ? fixture.requester : complimentaryApplicant
    const request = await submitRequest(page, { ...fixture, requester }, quantity, type)
    const allocation = await approve(page, request)
    await page.goto('/distribution')
    await page.getByRole('button', { name: 'Issue tickets', exact: true }).click()
    const issue = page.getByRole('dialog', { name: 'Issue tickets' })
    await issue.getByLabel('Confirmed allocation item').selectOption(allocation.items[0].id)
    await issue.getByLabel('Quantity').fill('2')
    await issue.getByLabel('Recipient name').fill('Synthetic collector')
    await issue.getByRole('button', { name: 'Issue tickets' }).click()
    await expect(issue).toBeHidden()
  }
  await expectBalances(fixture, 1, 9, 4, 3)
  const expected = { complimentaryAvailable: 1, purchaseAvailable: 0, complimentaryIssued: 2, purchaseIssued: 2 }
  const query = '?matchId=' + fixture.match.id
  const inventory = await page.request.get('/api/inventory' + query)
  const quotas = await page.request.get('/api/quotas' + query)
  const reports = await page.request.get('/api/reports' + query + '&view=pools')
  expect((await inventory.json()).inventory[0].balances).toEqual(expected)
  expect((await quotas.json()).inventoryByCategory[0]).toMatchObject(expected)
  expect((await reports.json()).detail.rows[0].slice(-4)).toEqual([1, 0, 2, 2])
  const overflow = await submitRequest(page, { ...fixture, requester: overflowApplicant }, 1, 'PURCHASE')
  const dialog = await decide(page, overflow.requestNumber, 1)
  await expect(dialog.getByText(/shortage 1/)).toBeVisible()
  await expectBalances(fixture, 1, 9, 4, 3)
})

test('GOD Mode checkbox grants only the selected user full and partial approval without notes', async ({ page, browser, baseURL }) => {
  test.setTimeout(180_000)
  const designatedEmail = randomUUID() + '@example.test'
  const role = await asPlatform(() => prisma.role.findUniqueOrThrow({ where: { name: 'BROWSER_TESTER' } }))
  await page.goto('/admin/users')
  await page.getByRole('button', { name: 'New user' }).click()
  const create = page.getByRole('dialog', { name: 'Create user' })
  await create.getByLabel('Full name').fill('Designated approver')
  await create.getByLabel('Email').fill(designatedEmail)
  await create.getByLabel(/Temporary password/).fill(password)
  await create.getByLabel('Global role').selectOption(role.id)
  const checkbox = create.getByRole('checkbox', { name: /GOD Mode/ })
  await expect(checkbox).not.toBeChecked()
  await checkbox.check()
  await create.getByRole('button', { name: 'Create user' }).click()
  await expect(create).toBeHidden()
  const designated = await inTenant(() => prisma.user.findUniqueOrThrow({ where: { email: designatedEmail } }))

  const context = await browser.newContext({ baseURL })
  try {
    const approver = await context.newPage()
    await approver.goto('/login')
    await approver.getByLabel('Email').fill(designatedEmail)
    await approver.getByLabel('Password', { exact: true }).fill(password)
    await approver.getByRole('button', { name: 'Sign in' }).click()
    await expect(approver).toHaveURL(/\/dashboard/)
    for (const quantity of [5, 2]) {
      const fixture = await createFixture(10, designated.id)
      const request = await submitRequest(page, fixture, 5)
      await approver.goto('/approvals')
      await approver.getByLabel('Filter approval steps on this page').fill(request.requestNumber)
      if (quantity === 5) {
        await approver.getByRole('button', { name: 'Approve full (5)', exact: true }).click()
      } else {
        await approver.getByRole('button', { name: 'Partial', exact: true }).click()
        const partial = approver.getByRole('dialog', { name: 'Record partial approval' })
        await partial.getByRole('spinbutton', { name: 'Suite-5' }).fill('2')
        await partial.getByRole('button', { name: 'Record partial approval' }).click()
        await expect(partial).toBeHidden()
      }
      await expect.poll(() => inTenant(() => prisma.approvalDecision.count({ where: { requestId: request.id, decidedById: designated.id, approvedQty: quantity, remarks: '', confidentialRemarks: null } }))).toBe(1)
      await expectBalances(fixture, 10 - quantity, quantity, 0, quantity)
    }

    const fixture = await createFixture()
    const ordinary = await submitRequest(page, fixture, 5)
    await page.goto('/approvals')
    await page.getByLabel('Filter approval steps on this page').fill(ordinary.requestNumber)
    await expect(page.getByRole('button', { name: 'Approve', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /Approve full/ })).toHaveCount(0)
    const step = await inTenant(() => prisma.approvalStep.findFirstOrThrow({ where: { requestId: ordinary.id } }))
    const item = await inTenant(() => prisma.requestItem.findFirstOrThrow({ where: { requestId: ordinary.id } }))
    for (const action of ['APPROVE', 'PARTIAL']) {
      const response = await page.request.post('/api/approvals', { data: {
        stepId: step.id, action, requestVersion: ordinary.version,
        items: [{ requestItemId: item.id, approvedQuantity: action === 'PARTIAL' ? 2 : 5 }],
      } })
      expect(response.status()).toBe(400)
    }
    await expectBalances(fixture, 10, 0, 0, 0)
  } finally {
    await context.close()
  }
})

test('C Stand shows its partial Mixed split across Inventory, Quotas and Reports', async ({ page }) => {
  const fixture = await createFixture(1706)
  await inTenant(() => prisma.ticketCategory.update({ where: { id: fixture.category.id }, data: { displayName: 'C Stand' } }))
  await inTenant(() => prisma.inventoryPool.update({ where: { id: fixture.pool.id }, data: {
    standName: 'C Stand', ticketPurpose: 'MIXED', complimentaryQuantity: 500, purchaseQuantity: 1187,
  } }))
  await page.goto('/inventory')
  const pool = page.getByRole('row').filter({ hasText: fixture.match.title })
  await expect(pool).toContainText('500 Complimentary / 1,187 Purchase / 19 unclassified')
  await page.goto('/quotas')
  await page.getByRole('combobox', { name: 'Match', exact: true }).selectOption(fixture.match.id)
  await expect(page.getByRole('row').filter({ hasText: fixture.match.title }).getByRole('cell')).toHaveText(
    [fixture.match.title, 'C Stand', '500', '1,187', '19', '500 / 1187', '0 / 0'])
  await page.goto('/reports')
  await page.getByRole('combobox', { name: 'Match', exact: true }).selectOption(fixture.match.id)
  await page.getByRole('combobox', { name: 'Report', exact: true }).selectOption('pools')
  const cells = page.getByRole('row').filter({ hasText: fixture.match.title }).getByRole('cell')
  await expect(cells.nth(10)).toHaveText('500')
  await expect(cells.nth(11)).toHaveText('1187')
  await expect(cells.nth(12)).toHaveText('19')
})

test(shortLaptopTest, async ({ page }) => {
  const fixture = await createFixture(28)
  await inTenant(() => prisma.inventoryPool.update({ where: { id: fixture.pool.id }, data: { standName: 'Suite-18' } }))
  await page.setViewportSize({ width: 1280, height: 600 })
  await page.goto('/inventory')
  await page.getByRole('button', { name: 'Edit inventory Suite-18', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Edit inventory pool' })
  await expect(dialog.getByRole('heading', { name: 'Edit inventory pool' })).toBeInViewport({ ratio: 1 })
  await expect(dialog).toBeInViewport({ ratio: 1 })
  await dialog.getByLabel('Notes').fill('Short laptop viewport verified')
  const save = dialog.getByRole('button', { name: 'Save changes' })
  await save.scrollIntoViewIfNeeded()
  await expect(save).toBeInViewport({ ratio: 1 })
  await save.click()
  await expect(dialog).toBeHidden()
  expect((await inTenant(() => prisma.inventoryPool.findUniqueOrThrow({ where: { id: fixture.pool.id } }))).notes).toBe('Short laptop viewport verified')
})

test('ACA Admin Obligations saves a valid edit and explains an over-capacity edit', async ({ page }) => {
  const { match, category, quota } = await createFixture(40)
  await inTenant(() => prisma.quotaPool.update({ where: { id: quota.id }, data: { displayName: 'ACA Admin Obligations' } }))
  await inTenant(() => prisma.ticketCategory.update({ where: { id: category.id }, data: { displayName: 'A Stand' } }))
  await inTenant(() => prisma.quotaPool.create({ data: ownedByTenant({
    matchId: match.id, name: 'other', displayName: 'Other pool', totalAllocation: 6,
    quotaAllocations: { create: { ticketCategoryId: category.id, allocatedQuantity: 6 } },
  }) }))
  await page.goto('/quotas')
  const edit = page.getByRole('button', { name: 'Edit quota ACA Admin Obligations', exact: true })
  const dialog = page.getByRole('dialog', { name: 'Edit quota pool' })
  const quantity = dialog.getByRole('spinbutton', { name: 'Quantity 1' })
  const save = dialog.getByRole('button', { name: 'Save changes' })
  await edit.click()
  await expect(dialog.getByRole('combobox', { name: 'Category 1' })).toHaveValue(category.id)
  await quantity.fill('34')
  await save.click()
  await expect(dialog).toBeHidden()
  await page.reload()
  await edit.click()
  await expect(quantity).toHaveValue('34')
  await expect(dialog.getByRole('combobox', { name: 'Category 1' })).toHaveValue(category.id)
  await quantity.fill('35')
  await save.click()
  await expect(dialog.getByRole('alert')).toHaveText('Allocated quantity for A Stand would exceed its inventory. Remaining capacity: 34')
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click()
  await page.reload()
  await edit.click()
  await expect(quantity).toHaveValue('34')
})

test('allocation lookup searches suite, box and requester and exports the filtered workbook', async ({ page }) => {
  test.setTimeout(240_000)
  const first = await createFixture()
  const second = await createFixture()
  await inTenant(() => prisma.inventoryPool.update({ where: { id: second.pool.id }, data: { standName: 'Hospitality Box 9' } }))
  const request = await submitRequest(page, first)
  await approve(page, request)
  const boxRequest = await submitRequest(page, second)
  await approve(page, boxRequest)
  await page.goto('/reports')
  await expect(page.getByLabel('Report', { exact: true })).toHaveValue('lookup')
  const input = page.getByLabel('Suite, box or requester name')
  const search = async (value: string) => {
    await input.fill(value)
    await page.getByRole('button', { name: 'Search', exact: true }).last().click()
  }
  await page.getByLabel('Suite, box, lounge or stand').selectOption('Suite-5')
  await search('suite-5')
  await expect(page.getByRole('row').filter({ hasText: request.requestNumber })).toBeVisible()
  await search('BOX 9')
  const row = page.getByRole('row').filter({ hasText: boxRequest.requestNumber })
  await expect(row).toContainText(second.requester.fullName)
  await expect(page.getByRole('row').filter({ hasText: request.requestNumber })).toHaveCount(0)
  await search(first.requester.fullName.toUpperCase())
  const expected = page.getByRole('row').filter({ hasText: request.requestNumber })
  await expect(expected.getByRole('cell').first()).toHaveText(first.requester.fullName)
  await expect(row).toHaveCount(0)
  const cells = await expected.getByRole('cell').allTextContents()
  const downloaded = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export Excel' }).click()
  const download = await downloaded
  expect(download.suggestedFilename()).toMatch(/\.xlsx$/)
  const workbook = new Workbook()
  await workbook.xlsx.readFile((await download.path())!)
  const sheet = workbook.worksheets[0]
  expect(sheet.rowCount).toBe(2)
  expect(sheet.getRow(2).getCell(1).value).toBe(first.requester.fullName)
  expect(sheet.getRow(2).getCell(3).value).toBe(request.requestNumber)
  expect(cells.slice(-3)).toEqual(['5', '0', '5'])
  expect([7, 8, 9].map(column => sheet.getRow(2).getCell(column).value)).toEqual([5, 0, 5])
  await page.getByLabel('Match', { exact: true }).selectOption(second.match.id)
  await expect(page.getByText('No active allocations match your search.')).toBeVisible()
})

test('suite, box and lounge dropdowns show the allocated requester and export matching Excel rows', async ({ page }) => {
  test.setTimeout(300_000)
  const cases = []
  for (const [index, category] of ['Suite-5', 'The Box -1', 'ACA Lounge'].entries()) {
    const fixture = await createFixture()
    const quantity = index + 2
    const request = await submitRequest(page, fixture, quantity)
    await approve(page, request)
    await inTenant(() => prisma.ticketCategory.update({ where: { id: fixture.category.id }, data: { displayName: category } }))
    cases.push({ category, quantity, matchId: fixture.match.id, requester: fixture.requester.fullName, request: request.requestNumber })
  }

  await page.goto('/reports')
  for (const view of ['lookup', 'allocations']) {
    await page.getByLabel('Report', { exact: true }).selectOption(view)
    for (const item of cases) {
      // Other browser scenarios can create Suite-5 allocations. Scope that case to its match.
      await page.getByLabel('Match', { exact: true }).selectOption(item.category === 'Suite-5' ? item.matchId : '')
      await page.getByLabel('Suite, box, lounge or stand').selectOption(item.category)
      const table = page.getByRole('table').filter({ has: page.getByRole('columnheader', { name: 'Allocated to', exact: true }) })
      const rows = table.locator('tbody tr')
      await expect(rows).toHaveCount(1)
      await expect(rows.first().getByRole('cell').first()).toHaveText(item.requester)
      await expect(rows.first()).toContainText(item.request)
      await expect(rows.first()).toContainText(item.category)
      await expect(rows.first()).not.toContainText('AUTO-')
      const headers = await table.getByRole('columnheader').allTextContents()
      const cells = await rows.first().getByRole('cell').allTextContents()
      expect(cells[headers.indexOf(view === 'lookup' ? 'Allocated' : 'Allocation quantity')]).toBe(String(item.quantity))
      const download = page.waitForEvent('download')
      await page.getByRole('button', { name: 'Export Excel' }).click()
      const workbook = new Workbook()
      await workbook.xlsx.readFile((await (await download).path())!)
      const sheet = workbook.worksheets[0]
      expect(sheet.rowCount).toBe(2)
      expect(headers.map((_, i) => sheet.getRow(1).getCell(i + 1).text)).toEqual(headers)
      expect(headers.map((_, i) => sheet.getRow(2).getCell(i + 1).text || '—')).toEqual(cells)
    }
  }
})
