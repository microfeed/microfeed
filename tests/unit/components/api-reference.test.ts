import {describe, expect, it} from "vitest";

import {interactiveApiDocument} from "@/components/api/ApiReference";
import {OPENAPI_DOCUMENT} from "@/shared/OpenApiDocument";

describe("interactive API reference", () => {
  it("offers API-key Bearer input without a generic app authorization action", () => {
    const source = OPENAPI_DOCUMENT as unknown as Record<string, unknown>;
    const interactive = interactiveApiDocument(source) as {
      components: {securitySchemes: Record<string, unknown>};
      paths: Record<string, Record<string, {security?: Record<string, unknown>[]}>>;
    };

    expect(interactive.components.securitySchemes).toHaveProperty("bearerAuth");
    expect(interactive.components.securitySchemes).not.toHaveProperty("oauth2");
    for (const path of Object.values(interactive.paths)) {
      for (const operation of Object.values(path)) {
        for (const requirement of operation.security ?? []) {
          expect(requirement).not.toHaveProperty("oauth2");
        }
      }
    }

    expect(JSON.stringify(source)).not.toContain('"oauth2"');
  });

  it("removes compatibility security schemes from a clone without mutating the source", () => {
    const source = {
      components: {
        securitySchemes: {
          bearerAuth: {scheme: "bearer", type: "http"},
          oauth2: {flows: {}, type: "oauth2"},
        },
      },
      info: {title: "Example", version: "1.0.0"},
      openapi: "3.1.0",
      paths: {
        "/api/v1/items": {
          get: {security: [{bearerAuth: []}, {oauth2: []}]},
        },
      },
    };
    const snapshot = JSON.parse(JSON.stringify(source)) as unknown;
    const interactive = interactiveApiDocument(source) as {
      components: {securitySchemes: Record<string, unknown>};
      paths: Record<string, Record<string, {security?: Record<string, unknown>[]}>>;
    };

    expect(interactive.components.securitySchemes).toHaveProperty("bearerAuth");
    expect(interactive.components.securitySchemes).not.toHaveProperty("oauth2");
    expect(interactive.paths["/api/v1/items"]!.get!.security).toEqual([
      {bearerAuth: []},
    ]);
    expect(source).toEqual(snapshot);
  });
});
