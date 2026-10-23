/**
 * A file's address on the page's own origin. In dev, Vite writes the files
 * it serves (a `?url` import, a font in CSS) as at its own address
 * (http://0.0.0.0:5173/node_modules/...), which only a browser on this
 * machine reaches; nginx passes the same path on the page's origin to it
 * (docker/nginx/app.conf) for everyone else -- a phone, and the browser that
 * pictures and prints pages. A built app's are there already.
 */
export const onThisPage = (url: string): string =>
    url.replace(/^https?:\/\/[^/]+(?=\/)/, '');
