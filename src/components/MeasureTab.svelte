<script lang="ts">
  import { BANDS, bandLabel } from '../lib/bands'
  import { askName, askToDelete } from '../lib/dialog.svelte'
  import { distance, roomNameAt } from '../lib/geometry'
  import { newId } from '../lib/id'
  import { formatValue } from '../lib/metrics'
  import { SpeedTestError, startSpeedTest, type RunningTest } from '../lib/speedtest'
  import { newSetup, store } from '../lib/store.svelte'
  import type { Band, Point, Reading, Sample } from '../lib/types'
  import FloorPlan from './FloorPlan.svelte'
  import FloorTabs from './FloorTabs.svelte'
  import MeasurementDialog from './MeasurementDialog.svelte'
  import NumberField from './NumberField.svelte'
  import SetupSwitch from './SetupSwitch.svelte'

  let { setupId = $bindable() }: { setupId: string } = $props()

  /** Tapping this close to a hollow dot reuses its exact position. */
  const SNAP_M = 0.7
  const SAME_SPOT_M = 0.3
  /** Tapping this close to a solid dot opens it. */
  const HIT_PX = 14

  let floorId = $state(store.home.floors[0]!.id)
  let spot = $state<Point>()
  let openedId = $state<string>()
  let retestedId = $state<string>()
  let placingRouter = $state(false)
  let signal = $state<number | null>()
  /** Stays as it was for the last test, until the user changes it. */
  let band = $state<Band | ''>(store.home.samples.at(-1)?.band ?? '')
  let running = $state<{ test: RunningTest; target: 'spot' | 'wired' }>()
  let progress = $state<Reading>({})
  let message = $state<{ tone: 'success' | 'error'; text: string }>()

  const home = $derived(store.home)
  const setup = $derived(home.setups.find((s) => s.id === setupId) ?? home.setups[0]!)
  const options = $derived(
    home.setups.map(({ id, name }) => {
      const spots = home.samples.filter((s) => s.setupId === id).length
      return { id, name, detail: `${spots || 'No'} ${spots === 1 ? 'spot' : 'spots'}` }
    }),
  )
  const floor = $derived(home.floors.find((f) => f.id === floorId) ?? home.floors[0]!)
  const here = $derived(home.samples.filter((s) => s.floorId === floor.id))
  const ofSetup = $derived(here.filter((s) => s.setupId === setup.id))
  const isMine = (s: Sample) => s.setupId === setup.id && (s.band ?? '') === band
  const mine = $derived(here.filter(isMine))
  const todo = $derived(
    here
      .filter((s) => !isMine(s))
      .filter((s, i, all) => all.findIndex((o) => distance(o, s) < SAME_SPOT_M) === i)
      .filter((s) => !mine.some((m) => distance(m, s) < SAME_SPOT_M)),
  )
  const opened = $derived(ofSetup.find((s) => s.id === openedId))
  /** The measurement that the next result replaces. */
  const retested = $derived(spot && mine.find((s) => s.id === retestedId))
  const router = $derived(setup.router?.floorId === floor.id ? setup.router : undefined)

  let plan: FloorPlan
  let spotCard: HTMLElement

  const place = (p: Point) => roomNameAt(floor, p) ?? 'Outside any room'

  const speeds = (s: Sample) =>
    s.down === 0
      ? 'No connection'
      : `${formatValue(s.down, 'down')} down, ${formatValue(s.up, 'up')} up`

  function onCellular(): boolean {
    const { connection } = navigator as Navigator & { connection?: { type?: string } }
    return connection?.type === 'cellular'
  }

  function tap(p: Point) {
    if (placingRouter) {
      setup.router = { floorId: floor.id, x: p.x, y: p.y }
      placingRouter = false
      return
    }
    if (running) return
    const nearest = [...mine, ...todo]
      .toSorted((a, b) => distance(a, p) - distance(b, p))
      .find((s) => distance(s, p) < (isMine(s) ? HIT_PX * plan.pixelSize() : SNAP_M))
    if (nearest && isMine(nearest)) {
      openedId = nearest.id
      return
    }
    spot = nearest ? { x: nearest.x, y: nearest.y } : p
    retestedId = undefined
    message = undefined
  }

  function retest(sample: Sample) {
    band = sample.band ?? ''
    spot = { x: sample.x, y: sample.y }
    retestedId = sample.id
    spotCard.scrollIntoView({ block: 'nearest' })
    run('spot')
  }

  const remove = (id: string | undefined) =>
    (home.samples = home.samples.filter((s) => s.id !== id))

  function record(
    p: Point,
    target: { setupId: string; floorId: string },
    reading: Reading,
    replacedId: string | undefined,
  ) {
    const extra: Partial<Sample> = {}
    if (typeof signal === 'number') extra.signal = -Math.abs(signal)
    if (band) extra.band = band
    remove(replacedId)
    home.samples.push({
      id: newId(),
      ...target,
      x: p.x,
      y: p.y,
      at: new Date().toISOString(),
      ...reading,
      ...extra,
    })
    signal = undefined
    spot = undefined
  }

  async function run(target: 'spot' | 'wired') {
    if (target === 'spot' && onCellular()) {
      message = {
        tone: 'error',
        text: 'This phone is on mobile data. Turn mobile data off so that the test measures Wi-Fi.',
      }
      return
    }
    const p = spot && { ...spot }
    const testedSetup = setup
    const replacedId = retested?.id
    const ids = { setupId: setup.id, floorId: floor.id }
    message = undefined
    progress = {}
    const test = startSpeedTest((reading) => (progress = reading))
    running = { test, target }
    try {
      const reading = await test.result
      if (target === 'wired') {
        testedSetup.wiredDown = reading.down
        testedSetup.wiredUp = reading.up
        message = { tone: 'success', text: 'Wired speed saved.' }
      } else if (p) {
        record(p, ids, reading, replacedId)
        message = {
          tone: 'success',
          text: `Saved: ${formatValue(reading.down, 'down')} down, ${formatValue(reading.up, 'up')} up.`,
        }
      }
    } catch (error) {
      const text = error instanceof SpeedTestError ? error.message : 'The test failed. Try again.'
      message = { tone: 'error', text }
    } finally {
      running = undefined
    }
  }

  function markDead() {
    if (!spot) return
    record(spot, { setupId: setup.id, floorId: floor.id }, { down: 0, up: 0 }, retested?.id)
    message = { tone: 'success', text: 'Saved as a spot with no connection.' }
  }

  async function addSetup() {
    const name = await askName(
      'Label the new setup, such as “Channel 36” or “Box in the hall”',
      'Create setup',
      '',
      'Label',
    )
    if (!name) return
    const added = newSetup(name, setup)
    home.setups.push(added)
    setupId = added.id
  }

  async function deleteSetup() {
    const { id, name } = setup
    const count = home.samples.filter((s) => s.setupId === id).length
    if (!(await askToDelete(`Delete “${name}”?`, `This also deletes its ${count} measurements.`)))
      return
    home.samples = home.samples.filter((s) => s.setupId !== id)
    home.setups = home.setups.filter((s) => s.id !== id)
    setupId = home.setups[0]!.id
  }
</script>

{#snippet live()}
  <dl class="grid grid-cols-2 gap-3" aria-label="Test in progress">
    {#each [['Download', formatValue(progress.down, 'down')], ['Upload', formatValue(progress.up, 'up')], ['Latency', formatValue(progress.latency, 'latency')], ['When busy', formatValue(progress.loaded, 'loaded')]] as [name, value] (name)}
      <div class="bg-base-200 rounded-box px-3 py-2">
        <dt class="stat-title">{name}</dt>
        <dd class="stat-value text-xl">{value}</dd>
      </div>
    {/each}
  </dl>
  <div class="card-actions">
    <button class="btn" onclick={() => running?.test.cancel()}>
      <span class="loading loading-spinner loading-sm"></span>
      Cancel test
    </button>
  </div>
{/snippet}

<section class="card card-border bg-base-100" aria-label="Setups">
  <div class="card-body gap-2 p-2 sm:flex-row sm:items-center">
    <SetupSwitch {options} disabled={!!running} bind:selected={setupId} />
    <button class="btn m-1 shrink-0" onclick={addSetup} disabled={!!running}>New setup</button>
  </div>
</section>

<div class="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
  <section class="card card-border bg-base-100">
    <div class="card-body gap-4">
      <FloorTabs
        floors={home.floors}
        bind:selected={
          () => floor.id,
          (id) => {
            floorId = id
            spot = undefined
          }
        }
      />
      <fieldset class="flex flex-wrap items-center gap-x-3 gap-y-2" disabled={!!running}>
        <legend class="sr-only">Wi-Fi band this device is connected to</legend>
        <span aria-hidden="true">Wi-Fi band</span>
        <div class="tabs tabs-box w-fit">
          {#each BANDS as value (value)}
            <input
              type="radio"
              class="tab"
              name="band"
              aria-label={bandLabel(value)}
              {value}
              bind:group={band}
            />
          {/each}
          <input
            type="radio"
            class="tab"
            name="band"
            aria-label="Not sure"
            value=""
            bind:group={band}
          />
        </div>
      </fieldset>
      <p class="muted">
        {#if placingRouter}
          Tap where the router stands.
        {:else}
          Choose the band you are connected to. Go to a spot, tap it on the plan, then start the test
          and stay still.
          {#if todo.length}
            Hollow dots were measured with another setup or band: repeat them to compare.
          {/if}
          {#if mine.length}Tap a solid dot to test it again or delete it.{/if}
        {/if}
      </p>
      <FloorPlan
        bind:this={plan}
        {floor}
        label="{floor.name}, tap to choose a spot"
        {router}
        cursor="crosshair"
        ontap={tap}
      >
        {#snippet children(px)}
          {#each todo as s (s.id)}
            <circle class="todo" cx={s.x} cy={s.y} r={6 * px} stroke-width={2 * px} />
          {/each}
          {#each mine as s (s.id)}
            <circle class="done" cx={s.x} cy={s.y} r={6 * px} stroke-width={2 * px}>
              <title>{place(s)}: {formatValue(s.down, 'down')}</title>
            </circle>
          {/each}
          {#if spot}
            <circle class="target" cx={spot.x} cy={spot.y} r={16 * px} stroke-width={2 * px} />
            <circle class="done" cx={spot.x} cy={spot.y} r={6 * px} stroke-width={2 * px} />
          {/if}
        {/snippet}
      </FloorPlan>
    </div>
  </section>

  <div class="grid grid-cols-1 gap-4">
    <section class="card card-border bg-base-100" aria-live="polite" bind:this={spotCard}>
      <div class="card-body gap-4">
        <h2 class="card-title">{spot ? place(spot) : 'Choose a spot'}</h2>
        {#if running?.target === 'spot'}
          {@render live()}
        {:else if spot}
          {#if retested}
            <p class="muted">The new result replaces the one of this spot: {speeds(retested)}.</p>
          {/if}
          <div class="card-actions">
            <button class="btn btn-primary" disabled={!!running} onclick={() => run('spot')}>
              Start test
            </button>
            <button class="btn" disabled={!!running} onclick={markDead}>No connection here</button>
          </div>
          <details class="collapse-arrow bg-base-200 collapse">
            <summary class="collapse-title text-sm">Add signal (optional)</summary>
            <div class="collapse-content grid gap-4">
              <p class="muted">
                Browsers cannot read it. On a Mac, Option-click the Wi-Fi icon. On Windows, run
                “netsh wlan show interfaces”. On Linux, run “nmcli dev wifi”. On Android, use a
                Wi-Fi analyser app.
              </p>
              <label class="floating-label">
                <input
                  type="number"
                  class="input w-full"
                  min="-100"
                  max="-10"
                  placeholder="Signal (dBm)"
                  bind:value={signal}
                />
                <span>Signal (dBm)</span>
              </label>
            </div>
          </details>
        {:else}
          <p class="muted">
            Use the same phone or laptop for every test. Turn off mobile data and any VPN. A test
            can use up to about 250 MB on a fast line.
          </p>
        {/if}
        {#if message}
          <p
            role="status"
            class={['alert alert-soft', message.tone === 'error' ? 'alert-error' : 'alert-success']}
          >
            {message.text}
          </p>
        {/if}
      </div>
    </section>

    <section class="card card-border bg-base-100">
      <div class="card-body gap-4">
        <h2 class="card-title">About setup {home.setups.indexOf(setup) + 1}</h2>
        <label class="floating-label">
          <input class="input w-full" placeholder="Label" bind:value={setup.name} />
          <span>Label</span>
        </label>
        <div class="card-actions">
          <button
            class="btn"
            aria-pressed={placingRouter}
            onclick={() => (placingRouter = !placingRouter)}
          >
            {setup.router ? 'Move router' : 'Place router'}
          </button>
          {#if home.setups.length > 1}
            <button class="btn btn-ghost text-error" disabled={!!running} onclick={deleteSetup}>
              Delete setup
            </button>
          {/if}
        </div>
      </div>
    </section>

    <section class="card card-border bg-base-100">
      <div class="card-body gap-4">
        <h2 class="card-title">Wired speed</h2>
        <p class="muted">
          Test from a computer plugged into the router by cable, or type a result. It separates a
          slow line from slow Wi-Fi.
        </p>
        <div class="grid grid-cols-2 gap-3">
          <NumberField
            label="Down (Mbps)"
            min={0}
            max={100_000}
            optional
            value={setup.wiredDown}
            onchange={(v) => (setup.wiredDown = v)}
          />
          <NumberField
            label="Up (Mbps)"
            min={0}
            max={100_000}
            optional
            value={setup.wiredUp}
            onchange={(v) => (setup.wiredUp = v)}
          />
        </div>
        {#if running?.target === 'wired'}
          {@render live()}
        {:else}
          <div class="card-actions">
            <button class="btn" disabled={!!running} onclick={() => run('wired')}>
              Test this device’s cable
            </button>
          </div>
        {/if}
      </div>
    </section>

    {#if ofSetup.length}
      <section class="card card-border bg-base-100">
        <div class="card-body gap-2 px-2">
          <h2 class="card-title px-4">Measured on this floor ({ofSetup.length})</h2>
          <ul class="list max-h-80 overflow-y-auto">
            {#each ofSetup.toReversed() as s (s.id)}
              <li class="list-row items-center py-2">
                <div class="list-col-grow">
                  <div class="flex flex-wrap items-center gap-2">
                    {place(s)}
                    {#if s.band}<span class="badge badge-sm">{bandLabel(s.band)}</span>{/if}
                  </div>
                  <div class="muted">{speeds(s)}</div>
                </div>
                <button
                  class="btn btn-sm"
                  aria-label="Edit the measurement in {place(s)}"
                  disabled={!!running}
                  onclick={() => (openedId = s.id)}
                >
                  Edit
                </button>
              </li>
            {/each}
          </ul>
        </div>
      </section>
    {/if}
  </div>
</div>

{#if opened}
  {const sample = $derived(opened)}
  <MeasurementDialog
    {sample}
    place={place(sample)}
    bind:band={
      () => sample.band ?? '',
      (value) => {
        if (value) sample.band = value
        else delete sample.band
      }
    }
    onretest={() => retest(sample)}
    ondelete={() => remove(sample.id)}
    onclose={() => (openedId = undefined)}
  />
{/if}

<style>
  .todo {
    fill: var(--color-base-100);
    stroke: var(--plan-wall);
  }
  .done {
    fill: var(--color-primary);
    stroke: var(--color-base-100);
    cursor: pointer;
  }
  .target {
    fill: var(--color-primary);
    fill-opacity: 0.15;
    stroke: var(--color-primary);
  }
</style>
