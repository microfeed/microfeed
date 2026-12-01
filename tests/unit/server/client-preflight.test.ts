import {afterEach, describe, expect, it} from "vitest";
import {createServer, type ViteDevServer} from "vite";
import config from "../../../astro.config";
import {publicClientCors, publicClientCorsPath} from "@/server/auth/cors";

let server: ViteDevServer | undefined;
afterEach(async () => {await server?.close(); server = undefined;});

describe("development public-client preflight", () => {
  it("lets the app answer OAuth/API preflights while retaining Vite's origin protection", async () => {
    // Exercise Astro's real dev Fetch Metadata guard as well as Vite's CORS
    // layer; direct application-middleware calls miss both interception points.
    const guardModule = new URL("dist/vite-plugin-astro-server/sec-fetch.js", import.meta.resolve("astro/package.json"));
    const {secFetchMiddleware} = await import(guardModule.href);
    server = await createServer({
      configFile: false, logLevel: "silent", server: {host: "127.0.0.1", port: 0, cors: config.vite?.server?.cors},
      plugins: [{name: "public-client-preflight-fixture", configureServer(vite) {
        vite.middlewares.use(secFetchMiddleware({warn() {}}, []));
        return () => vite.middlewares.use((req, res) => {
          const path = new URL(req.url ?? "/", "http://localhost").pathname;
          if (req.method === "OPTIONS" && publicClientCorsPath(path)) {
            const response = publicClientCors(new Response(null, {status: 204}));
            response.headers.forEach((value, name) => res.setHeader(name, value));
            res.statusCode = response.status; res.end();
          } else {res.statusCode = 403; res.end("Forbidden");}
        });
      }}, ...(config.vite?.plugins ?? [])],
    });
    await server.listen();
    const address = server.httpServer?.address();
    if (!address || typeof address === "string") throw new Error("Test server did not bind a TCP port");
    const origin = `http://127.0.0.1:${address.port}`;
    const headers = {origin: "chrome-extension://aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "access-control-request-method": "POST", "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "empty"};
    for (const path of ["/api/auth/oauth2/token", "/api/v1/sync/"]) {
      const response = await fetch(origin + path, {method: "OPTIONS", headers});
      expect(response.status).toBe(204);
      expect(response.headers.get("access-control-allow-origin")).toBe("*");
      expect(response.headers.has("access-control-allow-credentials")).toBe(false);
    }
    const privateRoute = await fetch(origin + "/admin/ajax/account/api-apps/", {method: "OPTIONS", headers});
    expect(privateRoute.status).toBe(403);
    expect(privateRoute.headers.has("access-control-allow-origin")).toBe(false);
    const cookieRequest = await fetch(origin + "/api/auth/oauth2/token", {method: "OPTIONS", headers: {...headers, cookie: "session=test-only"}});
    expect(cookieRequest.status).toBe(403);
    const source = await fetch(origin + "/source-probe.js", {headers: {origin: "https://untrusted.example"}});
    expect(source.headers.has("access-control-allow-origin")).toBe(false);
  }, 10_000);
});
