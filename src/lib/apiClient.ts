import { auth } from './firebase';

/**
 * Authenticated fetch helper for LOVE DUEL backend API routes.
 * Automatically attaches the signed-in user's Firebase ID token as a Bearer header.
 */
export async function apiFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const currentUser = auth.currentUser;
  if (currentUser) {
    try {
      const token = await currentUser.getIdToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    } catch {
      // Proceed without token; protected server routes will return 401 cleanly
    }
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  return fetch(input, { ...init, headers });
}
