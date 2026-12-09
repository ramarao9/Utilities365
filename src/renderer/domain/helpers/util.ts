/** Opens an https link (Dataverse, Microsoft, GitHub) in the user's default browser. */
export function openWindow(url: string, _useNativeChrome?: boolean): void {
  window.u365.shell.openExternal(url).catch((err: Error) => console.error(err.message))
}
