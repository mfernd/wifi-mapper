<script lang="ts">
  import { hundredths } from '../lib/geometry'

  interface Props {
    label: string
    value: number | undefined
    min: number
    max: number
    step?: number
    /** Receives undefined when the field is cleared, which only optional fields accept. */
    onchange: (value: number | undefined) => void
    optional?: boolean
  }
  let { label, value, min, max, step = 0.1, onchange, optional = false }: Props = $props()

  const text = $derived(value === undefined ? '' : String(hundredths(value)))

  function commit(event: Event & { currentTarget: HTMLInputElement }) {
    const input = event.currentTarget
    if (input.value === '' && optional && !input.validity.badInput) {
      onchange(undefined)
      return
    }
    const next = input.valueAsNumber
    if (Number.isFinite(next)) onchange(Math.min(Math.max(next, min), max))
    input.value = text
  }
</script>

<label class="floating-label">
  <input
    type="number"
    class="input w-full"
    placeholder={label}
    {min}
    {max}
    {step}
    value={text}
    onchange={commit}
  />
  <span>{label}</span>
</label>
