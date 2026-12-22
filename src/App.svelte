<script lang="ts">
  import { onMount } from 'svelte'
  import Dialog from './components/Dialog.svelte'
  import Lazy from './components/Lazy.svelte'
  import { askName, askToDelete } from './lib/dialog.svelte'
  import { exampleHome } from './lib/example'
  import { parseHome } from './lib/storage'
  import { store } from './lib/store.svelte'

  const TABS = { plan: '1. Draw your home', measure: '2. Measure', results: '3. Results' } as const
  type Tab = keyof typeof TABS | 'credits'

  const loadPlan = () => import('./components/PlanTab.svelte')
  const loadMeasure = () => import('./components/MeasureTab.svelte')
  const loadResults = () => import('./components/ResultsTab.svelte')
  const loadCredits = () => import('./components/Credits.svelte')

  let tab = $state<Tab>('plan')
  let setupId = $state('')
  let importError = $state('')
  let menuOpen = $state(false)
  let menu = $state<HTMLElement>()
  let importInput = $state<HTMLInputElement>()

  store.autosave()

  onMount(async () => {
    await store.load()
    if (store.home.samples.length) tab = 'results'
    else if (store.home.floors.some((f) => f.rooms.length)) tab = 'measure'
    // Fetched ahead: in a dead spot, a screen could no longer be loaded on demand.
    void Promise.allSettled([loadPlan(), loadMeasure(), loadResults(), loadCredits()])
    await navigator.storage?.persist?.().catch(() => false)
  })

  const isEmpty = $derived(
    store.ready &&
      store.home.samples.length === 0 &&
      store.home.floors.every((f) => f.rooms.length === 0 && !f.image),
  )

  function showExample() {
    store.add(exampleHome())
    tab = 'results'
  }

  async function createHome() {
    const name = await askName('New home', 'Create home')
    if (!name) return
    store.create(name)
    tab = 'plan'
  }

  async function renameHome() {
    const name = await askName('Rename this home', 'Rename', store.home.name)
    if (name) store.home.name = name
  }

  async function deleteHome() {
    const title = `Delete “${store.home.name}”?`
    if (await askToDelete(title, 'This also deletes its plan and measurements.')) {
      await store.deleteCurrent()
    }
  }

  function exportHome() {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(store.home, null, 2)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `${store.home.name.replace(/[^\p{L}\p{N}]+/gu, '-')}.wifi-map.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }

  async function importHome(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    importError = ''
    try {
      store.import(parseHome(await file.text()))
      tab = 'results'
    } catch (error) {
      importError = error instanceof Error ? error.message : 'This file could not be imported.'
    }
    input.value = ''
  }
</script>

<svelte:window
  onclick={(e) => {
    if (!menu?.contains(e.target as Node)) menuOpen = false
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') menuOpen = false
  }}
/>

<div class="bg-base-200 min-h-dvh">
  {#if store.ready}
    <div class="mx-auto max-w-7xl px-4 pb-6">
      <header class="navbar gap-2 px-0">
        <h1 class="mr-auto shrink-0 text-xl font-bold">Wi-Fi Mapper</h1>
        <select
          class="select w-auto max-w-56 min-w-0 appearance-none"
          aria-label="Home"
          bind:value={store.currentId}
        >
          {#each store.homes as home (home.id)}<option value={home.id}>{home.name}</option>{/each}
        </select>
        <details class="dropdown dropdown-end" bind:open={menuOpen} bind:this={menu}>
          <summary class="btn">Manage</summary>
          <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
          <ul
            class="menu dropdown-content bg-base-100 rounded-box border-base-300 z-20 mt-1 w-48 border shadow-md"
            onclick={() => (menuOpen = false)}
          >
            <li><button onclick={createHome}>New home</button></li>
            <li><button onclick={renameHome}>Rename</button></li>
            <li><button onclick={exportHome}>Export to a file</button></li>
            <li><button onclick={() => importInput?.click()}>Import a file</button></li>
            <li><button class="text-error" onclick={deleteHome}>Delete</button></li>
          </ul>
        </details>
        <input
          bind:this={importInput}
          type="file"
          class="hidden"
          accept="application/json,.json"
          aria-label="Import a home"
          onchange={importHome}
        />
      </header>

      <nav class="tabs tabs-border mb-4" aria-label="Steps">
        {#each Object.entries(TABS) as [id, label] (id)}
          <button
            class="tab px-2 sm:px-4"
            aria-current={tab === id ? 'page' : undefined}
            onclick={() => (tab = id as Tab)}
          >
            {label}
          </button>
        {/each}
      </nav>

      <main class="grid grid-cols-1 gap-4">
        {#each [importError, store.saveError].filter(Boolean) as error (error)}
          <p class="alert alert-error" role="alert">{error}</p>
        {/each}
        {#if isEmpty && tab === 'plan'}
          <div class="alert alert-vertical sm:alert-horizontal bg-base-100">
            <span> Draw your rooms, test the Wi-Fi in each, then compare after each change. </span>
            <button class="btn btn-primary btn-sm" onclick={showExample}>See an example</button>
          </div>
        {/if}
        {#key store.home.id}
          {#if tab === 'plan'}
            <Lazy load={loadPlan}>
              {#snippet children({ default: PlanTab })}<PlanTab />{/snippet}
            </Lazy>
          {:else if tab === 'measure'}
            <Lazy load={loadMeasure}>
              {#snippet children({ default: MeasureTab })}
                <MeasureTab
                  bind:setupId={
                    () =>
                      store.home.setups.find((s) => s.id === setupId)?.id ??
                      store.home.setups.at(-1)!.id,
                    (id) => (setupId = id)
                  }
                />
              {/snippet}
            </Lazy>
          {:else if tab === 'results'}
            <Lazy load={loadResults}>
              {#snippet children({ default: ResultsTab })}<ResultsTab />{/snippet}
            </Lazy>
          {:else}
            <Lazy load={loadCredits}>
              {#snippet children({ default: Credits })}<Credits />{/snippet}
            </Lazy>
          {/if}
        {/key}
      </main>

      <footer class="muted mt-6">
        <button
          class="link"
          aria-current={tab === 'credits' ? 'page' : undefined}
          onclick={() => {
            tab = 'credits'
            scrollTo({ top: 0 })
          }}
        >
          Credits and privacy
        </button>
      </footer>
    </div>
  {/if}
</div>

<Dialog />
