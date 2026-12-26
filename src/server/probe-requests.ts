import {PRIVATE_CACHE_CONTROL} from "@/server/cache/public-cache";
import {isAdminPathname} from "@/shared/AdminPath";

// Match only complete paths that cannot be Pages or Site Files. Names like
// /wp-admin/ are valid slugs, and media keys can contain any of these names.
export const PROBE_PATHS: ReadonlySet<string> = new Set([
  "/.aws/credentials",
  "/.env",
  "/.env.bak",
  "/.env.development",
  "/.env.local",
  "/.env.production",
  "/.git/config",
  "/.git/head",
  "/.git/index",
  "/.htaccess",
  "/.htpasswd",
  "/.svn/entries",
  "/phpinfo.php",
  "/phpmyadmin/index.php",
  "/wp-admin/admin-ajax.php",
  "/wp-admin/install.php",
  "/wp-admin/setup-config.php",
  "/wp-config.php",
  "/wp-login.php",
  "/xmlrpc.php",
]);

export function probeNotFoundResponse(
  request: Request,
  adminPath?: string,
): Response | undefined {
  const {pathname} = new URL(request.url);
  if (!pathname.includes(".")) return;
  const path = pathname.endsWith("/") ? pathname.slice(0, -1) : pathname;
  if (!PROBE_PATHS.has(path.toLowerCase())) return;
  if (isAdminPathname(pathname, adminPath)) return;

  return new Response(null, {
    status: 404,
    headers: {
      "Cache-Control": PRIVATE_CACHE_CONTROL,
      "Cloudflare-CDN-Cache-Control": "no-store",
    },
  });
}
