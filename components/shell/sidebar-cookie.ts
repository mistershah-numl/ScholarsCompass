import { SIDEBAR_COOKIE } from "@/lib/profile/constants";

/** Remember the sidebar state for server rendering (one year). */
export function writeSidebarCookie(collapsed: boolean): void {
  document.cookie = `${SIDEBAR_COOKIE}=${collapsed ? "collapsed" : "open"}; path=/; max-age=31536000; samesite=lax`;
}
