import {contentApiRoute} from "@/server/content/operation";
import {syncContentOperation} from "@/server/sync/operation";
export const GET = contentApiRoute(syncContentOperation);
