/**
 * The key this page's admin keeps in this browser. The host's admin (/admin/) and
 * a guest host's (/guest/) are one page with a slot each, so a guest's link opened
 * in the host's own browser never takes the place of the host's key.
 */
export const GUEST_PATH = '/guest/';
/** This is the guest's page, not the host's. */
export const onGuestPage = (globalThis.location?.pathname ?? '').startsWith('/guest');

const HOST_SLOT = 'qui7-admin-key';
const GUEST_SLOT = 'qui7-guest-key';
const SLOT = onGuestPage ? GUEST_SLOT : HOST_SLOT;

export function storedKey(): string | null {
  try {
    return localStorage.getItem(SLOT);
  } catch {
    return null;
  }
}

export function keepKey(key: string | null) {
  try {
    if (key) localStorage.setItem(SLOT, key);
    else localStorage.removeItem(SLOT);
  } catch {
    // Storage blocked: the key lasts as long as the page does.
  }
}
