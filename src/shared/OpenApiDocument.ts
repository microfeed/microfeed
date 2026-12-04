import {createDocument} from "zod-openapi";
import {
  apiChannelInputSchema,
  apiMcpMessageSchema,
  apiMcpResourceMetadataSchema,
  apiPageListQuerySchema,
  apiTagListQuerySchema,
  apiErrorSchema,
  apiTagCreateInputSchema,
  apiTagInputSchema,
  apiTagOutputSchema,
  apiTagListResponseSchema,
  apiFeedSchema,
  apiIdempotencyKeySchema,
  apiItemCreateResponseSchema,
  apiItemIdSchema,
  apiItemInputSchema,
  apiItemOutputSchema,
  apiItemValidationResponseSchema,
  apiPageCreateInputSchema,
  apiPageCreateResponseSchema,
  apiPageInputSchema,
  apiPageListResponseSchema,
  apiPageOutputSchema,
  apiPaginationQuerySchema,
  apiPodcastChaptersSchema,
  apiSearchQuerySchema,
  apiSearchResponseSchema,
  apiSyncQuerySchema,
  apiSyncResponseSchema,
  apiSyncErrorSchema,
  apiClientDiscoverySchema,
  apiOAuthServerMetadataSchema,
  apiSiteFileCreateResponseSchema,
  apiSiteFileInputSchema,
  apiSiteFileListResponseSchema,
  apiSiteFileOutputSchema,
  apiSiteFilePreviewInputSchema,
  apiSiteFilePreviewResponseSchema,
  apiUploadInputSchema,
  apiUploadOutputSchema,
  apiWebhookContextHeadersSchema,
  apiWebhookDeliveryHeadersSchema,
  apiWebhookEventSchema,
} from "./ApiSchemas";
import {
  WEBHOOK_EVENT_DEFINITIONS,
  WEBHOOK_EVENT_EXAMPLES,
} from "./WebhookExamples";
import {MICROFEED_VERSION} from "./Version";
import {API_BASE_PATH} from "./ApiVersion";
import {WEBHOOK_OPENAPI_CODE_SAMPLES} from "./WebhookQuickstarts";
import * as z from "zod";

const json = (schema: z.ZodType) => ({
  content: {"application/json": {schema}},
});
const success = (schema?: z.ZodType) => ({
  description: "Successful response.",
  ...(schema ? json(schema) : {}),
});
const error = (description: string) => ({
  description,
  ...json(apiErrorSchema),
});
const itemPath = z.object({
  itemId: apiItemIdSchema,
});
const itemCreateHeaders = apiWebhookContextHeadersSchema.extend({
  "Idempotency-Key": apiIdempotencyKeySchema.optional(),
});
const channelPath = z.object({
  channelId: z.literal("primary").meta({
    description: "microfeed currently exposes one primary channel.",
  }),
});
const pagePath = z.object({
  pageId: z.string().min(1).meta({description: "The Page ID."}),
});
const pageListQuery = apiPageListQuerySchema;
const siteFilePath = z.object({
  siteFileId: z.string().min(1).meta({description: "The Site File ID."}),
});

const apiKeySecurity = {bearerAuth: [] as string[]};
const readSecurity = [apiKeySecurity];
const writeSecurity = [apiKeySecurity];
const tagListQuery = apiTagListQuerySchema;
function tagOperations(byId: boolean) {
  const path = byId ? z.object({tagId: z.string().min(1)}) : z.object({slug: z.string().min(1)});
  const suffix = byId ? "ById" : "BySlug";
  const description = byId ? "Lookup by immutable ID, including after a slug change." : "Lookup by current normalized slug. Historical slugs return 404 in the API.";
  return {
    get: {security: readSecurity, operationId: `getTag${suffix}`, summary: `Get a tag ${byId ? "by ID" : "by slug"}`, description, tags: ["Tags"],
      requestParams: {path}, responses: {"200": success(apiTagOutputSchema), "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:read."), "404": error("Tag not found or API disabled.")}},
    put: {security: writeSecurity, operationId: `updateTag${suffix}`, summary: "Update a tag", description, tags: ["Tags"],
      requestParams: {path, header: apiWebhookContextHeadersSchema}, requestBody: {required: true, ...json(apiTagInputSchema)},
      responses: {"200": success(apiTagOutputSchema), "400": error("Invalid tag input."), "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:write."), "404": error("Tag not found or API disabled."), "409": error("Name or slug already reserved.")}},
    delete: {security: writeSecurity, operationId: `deleteTag${suffix}`, summary: "Delete a tag", description: "Removes memberships, not items. Historical public URLs return 404.", tags: ["Tags"],
      requestParams: {path, header: apiWebhookContextHeadersSchema}, responses: {"200": success(z.object({})), "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:write."), "404": error("Tag not found or API disabled.")}},
  };
}

const mcpSecurity = [{mcpOAuthBearer: [] as string[]}];
function mcpTransportPath(alias = false) {
  return {
    servers: [{url: "/", description: "This microfeed instance"}],
    post: {
      operationId: alias ? "mcpRequestWithoutSlash" : "mcpRequest",
      summary: "Send an MCP message", tags: ["MCP"], security: mcpSecurity,
      description: "Stateless Streamable HTTP. Enable MCP separately in the dashboard, discover OAuth using the 401 challenge, and obtain a token for the canonical /mcp/ resource. New connections request content:read and content:write by default; clients may explicitly request read-only access. Both /mcp and /mcp/ work without redirects. Tool arguments and permissions are discovered with tools/list; every tool call checks its content scope.",
      requestParams: {header: z.object({
        "MCP-Protocol-Version": z.string().optional(),
        "Mcp-Method": z.string().optional(),
        "Mcp-Name": z.string().optional(),
        Accept: z.string().optional(),
      })},
      requestBody: {required: true, ...json(apiMcpMessageSchema)},
      responses: {
        "200": {description: "JSON-RPC response. Tool domain errors are represented by isError in a successful MCP response.", ...json(apiMcpMessageSchema)},
        "202": {description: "Notification accepted."},
        "400": {description: "Malformed message, mismatched routing headers, or unsupported protocol version."},
        "401": {description: "OAuth access token required; WWW-Authenticate advertises resource_metadata and scope.", headers: z.object({"WWW-Authenticate": z.string()})},
        "403": {description: "Invalid Origin or insufficient tool scope. Scope challenges include WWW-Authenticate.", headers: z.object({"WWW-Authenticate": z.string()})},
        "404": {description: "MCP is disabled or built-in administrator authentication is unavailable."},
        "405": {description: "Unsupported HTTP method."},
        "406": {description: "Unsupported Accept header."},
        "413": {description: "Request exceeds the transport body limit."},
        "415": {description: "Content-Type must be application/json."},
        "500": {description: "Unexpected server failure."},
      },
    },
  };
}
function mcpMetadataPath(alias = false) {
  return {
    servers: [{url: "/", description: "This microfeed instance"}],
    get: {
      operationId: alias ? "getMcpResourceMetadataByPath" : "getMcpResourceMetadata",
      summary: "Discover MCP OAuth authorization", tags: ["MCP"], security: [],
      description: "Public OAuth protected-resource metadata. Trailing-slash forms are accepted directly. Available only while MCP and built-in administrator authentication are enabled.",
      responses: {"200": success(apiMcpResourceMetadataSchema), "404": {description: "MCP unavailable."}},
    },
  };
}

export {API_BASE_PATH};

export const OPENAPI_DOCUMENT = createDocument({
  openapi: "3.1.1",
  info: {
    title: "microfeed API",
    version: MICROFEED_VERSION,
    description:
      "Create, read, update, and delete content in this microfeed instance. " +
      "Send a named API key or approved API app's scoped OAuth token using Bearer authentication. A protected dashboard " +
      "can separately expose experimental, draft-only WebMCP site tools to " +
      "compatible browser agents after the signed-in dashboard is opened; " +
      "WebMCP is separate from the optional OAuth MCP server at /mcp/.",
    license: {
      name: "GNU Affero General Public License v3.0",
      identifier: "AGPL-3.0-only",
    },
  },
  servers: [{url: API_BASE_PATH, description: "This microfeed instance API"}],
  webhooks: {
    microfeedEvent: {
      post: {
        "x-codeSamples": [...WEBHOOK_OPENAPI_CODE_SAMPLES],
        security: [],
        operationId: "receiveMicrofeedWebhook",
        summary: "Receive a microfeed webhook event",
        description:
          "microfeed sends this signed request to each subscribed endpoint. " +
          "Verify the Standard Webhooks headers against the exact raw body, " +
          "deduplicate by webhook-id, durably accept the work, and then return 2xx.",
        requestParams: {header: apiWebhookDeliveryHeadersSchema},
        requestBody: {
          required: true,
          content: {
            "application/json": {
              examples: Object.fromEntries(WEBHOOK_EVENT_DEFINITIONS.map(
                ({description, name, type}) => [
                  type,
                  {description, summary: name, value: WEBHOOK_EVENT_EXAMPLES[type]},
                ],
              )),
              schema: apiWebhookEventSchema,
            },
          },
        },
        responses: {
          "2XX": {description: "The receiver durably accepted the event."},
          default: {
            description:
              "A non-2xx response. Retryable statuses follow the documented delivery policy.",
          },
        },
      },
    },
  },
  tags: [
    {name: "MCP", description: "OAuth-protected Streamable HTTP server, available separately from REST access."},
    {name: "Tags", description: "Manage always-public tags and their item memberships."},
    {name: "Discovery", description: "Public connection metadata for server-approved API clients."},
    {name: "Feed", description: "Read the complete feed."},
    {name: "Items", description: "Create and manage feed items."},
    {name: "Pages", description: "Create and manage standalone public Pages."},
    {name: "Site Files", description: "Manage editable root-level text files."},
    {name: "Search", description: "Find items, Pages, and public tags by title or plain-text content."},
    {name: "Channel", description: "Update the primary channel."},
    {name: "Media", description: "Prepare same-origin media uploads."},
  ],
  paths: {
    "/.well-known/oauth-authorization-server/api/auth": {
      servers: [{url: "/"}],
      get: {operationId: "getOAuthServerMetadata", summary: "Discover the OAuth authorization server", tags: ["Discovery"], security: [],
        description: "Available with built-in login. Public clients use token authentication method none and PKCE S256, independently of MCP enablement. The optional registration endpoint is advertised only when MCP dynamic registration is enabled; API app registrations are server-managed.",
        responses: {"200": success(apiOAuthServerMetadataSchema), "404": {description: "Built-in login disabled."}}},
    },
    "/.well-known/microfeed": {
      servers: [{url: "/"}],
      get: {operationId: "discoverMicrofeedClient", summary: "Discover API, OAuth and sync endpoints", tags: ["Discovery"], security: [],
        description: "Public client discovery while the API and built-in login are enabled. Accepts trailing-slash forms. Official API apps have server-managed client IDs and exact callbacks; custom API app registration is not available. MCP registration remains separate.",
        responses: {"200": success(apiClientDiscoverySchema), "404": {description: "API or built-in login disabled."}}},
    },
    "/.well-known/oauth-protected-resource/api": {
      servers: [{url: "/"}],
      get: {operationId: "getApiResourceMetadata", summary: "Discover API OAuth resource", tags: ["Discovery"], security: [],
        description: "API resource metadata, independent of MCP enablement. The resource is this instance's origin. Accepts trailing-slash forms.",
        responses: {"200": success(apiMcpResourceMetadataSchema), "404": {description: "API or built-in login disabled."}}},
    },
    "/mcp/": mcpTransportPath(),
    "/mcp": mcpTransportPath(true),
    "/.well-known/oauth-protected-resource": mcpMetadataPath(),
    "/.well-known/oauth-protected-resource/mcp": mcpMetadataPath(true),
    "/tags/": {
      get: {security: readSecurity, operationId: "listTags", summary: "List tags", tags: ["Tags"], requestParams: {query: tagListQuery},
        responses: {"200": success(apiTagListResponseSchema), "400": error("Invalid list query."), "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:read."), "404": error("API disabled.")}},
      post: {security: writeSecurity, operationId: "createTag", summary: "Create a public tag", tags: ["Tags"], requestParams: {header: apiWebhookContextHeadersSchema},
        requestBody: {required: true, ...json(apiTagCreateInputSchema)}, responses: {"201": success(apiTagOutputSchema), "400": error("Invalid tag input."), "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:write."), "404": error("API disabled."), "409": error("Name or slug already reserved.")}},
    },
    "/tags/{slug}/": tagOperations(false),
    "/tags/by-id/{tagId}/": tagOperations(true),
    "/i/{slug}/chapters.json": {
      servers: [{url: "/", description: "Public site"}],
      get: {
        security: [],
        operationId: "getPodcastChapters",
        summary: "Get an episode's chapter file",
        description: "Generated from the saved chapter list. Accepts an item ID, current slug, or historical alias. Published and unlisted items are available; unpublished/deleted items, empty chapter lists, offline sites, and disabled RSS return 404. Headless sites remain available. No API key is required.",
        tags: ["Feed"],
        requestParams: {path: z.object({slug: z.string().min(1)})},
        responses: {
          "200": {description: "Podcasting 2.0 JSON chapters, version 1.2.0.", content: {"application/json+chapters": {schema: apiPodcastChaptersSchema}}},
          "302": {description: "Site setup must be completed."},
          "404": {description: "Episode chapters are not publicly available."},
        },
      },
      head: {
        security: [],
        operationId: "headPodcastChapters",
        summary: "Check episode chapter availability",
        description: "Uses the same publication, RSS, and site access rules as GET, without returning a response body.",
        tags: ["Feed"],
        requestParams: {path: z.object({slug: z.string().min(1)})},
        responses: {
          "200": {description: "Episode chapters are available."},
          "302": {description: "Site setup must be completed."},
          "404": {description: "Episode chapters are not publicly available."},
        },
      },
    },
    "/feed/": {
      get: {
        security: readSecurity,
        operationId: "getFeed",
        summary: "Get the feed",
        tags: ["Feed"],
        requestParams: {query: apiPaginationQuerySchema},
        responses: {
          "200": success(apiFeedSchema),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
    },
    "/items/": {
      post: {
        security: writeSecurity,
        operationId: "createItem",
        summary: "Create an item",
        description:
          "Creates an item. The optional image field is cover art; the optional " +
          "attachments array holds at most one main media attachment, which is " +
          "published as JSON Feed attachments[0] and the RSS enclosure. Optional _microfeed.seo, _microfeed.authors, _microfeed.slug, and language configure search/social metadata, authors, and a Unicode item URL. The url field sets the feed Link and HTTP(S) canonical URL. Use _microfeed.podcast for transcripts, chapter entries, podcast participants, and content license. These are exported using the Podcasting 2.0 RSS namespace.",
        tags: ["Items"],
        requestParams: {header: itemCreateHeaders},
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiItemInputSchema}},
        },
        responses: {
          "201": {
            ...success(apiItemCreateResponseSchema),
            headers: {
              "Idempotency-Replayed": {
                description: "Present with value true when an earlier request reserved this idempotency key.",
                schema: {type: "string", enum: ["true"]},
              },
            },
          },
          "400": error("The request body is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "409": error("The item URL is reserved, or the Idempotency-Key was already used with a different item payload."),
        },
      },
    },
    "/items/validate/": {
      post: {
        security: writeSecurity,
        operationId: "validateItem",
        summary: "Validate an item",
        description: "Validates the request with the same schema as item creation and resolves any tag references without creating content, uploading media, or invalidating caches. tag_slugs and tag_ids are mutually exclusive; unknown tags are rejected.",
        tags: ["Items"],
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiItemInputSchema}},
        },
        responses: {
          "200": success(apiItemValidationResponseSchema),
          "400": error("The request body is invalid, both tag reference fields are supplied, or a referenced tag does not exist."),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
    },
    "/items/{itemId}/": {
      get: {
        security: readSecurity,
        operationId: "getItem",
        summary: "Get an item",
        tags: ["Items"],
        requestParams: {path: itemPath},
        responses: {
          "200": success(apiFeedSchema),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The item does not exist."),
        },
      },
      put: {
        security: writeSecurity,
        operationId: "updateItem",
        summary: "Update an item",
        description:
          "Only provided fields are changed; omitted attachments, GUIDs, dates, " +
          "and other fields are preserved. Supplying attachments replaces the one " +
          "main media attachment/RSS enclosure. The image field remains separate " +
          "cover art. The url field sets the feed Link and HTTP(S) canonical URL; null or an empty string restores the local item URL. In _microfeed.seo, omitted properties are preserved and null properties restore defaults. " +
          "Set seo or authors to null to clear all overrides. In _microfeed.podcast, omitted properties are preserved, null clears a property, and supplied lists replace the entire list; null clears the whole podcast object. Empty people and a cleared license inherit channel defaults. Supplying _microfeed.slug explicitly applies and freezes a Unicode URL; old public HTML URLs redirect with 301. IDs and ID-based API/feed endpoints remain stable.",
        tags: ["Items"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: itemPath,
        },
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiItemInputSchema}},
        },
        responses: {
          "409": error("The item URL is reserved or changed concurrently."),
          "200": success(apiItemOutputSchema),
          "400": error("The request body or item ID is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The item does not exist."),
        },
      },
      delete: {
        security: writeSecurity,
        operationId: "deleteItem",
        summary: "Delete an item",
        tags: ["Items"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: itemPath,
        },
        responses: {
          "200": success(z.object({})),
          "400": error("The item ID is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The item does not exist."),
        },
      },
    },
    "/pages/": {
      get: {
        security: readSecurity,
        operationId: "listPages",
        summary: "List Pages",
        tags: ["Pages"],
        requestParams: {query: pageListQuery},
        responses: {
          "200": success(apiPageListResponseSchema),
          "400": error("The list query or cursor is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
      post: {
        security: writeSecurity,
        operationId: "createPage",
        summary: "Create a Page",
        description: "Creates a top-level Page. A format v2 theme must be active before the Page can be published.",
        tags: ["Pages"],
        requestParams: {header: apiWebhookContextHeadersSchema},
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiPageCreateInputSchema}},
        },
        responses: {
          "201": success(apiPageCreateResponseSchema),
          "400": error("The Page input or path is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "409": error("The Page path is already reserved."),
          "422": error("The active theme does not support Pages."),
        },
      },
    },
    "/pages/validate/": {
      post: {
        security: writeSecurity,
        operationId: "validatePage",
        summary: "Validate a Page",
        tags: ["Pages"],
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiPageCreateInputSchema}},
        },
        responses: {
          "200": success(apiItemValidationResponseSchema),
          "400": error("The Page input is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
    },
    "/pages/{pageId}/": {
      get: {
        security: readSecurity,
        operationId: "getPage",
        summary: "Get a Page",
        tags: ["Pages"],
        requestParams: {path: pagePath},
        responses: {
          "200": success(apiPageOutputSchema),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Page does not exist."),
        },
      },
      put: {
        security: writeSecurity,
        operationId: "updatePage",
        summary: "Update a Page",
        description: "Updates a Page. The built-in 404 Page allows content edits, but its path, published state, navigation exclusion, and existence are protected.",
        tags: ["Pages"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: pagePath,
        },
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiPageInputSchema}},
        },
        responses: {
          "200": success(apiPageOutputSchema),
          "400": error("The Page input or path is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Page does not exist."),
          "409": error("The Page path is already reserved."),
          "422": error("The active theme does not support Pages."),
        },
      },
      delete: {
        security: writeSecurity,
        operationId: "deletePage",
        summary: "Delete a Page",
        tags: ["Pages"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: pagePath,
        },
        responses: {
          "200": success(z.object({})),
          "400": error("The built-in 404 Page cannot be deleted."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Page does not exist."),
        },
      },
    },
    "/site-files/": {
      get: {
        security: readSecurity,
        operationId: "listSiteFiles",
        summary: "List Site Files",
        tags: ["Site Files"],
        responses: {
          "200": success(apiSiteFileListResponseSchema),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
      post: {
        security: writeSecurity,
        operationId: "createSiteFile",
        summary: "Create a Site File",
        tags: ["Site Files"],
        requestParams: {header: apiWebhookContextHeadersSchema},
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiSiteFileInputSchema}},
        },
        responses: {
          "201": success(apiSiteFileCreateResponseSchema),
          "400": error("The Site File input is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "409": error("The root filename already exists."),
        },
      },
    },
    "/site-files/validate/": {
      post: {
        security: writeSecurity,
        operationId: "validateSiteFile",
        summary: "Validate a Site File",
        tags: ["Site Files"],
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiSiteFileInputSchema}},
        },
        responses: {
          "200": success(apiItemValidationResponseSchema),
          "400": error("The Site File input is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
    },
    "/site-files/preview/": {
      post: {
        security: writeSecurity,
        operationId: "previewSiteFile",
        summary: "Render a Site File preview",
        description:
          "Renders an unsaved Mustache template with current public feed, _site helpers, up to 100 newest Published items, and up to 100 most recently updated Published Pages. The special 404 Page is excluded. Preview responses are never publicly cached.",
        tags: ["Site Files"],
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiSiteFilePreviewInputSchema}},
        },
        responses: {
          "200": success(apiSiteFilePreviewResponseSchema),
          "400": error("The template or rendered output is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
    },
    "/site-files/{siteFileId}/": {
      get: {
        security: readSecurity,
        operationId: "getSiteFile",
        summary: "Get a Site File",
        tags: ["Site Files"],
        requestParams: {path: siteFilePath},
        responses: {
          "200": success(apiSiteFileOutputSchema),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
      put: {
        security: writeSecurity,
        operationId: "updateSiteFile",
        summary: "Update a Site File draft",
        tags: ["Site Files"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: siteFilePath,
        },
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiSiteFileInputSchema}},
        },
        responses: {
          "200": success(apiSiteFileOutputSchema),
          "400": error("The Site File draft is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
      delete: {
        security: writeSecurity,
        operationId: "deleteSiteFile",
        summary: "Delete a custom Site File",
        tags: ["Site Files"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: siteFilePath,
        },
        responses: {
          "200": success(z.object({})),
          "400": error("Generated Site Files cannot be deleted."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
    },
    "/site-files/{siteFileId}/publish/": {
      post: {
        security: writeSecurity,
        operationId: "publishSiteFile",
        summary: "Publish a Site File draft",
        tags: ["Site Files"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: siteFilePath,
        },
        responses: {
          "200": success(apiSiteFileOutputSchema),
          "400": error("The Site File content is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
    },
    "/site-files/{siteFileId}/reset/": {
      post: {
        security: writeSecurity,
        operationId: "resetSiteFile",
        summary: "Reset a generated Site File",
        tags: ["Site Files"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: siteFilePath,
        },
        responses: {
          "200": success(apiSiteFileOutputSchema),
          "400": error("Only generated Site Files can be reset."),
          "401": error("The Bearer credential is missing or invalid."),
          "404": error("The Site File does not exist."),
        },
      },
    },
    "/sync/": {
      get: {
        operationId: "syncContent", summary: "Sync item text, metadata, and tags", tags: ["Items"], security: readSecurity,
        description: "Initial download and incremental read sync for local SQLite clients. Omit cursor to bootstrap, then persist each returned cursor with its upserts, membership replacements, and deletions in one local transaction. Every returned item or tag replaces its previous local representation; deletion IDs remove entities and their memberships. Continue while has_more is true; later calls with the completed cursor read only changed states using an indexed version range. A fixed upper version bounds each run; concurrent changes arrive in the next run. No Pages, site files, or media bytes. Unknown optional fields may be ignored. Cursors are instance/history/protocol-bound; on reset build a replacement cache before discarding the old one. Existing online mutation operations remain authoritative; writes are never queued by sync.",
        requestParams: {query: apiSyncQuerySchema},
        responses: {
          "200": success(apiSyncResponseSchema),
          "400": {description: "Malformed query or cursor.", ...json(apiSyncErrorSchema)},
          "401": error("Missing or invalid Bearer credential."), "403": error("Requires content:read."),
          "404": error("API disabled."),
          "409": {description: "History or instance changed; bootstrap a replacement content cache.", ...json(apiSyncErrorSchema)},
          "426": {description: "Unsupported sync version; preserve cache and upgrade the client.", ...json(apiSyncErrorSchema)},
        },
      },
    },
    "/search/": {
      get: {
        security: readSecurity,
        operationId: "searchContent",
        summary: "Search items, Pages, and tags",
        description:
          "Searches D1 for non-deleted items, Pages, and public tags. Tag names do not make their items match. Status and publication-date filters apply only to items and Pages. The types query defaults " +
          "to items for backward compatibility. Unquoted terms use AND semantics; " +
          "single- and double-quoted clauses require an exact phrase. Exact " +
          "matches rank before typo-tolerant title matches for word-only queries. " +
          "Clauses with at least two Unicode code points containing Han, Hiragana, " +
          "Katakana, Hangul, Thai, Lao, Khmer, or Myanmar characters use literal " +
          "substring matching with NFC normalization and locale-independent lowercase. " +
          "Queries containing these clauses do not use typo tolerance. " +
          "Single-character API queries retain legacy word/prefix matching. " +
          "Each result is a " +
          "content record with safe title and content highlight segments.",
        tags: ["Search"],
        requestParams: {query: apiSearchQuerySchema},
        responses: {
          "200": success(apiSearchResponseSchema),
          "400": error("The search query, filters, or cursor are invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "403": error("The credential does not have read access."),
          "503": error("Search normalization or indexing is not ready."),
        },
      },
    },
    "/channels/{channelId}/": {
      put: {
        security: writeSecurity,
        operationId: "updatePrimaryChannel",
        summary: "Update the primary channel",
        description: "Optional _microfeed.seo configures homepage metadata; _microfeed.publisher enriches the existing publisher identity; _microfeed.authors supplies default item authors. Omitted properties are preserved; null clears an override. Legacy authors[0].name input still sets the podcast publisher. Use _microfeed.authors for attribution without changing itunes:author. Use _microfeed.podcast for regular participants, funding links, content license, and an advisory feed import lock. Supplied lists replace the entire list; null clears a property or the whole podcast object.",
        tags: ["Channel"],
        requestParams: {
          header: apiWebhookContextHeadersSchema,
          path: channelPath,
        },
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiChannelInputSchema}},
        },
        responses: {
          "200": success(z.object({})),
          "400": error("The request body or channel ID is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
        },
      },
    },
    "/media_files/presigned_urls/": {
      post: {
        security: writeSecurity,
        operationId: "prepareMediaUpload",
        summary: "Prepare a media upload",
        description:
          "Creates a short-lived same-origin upload URL. PUT the raw file bytes " +
          "to presigned_url without a Bearer credential, then save media_url as " +
          "an item image, channel icon, an inline media URL in content_html, " +
          "or attachments[0].url. An item media attachment is published as the " +
          "RSS enclosure. Include item_id for attachments and all non-image " +
          "uploads, including MP4, WebM, and MOV video.",
        tags: ["Media"],
        requestParams: {header: apiWebhookContextHeadersSchema},
        requestBody: {
          required: true,
          content: {"application/json": {schema: apiUploadInputSchema}},
        },
        responses: {
          "201": success(apiUploadOutputSchema),
          "400": error("The upload request is invalid."),
          "401": error("The Bearer credential is missing or invalid."),
          "503": error("Media storage is unavailable."),
        },
      },
    },
  },
  components: {
    securitySchemes: {
      mcpOAuthBearer: {type: "http", scheme: "bearer", bearerFormat: "OAuth access token", description: "An OAuth token issued for this instance’s canonical /mcp/ resource. Discover authorization using WWW-Authenticate and protected-resource metadata. API keys are not accepted by MCP."},
      bearerAuth: {
        type: "http",
        scheme: "bearer",
        description:
          "A named mf_ integration credential or an approved app's OAuth token for the instance-origin API resource, sent using Bearer authentication. MCP resource tokens are not accepted. " +
          "The credential must have the read or write permission required by the operation.",
      },
    },
  },
});

const HTTP_METHODS = ["get", "post", "put", "delete", "patch"] as const;

export const API_OPERATION_SUMMARY = Object.entries(
  OPENAPI_DOCUMENT.paths ?? {},
).flatMap(([pathname, pathItem]) => HTTP_METHODS.flatMap((method) => {
  const operation = pathItem[method];
  return operation
    ? [`${method.toUpperCase()} ${pathname} — ${operation.summary ?? operation.operationId}`]
    : [];
})).join("\n");
