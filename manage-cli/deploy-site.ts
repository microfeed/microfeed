import type {Account, CommandRunner, MicrofeedConfig} from "./types";
import {
  authenticate,
  connectCommand,
  deployCommand,
  domainCommand,
  initCommand,
  siteNameGuidance,
  statusCommand,
  validateWorkerName,
  type Flags,
} from "./commands";
import {normalizeOwnerEmail, validateOwnerEmail} from "./lib/auth";
import {
  CloudflareClient,
  type DiscoveredMicrofeedWorker,
} from "./lib/cloudflare";
import {
  instanceSummaries,
  isR2Ready,
  normalizeLocalInstanceName,
  readConfig,
  validateLocalInstanceName,
  workerName,
} from "./lib/config";
import {
  askChoice,
  askConfirm,
  askText,
  prompts,
  withSpinner,
} from "./lib/prompts";
import {repositoryRoot, runCommand, runYarnScript} from "./lib/process";

const MINIMUM_NODE_MAJOR = 22;
const MINIMUM_NODE_MINOR = 12;
const NEW_SITE_CHOICE = "__microfeed_new_site__";

/**
 * Files that deployment executes or trusts. The deployment skill requires an
 * explicit, named approval before a dirty checkout containing them is built.
 */
export const SECURITY_SENSITIVE_PATHS: readonly string[] = [
  "package.json",
  "yarn.lock",
  ".yarn/",
  "manage-cli/",
  ".github/workflows/create-or-update-microfeed.yml",
  "wrangler.jsonc",
  "wrangler.template.jsonc",
  "astro.config.ts",
  ".agents/skills/deploy-microfeed/",
];

export interface DeploymentReadiness {
  accountSelected: boolean;
  administratorLogin: "active" | "pending";
  cloudflareAuthorized: boolean;
  localReady: boolean;
  mediaStorage: "disabled" | "pending" | "ready";
  publicSiteVerified: boolean;
  siteChoicesConfirmed: boolean;
  siteDeployed: boolean;
  webAddress: "custom" | "free" | "pending";
}

export interface NewSiteChoices {
  administratorEmail: string;
  customHostname: string | null;
  instanceName: string;
  siteName: string;
}

function flagString(flags: Flags, name: string): string | undefined {
  const value = flags[name];
  return typeof value === "string" ? value : undefined;
}

function flagBoolean(flags: Flags, name: string): boolean {
  return flags[name] === true;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function nodeVersionIsSupported(version: string): boolean {
  const [major, minor] = version.replace(/^v/u, "").split(".")
    .map((part) => Number.parseInt(part, 10));
  if (
    major === undefined || minor === undefined ||
    !Number.isFinite(major) || !Number.isFinite(minor)
  ) {
    return false;
  }
  return major > MINIMUM_NODE_MAJOR ||
    (major === MINIMUM_NODE_MAJOR && minor >= MINIMUM_NODE_MINOR);
}

export function assertSupportedNodeVersion(version: string): void {
  if (nodeVersionIsSupported(version)) {
    return;
  }
  throw new Error(
    `microfeed needs Node.js ${MINIMUM_NODE_MAJOR}.${MINIMUM_NODE_MINOR} or ` +
      `newer. This command is running Node.js ${version}. Install a newer ` +
      "Node.js, then rerun `yarn deploy`. No Cloudflare resources were " +
      "changed.",
  );
}

export function parseGitStatusPaths(output: string): string[] {
  const paths: string[] = [];
  for (const rawLine of output.split("\n")) {
    const line = rawLine.replace(/\r$/u, "");
    if (line.length < 4 || line.trim().length === 0) {
      continue;
    }
    const entry = line.slice(3).trim();
    const renamed = entry.split(" -> ");
    let candidate = (renamed.at(-1) ?? entry).trim();
    if (candidate.startsWith('"') && candidate.endsWith('"')) {
      candidate = candidate.slice(1, -1);
    }
    if (candidate) {
      paths.push(candidate);
    }
  }
  return paths;
}

export function securitySensitiveChanges(
  paths: readonly string[],
): string[] {
  return paths.filter((file) =>
    SECURITY_SENSITIVE_PATHS.some((sensitive) =>
      sensitive.endsWith("/") ? file.startsWith(sensitive) : file === sensitive
    )
  );
}

export function isPendingPasswordSetupError(message: string): boolean {
  return message.includes("dashboard is safely locked") ||
    message.includes("usable password link is missing");
}

export function validateCustomHostname(
  hostname: string,
): string | undefined {
  const normalized = hostname.trim().toLowerCase().replace(/\.$/u, "");
  if (!normalized) {
    return "A web address is required.";
  }
  if (normalized.includes("://") || normalized.includes("/")) {
    return "Use only the web address, for example feed.example.com.";
  }
  if (
    !/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/u.test(normalized)
  ) {
    return "Use a full domain name such as feed.example.com.";
  }
  return undefined;
}

export function readinessChecklist(readiness: DeploymentReadiness): string[] {
  const mark = (complete: boolean): string => complete ? "✅" : "⬜";
  const media = readiness.mediaStorage === "ready"
    ? "✅ Media storage is ready"
    : readiness.mediaStorage === "disabled"
    ? "✅ Media storage is explicitly disabled"
    : "⬜ Media storage is pending Cloudflare activation";
  const webAddress = readiness.webAddress === "custom"
    ? "✅ Custom web address verified"
    : readiness.webAddress === "free"
    ? "✅ Free Cloudflare address accepted at your choice"
    : "⬜ Web address choice is pending";
  return [
    `${mark(readiness.localReady)} Local project and required software are ready`,
    `${mark(readiness.cloudflareAuthorized)} Cloudflare sign-in is authorized`,
    `${mark(readiness.accountSelected)} Cloudflare account is selected`,
    `${mark(readiness.siteChoicesConfirmed)} Site choices are confirmed`,
    `${mark(readiness.siteDeployed)} Site and content database are deployed`,
    media,
    `${mark(readiness.publicSiteVerified)} Public site is verified`,
    readiness.administratorLogin === "active"
      ? "✅ Administrator password is created and the protected login is active"
      : "⬜ Administrator password is not created yet",
    webAddress,
  ];
}

export function newSiteSummary(choices: NewSiteChoices): string {
  return [
    `Site name: ${choices.siteName}`,
    `Cloudflare application (Worker): ${choices.siteName}`,
    `Content database (D1): ${choices.siteName}-db`,
    `Media storage (R2): ${choices.siteName}-media`,
    "Dashboard path: /admin",
    `Administrator sign-in: ${choices.administratorEmail} (built-in login)`,
    `Web address: ${
      choices.customHostname
        ? `https://${choices.customHostname}`
        : `your free ${choices.siteName}.workers.dev address`
    }`,
  ].join("\n");
}

async function verifyLockedDependencies(
  flags: Flags,
  runner: CommandRunner,
): Promise<void> {
  if (flagBoolean(flags, "skip-install")) {
    prompts.log.warn(
      "Skipped locked dependency verification because --skip-install was " +
        "passed. microfeed builds the packages already installed here.",
    );
    return;
  }
  await withSpinner(
    {
      error: "Locked dependency verification failed",
      start: "Verifying locked dependencies",
      success: "Locked dependencies verified",
    },
    () => runYarnScript(
      runner,
      "install",
      {},
      ["--immutable", "--check-cache"],
    ).then(() => undefined),
  );
}

async function verifyWorkingTree(
  flags: Flags,
  runner: CommandRunner,
): Promise<void> {
  const status = await runner(
    "git",
    ["status", "--short", "--untracked-files=all"],
    {allowFailure: true, cwd: repositoryRoot},
  );
  if (status.exitCode !== 0) {
    prompts.log.info(
      "This workspace is not a Git checkout, so uncommitted changes cannot " +
        "be reviewed before the build.",
    );
    return;
  }
  const changed = parseGitStatusPaths(status.stdout);
  if (changed.length === 0) {
    return;
  }
  const sensitive = securitySensitiveChanges(changed);
  const visible = changed.slice(0, 20);
  prompts.note(
    [
      "These uncommitted files will be built and deployed:",
      ...visible.map((file) => `  ${file}`),
      ...(changed.length > visible.length
        ? [`  … and ${changed.length - visible.length} more`]
        : []),
      ...(sensitive.length > 0
        ? [
            "",
            "Deployment executes or trusts these files, so review them first:",
            ...sensitive.map((file) => `  ${file}`),
          ]
        : []),
    ].join("\n"),
    "Uncommitted changes",
  );
  if (flagBoolean(flags, "yes")) {
    throw new Error(
      "This workspace has uncommitted changes, so microfeed stopped before " +
        "deploying them automatically. Review the listed files and commit " +
        "them, or rerun without --yes to approve this exact working tree " +
        "interactively. No Cloudflare resources were changed.",
    );
  }
  const approved = await askConfirm(
    sensitive.length > 0
      ? "Do you trust these exact files, including the deployment-executed " +
        "files listed above, and want to deploy them?"
      : "Deploy this exact working tree?",
    false,
  );
  if (!approved) {
    throw new Error(
      "Deployment cancelled before any Cloudflare change. Commit or review " +
        "the listed files, then rerun `yarn deploy`.",
    );
  }
}

interface SavedTarget {
  config: MicrofeedConfig;
  instanceName: string;
}

interface DeploymentTargets {
  available: DiscoveredMicrofeedWorker[];
  saved: SavedTarget[];
}

async function deploymentTargets(
  cloudflare: CloudflareClient,
  account: Account,
): Promise<DeploymentTargets> {
  const summaries = await instanceSummaries();
  const saved = summaries
    .filter(({config}) =>
      config.hosting === "cloudflare" &&
      config.accountId === account.id &&
      config.deploymentEnvironment !== "preview"
    )
    .map(({config, name}) => ({config, instanceName: name}));
  const savedWorkers = new Set(saved.map(({config}) => workerName(config)));
  const discovered = await withSpinner(
    {
      error: "Cloudflare site discovery failed",
      start: `Looking for existing microfeed sites in ${account.name}`,
      success: "Cloudflare sites discovered",
    },
    () => cloudflare.discoverMicrofeedWorkers(account),
  );
  return {
    available: discovered.filter((worker) =>
      worker.deploymentEnvironment === "production" &&
      !savedWorkers.has(worker.workerName)
    ),
    saved,
  };
}

async function chooseTarget(
  targets: DeploymentTargets,
  flags: Flags,
): Promise<{kind: "install" | "new" | "saved"; instanceName?: string; workerName?: string}> {
  const requestedWorker = flagString(flags, "worker");
  if (requestedWorker) {
    const savedWorker = targets.saved.find(({config}) =>
      workerName(config) === requestedWorker
    );
    if (savedWorker) {
      return {instanceName: savedWorker.instanceName, kind: "saved"};
    }
    if (targets.available.some((worker) =>
      worker.workerName === requestedWorker
    )) {
      return {kind: "install", workerName: requestedWorker};
    }
    throw new Error(
      `No Cloudflare site named \`${requestedWorker}\` was found in this ` +
        "account. Run `yarn manage instances` to review sites. No Cloudflare " +
        "resources were changed.",
    );
  }
  const requested = flagString(flags, "instance") ??
    process.env.MICROFEED_INSTANCE;
  if (requested) {
    const error = validateLocalInstanceName(requested);
    if (error) {
      throw new Error(`Invalid instance name \`${requested}\`. ${error}`);
    }
    const saved = targets.saved.find(({instanceName}) =>
      instanceName === requested
    );
    if (!saved) {
      throw new Error(
        `No saved Cloudflare site named \`${requested}\` belongs to this ` +
          "Cloudflare account. Run `yarn manage instances` to review saved " +
          "sites, or omit --instance to choose here. No Cloudflare resources " +
          "were changed.",
      );
    }
    return {instanceName: saved.instanceName, kind: "saved"};
  }
  const candidates = targets.saved.length + targets.available.length;
  if (candidates === 0) {
    prompts.log.info(
      "No microfeed site was found in this Cloudflare account, so a new site " +
        "will be created.",
    );
    return {kind: "new"};
  }
  if (flagBoolean(flags, "yes")) {
    if (targets.saved.length === 1 && targets.available.length === 0) {
      return {instanceName: targets.saved[0]!.instanceName, kind: "saved"};
    }
    throw new Error(
      "Several sites or accounts are available. Rerun with " +
        "`--instance <name>` for a saved site or `--worker <name>` for a " +
        "discovered one. No Cloudflare resources were changed.",
    );
  }
  const choice = await askChoice("Which site should this command prepare?", [
    ...targets.saved.map(({config, instanceName}) => ({
      hint: "already managed in this clone",
      label: `${instanceName} — ${workerName(config)}`,
      value: `saved:${instanceName}`,
    })),
    ...targets.available.map((worker) => ({
      hint: "existing Cloudflare site, not saved in this clone",
      label: `Connect ${worker.workerName}`,
      value: `install:${worker.workerName}`,
    })),
    {
      hint: "create a new Cloudflare site",
      label: "Create a new site",
      value: NEW_SITE_CHOICE,
    },
  ]);
  if (choice === NEW_SITE_CHOICE) {
    return {kind: "new"};
  }
  const [kind, value] = choice.split(":", 2) as [string, string];
  return kind === "saved"
    ? {instanceName: value, kind: "saved"}
    : {kind: "install", workerName: value};
}

async function collectCustomHostname(flags: Flags): Promise<string | null> {
  const supplied = flagString(flags, "hostname");
  if (supplied !== undefined) {
    const error = validateCustomHostname(supplied);
    if (error) {
      throw new Error(`Invalid web address \`${supplied}\`. ${error}`);
    }
    return supplied.trim().toLowerCase().replace(/\.$/u, "");
  }
  if (flagBoolean(flags, "workers-dev")) {
    return null;
  }
  if (flagBoolean(flags, "yes")) {
    throw new Error(
      "Choose a web address before deploying automatically: pass " +
        "`--hostname <feed.example.com>` to use your own address, or " +
        "`--workers-dev` to accept the free Cloudflare address. No " +
        "Cloudflare resources were changed.",
    );
  }
  const useCustom = await askConfirm(
    "Would you like to use your own web address (for example, " +
      "feed.example.com)? You can add one later.",
    false,
  );
  if (!useCustom) {
    return null;
  }
  const hostname = await askText("Custom web address");
  const error = validateCustomHostname(hostname);
  if (error) {
    throw new Error(`Invalid web address \`${hostname}\`. ${error}`);
  }
  return hostname.trim().toLowerCase().replace(/\.$/u, "");
}

async function collectNewSiteChoices(flags: Flags): Promise<NewSiteChoices> {
  let siteName = flagString(flags, "project-name");
  if (siteName === undefined && flagBoolean(flags, "yes")) {
    throw new Error(
      "Pass `--project-name <name>` to create a site automatically. Choose a " +
        "globally unique name; replace the dots of a custom address with " +
        "hyphens, so my.domainname.com becomes my-domainname-com. No " +
        "Cloudflare resources were changed.",
    );
  }
  if (siteName === undefined) {
    const guidance = siteNameGuidance();
    prompts.note(guidance.message, guidance.title);
    siteName = await askText("Site name");
  }
  const siteNameError = validateWorkerName(siteName);
  if (siteNameError) {
    throw new Error(`Invalid site name \`${siteName}\`. ${siteNameError}`);
  }
  let administratorEmail = flagString(flags, "owner-email");
  if (administratorEmail === undefined && flagBoolean(flags, "yes")) {
    throw new Error(
      "Pass `--owner-email <email>` to create a site automatically. This is " +
        "the email you will use to sign in to the microfeed dashboard. Do not " +
        "pass a password. No Cloudflare resources were changed.",
    );
  }
  if (administratorEmail === undefined) {
    prompts.note(
      "This is the email you will use to sign in to your microfeed dashboard. " +
        "It does not need to match your Cloudflare login and is not shown " +
        "publicly. Do not send a password: choose it in the browser when " +
        "microfeed prints a private setup link.",
      "Dashboard sign-in email",
    );
    administratorEmail = await askText("Dashboard sign-in email");
  }
  const emailError = validateOwnerEmail(administratorEmail);
  if (emailError) {
    throw new Error(emailError);
  }
  const customHostname = await collectCustomHostname(flags);
  return {
    administratorEmail: normalizeOwnerEmail(administratorEmail),
    customHostname,
    instanceName: normalizeLocalInstanceName(siteName),
    siteName,
  };
}

function deploymentFlags(
  flags: Flags,
  instanceName: string,
  accountId: string,
): Flags {
  const inherited: Flags = {
    ...flags,
    "account-id": accountId,
    instance: instanceName,
  };
  for (
    const name of [
      "hostname",
      "owner-email",
      "project-name",
      "skip-install",
      "worker",
      "workers-dev",
    ]
  ) {
    delete inherited[name];
  }
  return inherited;
}

async function readSavedConfig(
  instanceName: string,
): Promise<MicrofeedConfig> {
  const config = await readConfig(false, instanceName);
  if (!config) {
    throw new Error(
      `microfeed could not read the saved state for \`${instanceName}\` ` +
        "after preparing it. Run `yarn manage instances` to inspect this " +
        "clone.",
    );
  }
  return config;
}

async function verifyDeployedSite(
  flags: Flags,
  instanceName: string,
  accountId: string,
  runner: CommandRunner,
): Promise<{config: MicrofeedConfig; passwordPending: boolean}> {
  const statusFlags = deploymentFlags(flags, instanceName, accountId);
  try {
    await statusCommand(statusFlags, runner);
  } catch (error) {
    const detail = errorMessage(error);
    if (!isPendingPasswordSetupError(detail)) {
      throw error;
    }
    prompts.log.warn(detail);
    return {
      config: await readSavedConfig(instanceName),
      passwordPending: true,
    };
  }
  return {
    config: await readSavedConfig(instanceName),
    passwordPending: false,
  };
}

function reportReadiness(
  config: MicrofeedConfig,
  input: {
    customHostnameRequested: boolean;
    passwordPending: boolean;
  },
): void {
  const mediaStorage = isR2Ready(config)
    ? "ready"
    : config.r2.setupMode === "disabled"
    ? "disabled"
    : "pending";
  prompts.note(
    readinessChecklist({
      accountSelected: true,
      administratorLogin: input.passwordPending ? "pending" : "active",
      cloudflareAuthorized: true,
      localReady: true,
      mediaStorage,
      // statusCommand verifies the public site before it reports a pending
      // password, so reaching this report always means the site was verified.
      publicSiteVerified: true,
      siteChoicesConfirmed: true,
      siteDeployed: true,
      webAddress: config.customDomain
        ? "custom"
        : input.customHostnameRequested
        ? "pending"
        : "free",
    }).join("\n"),
    "Deployment readiness",
  );
  if (input.passwordPending) {
    prompts.log.info(
      "Open the newest private password link printed above in your browser, " +
        "choose your password, then run `yarn manage status --instance " +
        `${config.instanceName}\` to confirm the protected login.`,
    );
  }
}

export async function deploySiteCommand(
  flags: Flags = {},
  runner: CommandRunner = runCommand,
): Promise<void> {
  if (flagBoolean(flags, "preview") || flagBoolean(flags, "local")) {
    throw new Error(
      "`deploy-site` prepares the production site in one guided run. Use " +
        "`yarn manage init --preview` for an isolated preview environment or " +
        "`yarn manage deploy --local` for a local-only instance.",
    );
  }
  assertSupportedNodeVersion(process.versions.node);
  prompts.intro("One-command microfeed deployment");
  await verifyLockedDependencies(flags, runner);
  await verifyWorkingTree(flags, runner);

  const context = {
    cloudflare: new CloudflareClient(runner),
    flags,
    instanceName: undefined,
    runner,
  };
  const account = await authenticate(context);
  const targets = await deploymentTargets(context.cloudflare, account);
  const target = await chooseTarget(targets, flags);

  if (target.kind === "install" && target.workerName) {
    const requestedInstance = flagString(flags, "instance") ??
      process.env.MICROFEED_INSTANCE;
    const instanceName = requestedInstance ??
      normalizeLocalInstanceName(target.workerName);
    const instanceError = validateLocalInstanceName(instanceName);
    if (instanceError) {
      throw new Error(`Invalid instance name \`${instanceName}\`. ${instanceError}`);
    }
    prompts.note(
      `microfeed will save Cloudflare site ${target.workerName} in this clone ` +
        `as the instance \`${instanceName}\`. Connecting only reads ` +
        "Cloudflare and writes local state.",
      "Connect this Cloudflare site",
    );
    if (!flagBoolean(flags, "yes")) {
      const confirmed = await askConfirm(
        `Save ${target.workerName} as \`${instanceName}\`?`,
        true,
      );
      if (!confirmed) {
        throw new Error("Deployment cancelled before any Cloudflare change.");
      }
    }
    await connectCommand({
      ...flags,
      "account-id": account.id,
      instance: instanceName,
      worker: target.workerName,
    }, runner);
    const deployFlags = deploymentFlags(flags, instanceName, account.id);
    await deployCommand(deployFlags, runner);
    const verified = await verifyDeployedSite(
      flags,
      instanceName,
      account.id,
      runner,
    );
    reportReadiness(verified.config, {
      customHostnameRequested: false,
      passwordPending: verified.passwordPending,
    });
    prompts.outro(`microfeed is ready: ${verified.config.deploymentUrl}`);
    return;
  }

  if (target.kind === "saved" && target.instanceName) {
    const config = await readSavedConfig(target.instanceName);
    prompts.note(
      [
        `Site: ${workerName(config)}`,
        `Saved instance: ${config.instanceName}`,
        `Current address: ${
          config.customDomain
            ? `https://${config.customDomain}`
            : config.deploymentUrl ?? "not deployed yet"
        }`,
      ].join("\n"),
      "Deployment target",
    );
    const deployFlags = deploymentFlags(flags, config.instanceName, account.id);
    await deployCommand(deployFlags, runner);
    const verified = await verifyDeployedSite(
      flags,
      config.instanceName,
      account.id,
      runner,
    );
    reportReadiness(verified.config, {
      customHostnameRequested: false,
      passwordPending: verified.passwordPending,
    });
    prompts.outro(`microfeed is ready: ${verified.config.deploymentUrl}`);
    return;
  }

  const choices = await collectNewSiteChoices(flags);
  prompts.note(newSiteSummary(choices), "Cloudflare will create these resources");
  if (!flagBoolean(flags, "yes")) {
    const confirmed = await askConfirm("Create this site now?", true);
    if (!confirmed) {
      throw new Error(
        "Deployment cancelled before any Cloudflare change.",
      );
    }
  }
  await initCommand({
    ...flags,
    "account-id": account.id,
    "admin-auth": "built-in",
    "admin-path": "admin",
    "d1-name": `${choices.siteName}-db`,
    instance: choices.instanceName,
    "owner-email": choices.administratorEmail,
    "project-name": choices.siteName,
    "r2-name": `${choices.siteName}-media`,
    yes: true,
  }, runner);
  if (choices.customHostname) {
    await domainCommand({
      ...deploymentFlags(flags, choices.instanceName, account.id),
      hostname: choices.customHostname,
      yes: true,
    }, runner);
  }
  const verified = await verifyDeployedSite(
    flags,
    choices.instanceName,
    account.id,
    runner,
  );
  reportReadiness(verified.config, {
    customHostnameRequested: choices.customHostname !== null,
    passwordPending: verified.passwordPending,
  });
  prompts.outro(
    verified.passwordPending
      ? "Site deployed. Finish the private browser password step above to " +
        "complete the deployment."
      : `microfeed is ready: ${verified.config.deploymentUrl}`,
  );
}
