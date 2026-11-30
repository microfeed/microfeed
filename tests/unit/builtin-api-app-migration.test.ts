import {readFile, readdir} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {describe, expect, it} from "vitest";
import {DEFAULT_API_APP_DEFINITIONS} from "@/shared/ApiApps";
import {OAUTH_SCOPES} from "@/shared/OAuth";

const directory = new URL("../../migrations/", import.meta.url);
const filename = "0030_builtin_api_apps.sql";
async function beforeMigration() {
  const database = new DatabaseSync(":memory:");
  for (const file of (await readdir(directory)).filter(file => file.endsWith(".sql") && file < filename).sort()) {
    database.exec(await readFile(new URL(file, directory), "utf8"));
  }
  return database;
}

describe("built-in API app upgrade", () => {
  it("replaces manual official configuration, invalidates its old policy, and preserves custom apps and CLI", async () => {
    const database = await beforeMigration();
    try {
      database.exec(`UPDATE oauth_client SET name = 'Manual Apple', redirectUris = '["org.other.app:/callback"]',
        apiEnabled = 1, apiScopes = '["content:read"]', apiRevision = 7 WHERE clientId = 'microfeed-apple';
        INSERT INTO oauth_client (id, clientId, name, type, redirectUris, apiApproved, apiEnabled, apiScopes)
          VALUES ('custom-one', 'custom-one', 'Custom', 'native', '["https://custom.example/callback"]', 1, 1, '["content:read"]');`);
      const custom = database.prepare("SELECT * FROM approved_api_apps WHERE clientId = 'custom-one'").get();
      const cli = database.prepare("SELECT * FROM oauth_client WHERE clientId = 'microfeed-cli'").get();
      database.exec(await readFile(new URL(filename, directory), "utf8"));
      for (const app of DEFAULT_API_APP_DEFINITIONS) {
        expect(database.prepare("SELECT * FROM oauth_client WHERE clientId = ?").get(app.clientId)).toMatchObject({
          name: app.name, type: app.type, redirectUris: JSON.stringify(app.redirectUris),
          apiEnabled: Number(app.enabled), apiScopes: JSON.stringify(Object.values(OAUTH_SCOPES)),
          public: 1, requirePKCE: 1, skipConsent: 0, tokenEndpointAuthMethod: "none",
        });
        expect(database.prepare("SELECT * FROM approved_api_apps WHERE clientId = ?").get(app.clientId)).toMatchObject({
          name: app.name, type: app.type, redirectUris: JSON.stringify(app.redirectUris), enabled: Number(app.enabled),
        });
      }
      expect(database.prepare("SELECT apiRevision FROM oauth_client WHERE clientId = 'microfeed-apple'").get()).toEqual({apiRevision: 8});
      expect(database.prepare("SELECT * FROM approved_api_apps WHERE clientId = 'custom-one'").get()).toEqual(custom);
      expect(database.prepare("SELECT * FROM oauth_client WHERE clientId = 'microfeed-cli'").get()).toEqual(cli);
    } finally {database.close();}
  });

  it("does not promote an unapproved registration using a reserved product ID", async () => {
    const database = await beforeMigration();
    try {
      database.exec("UPDATE oauth_client SET apiApproved = 0, name = 'Unapproved' WHERE clientId = 'microfeed-apple'");
      const previous = database.prepare("SELECT * FROM oauth_client WHERE clientId = 'microfeed-apple'").get();
      database.exec(await readFile(new URL(filename, directory), "utf8"));
      expect(database.prepare("SELECT * FROM oauth_client WHERE clientId = 'microfeed-apple'").get()).toEqual(previous);
      expect(database.prepare("SELECT * FROM approved_api_apps WHERE clientId = 'microfeed-apple'").get()).toBeUndefined();
    } finally {database.close();}
  });
});
