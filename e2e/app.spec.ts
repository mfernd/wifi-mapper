import { expect, test, type Page } from '@playwright/test'

test.setTimeout(120_000)

const pace = (page: Page, mbps: number) =>
  page.request.get(`http://localhost:4199/pace?mbps=${mbps}`)

async function manage(page: Page, item: string) {
  await page.getByText('Manage', { exact: true }).click()
  await page.getByRole('button', { name: item }).click()
}

const pickSetup = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Setup', exact: true }).getByText(name, { exact: true }).click()

async function tapPlan(page: Page, fx: number, fy: number) {
  const plan = page.locator('svg[role=group]').first()
  const box = (await plan.boundingBox())!
  await plan.click({ position: { x: box.width * fx, y: box.height * fy } })
}

async function dragPlan(page: Page, from: [number, number], to: [number, number]) {
  const plan = page.locator('svg[role=group]').first()
  await plan.scrollIntoViewIfNeeded()
  const box = (await plan.boundingBox())!
  await page.mouse.move(box.x + box.width * from[0], box.y + box.height * from[1])
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * to[0], box.y + box.height * to[1], { steps: 5 })
  await page.mouse.up()
}

test('draws, measures two setups and compares them', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')

  await dragPlan(page, [0.03, 0.03], [0.5, 0.6])
  await page.getByLabel('Name').first().fill('Living room')
  await page.getByRole('button', { name: 'Add a floor' }).click()
  await expect(page.getByRole('button', { name: 'Upstairs' })).toHaveAttribute(
    'aria-current',
    'true',
  )

  await page.getByRole('button', { name: '2. Measure' }).click()
  await page.getByRole('button', { name: 'Place router' }).click()
  await tapPlan(page, 0.1, 0.1)

  await pace(page, 20)
  await tapPlan(page, 0.3, 0.3)
  await expect(page.getByRole('heading', { name: 'Living room' })).toBeVisible()
  await page.getByRole('button', { name: 'Start test' }).click()
  await expect(page.getByText(/^Saved: (1\d|2\d)(\.\d)? Mbps down/)).toBeVisible({
    timeout: 60_000,
  })

  await page.getByRole('button', { name: 'New setup' }).click()
  await page.getByRole('dialog').getByLabel('Label').fill('New router')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('radio', { name: /New router/ })).toBeChecked()
  await pace(page, 80)
  await tapPlan(page, 0.32, 0.32)
  await page.getByRole('button', { name: 'Start test' }).click()
  await expect(page.getByRole('radio', { name: /Current setup/ })).toBeDisabled()
  await expect(page.getByText(/^Saved: ([6-9]\d) Mbps down/)).toBeVisible({ timeout: 60_000 })
  await expect(page.getByRole('radio', { name: /New router/ })).toHaveAccessibleName(/1 spot$/)
  await pickSetup(page, 'Current setup')
  await expect(page.getByRole('heading', { name: 'About setup 1' })).toBeVisible()

  await page.waitForTimeout(500)
  await page.reload()
  await expect(page.getByText('“New router” is better in 1 of 1 rooms')).toBeVisible()
  await expect(page.getByRole('cell', { name: /Mbps better$/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('explains rate limiting, and records dead spots', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: '2. Measure' }).click()
  await pace(page, 429)
  await tapPlan(page, 0.5, 0.5)
  await page.getByRole('button', { name: 'Start test' }).click()
  await expect(page.getByText(/Cloudflare is limiting tests/)).toBeVisible()
  await page.getByRole('button', { name: 'No connection here' }).click()
  await expect(page.getByText('Saved as a spot with no connection.')).toBeVisible()
})

test('shows the example and round-trips an export', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  await expect(page.getByText(/“New router” is better in/)).toBeVisible()
  const download = page.waitForEvent('download')
  await manage(page, 'Export to a file')
  await page.locator('header input[type=file]').setInputFiles(await (await download).path())
  await expect(page.locator('header option')).toHaveCount(3)
  await expect(page.getByRole('radio')).toHaveCount(3)
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBeLessThanOrEqual(0)
})

test('keeps the proportions of an imported plan, and allows clearing the wired speed', async ({
  page,
}) => {
  await page.goto('/')
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 200
    return canvas.toDataURL().split(',')[1]!
  })
  await page
    .getByLabel('Import a plan picture')
    .setInputFiles({ name: 'plan.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') })
  await page.getByLabel('Width (m)').fill('20')
  await page.getByLabel('Width (m)').press('Tab')
  const image = page.locator('svg image')
  await expect(image).toHaveAttribute('width', '20')
  await expect(image).toHaveAttribute('height', '10')

  await page.getByRole('button', { name: '2. Measure' }).click()
  const wired = page.getByLabel('Down (Mbps)')
  await wired.fill('900')
  await wired.press('Tab')
  await wired.fill('')
  await wired.press('Tab')
  const download = page.waitForEvent('download')
  await manage(page, 'Export to a file')
  await page.locator('header input[type=file]').setInputFiles(await (await download).path())
  await expect(page.locator('header option')).toHaveCount(2)
})

test('shows the levels in 3D, with the values of the table', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  await page.getByRole('button', { name: '1. Draw your home' }).click()
  const height = page.getByLabel('Level height (m)')
  await expect(height).toHaveValue('2.5')
  await height.fill('3')
  await height.press('Tab')

  await page.getByRole('button', { name: '3. Results' }).click()
  await page.getByRole('button', { name: '3D' }).click()
  const view = page.getByRole('img', { name: /^3D view of Example/ })
  await expect(view.locator('canvas')).toBeVisible()
  await expect(view.locator('.router-pin')).toBeVisible()
  const label = view.locator('.scene-label', { hasText: 'Kitchen' })
  const cells = page.getByRole('row', { name: /^Kitchen/ }).getByRole('cell', { name: /Mbps/ })
  const kitchen = (setup: number) =>
    cells
      .nth(setup - 1)
      .locator('span')
      .first()
      .textContent()
  await expect(label).toHaveText(`Kitchen${await kitchen(3)}`)
  await pickSetup(page, 'Current box')
  await expect(label).toHaveText(`Kitchen${await kitchen(1)}`)
  await page.getByRole('button', { name: 'Flat' }).click()
  await expect(view).toHaveCount(0)
  expect(errors).toEqual([])
})

test('switches between setups, and compares them with any other', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  await expect(heading('3. New router')).toBeVisible()
  await expect(heading('Change from 1. Current box')).toBeVisible()

  await pickSetup(page, 'Current box')
  await expect(heading('1. Current box')).toBeVisible()
  await expect(page.getByRole('heading', { name: /^Change from/ })).toHaveCount(0)

  await page.keyboard.press('ArrowRight')
  await expect(heading('2. Box in the hall')).toBeVisible()
  await page.getByLabel('Compared with').selectOption('3. New router')
  await expect(heading('Change from 3. New router')).toBeVisible()
  await expect(page.getByText(/“Box in the hall” is worse in/)).toBeVisible()
})

test('opens every screen after the connection is lost', async ({ page, context }) => {
  await page.goto('/')
  await page.waitForLoadState('networkidle')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'See an example' }).click()
  await expect(page.getByRole('heading', { name: 'Download by room' })).toBeVisible()
  await page.getByRole('button', { name: '2. Measure' }).click()
  await expect(page.getByRole('heading', { name: /^About setup/ })).toBeVisible()
})

test('opens the credits page and returns to a step', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Credits and privacy' }).click()
  await expect(page.getByText(/results stay in this browser/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'three.js' })).toBeVisible()
  await page.getByRole('button', { name: '1. Draw your home' }).click()
  await expect(page.getByText(/results stay in this browser/)).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Rooms' })).toBeVisible()
})

test('loads the example picture', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Try an example picture' }).click()
  const image = page.locator('svg image')
  await expect(image).toHaveAttribute('width', '11')
  await expect(image).toHaveAttribute('height', '8')
})

test('deletes a home only after confirmation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  const dialog = page.getByRole('dialog')
  await manage(page, 'Delete')
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(page.locator('header option')).toHaveCount(2)

  await manage(page, 'Delete')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(page.locator('header option')).toHaveCount(2)

  await manage(page, 'Delete')
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(page.locator('header option')).toHaveText(['My home'])
})
