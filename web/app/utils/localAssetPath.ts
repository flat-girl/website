// Vite resolves imported assets to absolute URLs in the browser, while
// prerendered HTML uses the same site's root-relative asset paths.
export function localAssetPath(src: string) {
  return import.meta.client && src.startsWith(window.location.origin + '/')
    ? src.slice(window.location.origin.length)
    : src
}
