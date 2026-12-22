<script lang="ts">
  import { dialog } from '../lib/dialog.svelte'

  const CONFIRMED = 'confirmed'

  let element: HTMLDialogElement
  let text = $state('')

  const question = $derived(dialog.question)

  $effect(() => {
    if (!question) return
    text = question.input?.value ?? ''
    element.returnValue = ''
    element.showModal()
  })
</script>

<dialog
  bind:this={element}
  class="modal modal-bottom sm:modal-middle"
  aria-labelledby="dialog-title"
  onclose={() => dialog.answer(element.returnValue === CONFIRMED ? text : undefined)}
>
  {#if question}
    <form method="dialog" class="modal-box grid gap-4">
      <h2 id="dialog-title" class="text-lg font-semibold">{question.title}</h2>
      {#if question.detail}<p>{question.detail}</p>{/if}
      {#if question.input}
        <label class="floating-label">
          <input
            class="input w-full"
            placeholder={question.input.label}
            required
            pattern=".*\S.*"
            bind:value={text}
          />
          <span>{question.input.label}</span>
        </label>
      {/if}
      <div class="modal-action mt-0">
        <button type="button" class="btn" onclick={() => element.close()}>Cancel</button>
        <button value={CONFIRMED} class={['btn', question.danger ? 'btn-error' : 'btn-primary']}>
          {question.action}
        </button>
      </div>
    </form>
    <form method="dialog" class="modal-backdrop">
      <button>Close</button>
    </form>
  {/if}
</dialog>
