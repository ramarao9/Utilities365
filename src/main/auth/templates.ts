const page = (title: string, body: string, accent: string): string => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Utilities365 – ${title}</title>
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f8fafc;color:#0f172a}
  @media (prefers-color-scheme:dark){body{background:#0b1120;color:#e2e8f0}}
  main{text-align:center;padding:2rem;max-width:28rem}
  h1{font-size:1.25rem;margin:0 0 .5rem;color:${accent}}
  p{margin:0;opacity:.8;line-height:1.5}
</style></head>
<body><main><h1>${title}</h1><p>${body}</p></main></body></html>`

export const successPage = page('You are signed in', 'You can close this tab and return to Utilities365.', '#2563eb')

export const errorPage = page(
  'Sign-in failed',
  'Return to Utilities365 for details and try again. You can close this tab.',
  '#dc2626'
)
