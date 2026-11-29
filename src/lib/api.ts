const RAW_BASE = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');

export const API_BASE_URL = RAW_BASE;

export function apiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
}

export function isAllowedOAuthOrigin(origin: string): boolean {
  if (API_BASE_URL) {
    try {
      if (origin === new URL(API_BASE_URL).origin) {
        return true;
      }
    } catch {
      // ignore invalid URL
    }
  }
  return (
    origin === window.location.origin ||
    origin.endsWith('.run.app') ||
    origin.includes('localhost')
  );
}
