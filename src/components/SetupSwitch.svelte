<script lang="ts">
  interface Option {
    id: string
    name: string
    detail: string
  }
  interface Props {
    options: Option[]
    selected: string
    disabled?: boolean
  }
  let { options, selected = $bindable(), disabled = false }: Props = $props()

  const group = $props.id()
  let row: HTMLElement

  $effect(() => {
    const index = options.findIndex((o) => o.id === selected)
    const option = row.querySelectorAll('label')[index]
    if (!option) return
    const centred = option.offsetLeft - (row.clientWidth - option.offsetWidth) / 2
    row.scrollTo({ left: centred })
  })
</script>

<fieldset
  bind:this={row}
  {disabled}
  class="disabled:opacity-60 relative flex min-w-0 gap-2 overflow-x-auto p-1"
>
  <legend class="sr-only">Setup</legend>
  {#each options as option, i (option.id)}
    <label
      class="rounded-box border-base-300 has-checked:border-primary has-checked:bg-primary/10 has-focus-visible:outline-primary relative flex shrink-0 cursor-pointer has-disabled:cursor-not-allowed items-center gap-2 border px-2 py-1.5 sm:gap-3 sm:py-2 sm:pr-4 sm:pl-3 has-focus-visible:outline-2"
    >
      <input
        type="radio"
        class="peer sr-only"
        name={group}
        value={option.id}
        bind:group={selected}
      />
      <span
        class="bg-base-200 peer-checked:bg-primary peer-checked:text-primary-content grid size-7 place-items-center rounded-full text-sm font-bold"
      >
        {i + 1}
      </span>
      <span class="grid">
        <span class="max-w-48 truncate font-semibold">{option.name}</span>
        <span class="muted">{option.detail}</span>
      </span>
    </label>
  {/each}
</fieldset>
