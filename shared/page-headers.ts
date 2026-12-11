// Headers sent with every page and file.
//
// Another site cannot put this page in a frame and draw a fake login around it.
// The browser only runs scripts from this site, and it does not guess that a
// file is something else. The pages and the chat box write their own style tag,
// so inline styles stay allowed.

const PAGE_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "connect-src 'self'",
  "img-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'"
].join('; ');

export function pageHeaders(contentType?: string): { [name: string]: string } {
  const headers: { [name: string]: string } = {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': PAGE_POLICY
  };
  if (contentType) headers['Content-Type'] = contentType;
  return headers;
}
