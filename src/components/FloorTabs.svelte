<script lang="ts">
  import type { Floor } from '../lib/types'

  let { floors, selected = $bindable() }: { floors: Floor[]; selected: string } = $props()
</script>

<div class="tabs tabs-box w-fit" role="group" aria-label="Floor">
  {#each floors as floor (floor.id)}
    <button
      class="tab"
      aria-current={floor.id === selected ? 'true' : undefined}
      onclick={() => (selected = floor.id)}
    >
      {floor.name}
    </button>
  {/each}
</div>
