// Addresses the pages use to reach the server.
//
// A page served over https (as on Fly.io) must open its WebSocket with wss://,
// or the browser blocks it as mixed content. Over plain http (localhost, a LAN
// address) it uses ws://.

export interface PageLocation {
  protocol: string;   // "http:" or "https:", as window.location gives it
  host: string;       // host and port, as window.location gives it
}

// The WebSocket address of the server that served this page.
export function socketUrl(page: PageLocation): string {
  return (page.protocol === 'https:' ? 'wss://' : 'ws://') + page.host;
}

// The page address for a server the person typed. A typed http:// or https://
// is kept. Without one, the current page's protocol is used.
export function serverPageUrl(typed: string, currentProtocol: string): string {
  const trimmed = typed.trim();
  const scheme = /^https:\/\//i.test(trimmed) ? 'https:'
    : /^http:\/\//i.test(trimmed) ? 'http:'
    : (currentProtocol === 'https:' ? 'https:' : 'http:');
  const host = trimmed.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  return scheme + '//' + host + '/';
}
