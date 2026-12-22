/** `crypto.randomUUID` is missing on plain-HTTP pages, such as a dev server opened from a phone. */
export const newId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
