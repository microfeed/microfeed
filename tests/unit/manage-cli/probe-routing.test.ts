import {mkdir, mkdtemp, readFile, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import path from "node:path";

import {Miniflare} from "miniflare";
import {afterEach, expect, it, vi} from "vitest";

import {probeAssetHeaders} from "@/shared/ProbePaths";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it.for(["studio", "wp-admin", "phpmyadmin"])(
  "routes probes to Assets without shadowing content or the /%s/ dashboard",
  async (adminPath, {onTestFinished}) => {
    const root = await mkdtemp(path.join(tmpdir(), "microfeed-probes-"));
    onTestFinished(() => rm(root, {force: true, recursive: true}));
    vi.stubEnv("MICROFEED_STATE_DIRECTORY", path.join(root, "state"));
    const {generateWranglerConfig, localConfig, wranglerConfigPath} =
      await import("../../../manage-cli/lib/config");
    const config = {...localConfig(), adminPath};
    await generateWranglerConfig(config);
    const {assets, compatibility_date} = JSON.parse(
      await readFile(wranglerConfigPath(config), "utf8"),
    );
    const routes: string[] = assets.run_worker_first;
    expect(routes.length).toBeLessThanOrEqual(100);

    const directory = path.join(root, "public");
    await mkdir(directory);
    await writeFile(path.join(directory, "_headers"), probeAssetHeaders());
    await writeFile(path.join(directory, "humans.txt"), "static");
    const runtime = new Miniflare({
      compatibilityDate: compatibility_date,
      modules: true,
      script: "export default { fetch() { return new Response('application') } }",
      assets: {
        directory,
        routerConfig: {
          has_user_worker: true,
          static_routing: {
            user_worker: routes.filter((rule) => rule.startsWith("/")),
            asset_worker: routes.filter((rule) => rule.startsWith("!"))
              .map((rule) => rule.slice(1)),
          },
        },
      },
    });
    onTestFinished(() => runtime.dispose());
    const request = (pathname: string, method = "GET") =>
      runtime.dispatchFetch(`https://feed.example${pathname}`, {method});

    const probes = [
      "/.env?test=1", "/.env.local/", "/.git/HEAD", "/.git/refs/heads/main",
      "/.svn/entries", "/wp-login.php", "/xmlrpc.php/", "/phpmyadmin/index.php",
      "/wp-admin", "/wp-admin/", "/wp-admin/install.php", "/wp-admin/network/settings/",
      "/wp-admin/login", "/wp-admin/Update",
    ];
    const application = [
      "/wp-admin-tools/", "/wp-admin.json", "/phpmyadmin/", "/i/wp-admin/", "/wp-config.php.txt",
      "/media/.git/config", "/api/v1/items/.env", "/ordinary-missing-page/",
    ];
    for (const pathname of probes) {
      if (pathname === `/${adminPath}` || pathname.startsWith(`/${adminPath}/`)) {
        application.push(pathname);
        continue;
      }
      for (const method of ["GET", "HEAD", "POST"]) {
        const response = await request(pathname, method);
        expect(response.status, pathname).toBe(404);
        expect(await response.text(), pathname).toBe("");
        expect(response.headers.get("cache-control"), pathname).toBe("private, no-store");
        expect(response.headers.get("cloudflare-cdn-cache-control"), pathname).toBe("no-store");
      }
    }
    for (const pathname of application) {
      const response = await request(pathname);
      expect(await response.text(), pathname).toBe("application");
    }
    const file = await request("/humans.txt");
    expect(await file.text()).toBe("static");
  },
);
