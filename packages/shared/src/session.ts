// A session lives this long after its last refresh. apps/web refreshes it once less than half is
// left, so a member who keeps working stays signed in and an idle one is signed out after this.
export const SESSION_SECONDS = 8 * 60 * 60
