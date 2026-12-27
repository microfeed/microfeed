import {PRIVATE_CACHE_CONTROL} from "@/server/cache/public-cache";
import {isProbePathname} from "@/shared/ProbePaths";

export function probeNotFoundResponse(
  request: Request,
  adminPath?: string,
): Response | undefined {
  const {pathname} = new URL(request.url);
  // Assets rules are case-sensitive. Catch remaining variants before Astro.
  if (!isProbePathname(pathname, adminPath)) return;

  return new Response(null, {
    status: 404,
    headers: {
      "Cache-Control": PRIVATE_CACHE_CONTROL,
      "Cloudflare-CDN-Cache-Control": "no-store",
    },
  });
}
