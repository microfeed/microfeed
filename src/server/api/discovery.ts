import {readApiAccessSettings} from "./api-keys";
import {builtInAdminAuthEnabled} from "@/shared/AdminAuth";
import {apiClientDiscoverySchema, apiMcpResourceMetadataSchema} from "@/shared/ApiSchemas";
import {OAUTH_SCOPES} from "@/shared/OAuth";

export async function apiDiscoveryResponse(runtimeEnv: Env, request: Request): Promise<Response> {
  if (!builtInAdminAuthEnabled(runtimeEnv.MICROFEED_ADMIN_AUTH_MODE) || !(await readApiAccessSettings(runtimeEnv.FEED_DB)).enabled) return new Response("404", {status: 404});
  if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status: 405, headers: {allow: "GET, HEAD"}});
  const origin = new URL(request.url).origin;
  const resource = {
    resource: origin, resource_name: "microfeed API", authorization_servers: [`${origin}/api/auth`],
    bearer_methods_supported: ["header"], scopes_supported: [OAUTH_SCOPES.READ, OAUTH_SCOPES.WRITE],
  };
  const value = new URL(request.url).pathname.replace(/\/$/u, "") === "/.well-known/microfeed"
    ? apiClientDiscoverySchema.parse({api_version: "1", api_base_url: `${origin}/api/v1/`, oauth_resource: origin,
      authorization_server_metadata: `${origin}/.well-known/oauth-authorization-server/api/auth`,
      protected_resource_metadata: `${origin}/.well-known/oauth-protected-resource/api`,
      sync: {url: `${origin}/api/v1/sync/`, versions: [1]}, client_registration: "owner-approved"})
    : apiMcpResourceMetadataSchema.parse(resource);
  return new Response(request.method === "HEAD" ? null : JSON.stringify(value), {headers: {"content-type": "application/json", "cache-control": "no-store"}});
}
