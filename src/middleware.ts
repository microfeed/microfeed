import {cache, env} from "cloudflare:workers";
import {defineMiddleware} from "astro:middleware";

import {builtInAdminAuthEnabled} from "@/shared/AdminAuth";
import {
  adminBasePath,
  adminUrl,
  isAdminPathname,
  normalizeAdminPath,
} from "@/shared/AdminPath";
import {STATUSES} from "@/shared/Constants";
import {apiWebhookContextHeadersSchema} from "@/shared/ApiSchemas";
import {itemQueryForStatusFilter} from "@/shared/ItemList";
import {ITEM_ORDERS, ITEM_SORTS} from "@/shared/ItemPagination";
import {
  canonicalPathname,
  resolvePublicBucketUrl,
} from "@/shared/StringUtils";
import {
  isAdminCollectionListPath,
  isExistingItemEditorPath,
  isPublicPageCandidateForDynamicAdminRoute,
} from "./server/admin-routes";
import {adminProtectionStatus} from "@/server/auth/admin-protection";
import {
  createMicrofeedAuth,
  withAuthSessionCookies,
} from "@/server/auth/better-auth";
import {
  adminDashboardLockedResponse,
  hasAdminOwner,
} from "@/server/auth/admin-owner";
import {isAdminPasswordSetupPath} from "@/server/auth/password-setup";
import {isForbiddenFormRequest} from "@/server/auth/request-origin";
import {publicClientCors, publicClientCorsPath} from "@/server/auth/cors";
import {apiDiscoveryResponse} from "@/server/api/discovery";
import {
  addLegacyApiDeprecationHeaders,
  decideApiRequest,
} from "@/server/api/access";
import {createFeedCrud, loadFeed} from "@/server/feed/feed";
import {applyWorkerCachePolicy} from "@/server/cache/public-cache";
import {applyAdminSecurityHeaders} from "@/server/auth/security-headers";
import {publicSiteFileResponse} from "@/server/site-files/public";

import {isMcpPath, isMcpMetadataPath} from "@/shared/Mcp";
import {mcpAvailable} from "@/server/mcp/settings";
import {mcpResponse, mcpMetadataResponse} from "@/server/mcp/server";

const AUTH_BASE_PATH = "/api/auth";
function apiNotFoundResponse(): Response {
  return new Response("404", {
    headers: {"content-type": "text/plain; charset=utf-8"},
    status: 404,
  });
}

function apiUnauthorizedResponse(): Response {
  return new Response("Unauthorized", {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "www-authenticate": 'Bearer realm="microfeed"',
    },
    status: 401,
  });
}

function apiInsufficientScopeResponse(): Response {
  return Response.json(
    {error: "insufficient_scope"},
    {
      headers: {
        "www-authenticate":
          'Bearer realm="microfeed", error="insufficient_scope"',
      },
      status: 403,
    },
  );
}

function isBetterAuthPath(pathname: string): boolean {
  return pathname === AUTH_BASE_PATH ||
    pathname.startsWith(`${AUTH_BASE_PATH}/`);
}

function rootSiteFilename(pathname: string): string | undefined {
  const match = /^\/([a-z0-9][a-z0-9._-]*\.(?:atom|css|csv|json|md|rss|txt|webmanifest|xml|ya?ml))$/u
    .exec(pathname);
  const filename = match?.[1];
  return filename && filename !== "search.json" && filename !== "favicon.ico"
    ? filename
    : undefined;
}

function isAdminAjax(pathname: string, adminPath: string): boolean {
  return pathname.startsWith(adminUrl("ajax", adminPath));
}

function isUnsafeMethod(method: string): boolean {
  return !["GET", "HEAD", "OPTIONS"].includes(method.toUpperCase());
}

function isSameOrigin(request: Request, expectedOrigin: string): boolean {
  const origin = request.headers.get("origin");
  return origin !== null && origin === expectedOrigin;
}

function wantsJson(request: Request, pathname: string): boolean {
  return pathname.includes("/ajax/") ||
    request.headers.get("accept")?.includes("application/json") === true;
}

const handleRequest = defineMiddleware(async (context, next) => {
  const {pathname} = context.url;
  let authSessionHeaders: Headers | undefined;
  const adminPath = normalizeAdminPath(env.MICROFEED_ADMIN_PATH);
  const builtInAuthEnabled = builtInAdminAuthEnabled(
    env.MICROFEED_ADMIN_AUTH_MODE,
  );
  if (["/.well-known/microfeed", "/.well-known/oauth-protected-resource/api"].includes(pathname.replace(/\/$/u, ""))) return apiDiscoveryResponse(env, context.request);
  if (isMcpMetadataPath(pathname)) return mcpMetadataResponse(env, context.request);
  if (isMcpPath(pathname)) {
    if (await mcpAvailable(env)) return mcpResponse(env, context.request);
    // Preserve a pre-existing administrator path or Page while MCP is disabled.
    const existing = adminPath === "mcp" || await env.FEED_DB.prepare(
      "SELECT slug FROM page_paths WHERE slug = 'mcp' LIMIT 1",
    ).first();
    if (!existing) return apiNotFoundResponse();
  }
  const canonicalPath = isBetterAuthPath(pathname)
    ? pathname
    : canonicalPathname(pathname);
  if (canonicalPath !== pathname) {
    const canonicalUrl = new URL(context.url);
    canonicalUrl.pathname = canonicalPath;
    return Response.redirect(canonicalUrl, 308);
  }

  const siteFilename = rootSiteFilename(pathname);
  if (siteFilename) {
    return publicSiteFileResponse(env, context.request, siteFilename);
  }

  if (
    context.params.adminPath !== undefined &&
    context.params.adminPath !== adminPath &&
    !isPublicPageCandidateForDynamicAdminRoute(
      pathname,
      context.params.adminPath,
      adminPath,
    )
  ) {
    return new Response("404", {
      headers: {"content-type": "text/plain; charset=utf-8"},
      status: 404,
    });
  }

  if (isBetterAuthPath(pathname)) {
    return builtInAuthEnabled
      ? next()
      : new Response("404", {
          headers: {"content-type": "text/plain; charset=utf-8"},
          status: 404,
        });
  }

  if (pathname.startsWith("/api/")) {
    const decision = await decideApiRequest(
      env.FEED_DB,
      context.request,
      pathname,
      env.MICROFEED_ADMIN_AUTH_MODE,
    );
    if (decision === "allow-reference") {
      return addLegacyApiDeprecationHeaders(
        await next(),
        context.url,
        pathname,
      );
    }
    if (decision === "not-found") {
      return apiNotFoundResponse();
    }
    if (decision === "unauthorized") {
      return addLegacyApiDeprecationHeaders(
        apiUnauthorizedResponse(),
        context.url,
        pathname,
      );
    }
    if (decision === "insufficient-scope") {
      return addLegacyApiDeprecationHeaders(
        apiInsufficientScopeResponse(),
        context.url,
        pathname,
      );
    }

    if (isUnsafeMethod(context.request.method)) {
      const automationContext = apiWebhookContextHeadersSchema.safeParse({
        "Microfeed-Causation-Id":
          context.request.headers.get("Microfeed-Causation-Id") ?? undefined,
        "Microfeed-Correlation-Id":
          context.request.headers.get("Microfeed-Correlation-Id") ?? undefined,
      });
      if (!automationContext.success) {
        return Response.json(
          {error: "Invalid microfeed automation context header."},
          {status: 400},
        );
      }
    }

    // Sync owns bounded indexed reads and must not load the default feed list.
    if (pathname === "/api/v1/sync/") return next();
    const loaded = await loadFeed(env, context.request, undefined, cache);
    const webGlobalSettings = loaded.content.settings?.webGlobalSettings ?? {};
    context.locals.feedDb = loaded.database;
    context.locals.feedContent = loaded.content;
    context.locals.feedCrud = createFeedCrud(
      loaded.content,
      loaded.database,
      context.request,
    );
    context.locals.publicBucketUrl = resolvePublicBucketUrl(
      webGlobalSettings.publicBucketUrl,
      context.url.hostname,
    );
    return addLegacyApiDeprecationHeaders(
      await next(),
      context.url,
      pathname,
    );
  } else if (isAdminPathname(pathname, adminPath)) {
    const loginPath = adminUrl("login", adminPath);
    const passwordSetupPath = isAdminPasswordSetupPath(pathname, adminPath);
    if (!builtInAuthEnabled && passwordSetupPath) {
      return new Response("404", {
        headers: {"content-type": "text/plain; charset=utf-8"},
        status: 404,
      });
    }
    let protection = adminProtectionStatus(context.request, false);
    if (builtInAuthEnabled) {
      if (passwordSetupPath) {
        return next();
      }
      const auth = createMicrofeedAuth(env, context.request);
      const sessionResult = await auth.api.getSession({
        headers: context.request.headers,
        returnHeaders: true,
      });
      const authSession = sessionResult.response;
      authSessionHeaders = sessionResult.headers;
      if (!authSession && !await hasAdminOwner(env.FEED_DB)) {
        return withAuthSessionCookies(
          adminDashboardLockedResponse(
            !wantsJson(context.request, pathname),
            {
              instanceName: env.MICROFEED_INSTANCE_NAME,
              local: !env.MICROFEED_CLOUDFLARE_ACCOUNT_ID?.trim(),
            },
          ),
          authSessionHeaders,
        );
      }
      if (pathname === loginPath) {
        if (authSession) {
          return withAuthSessionCookies(
            Response.redirect(
              new URL(adminBasePath(adminPath), context.url),
              302,
            ),
            authSessionHeaders,
          );
        }
        return withAuthSessionCookies(await next(), authSessionHeaders);
      }
      if (!authSession) {
        if (wantsJson(context.request, pathname)) {
          return withAuthSessionCookies(
            new Response("Unauthorized", {status: 401}),
            authSessionHeaders,
          );
        }
        const loginUrl = new URL(loginPath, context.url);
        loginUrl.searchParams.set(
          "redirect",
          `${context.url.pathname}${context.url.search}`,
        );
        return withAuthSessionCookies(
          Response.redirect(loginUrl, 302),
          authSessionHeaders,
        );
      }
      context.locals.authSession = authSession.session;
      context.locals.authUser = authSession.user;
      protection = adminProtectionStatus(context.request, true);
    } else if (pathname === loginPath) {
      return Response.redirect(
        new URL(adminBasePath(adminPath), context.url),
        302,
      );
    }
    context.locals.adminProtection = protection;

    if (
      isUnsafeMethod(context.request.method) &&
      !isSameOrigin(context.request, context.url.origin)
    ) {
      return new Response("Forbidden", {status: 403});
    }

    if (isAdminAjax(pathname, adminPath)) {
      const response = await next();
      return authSessionHeaders
        ? withAuthSessionCookies(response, authSessionHeaders)
        : response;
    }

    // The item-edit page loads one item itself so deleted items can return a
    // precise 404 without fetching the default list first.
    const editingExistingItem = isExistingItemEditorPath(pathname, adminPath);
    if (!editingExistingItem) {
      const collectionLoadsWithAjax = isAdminCollectionListPath(
        pathname,
        adminPath,
      );
      let query;
      let itemsOrder;
      let itemsSort;
      if (
        !collectionLoadsWithAjax &&
        pathname.startsWith(adminUrl("items/list", adminPath))
      ) {
        query = itemQueryForStatusFilter(
          context.url.searchParams.get("status"),
        );
        itemsOrder = ITEM_ORDERS.DESC;
        itemsSort = ITEM_SORTS.UPDATED_AT;
      } else if (
        pathname.startsWith(adminUrl("feed/json", adminPath))
      ) {
        query = {"status__!=": STATUSES.DELETED};
      } else if (
        pathname.startsWith(adminUrl("settings/code-editor", adminPath))
      ) {
        query = {"status__!=": STATUSES.DELETED};
      }
      const loaded = await loadFeed(
        env,
        context.request,
        {
          adminProtection: protection,
          includeItems: !collectionLoadsWithAjax,
          itemsOrder,
          itemsSort,
          ...(query
            ? {
                limit: pathname.startsWith(
                  adminUrl("settings/code-editor", adminPath),
                )
                  ? 1
                  : undefined,
                queryKwargs: query,
              }
            : {}),
        },
        cache,
      );
      context.locals.feedDb = loaded.database;
      context.locals.feedContent = loaded.content;
      context.locals.onboardingResult = loaded.onboarding;
    }
  }

  const response = await next();
  return authSessionHeaders
    ? withAuthSessionCookies(response, authSessionHeaders)
    : response;
});

export const onRequest = defineMiddleware(async (context, next) => {
  const cors = publicClientCorsPath(context.url.pathname);
  const response = cors && context.request.method === "OPTIONS"
    ? new Response(null, {status: 204})
    : isForbiddenFormRequest(context.request, context.isPrerendered)
    ? new Response(`Cross-site ${context.request.method} form submissions are forbidden`, {status: 403})
    : await handleRequest(context, next);
  if (!(response instanceof Response)) {
    throw new TypeError("microfeed middleware did not return a response");
  }
  const adminPath = normalizeAdminPath(env.MICROFEED_ADMIN_PATH);
  const protectedResponse = applyAdminSecurityHeaders(context.request, response, adminPath);
  return applyWorkerCachePolicy(context.request, cors ? publicClientCors(protectedResponse) : protectedResponse, {
    adminPath,
    deploymentEnvironment: env.DEPLOYMENT_ENVIRONMENT,
  });
});
