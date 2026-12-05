/**
 * Where the API lives. `NEXT_PUBLIC_API_BASE_URL` points the UI at another
 * API (a second one on another port, a server); the default is local dev.
 */
export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_BASE_URL ?? "http://localhost:8000";
