<script lang="ts">
  import { BANDS, bandLabel } from '../lib/bands'
  import { formatValue, METRIC_KEYS, METRICS } from '../lib/metrics'
  import type { Band, Sample } from '../lib/types'

  interface Props {
    sample: Sample
    place: string
    /** Empty when it is not known. */
    band: Band | ''
    onretest: () => void
    ondelete: () => void
    onclose: () => void
  }
  let { sample, place, band = $bindable(), onretest, ondelete, onclose }: Props = $props()

  let element: HTMLDialogElement

  const values = $derived(METRIC_KEYS.filter((key) => sample[key] !== undefined))
  const measuredAt = $derived(
    new Date(sample.at).toLocaleString('en', { dateStyle: 'medium', timeStyle: 'short' }),
  )

  $effect(() => element.showModal())

  function closeThen(act: () => void) {
    element.close()
    act()
  }
</script>

<dialog
  bind:this={element}
  class="modal modal-bottom sm:modal-middle"
  aria-labelledby="measurement-title"
  {onclose}
>
  <div class="modal-box grid gap-4">
    <div>
      <h2 id="measurement-title" class="text-lg font-semibold">{place}</h2>
      <p class="muted">{measuredAt}</p>
    </div>
    {#if sample.down === 0}
      <p>No connection</p>
    {:else}
      <dl class="grid grid-cols-2 gap-x-6 gap-y-1">
        {#each values as key (key)}
          <div class="flex justify-between gap-2">
            <dt class="muted">{METRICS[key].label}</dt>
            <dd class="font-semibold whitespace-nowrap">{formatValue(sample[key], key)}</dd>
          </div>
        {/each}
      </dl>
    {/if}
    <label class="floating-label">
      <select class="select w-full" bind:value={band}>
        {#each BANDS as value (value)}<option {value}>{bandLabel(value)}</option>{/each}
        <option value="">Not sure</option>
      </select>
      <span>Wi-Fi band</span>
    </label>
    <p class="muted">
      To test again, go back to this spot{band ? ` and connect to ${bandLabel(band)}` : ''}. The new
      result replaces this one.
    </p>
    <div class="modal-action mt-0">
      <button class="btn btn-ghost text-error mr-auto" onclick={() => closeThen(ondelete)}>
        Delete
      </button>
      <button class="btn" onclick={() => element.close()}>Close</button>
      <button class="btn btn-primary" onclick={() => closeThen(onretest)}>Test again</button>
    </div>
  </div>
  <form method="dialog" class="modal-backdrop">
    <button>Close</button>
  </form>
</dialog>
