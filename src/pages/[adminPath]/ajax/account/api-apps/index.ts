import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {adminOwner} from "@/server/auth/admin-owner";
import {ApiAppError, listApprovedApiApps, saveApprovedApiApp} from "@/server/auth/api-apps";

const handle: APIRoute = async ({locals, request}) => {
  if (!locals.authUser?.id || (await adminOwner(env.FEED_DB))?.id !== locals.authUser.id) return new Response("Not found", {status: 404});
  const headers = {"cache-control": "private, no-store"};
  if (request.method === "GET") return Response.json({apps: await listApprovedApiApps(env.FEED_DB)}, {headers});
  if (request.headers.get("origin") !== new URL(request.url).origin) return new Response("Forbidden", {status: 403});
  try {
    const app = await saveApprovedApiApp(env.FEED_DB, new URL(request.url).origin, await request.json().catch(() => null), request.method === "POST");
    return Response.json({app}, {status: request.method === "POST" ? 201 : 200, headers});
  } catch (error) {
    if (error instanceof ApiAppError) return Response.json({error: error.message}, {status: error.status, headers});
    throw error;
  }
};
export const GET = handle;
export const POST = handle;
export const PUT = handle;
