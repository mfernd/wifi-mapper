import { readFile } from 'node:fs/promises'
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

/** Where a point of the plan, in metres, is on the screen. */
const onScreen = (page: Page, x: number, y: number) =>
  page
    .locator('svg[role=group]')
    .first()
    .evaluate(
      (svg: SVGSVGElement, [x, y]) => {
        const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()!)
        return { x: p.x, y: p.y }
      },
      [x, y] as const,
    )

type Metres = [x: number, y: number]

async function dragMetres(page: Page, from: Metres, to: Metres, button?: 'right') {
  await page.locator('svg[role=group]').first().scrollIntoViewIfNeeded()
  const start = await onScreen(page, ...from)
  const end = await onScreen(page, ...to)
  await page.mouse.move(start.x, start.y)
  await page.mouse.down({ button })
  await page.mouse.move(end.x, end.y, { steps: 5 })
  await page.mouse.up({ button })
}

const roomCard = (page: Page) =>
  page.locator('section').filter({ has: page.getByRole('heading', { name: 'Selected room' }) })

async function expectRoom(page: Page, room: Record<'left' | 'top' | 'width' | 'depth', number>) {
  const card = roomCard(page)
  await expect(card.getByLabel('From left (m)')).toHaveValue(String(room.left))
  await expect(card.getByLabel('From top (m)')).toHaveValue(String(room.top))
  await expect(card.getByLabel('Width (m)')).toHaveValue(String(room.width))
  await expect(card.getByLabel('Depth (m)')).toHaveValue(String(room.depth))
}

/** Checks that no wall is cut off by the edges of the plan. */
async function expectAllWallsShown(page: Page, count: number) {
  const plan = page.locator('svg[role=group]').first()
  await expect(plan.locator('.wall')).toHaveCount(count)
  await expect
    .poll(() =>
      plan.evaluate((svg) => {
        const outer = svg.getBoundingClientRect()
        return [...svg.querySelectorAll('.wall')].every((wall) => {
          const box = wall.getBoundingClientRect()
          return (
            box.left >= outer.left - 1 &&
            box.right <= outer.right + 1 &&
            box.top >= outer.top - 1 &&
            box.bottom <= outer.bottom + 1
          )
        })
      }),
    )
    .toBe(true)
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
  const height = page.getByLabel('Ceiling height (m)')
  const thickness = page.getByLabel('Floor thickness (m)')
  await expect(height).toHaveValue('2.5')
  await height.fill('3')
  await height.press('Tab')
  await expect(thickness).toHaveCount(0)
  await page.getByRole('button', { name: 'Upstairs' }).click()
  await expect(height).toHaveValue('2.5')
  await thickness.fill('0.43')
  await thickness.press('Tab')
  await expect(thickness).toHaveValue('0.43')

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

test('maps the best of several setups, and names the winner of each room', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  const best = page.getByRole('row', { name: /^Kitchen/ }).getByRole('cell').last()
  await expect(heading('Best of Current box, Box in the hall, and New router')).toBeVisible()
  await expect(best).toHaveText('New router')
  const note = (name: string) => page.locator('.note').getByText(name, { exact: true })
  await expect(note('New router').first()).toBeVisible()

  await page.getByRole('checkbox', { name: 'New router' }).uncheck()
  await expect(heading('Best of Current box and Box in the hall')).toBeVisible()
  await expect(best).toHaveText('Box in the hall')
  await expect(note('Box in the hall').first()).toBeVisible()
  await expect(note('New router')).toHaveCount(0)

  await page.getByRole('button', { name: '3D' }).click()
  await page.getByRole('button', { name: 'Best' }).click()
  const label = page.locator('.scene-label', { hasText: 'Kitchen' })
  await expect(label).toHaveText(/^Kitchen\d+ Mbps · Box in the hall$/)
  await page.getByRole('checkbox', { name: 'Box in the hall' }).uncheck()
  await expect(label).toHaveText(/^Kitchen\d+ Mbps · Current box$/)
  await expect(page.getByRole('checkbox', { name: 'Current box' })).toBeDisabled()
})

test('compares the bands of one setup, and shows the band of every measurement', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'See an example' }).click()
  const download = page.waitForEvent('download')
  await manage(page, 'Export to a file')
  const home = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  const [first, second] = home.setups
  home.name = 'Two bands'
  home.setups = [first]
  home.samples = home.samples
    .filter((s: { setupId: string }) => s.setupId === first.id || s.setupId === second.id)
    .map((s: { setupId: string }) => ({
      ...s,
      setupId: first.id,
      band: s.setupId === first.id ? '2.4' : '5',
    }))
  await page.locator('header input[type=file]').setInputFiles({
    name: 'two-bands.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(home)),
  })
  const heading = (name: string) => page.getByRole('heading', { name, exact: true })
  await page.getByRole('button', { name: '3. Results' }).click()
  await expect(heading('2. Current box 5 GHz')).toBeVisible()
  await expect(heading('Change from 1. Current box 2.4 GHz')).toBeVisible()
  await expect(heading('Best of Current box 2.4 GHz and Current box 5 GHz')).toBeVisible()

  await page.getByRole('button', { name: '2. Measure' }).click()
  await expect(page.getByRole('radio', { name: '5 GHz', exact: true })).toBeChecked()
  const edit = page.getByRole('button', { name: /^Edit the measurement/ })
  const tags = page.getByRole('listitem').locator('.badge')
  await expect(tags).toHaveCount(20)
  await expect(tags.first()).toHaveText('5 GHz')
  await expect(tags.last()).toHaveText('2.4 GHz')
  await expect(page.locator('circle.todo')).toHaveCount(0)
  await page.getByRole('radio', { name: '6 GHz', exact: true }).check()
  await expect(page.locator('circle.todo')).toHaveCount(10)

  await tapPlan(page, 0.5, 0.5)
  await page.getByRole('button', { name: 'No connection here' }).click()
  await expect(tags).toHaveCount(21)
  await expect(tags.first()).toHaveText('6 GHz')
  await page.getByRole('button', { name: '3. Results' }).click()
  await expect(page.getByRole('radio', { name: /Current box 6 GHz/ })).toBeVisible()

  await page.getByRole('button', { name: '2. Measure' }).click()
  await expect(page.getByRole('radio', { name: '6 GHz', exact: true })).toBeChecked()
  await edit.first().click()
  await page.getByRole('dialog').getByLabel('Wi-Fi band').selectOption('5 GHz')
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).first().click()
  await expect(tags.first()).toHaveText('5 GHz')
  await page.getByRole('button', { name: '3. Results' }).click()
  await expect(page.getByRole('radio', { name: /Current box 5 GHz/ })).toBeVisible()
  await expect(page.getByRole('radio', { name: /Current box 6 GHz/ })).toHaveCount(0)
})

test('opens a measured spot to test it again or delete it', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await page.getByRole('button', { name: '2. Measure' }).click()
  await page.getByRole('radio', { name: '5 GHz', exact: true }).check()
  await tapPlan(page, 0.5, 0.5)
  await page.getByRole('button', { name: 'No connection here' }).click()
  const dialog = page.getByRole('dialog')
  const spots = page.getByRole('listitem').filter({ hasText: '5 GHz' })
  await expect(spots).toHaveText([/No connection/])

  await pace(page, 80)
  await tapPlan(page, 0.51, 0.5)
  await expect(dialog.getByText('No connection')).toBeVisible()
  await dialog.getByRole('button', { name: 'Test again' }).click()
  await page.getByRole('button', { name: 'Cancel test' }).click()
  await expect(page.getByText('replaces the one of this spot: No connection.')).toBeVisible()
  await expect(spots).toHaveText([/No connection/])

  await page.getByRole('button', { name: 'Start test' }).click()
  await expect(page.getByText(/^Saved: ([6-9]\d) Mbps down/)).toBeVisible({ timeout: 60_000 })
  await expect(spots).toHaveText([/Mbps down/])
  await expect(page.locator('circle.done')).toHaveCount(1)

  await tapPlan(page, 0.5, 0.5)
  await expect(dialog.getByText('Download')).toBeVisible()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(spots).toHaveCount(0)
  await expect(page.locator('circle.done')).toHaveCount(0)
  await tapPlan(page, 0.5, 0.5)
  await expect(page.getByRole('button', { name: 'Start test' })).toBeVisible()
  expect(errors).toEqual([])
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

test('places the origin of a room by its corners, its position or a wall', async ({ page }) => {
  await page.goto('/')
  await dragMetres(page, [1, 1], [4, 3])
  await expectRoom(page, { left: 1, top: 1, width: 3, depth: 2 })

  await dragMetres(page, [1, 1], [2, 0.5])
  await expectRoom(page, { left: 2, top: 0.5, width: 2, depth: 2.5 })
  await dragMetres(page, [2, 3], [1, 4])
  await expectRoom(page, { left: 1, top: 0.5, width: 3, depth: 3.5 })

  await roomCard(page).getByLabel('From left (m)').fill('2.5')
  await roomCard(page).getByLabel('From top (m)').fill('1')
  await roomCard(page).getByLabel('From top (m)').press('Tab')
  await expectRoom(page, { left: 2.5, top: 1, width: 3, depth: 3.5 })

  // Just inside the right wall of the first room, which ends at 5.5 m.
  await dragMetres(page, [5.45, 3.5], [8, 5])
  await expectRoom(page, { left: 5.5, top: 3.5, width: 2.5, depth: 1.5 })
  await dragMetres(page, [4, 2], [5, 3])
  await expectRoom(page, { left: 3.5, top: 2, width: 3, depth: 3.5 })
})

test('shows, reaches and draws rooms outside the base map', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await dragMetres(page, [1, 1], [4, 3])
  await roomCard(page).getByLabel('Width (m)').fill('14')
  await roomCard(page).getByLabel('Width (m)').press('Tab')
  await expectAllWallsShown(page, 4)

  const showAll = page.getByRole('button', { name: 'Show all' })
  await expect(showAll).toBeDisabled()
  await page.getByRole('button', { name: 'Move map' }).click()
  const before = await onScreen(page, 5, 2)
  await dragMetres(page, [5, 2], [7, 4])
  const after = await onScreen(page, 3, 0)
  expect(after.x).toBeCloseTo(before.x, 0)
  expect(after.y).toBeCloseTo(before.y, 0)
  await expectRoom(page, { left: 1, top: 1, width: 14, depth: 2 })
  await page.getByRole('button', { name: 'Move map' }).click()

  await dragMetres(page, [5, 2], [6, 2], 'right')
  await expectRoom(page, { left: 1, top: 1, width: 14, depth: 2 })

  await showAll.click()
  await expect(showAll).toBeDisabled()
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom out' }).click()
  await dragMetres(page, [-3, -2], [-1, 2])
  await expectRoom(page, { left: -3, top: -2, width: 2, depth: 4 })
  await showAll.click()
  await expectAllWallsShown(page, 8)

  await page.getByRole('button', { name: '2. Measure' }).click()
  await expectAllWallsShown(page, 8)
  const spot = await onScreen(page, -2, -1)
  await page.mouse.click(spot.x, spot.y)
  await expect(page.getByRole('heading', { name: 'Room 2' })).toBeVisible()
  await page.getByRole('button', { name: 'No connection here' }).click()
  await page.getByRole('button', { name: '3. Results' }).click()
  await expectAllWallsShown(page, 8)
  expect(errors).toEqual([])
})

test('zooms around the pointer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Phones have no wheel')
  await page.goto('/')
  const { x, y } = await onScreen(page, 3, 2)
  await page.mouse.move(x, y)
  await page.mouse.wheel(0, -300)
  await expect(page.getByRole('button', { name: 'Show all' })).toBeEnabled()
  const same = await onScreen(page, 3, 2)
  expect(same.x).toBeCloseTo(x, 0)
  expect(same.y).toBeCloseTo(y, 0)
  const metre = (await onScreen(page, 4, 2)).x - same.x
  await page.getByRole('button', { name: 'Show all' }).click()
  await expect
    .poll(async () => (await onScreen(page, 4, 2)).x - (await onScreen(page, 3, 2)).x)
    .toBeLessThan(metre)
})

test('moves and zooms with two fingers without changing a room', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Needs a touch screen')
  await page.goto('/')
  await dragMetres(page, [1, 1], [5, 5])
  const a = await onScreen(page, 3, 2)
  const b = await onScreen(page, 3, 4)
  const browser = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', ...points: (typeof a)[]) =>
    browser.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map((p, id) => ({ ...p, id })),
    })

  await touch('touchStart', a)
  await touch('touchMove', { x: a.x + 40, y: a.y })
  await touch('touchStart', { x: a.x + 40, y: a.y }, b)
  const spread = 30
  for (let i = 1; i <= 5; i++) {
    const by = (spread * i) / 5
    await touch('touchMove', { x: a.x + 40, y: a.y - by }, { x: b.x, y: b.y + by })
  }
  await touch('touchEnd')

  await expect(page.getByRole('button', { name: 'Show all' })).toBeEnabled()
  await expectRoom(page, { left: 1, top: 1, width: 4, depth: 4 })
  const zoomed = (await onScreen(page, 3, 4)).y - (await onScreen(page, 3, 2)).y
  expect(zoomed).toBeGreaterThan((b.y - a.y) * 1.3)
})

test('places one wall at a time, against its neighbours or to the centimetre', async ({ page }) => {
  await page.goto('/')
  await dragMetres(page, [1, 1], [4, 3])
  await roomCard(page).getByLabel('Width (m)').fill('3.13')
  await roomCard(page).getByLabel('Width (m)').press('Tab')
  await dragMetres(page, [5, 4], [8, 6])
  await expectRoom(page, { left: 5, top: 4, width: 3, depth: 2 })

  // The first room ends at 4.13 m, which is on no step.
  await dragMetres(page, [5, 5], [4.17, 5.6])
  await expectRoom(page, { left: 4.13, top: 4, width: 3.87, depth: 2 })
  await dragMetres(page, [6.065, 4], [6.5, 3.04])
  await expectRoom(page, { left: 4.13, top: 3, width: 3.87, depth: 3 })

  // The left wall is on no step either, and stays there while the corner goes down.
  await dragMetres(page, [4.13, 6], [4.15, 7])
  await expectRoom(page, { left: 4.13, top: 3, width: 3.87, depth: 4 })

  // Drawing from that wall starts exactly on it.
  await page.getByRole('button', { name: 'Done' }).click()
  await dragMetres(page, [4.1, 5], [2, 6.5])
  await expectRoom(page, { left: 2, top: 5, width: 2.13, depth: 1.5 })

  await expect(page.getByText(/in steps of (10|25) cm/)).toBeVisible()
  await page.getByRole('button', { name: 'Move map' }).click()
  await dragMetres(page, [2, 5.75], [5, 4])
  await page.getByRole('button', { name: 'Move map' }).click()
  for (let i = 0; i < 12; i++) await page.getByRole('button', { name: 'Zoom in' }).click()
  await expect(page.getByText(/in steps of 1 cm/)).toBeVisible()
  await expect(page.getByText('Zoom in for finer steps')).toHaveCount(0)
  await dragMetres(page, [2, 5.75], [1.93, 5.75])
  await expectRoom(page, { left: 1.93, top: 5, width: 2.2, depth: 1.5 })
})

test('removes the wall between two rooms of one open space', async ({ page }) => {
  await page.goto('/')
  await dragMetres(page, [1, 1], [4, 3])
  await roomCard(page).getByLabel('Name').fill('Living room')
  await expect(roomCard(page).getByRole('group', { name: 'No wall with' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Done' }).click()
  await dragMetres(page, [4, 1.4], [7, 3])
  await roomCard(page).getByLabel('Name').fill('Kitchen')

  const walls = page.locator('svg .wall')
  const openings = page.locator('svg .opening')
  const open = roomCard(page).getByRole('checkbox', { name: 'Living room' })
  await expect(walls).toHaveCount(6)
  await expect(openings).toHaveCount(0)
  await open.check()
  await expect(openings).toHaveCount(1)

  await page.waitForTimeout(500)
  await page.reload()
  await page.getByRole('button', { name: '1. Draw your home' }).click()
  await expect(openings).toHaveCount(1)
  await page.getByRole('button', { name: 'Living room' }).click()
  const kitchen = roomCard(page).getByRole('checkbox', { name: 'Kitchen' })
  await expect(kitchen).toBeChecked()
  await kitchen.uncheck()
  await expect(openings).toHaveCount(0)
  await kitchen.check()

  await page.getByRole('button', { name: 'Delete room' }).click()
  await expect(openings).toHaveCount(0)
  await expect(walls).toHaveCount(4)
})
