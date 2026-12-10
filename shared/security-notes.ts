// The words the room page shows when a check says no.
// The desktop app uses that same page, and the overlay chat box shows the same words.

// Sign-up or log-in was refused. Use the server's sentence when it sent one.
// A pause with no sentence still says to wait.
export function accountFailureText(status: number, error: unknown): string {
  const text = String(error || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (text) return text;
  if (status === 429) return 'Try again in a minute.';
  return 'Something went wrong.';
}

// The sentence to show for a room message. Sign-out always says you signed out.
export function socketNotice(type: string, text: unknown): string {
  if (type === 'signed-out') return 'You signed out.';
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (clean) return clean;
  return 'Something went wrong.';
}
