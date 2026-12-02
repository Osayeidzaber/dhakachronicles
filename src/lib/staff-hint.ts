/**
 * Non-secret cookie set by the proxy while a staff member is signed in. Public pages read it
 * to decide whether to call /api/me at all, so ordinary readers cost no server call.
 */
export const STAFF_HINT_COOKIE = "dc-staff";
