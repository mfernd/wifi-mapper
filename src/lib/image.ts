const MAX_SIDE_PX = 1600

/** Shrinks the picture so that saved and exported homes stay small. */
export async function readPlanImage(file: Blob): Promise<{ src: string; ratio: number }> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE_PX / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Canvas is unavailable')
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const ratio = bitmap.width / bitmap.height
  bitmap.close()
  return { src: canvas.toDataURL('image/jpeg', 0.85), ratio }
}
