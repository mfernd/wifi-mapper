<script lang="ts" generics="T">
  import type { Snippet } from 'svelte'

  let { load, children }: { load: () => Promise<T>; children: Snippet<[T]> } = $props()
</script>

{#await load()}
  <span class="loading loading-spinner mx-auto my-16" role="status" aria-label="Loading"></span>
{:then module}
  {@render children(module)}
{:catch}
  <div class="alert alert-error" role="alert">
    <span>This screen could not be loaded. Check the connection, then reload the page.</span>
    <button class="btn btn-sm" onclick={() => location.reload()}>Reload</button>
  </div>
{/await}
