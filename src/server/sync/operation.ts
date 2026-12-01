import {env} from "cloudflare:workers";
import {contentResult, type ContentOperation} from "@/server/content/operation";
import {ContentSyncError, syncContent} from "./service";

export const syncContentOperation: ContentOperation = async ({request, query}) => {
  try {
    return contentResult(await syncContent(env.FEED_DB, request, Object.fromEntries(query)), {headers: {"cache-control": "private, no-store"}});
  } catch (error) {
    if (error instanceof ContentSyncError) return contentResult({error: error.message, code: error.code}, {status: error.status, headers: {"cache-control": "no-store"}});
    throw error;
  }
};
