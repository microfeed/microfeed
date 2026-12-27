import {isAdminPathname} from "./AdminPath";

// Anchor probes at the root. Item, media, API, and other routes can contain
// these names, and a Site File may have a similar name like /wp-config.php.txt.
const files = [
  "/.aws/credentials",
  "/.env",
  "/.htaccess",
  "/.htpasswd",
  "/phpinfo.php",
  "/phpmyadmin/index.php",
  "/wp-config.php",
  "/wp-login.php",
  "/xmlrpc.php",
];
const directories = ["/.git", "/.svn", "/wp-admin"];
const envVariant = "/.env.";
const exactPaths = new Set([...files, ...directories]);
const prefixes = [envVariant, ...directories.map((dir) => `${dir}/`)];

export function isProbePathname(pathname: string, adminPath?: string): boolean {
  const path = pathname.toLowerCase().replace(/\/$/u, "");
  const probe = exactPaths.has(path) || prefixes.some((prefix) => path.startsWith(prefix));
  return probe && !isAdminPathname(pathname, adminPath);
}

export function probeAssetPatterns(adminPath?: string): string[] {
  return [
    ...files.flatMap((file) => [file, `${file}/`]),
    ...directories.flatMap((dir) => [dir, `${dir}/*`]),
    `${envVariant}*`,
  ].filter((pattern) => !isAdminPathname(pattern, adminPath));
}

// _headers only applies to Assets responses. A dashboard served by the
// Worker keeps its own headers even if it uses one of these paths.
export function probeAssetHeaders(): string {
  return probeAssetPatterns().map((pattern) =>
    `\n${pattern}\n  Cache-Control: private, no-store\n  Cloudflare-CDN-Cache-Control: no-store\n`
  ).join("");
}
