// What an agent writes as an address, made into one a browser opens: "northwind.example/orders" is https,
// "localhost:5173" is http on this computer. A word before a colon is only a scheme when it is one
// ("localhost:5173" is a host and a port, not the scheme "localhost:").
const SCHEMES = /^(https?|file|about|data|javascript|mailto|blob|chrome|brave|edge|view-source):/i
const LOCAL = /^(localhost|127\.|\[::1\]|\d+\.\d+\.\d+\.\d+)(?=[:/?#]|$)/i

export function withScheme(input: string): string {
  const url = input.trim()
  if (!url || SCHEMES.test(url) || /^[a-z][a-z0-9+.-]*:\/\//i.test(url)) return url
  return LOCAL.test(url) ? `http://${url}` : `https://${url}`
}
