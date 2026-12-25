<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity'
  import {
    bestInRoom,
    compare,
    diagnose,
    roomRowId,
    roomRows,
    rowChange,
    typicalRoom,
    type Finding,
    type RoomRow,
  } from '../lib/analysis'
  import { bandLabel, splitByBand } from '../lib/bands'
  import type { Scale } from '../lib/colour'
  import { distance, openSpaces, roomNameAt } from '../lib/geometry'
  import { renderHeat } from '../lib/heatmap'
  import { bestEstimate, estimate, heatPoints, isBeaten } from '../lib/interpolate'
  import {
    formatValue,
    METRIC_KEYS,
    metricDomain,
    METRICS,
    niceCeil,
    scaleMiddle,
    scalePosition,
    type Change,
    type MetricKey,
  } from '../lib/metrics'
  import type { Level } from '../lib/scene3d'
  import { setupTitle, store } from '../lib/store.svelte'
  import type { Floor, Setup } from '../lib/types'
  import HeatPlan, { type Marker } from './HeatPlan.svelte'
  import HomeView3D from './HomeView3D.svelte'
  import Legend from './Legend.svelte'
  import SetupSwitch from './SetupSwitch.svelte'

  const prefersDark = new MediaQuery('(prefers-color-scheme: dark)', false)
  const ICONS: Record<Finding['tone'], string> = { good: '✓', warning: '!', bad: '✕', info: 'i' }
  const BADGES: Record<Finding['tone'], string> = {
    good: 'badge-success',
    warning: 'badge-warning',
    bad: 'badge-error',
    info: 'badge-neutral',
  }
  /** Spots this close are the same one, measured with several setups. */
  const SAME_SPOT_M = 0.3
  const either = new Intl.ListFormat('en', { type: 'disjunction' })
  const both = new Intl.ListFormat('en', { type: 'conjunction' })
  const ARROWS: Record<Exclude<Change, 'same'>, string> = { better: '▲', worse: '▼' }

  /** Every band is a setup of its own here. */
  const home = $derived(splitByBand(store.home))
  const isMeasured = (setup: Setup) => home.samples.some((s) => s.setupId === setup.id)
  const { setups: initial } = splitByBand(store.home)

  let key = $state<MetricKey>('down')
  let shownId = $state((initial.findLast(isMeasured) ?? initial[0]!).id)
  let referenceId = $state((initial.find(isMeasured) ?? initial[0]!).id)

  /** Left out of the best map. */
  let excludedIds = $state<string[]>([])

  const metric = $derived(METRICS[key])
  const shown = $derived(home.setups.find((s) => s.id === shownId) ?? home.setups[0]!)
  const reference = $derived(home.setups.find((s) => s.id === referenceId) ?? home.setups[0]!)
  const compared = $derived(shown.id !== reference.id)
  const dark = $derived(prefersDark.current)
  const domain = $derived(metricDomain(home.samples, key))
  const limits = $derived(diagnose(home, shown))
  const rows = $derived(roomRows(home, key))
  const options = $derived(
    home.setups.map((setup) => {
      const { value, rooms } = typicalRoom(rows, setup)
      const coverage = rooms < rows.length ? `, ${rooms} of ${rows.length} rooms` : ''
      const detail = value === undefined ? 'Not measured' : formatValue(value, key) + coverage
      return { id: setup.id, name: setup.name, detail }
    }),
  )
  const measured = $derived(home.setups.filter(isMeasured))
  const combined = $derived(measured.filter((s) => !excludedIds.includes(s.id)))
  const samplesOf = (setup: Setup) => home.samples.filter((s) => s.setupId === setup.id)

  function heatOf(floor: Floor, setup: Setup) {
    const samples = samplesOf(setup)
    const points = heatPoints(floor, samples, key)
    const spaces = openSpaces(floor)
    const markers: Marker[] = samples.flatMap((s) => {
      const value = s[key]
      if (s.floorId !== floor.id || value === undefined) return []
      const room = roomNameAt(floor, s) ?? floor.name
      const band = s.band ? `, ${bandLabel(s.band)}` : ''
      return [{ id: s.id, x: s.x, y: s.y, value, detail: `${room}${band}, measured` }]
    })
    return {
      markers,
      valueAt: (p: { x: number; y: number }, room: string | undefined) =>
        estimate(p, spaces.get(room ?? ''), points),
    }
  }

  function changeOf(floor: Floor, from: Setup, to: Setup) {
    const a = heatOf(floor, from)
    const b = heatOf(floor, to)
    const valueAt: typeof a.valueAt = (p, room) => {
      const old = a.valueAt(p, room)
      const now = b.valueAt(p, room)
      return old === undefined || now === undefined ? undefined : now - old
    }
    const markers: Marker[] = b.markers.flatMap((m) => {
      const value = valueAt(m, roomNameAt(floor, m))
      return value === undefined
        ? []
        : [{ ...m, value, detail: m.detail.replace('measured', 'change') }]
    })
    return { markers, valueAt }
  }

  function bestOf(floor: Floor, setups: Setup[]) {
    const { higherIsBetter } = metric
    const points = setups.map((setup) => heatPoints(floor, samplesOf(setup), key))
    const spaces = openSpaces(floor)
    const bestFirst = setups
      .flatMap((setup, i) => {
        const others = points.filter((_, other) => other !== i)
        return heatOf(floor, setup)
          .markers.filter((m) => {
            const room = roomNameAt(floor, m)
            return !isBeaten({ ...m, room, space: spaces.get(room ?? '') }, others, key)
          })
          .map((m) => ({
            ...m,
            detail: m.detail.replace('measured', `measured with “${setup.name}”`),
          }))
      })
      .sort((a, b) => (higherIsBetter ? b.value - a.value : a.value - b.value))
    const markers: Marker[] = []
    for (const m of bestFirst) {
      if (!markers.some((better) => distance(better, m) < SAME_SPOT_M)) markers.push(m)
    }
    return {
      markers,
      valueAt: (p: { x: number; y: number }, room: string | undefined) =>
        bestEstimate(p, room, spaces.get(room ?? ''), points, higherIsBetter),
    }
  }

  const winnersIn = (row: RoomRow) =>
    either.format(bestInRoom(row, combined, key)?.setups.map((s) => s.name) ?? [])

  /** Shared by all setups, so that the change maps can be compared with each other. */
  const changeLimit = $derived.by(() => {
    const changes = home.setups.flatMap((setup) =>
      home.floors.flatMap((floor) =>
        changeOf(floor, reference, setup).markers.map((m) => Math.abs(m.value)),
      ),
    )
    const largest = Math.max(0, ...changes)
    return largest > 0 ? niceCeil(largest) : 1
  })
  const onScale = $derived((value: number) => scalePosition(value, domain, key))
  const onChangeScale = $derived(
    (value: number) => 0.5 + ((metric.higherIsBetter ? value : -value) / changeLimit) * 0.5,
  )
  const signed = (value: number) => `${value > 0 ? '+' : ''}${formatValue(value, key)}`
  /** The router, unless it is on another floor or the setups have it in different places. */
  function routerOn(floor: Floor, [first, ...others]: Setup[]) {
    const router = first?.router
    if (router?.floorId !== floor.id) return undefined
    const same = others.every(
      ({ router: r }) => r?.floorId === floor.id && distance(r, router) < SAME_SPOT_M,
    )
    return same ? router : undefined
  }

  interface View {
    id: 'shown' | 'change' | 'best'
    tab: string
    name: string
    setups: Setup[]
    scale: Scale
    position: (value: number) => number
    format: (value: number) => string
    dataOn: (floor: Floor) => ReturnType<typeof heatOf>
    roomValue: (row: RoomRow) => number | undefined
    roomNote?: (row: RoomRow) => string
  }

  const views = $derived.by(() => {
    const all: View[] = [
      {
        id: 'shown',
        tab: metric.label,
        name: setupTitle(home, shown),
        setups: [shown],
        scale: 'sequential',
        position: onScale,
        format: (value) => formatValue(value, key),
        dataOn: (floor) => heatOf(floor, shown),
        roomValue: (row) => row.values[shown.id],
      },
    ]
    if (compared) {
      all.push({
        id: 'change',
        tab: 'Change',
        name: `Change from ${setupTitle(home, reference)}`,
        setups: [shown],
        scale: 'diverging',
        position: onChangeScale,
        format: signed,
        dataOn: (floor) => changeOf(floor, reference, shown),
        roomValue: ({ values }) => {
          const from = values[reference.id]
          const to = values[shown.id]
          return from === undefined || to === undefined ? undefined : to - from
        },
      })
    }
    if (measured.length > 1) {
      all.push({
        id: 'best',
        tab: 'Best',
        name: `Best of ${both.format(combined.map((s) => s.name))}`,
        setups: combined,
        scale: 'sequential',
        position: onScale,
        format: (value) => formatValue(value, key),
        dataOn: (floor) => bestOf(floor, combined),
        roomValue: (row) => bestInRoom(row, combined, key)?.value,
        roomNote: winnersIn,
      })
    }
    return all
  })

  let display = $state<'flat' | '3d'>('flat')
  let viewId = $state<View['id']>('shown')
  const view = $derived(views.find((v) => v.id === viewId) ?? views[0]!)

  function notesOn(floor: Floor, { roomNote }: View) {
    if (!roomNote) return undefined
    const here = rows.filter((row) => row.id === roomRowId(floor, row.room))
    return new Map(here.map((row) => [row.room, roomNote(row)]))
  }

  function labelsOn(floor: Floor, { roomValue, roomNote, format }: View): Level['labels'] {
    const largestFirst = floor.rooms.toSorted((a, b) => b.w * b.h - a.w * a.h)
    return largestFirst
      .filter((room, i, all) => all.findIndex((other) => other.name === room.name) === i)
      .map((room) => {
        const row = rows.find((r) => r.id === roomRowId(floor, room.name))
        const value = row && roomValue(row)
        return {
          name: room.name,
          value: value === undefined ? '' : [format(value), row && roomNote?.(row)].filter(Boolean).join(' · '),
          x: room.x + room.w / 2,
          y: room.y + room.h / 2,
        }
      })
  }

  const levels = $derived(
    display === '3d'
      ? home.floors.map((floor): Level => {
          const { markers, valueAt } = view.dataOn(floor)
          return {
            floor,
            heat: markers.length ? renderHeat(floor, valueAt, view.position, view.scale, dark) : [],
            spots: markers,
            router: routerOn(floor, view.setups),
            labels: labelsOn(floor, view),
          }
        })
      : [],
  )
</script>

{#snippet findings(items: Finding[])}
  <ul class="list max-w-3xl text-base">
    {#each items as finding (finding.title)}
      <li class="list-row px-0 py-2">
        <span
          class={['badge size-6 rounded-full p-0 font-bold', BADGES[finding.tone]]}
          aria-hidden="true"
        >
          {ICONS[finding.tone]}
        </span>
        <div>
          <h3 class="font-semibold">{finding.title}</h3>
          <p class="muted">{finding.detail}</p>
        </div>
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet picker()}
  <div class="mb-3 grid gap-3">
    <p class="muted">
      The best result at each place, with the winning setup under the name of each room. Setups are
      only compared in rooms where they were measured.
    </p>
    {#if measured.length > 2}
      <fieldset class="flex flex-wrap gap-x-5 gap-y-3">
        <legend class="sr-only">Setups to combine</legend>
        {#each measured as { id, name } (id)}
          {const used = $derived(!excludedIds.includes(id))}
          <label class="flex items-center gap-2">
            <input
              type="checkbox"
              class="checkbox checkbox-sm checkbox-primary"
              checked={used}
              disabled={used && combined.length === 1}
              onchange={() =>
                (excludedIds = used ? [...excludedIds, id] : excludedIds.filter((e) => e !== id))}
            />
            {name}
          </label>
        {/each}
      </fieldset>
    {/if}
  </div>
{/snippet}

<div class="grid grid-cols-1 gap-4">
  <section class="card card-border bg-base-100" aria-label="What to show">
    <div class="card-body flex-row flex-wrap items-center gap-3">
      <label class="floating-label">
        <select class="select" bind:value={key}>
          {#each METRIC_KEYS as k (k)}<option value={k}>{METRICS[k].label}</option>{/each}
        </select>
        <span>Show</span>
      </label>
      {#if home.setups.length > 1}
        <label class="floating-label">
          <select class="select" bind:value={referenceId}>
            {#each home.setups as s (s.id)}<option value={s.id}>
                {setupTitle(home, s)}
              </option>{/each}
          </select>
          <span>Compared with</span>
        </label>
      {/if}
      <p class="muted basis-full">
        {metric.help} Under each setup is the value of its typical room (the median).
      </p>
    </div>
  </section>

  <section class="card card-border bg-base-100 sticky top-0 z-10 shadow-sm" aria-label="Setups">
    <div class="card-body p-2">
      <SetupSwitch {options} bind:selected={() => shown.id, (id) => (shownId = id)} />
      {#if home.setups.length === 1}
        <p class="muted px-2 pb-1">
          Changed something? Create a new setup in “2. Measure” and repeat the spots to compare.
        </p>
      {/if}
    </div>
  </section>

  <section class="card card-border bg-base-100">
    <div class="card-body gap-5">
      <div class="flex flex-wrap gap-x-10 gap-y-4">
        <Legend
          scale="sequential"
          {dark}
          title="{metric.label} ({metric.higherIsBetter ? 'higher' : 'lower'} is better)"
          low={formatValue(domain[0], key)}
          middle={formatValue(scaleMiddle(domain, key), key)}
          high={formatValue(domain[1], key)}
        />
        {#if home.setups.length > 1}
          <Legend
            scale="diverging"
            {dark}
            title="Change"
            low="Worse by {changeLimit} {metric.unit}"
            middle="Same"
            high="Better by {changeLimit}"
          />
        {/if}
      </div>
      <div class="flex flex-wrap items-center gap-3">
        <div class="tabs tabs-box w-fit" role="group" aria-label="Display">
          <button
            class="tab"
            aria-current={display === 'flat' ? 'true' : undefined}
            onclick={() => (display = 'flat')}
          >
            Flat
          </button>
          <button
            class="tab"
            aria-current={display === '3d' ? 'true' : undefined}
            onclick={() => (display = '3d')}
          >
            3D
          </button>
        </div>
        {#if display === '3d' && views.length > 1}
          <div class="tabs tabs-box w-fit" role="group" aria-label="Map shown in 3D">
            {#each views as { id, tab } (id)}
              <button
                class="tab"
                aria-current={view.id === id ? 'true' : undefined}
                onclick={() => (viewId = id)}
              >
                {tab}
              </button>
            {/each}
          </div>
        {/if}
      </div>
      {#if display === '3d'}
        {#if view.id === 'best'}{@render picker()}{/if}
        <HomeView3D
          {levels}
          {dark}
          label="3D view of {home.name}: {metric.label.toLowerCase()}, {view.name}. The table below lists the values."
        />
      {:else}
        <div
          class={[
            'grid grid-cols-1 gap-6',
            home.floors.length === 1 && (home.setups.length > 1 ? 'lg:grid-cols-2' : 'max-w-3xl'),
          ]}
        >
          {#each views as v (v.id)}
            <section>
              <h2 class="card-title mb-3">{v.name}</h2>
              {#if v.id === 'best'}{@render picker()}{/if}
              <div class={['grid grid-cols-1 gap-5', { 'lg:grid-cols-2': home.floors.length > 1 }]}>
                {#each home.floors as floor (floor.id)}
                  <HeatPlan
                    {floor}
                    title={floor.name}
                    label="Heatmap of {floor.name}: {v.name}"
                    router={routerOn(floor, v.setups)}
                    notes={notesOn(floor, v)}
                    {...v.dataOn(floor)}
                    position={v.position}
                    format={v.format}
                    scale={v.scale}
                    {dark}
                  />
                {/each}
              </div>
            </section>
          {/each}
        </div>
      {/if}
      <p class="muted">
        Dots are measurements. Colours between them are estimates, and areas far from any dot stay
        blank.
      </p>
    </div>
  </section>

  <section class="card card-border bg-base-100">
    <div class="card-body">
      {#if compared}
        <h2 class="card-title">
          {metric.label}: what changed from “{reference.name}”
        </h2>
        {@render findings([compare(home, reference, shown, key)])}
      {/if}
      <h2 class="card-title">What limits “{shown.name}”</h2>
      {#if limits.length}
        {@render findings(limits)}
      {:else}
        <p class="muted">
          Nothing stands out. Speeds are fairly even through the home, but below the wired speed.
        </p>
      {/if}
    </div>
  </section>

  {#if rows.length}
    <section class="card card-border bg-base-100">
      <div class="card-body">
        <h2 class="card-title">{metric.label} by room</h2>
        <div class="overflow-x-auto">
          <table
            class="table tabular-nums max-sm:[&_:is(td,th)]:px-1 max-sm:[&_th]:whitespace-normal"
          >
            <thead>
              <tr>
                <th scope="col" class="bg-base-100 sticky left-0">Room</th>
                <th scope="col" class="max-sm:hidden">Floor</th>
                {#each home.setups as setup (setup.id)}
                  <th
                    scope="col"
                    class={{ 'bg-primary/10 text-base-content': setup.id === shown.id }}
                  >
                    {setupTitle(home, setup)}
                  </th>
                {/each}
                {#if measured.length > 1}<th scope="col">Best</th>{/if}
              </tr>
            </thead>
            <tbody>
              {#each rows as row (row.id)}
                <tr>
                  <th scope="row" class="bg-base-100 sticky left-0 font-normal">
                    {row.room}<span class="muted block sm:hidden">{row.floor}</span>
                  </th>
                  <td class="max-sm:hidden">{row.floor}</td>
                  {#each home.setups as setup (setup.id)}
                    {const change = $derived(rowChange(row, reference, setup, key))}
                    <td class={['whitespace-nowrap', { 'bg-primary/10': setup.id === shown.id }]}>
                      <span>{formatValue(row.values[setup.id], key)}</span>
                      {#if change && change !== 'same'}
                        <span class={change === 'better' ? 'text-success' : 'text-error'}>
                          <span aria-hidden="true">{ARROWS[change]}</span>
                          <span class="sr-only">{change}</span>
                        </span>
                      {/if}
                    </td>
                  {/each}
                  {#if measured.length > 1}<td>{winnersIn(row) || '–'}</td>{/if}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <p class="muted">
          Each value is the median of the spots measured in that room.
          {#if home.setups.length > 1}
            ▲ is better and ▼ is worse than “{reference.name}”. No arrow means about the same, or
            not measured in both. “Best” names several setups when they are too close to call.
          {/if}
        </p>
      </div>
    </section>
  {/if}
</div>
