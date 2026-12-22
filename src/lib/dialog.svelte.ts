interface Question {
  title: string
  detail?: string
  action: string
  danger?: boolean
  /** Present when the dialog asks for text: its label and starting value. */
  input?: { label: string; value: string }
}

class Dialog {
  question = $state<Question>()
  #resolve: (answer: string | undefined) => void = () => {}

  /** Resolves to the typed text, or undefined when the person cancels. */
  ask(question: Question): Promise<string | undefined> {
    this.question = question
    return new Promise((resolve) => (this.#resolve = resolve))
  }

  answer(answer: string | undefined) {
    this.question = undefined
    this.#resolve(answer)
  }
}

export const dialog = new Dialog()

export const askName = async (title: string, action: string, value = '', label = 'Name') =>
  (await dialog.ask({ title, action, input: { label, value } }))?.trim() || undefined

export const askToDelete = async (title: string, detail: string) =>
  (await dialog.ask({ title, detail, action: 'Delete', danger: true })) !== undefined
