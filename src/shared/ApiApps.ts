import * as z from "zod";
import {OAUTH_SCOPES} from "./OAuth";

export const DEFAULT_API_APP_DEFINITIONS = [
  {clientId: "microfeed-apple", name: "microfeed for Apple", type: "native", redirectUris: ["org.microfeed.apple:/oauth/callback"], enabled: true},
  {clientId: "microfeed-android", name: "microfeed for Android", type: "native", redirectUris: ["org.microfeed.android:/oauth/callback"], enabled: true},
  // Published extension IDs determine its exact callbacks. Add them here and
  // in a migration when the official extension is ready; never use wildcards.
  {clientId: "microfeed-browser-extension", name: "microfeed browser extension", type: "user-agent-based", redirectUris: [], enabled: false},
] as const;

export const approvedApiAppSchema = z.object({
  clientId: z.string().min(1).max(128).regex(/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/u),
  name: z.string().trim().min(1).max(80),
  type: z.enum(["native", "user-agent-based"]),
  redirectUris: z.array(z.string().min(1).max(2048)).max(10),
  scopes: z.array(z.enum([OAUTH_SCOPES.READ, OAUTH_SCOPES.WRITE, OAUTH_SCOPES.OFFLINE])).min(1),
  enabled: z.boolean(),
}).superRefine((app, context) => {
  if (app.enabled && app.redirectUris.length === 0) context.addIssue({code: "custom", message: "Add an exact callback URL before enabling this app.", path: ["redirectUris"]});
  for (const value of app.redirectUris) {
    let valid = false;
    try {
      const url = new URL(value);
      const custom = app.type === "native" && /^[a-z][a-z0-9+.-]*\.[a-z0-9+.-]+:$/u.test(url.protocol) &&
        !["chrome-extension:", "moz-extension:"].includes(url.protocol);
      const loopback = app.type === "native" && url.protocol === "http:" && ["127.0.0.1", "[::1]"].includes(url.hostname);
      valid = (url.protocol === "https:" || custom || loopback) && !url.username && !url.password && !url.hash && !value.includes("*") && !/[\s\u0000-\u001f]/u.test(value);
    } catch { /* Report one form error below. */ }
    if (!valid) context.addIssue({code: "custom", message: "Use an exact HTTPS callback or a native app's reverse-domain URL scheme or loopback URL. Wildcards are not allowed.", path: ["redirectUris"]});
  }
});
export type ApprovedApiApp = z.infer<typeof approvedApiAppSchema>;
