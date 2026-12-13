export async function writeClipboard(text: string): Promise<void> {
  if (window.u365) {
    await window.u365.clipboard.writeText(text)
    return
  }
  if (!navigator.clipboard?.writeText) {
    throw new Error('Clipboard access is unavailable in this context.')
  }
  await navigator.clipboard.writeText(text)
}
