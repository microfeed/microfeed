import {adminNavigationTitle} from "@/shared/AdminNavigation";
import {adminUrl, isAdminPathname} from "@/shared/AdminPath";

type TransitionEventData = DocumentEventMap["astro:before-preparation"];
type Navigate = (href: string, options: {history: "replace"}) => Promise<void>;

function staysInProtectedAdmin(destination: URL, adminPath: string) {
  const loginPath = adminUrl("login", adminPath);
  return isAdminPathname(destination.pathname, adminPath) &&
    destination.pathname !== loginPath.slice(0, -1) &&
    !destination.pathname.startsWith(loginPath);
}

export function prepareAdminNavigation(
  event: TransitionEventData,
  adminPath: string,
  navigate: Navigate,
) {
  if (!staysInProtectedAdmin(event.to, adminPath)) {
    event.preventDefault();
    return;
  }

  const title = adminNavigationTitle(event.to.pathname, adminPath);
  if (
    title && event.navigationType === "push" && !event.formData &&
    !event.to.hash && event.from.pathname !== event.to.pathname
  ) {
    // Let Astro commit one history entry without waiting for the server.
    // The replace navigation fills that entry with a single HTTP request.
    event.loader = async () => {
      const {signal} = event;
      document.addEventListener("astro:before-swap", (swap) => {
        if (swap.signal !== signal) return;
        swap.swap = () => { document.title = `${title} | microfeed.org`; };
        document.addEventListener("astro:after-swap", () => {
          void navigate(event.to.href, {history: "replace"});
        }, {once: true, signal});
      }, {once: true, signal});
    };
    return;
  }

  const load = event.loader;
  event.loader = async () => {
    await withAdminNavigationProgress(event, title, load);
    // The session may have expired while loading the destination.
    if (!staysInProtectedAdmin(event.to, adminPath)) event.preventDefault();
  };
}

// Astro invokes the loader only after all navigation guards have accepted.
// Keep the old islands mounted until the swap so a canceled load can recover.
export async function withAdminNavigationProgress(
  event: Pick<TransitionEventData, "signal" | "to" | "defaultPrevented">,
  title: string | undefined,
  load: () => Promise<void>,
): Promise<void> {
  const {signal, to} = event;
  if (signal.aborted) return;

  const content = document.getElementById("admin-page-content");
  const status = document.getElementById("admin-navigation-status");
  const headings = Array.from(document.querySelectorAll("[data-admin-page-title]"));
  const previousTitle = headings[0]?.textContent ?? "";
  const links = document.querySelectorAll<HTMLAnchorElement>("#admin-sidebar a[href]");
  const current = Array.from(links).find(link => link.getAttribute("aria-current") === "page");
  const destination = Array.from(links).find(link => link.pathname === to.pathname && !link.hash);

  content?.setAttribute("aria-busy", "true");
  if (status) status.textContent = title ? `Loading ${title}…` : "Loading page…";
  for (const heading of headings) heading.textContent = title ?? "Loading…";
  current?.removeAttribute("aria-current");
  destination?.setAttribute("aria-current", "page");

  const clear = () => {
    signal.removeEventListener("abort", clear);
    document.removeEventListener("astro:before-swap", clear);
    content?.removeAttribute("aria-busy");
    if (status) status.textContent = "";
    for (const heading of headings) heading.textContent = previousTitle;
    destination?.removeAttribute("aria-current");
    current?.setAttribute("aria-current", "page");
  };
  signal.addEventListener("abort", clear, {once: true});
  try {
    await load();
    if (signal.aborted) return;
    // Avoid flashing the old page between response arrival and the view transition.
    if (event.defaultPrevented) clear();
    else document.addEventListener("astro:before-swap", clear, {once: true});
  } catch (error) {
    if (!signal.aborted) clear();
    throw error;
  }
}
