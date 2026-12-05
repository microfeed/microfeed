import {readFile, readdir} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import {describe, expect, it} from "vitest";

const directory = new URL("../../migrations/", import.meta.url);
const filename = "0031_better_auth_1_7.sql";
async function oldDatabase() {
  const db = new DatabaseSync(":memory:");
  db.exec("PRAGMA foreign_keys=ON");
  for (const file of (await readdir(directory)).filter(file => file.endsWith(".sql") && file < filename).sort()) db.exec(await readFile(new URL(file, directory), "utf8"));
  return db;
}

describe("Better Auth 1.7 migration", () => {
  it("preserves accounts, sessions, and issued grants while binding legacy resources and restarting pending authorizations", async () => {
    const db = await oldDatabase();
    try {
      db.exec(`
        INSERT INTO auth_user (id, name, email, emailVerified, createdAt, updatedAt) VALUES ('owner', 'Owner', 'owner@example.com', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
        INSERT INTO auth_account (id, accountId, providerId, userId, password, createdAt, updatedAt) VALUES ('account', 'owner', 'credential', 'owner', 'synthetic-existing-password-hash', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
        INSERT INTO auth_session (id, token, userId, expiresAt, createdAt, updatedAt) VALUES ('session', 'synthetic-session', 'owner', '2099-01-01', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
        INSERT INTO oauth_refresh_token (id, token, clientId, userId, sessionId, expiresAt, createdAt, scopes, resource) VALUES ('refresh', 'synthetic-refresh-hash', 'microfeed-apple', 'owner', 'session', '2099-01-01', CURRENT_TIMESTAMP, '["content:read","offline_access"]', 'https://feed.example.com');
        INSERT INTO oauth_access_token (id, token, clientId, userId, sessionId, refreshId, expiresAt, createdAt, scopes, resource) VALUES ('access', 'synthetic-access-hash', 'microfeed-apple', 'owner', 'session', 'refresh', '2099-01-01', CURRENT_TIMESTAMP, '["content:read"]', 'https://feed.example.com');
        INSERT INTO auth_verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES ('pending', 'pending-flow', '{"query":{"client_id":"microfeed-apple","resource":"https://feed.example.com"}}', '2099-01-01', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
        INSERT INTO auth_verification (id, identifier, value, expiresAt, createdAt, updatedAt) VALUES ('unrelated', 'passkey-challenge', 'unrelated challenge', '2099-01-01', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);
      `);
      const account = db.prepare("SELECT * FROM auth_account").get();
      const session = db.prepare("SELECT * FROM auth_session").get();
      const app = db.prepare("SELECT * FROM approved_api_apps WHERE clientId='microfeed-apple'").get();
      db.exec(await readFile(new URL(filename, directory), "utf8"));
      expect(db.prepare("SELECT * FROM auth_account").get()).toEqual(account);
      expect(db.prepare("SELECT * FROM auth_session").get()).toEqual(session);
      expect(db.prepare("SELECT * FROM approved_api_apps WHERE clientId='microfeed-apple'").get()).toEqual(app);
      for (const table of ["oauth_access_token", "oauth_refresh_token"]) {
        expect(db.prepare(`SELECT clientId, resource, resources, authorizationCodeId FROM ${table}`).get()).toEqual({clientId: "microfeed-apple", resource: "https://feed.example.com", resources: '["https://feed.example.com"]', authorizationCodeId: null});
      }
      expect(db.prepare("SELECT id FROM auth_verification").all()).toEqual([{id: "unrelated"}]);
      expect(db.prepare("SELECT applicationType, clientCredentialsScopes FROM oauth_client WHERE clientId='microfeed-apple'").get()).toEqual({applicationType: "native", clientCredentialsScopes: "[]"});
      expect(db.prepare("PRAGMA foreign_key_check").all()).toEqual([]);
    } finally {db.close();}
  });

  it("classifies clients from their saved application type and enforces unique resource links", async () => {
    const db = await oldDatabase();
    try {
      db.exec(`INSERT INTO oauth_client (id, clientId, type, public, redirectUris) VALUES ('web', 'web', 'web', 1, '["https://client.example/callback"]');`);
      db.exec(await readFile(new URL(filename, directory), "utf8"));
      expect(db.prepare("SELECT applicationType FROM oauth_client WHERE clientId='web'").get()).toEqual({applicationType: "web"});
      expect(db.prepare("SELECT applicationType FROM oauth_client WHERE clientId='microfeed-browser-extension'").get()).toEqual({applicationType: null});
      db.exec(`INSERT INTO oauth_resource (id, identifier, name) VALUES ('resource', 'https://feed.example.com', 'API');
        INSERT INTO oauth_client_resource (id, clientId, resourceId) VALUES ('link', 'web', 'https://feed.example.com');`);
      expect(() => db.exec(`INSERT INTO oauth_client_resource (id, clientId, resourceId) VALUES ('duplicate', 'web', 'https://feed.example.com')`)).toThrow(/UNIQUE/u);
      db.exec("DELETE FROM oauth_client WHERE clientId='web'");
      expect(db.prepare("SELECT COUNT(*) AS count FROM oauth_client_resource").get()).toEqual({count: 0});
    } finally {db.close();}
  });
});
