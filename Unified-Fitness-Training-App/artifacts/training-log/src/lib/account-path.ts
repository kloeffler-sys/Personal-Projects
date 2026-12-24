export function returnPath(raw: string | null) {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//") || /[\\\u0000-\u001f]/.test(raw)) return "/"
  const url = new URL(raw, "https://app.invalid")
  if (url.origin !== "https://app.invalid" || url.pathname.startsWith("//") ||
      /^\/(sign-in|create-account|api)(\/|$)/.test(url.pathname)) return "/"
  return url.pathname + url.search + url.hash
}

export function authPath(signup: boolean, target: string) {
  const path = signup ? "/create-account" : "/sign-in"
  // Keep the invite out of HTTP requests, including the account redirect itself.
  if (target.startsWith("/join#")) return path + "?returnTo=%2Fjoin" + target.slice(5)
  return target === "/" ? path : path + "?returnTo=" + encodeURIComponent(returnPath(target))
}
