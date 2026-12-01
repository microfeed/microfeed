import type {APIRoute} from "astro";
import {env} from "cloudflare:workers";
import {apiDiscoveryResponse} from "@/server/api/discovery";
export const GET: APIRoute = ({request}) => apiDiscoveryResponse(env, request);
