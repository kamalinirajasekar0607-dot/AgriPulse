import { UserProfile } from '../types/domain';

const CONFIGURED_ADMIN_EMAIL = (
  (import.meta.env.VITE_ADMIN_EMAIL as string | undefined) ?? ''
)
  .trim()
  .toLowerCase();

const CONFIGURED_ADMIN_UID = (
  (import.meta.env.VITE_ADMIN_UID as string | undefined) ?? ''
).trim();

/**
 * Checks whether the given Firebase UID / email matches the single authorized
 * administrator account configured for this deployment.
 *
 * Fail-closed: if neither VITE_ADMIN_EMAIL nor VITE_ADMIN_UID is configured,
 * nobody is granted Firebase admin privileges.
 */
export function isAuthorizedFirebaseAdmin(
  uid?: string | null,
  email?: string | null
): boolean {
  if (!CONFIGURED_ADMIN_EMAIL && !CONFIGURED_ADMIN_UID) {
    return false;
  }

  if (CONFIGURED_ADMIN_UID && uid && uid === CONFIGURED_ADMIN_UID) {
    return true;
  }

  if (
    CONFIGURED_ADMIN_EMAIL &&
    email &&
    email.trim().toLowerCase() === CONFIGURED_ADMIN_EMAIL
  ) {
    return true;
  }

  return false;
}

export function isAdminUser(
  user: UserProfile | null,
  isFirebaseMode: boolean
): boolean {
  if (!user) return false;
  if (isFirebaseMode) {
    return (
      user.role === 'admin' &&
      isAuthorizedFirebaseAdmin(user.id, user.email)
    );
  }
  return user.role === 'admin';
}
