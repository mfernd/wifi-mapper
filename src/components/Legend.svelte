<script lang="ts">
  import { gradient, type Scale } from '../lib/colour'

  interface Props {
    scale: Scale
    dark: boolean
    title: string
    low: string
    middle?: string
    high: string
  }
  let { scale, dark, title, low, middle, high }: Props = $props()
</script>

<div class="w-full max-w-80 text-sm">
  <span>{title}</span>
  <div class="my-1 h-2.5 rounded-sm" style:background={gradient(scale, dark)}></div>
  <div class="muted flex justify-between">
    <span>{low}</span>
    {#if middle}<span>{middle}</span>{/if}
    <span>{high}</span>
  </div>
</div>
