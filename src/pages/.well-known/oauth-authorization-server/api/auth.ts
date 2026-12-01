import {oauthProviderAuthServerMetadata} from "@better-auth/oauth-provider";
import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";

import {builtInAdminAuthEnabled} from "@/shared/AdminAuth";
import {mcpAvailable} from "@/server/mcp/settings";
import {createMicrofeedAuth} from "@/server/auth/better-auth";
import {apiOAuthServerMetadataSchema} from "@/shared/ApiSchemas";

export const prerender = false;

export const GET: APIRoute = async ({request}) => {
  if (!builtInAdminAuthEnabled(env.MICROFEED_ADMIN_AUTH_MODE)) {
    return new Response("404", {status: 404});
  }
  const response = await oauthProviderAuthServerMetadata(
    createMicrofeedAuth(env, request, {mcpEnabled: await mcpAvailable(env)}),
  )(request);
  if (!response.ok) return response;
  const metadata = apiOAuthServerMetadataSchema.parse(await response.json());
  // The provider couples this advertisement to open registration. Approved
  // native/API clients and the CLI are public even when MCP registration is off.
  return Response.json(apiOAuthServerMetadataSchema.parse({
    ...metadata,
    token_endpoint_auth_methods_supported: [...new Set([...(metadata.token_endpoint_auth_methods_supported ?? []), "none"])],
    revocation_endpoint_auth_methods_supported: [...new Set([...(metadata.revocation_endpoint_auth_methods_supported ?? []), "none"])],
  }), {headers: response.headers, status: response.status});
};
