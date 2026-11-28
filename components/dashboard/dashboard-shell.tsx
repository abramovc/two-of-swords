"use client";


import { NotificationBell, NotificationProvider } from "./notification-inbox";
import { OnlineFormCreationProvider } from "@/components/online-forms/canonical-online-form-create";
import { useClerk, useUser } from "@clerk/nextjs";
import {
  Files,
  Target,
  ClipboardList,
  Receipt,
  CodeXml,
  Users,
  ChevronsUpDown,
  FolderOpen,
  Home,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Store
} from "lucide-react";
import Link from "next/link";
import { Inter } from "next/font/google";
import { usePathname } from "next/navigation";
import {
  Fragment,
  useEffect,
  useCallback,
  useId,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
  type ReactNode
} from "react";

import { AssistantPageContextProvider } from "@/components/dashboard/assistant-page-context-provider";
import { DashboardAssistantDrawer } from "@/components/dashboard/dashboard-assistant-drawer";
import { GlobalSearch } from "@/components/dashboard/global-search";
import { AccountMenuItems, type AccountMenuAction } from "@/components/dashboard/account-menu-items";
import { InviteUserModal } from "@/components/dashboard/invite-user-modal";
import { MonthlyBonusesModal } from "@/components/bonuses/monthly-bonuses-modal";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { AppToastProvider } from "@/components/ui/app-toast";
import { cn } from "@/lib/utils";
import {
  captureAssistantEvent,
  getAssistantAnalyticsRouteContext
} from "@/modules/assistant/client-analytics";
import { ASSISTANT_OPEN_STORAGE_KEY } from "@/modules/assistant/session-storage";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "tennickels.sidebarCollapsed";
const inviteMenuFont = Inter({ subsets: ["latin"], display: "swap" });
let assistantOpenMemory: boolean | null = null;

export type WorkspaceShellRole = "admin" | "standard";

type IconComponent = ComponentType<{
  className?: string;
  strokeWidth?: number;
}>;

type NavItem = {
  label: string;
  href: string;
  icon: IconComponent;
  match?: string[];
  badge?: string;
  soon?: boolean;
  live?: boolean;
  adminOnly?: boolean;
};

const mainNavItems: NavItem[] = [
  { label: "Dashboard", href: "/", icon: Home, live: true },
  { label: "Opportunities", href: "/opportunities", icon: Target, live: true },
  {
    label: "Online Forms",
    href: "/online-forms",
    icon: ClipboardList,
    match: ["/online-forms"],
    live: true
  },
  {
    label: "Applications",
    href: "/applications",
    icon: FolderOpen,
    match: ["/applications"],
    live: true
  },
  {
    label: "Documents",
    href: "/documents",
    icon: Files,
    match: ["/documents"],
    live: true
  },
  {
    label: "Merchants",
    href: "/merchants",
    icon: Store,
    match: ["/merchants"],
    live: true
  },
  { label: "Residuals", href: "/residuals", icon: Receipt, live: true },
  { label: "Developers", href: "/developers", icon: CodeXml, live: true },
  { label: "Partners", href: "/partners", icon: Users, live: true, adminOnly: true }
];

function workspaceNavItems(role: WorkspaceShellRole, sandboxApplicationsPath?: string): NavItem[] {
  return sandboxApplicationsPath ? [{ label: "Applications", href: sandboxApplicationsPath,
    match: [sandboxApplicationsPath.split("?")[0]], icon: FolderOpen, live: true }] : mainNavItems.filter(item => !item.adminOnly || role === "admin");
}

const defaultBrand = {
  wordmark: "text-[#172033]",
  triFrom: "#0ABAB5",
  triTo: "#0F766E",
  iconBg: "linear-gradient(155deg, #16243C 0%, #0C3E3B 100%)",
  iconTriFrom: "#5EEAD4",
  iconTriTo: "#0F766E"
};

function readStoredSidebarCollapsed() {
  if (typeof window === "undefined") {
    return false;
  }

  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeStoredSidebarCollapsed(isCollapsed: boolean) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.localStorage.setItem(
      SIDEBAR_COLLAPSED_STORAGE_KEY,
      String(isCollapsed)
    );
  } catch {
    return;
  }
}

function readStoredAssistantOpen() {
  if (typeof window === "undefined") {
    return null;
  }

  try {
    const storedValue = window.sessionStorage.getItem(ASSISTANT_OPEN_STORAGE_KEY);

    return storedValue === null ? null : storedValue === "true";
  } catch {
    return null;
  }
}

function writeStoredAssistantOpen(isOpen: boolean) {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.setItem(ASSISTANT_OPEN_STORAGE_KEY, String(isOpen));
  } catch {
    return;
  }
}

function getAssistantShellRouteProperties(pathname: string) {
  return getAssistantAnalyticsRouteContext(pathname);
}

function PlayTriangle({
  from,
  to,
  gradientId,
  className
}: {
  from: string;
  to: string;
  gradientId: string;
  className?: string;
}) {
  return (
    <svg viewBox="0 0 80 88" aria-hidden="true" className={className}>
      <defs>
        <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={from} />
          <stop offset="100%" stopColor={to} />
        </linearGradient>
      </defs>
      <path
        d="M14 12 L66 70 M66 12 L14 70 M8 60 L24 76 M56 76 L72 60"
        fill={`url(#${gradientId})`}
        stroke={`url(#${gradientId})`}
        strokeLinejoin="round"
        strokeWidth="7"
      />
    </svg>
  );
}

function BrandLogo() {
  return (
    <div className="flex items-center gap-1">
      <span
        className={cn(
          "text-[19px] font-medium lowercase leading-none tracking-[-0.015em]",
          defaultBrand.wordmark
        )}
      >
        Two of Swords
      </span>
      <PlayTriangle
        from={defaultBrand.triFrom}
        to={defaultBrand.triTo}
        gradientId="tri-payline-hybrid"
        className="h-[11px] w-auto translate-y-[1px]"
      />
    </div>
  );
}

function FaviconTile({
  size = 28,
  rounded = "rounded-[8px]"
}: {
  size?: number;
  rounded?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-center justify-center shadow-[0_4px_14px_-4px_rgba(7,12,30,0.5)] ring-1 ring-black/5",
        rounded
      )}
      style={{
        width: size,
        height: size,
        backgroundImage: defaultBrand.iconBg
      }}
    >
      <PlayTriangle
        from={defaultBrand.iconTriFrom}
        to={defaultBrand.iconTriTo}
        gradientId="icon-payline-hybrid"
        className="h-[42%] w-auto translate-x-[3%]"
      />
    </div>
  );
}

function useIsActive() {
  const pathname = usePathname();

  return (item: NavItem) => {
    if (!item.live) {
      return false;
    }

    if (item.href === "/") {
      return pathname === "/";
    }

    if (item.href === "/applications/new") {
      return pathname === "/applications/new";
    }

    if (item.href === "/applications") {
      return (
        pathname === "/applications" ||
        (pathname.startsWith("/applications/") &&
          !pathname.startsWith("/applications/new"))
      );
    }

    if (pathname === item.href) {
      return true;
    }

    if (pathname.startsWith(`${item.href}/`)) {
      return true;
    }

    return (item.match ?? []).some(
      (match) => pathname === match || pathname.startsWith(`${match}/`)
    );
  };
}

function NavRow({
  item,
  isActive
}: {
  item: NavItem;
  isActive: boolean;
}) {
  const Icon = item.icon;
  const rowClassName = cn(
    "group relative flex h-9 items-center gap-3 rounded-lg px-2.5 text-[14px] transition-colors duration-75",
    isActive
      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
      : "font-normal text-sidebar-foreground hover:bg-sidebar-accent/60",
    !item.live && "cursor-default"
  );
  const rowContent = (
    <>
      {isActive ? (
        <span className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-sidebar-primary" />
      ) : null}
      <Icon
        className={cn(
          "size-[17px] shrink-0",
          isActive ? "text-sidebar-primary" : "text-sidebar-muted"
        )}
        strokeWidth={isActive ? 1.75 : 1.5}
      />
      <span className="truncate">{item.label}</span>
      {item.badge ? (
        <span
          className={cn(
            "ml-auto inline-flex h-[18px] items-center rounded-full px-1.5 text-[10.5px] font-medium leading-none",
            item.soon
              ? "bg-[#EEF1F5] text-[#7A8696]"
              : "bg-sidebar-accent text-sidebar-accent-foreground"
          )}
        >
          {item.badge}
        </span>
      ) : null}
    </>
  );

  if (item.live) {
    return (
      <Link
        href={item.href}
        prefetch={item.href === "/developers" ? false : true}
        aria-current={isActive ? "page" : undefined}
        className={rowClassName}
      >
        {rowContent}
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-disabled="true"
      className={rowClassName}
    >
      {rowContent}
    </button>
  );
}

function getInitials(name: string, email: string) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");

  return initials || email.slice(0, 2).toUpperCase() || "AC";
}

function AccountAnchor({
  isCollapsed = false,
  role,
  sandboxWorkspace = false,
  accountScope
}: {
  accountScope?: string;
  sandboxWorkspace?: boolean;
  isCollapsed?: boolean;
  role: WorkspaceShellRole;
}) {
  const pathname = usePathname();
  const { openUserProfile, signOut } = useClerk();
  const { user } = useUser();
  const [open, setOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [bonusesOpen, setBonusesOpen] = useState(false);
  const closeBonuses = useCallback(() => setBonusesOpen(false), []);
  const closeInvite = useCallback(() => setInviteOpen(false), []);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const openAtLast = useRef(false);
  const email = user?.primaryEmailAddress?.emailAddress ?? "";
  const displayName = user?.fullName || email || "Account";
  const identityDetail = email || "Profile and sign out";
  const initials = getInitials(displayName, email);
  const avatarUrl = user?.imageUrl;

  useEffect(() => {
    function handleOutsideClick(event: MouseEvent) {
      if (
        rootRef.current &&
        !rootRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }

    const menuItems = () => Array.from(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);
    const entriesOnOpen = menuItems();
    entriesOnOpen[openAtLast.current ? entriesOnOpen.length - 1 : 0]?.focus();
    openAtLast.current = false;
    function handleEscape(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      if (event.key === "Escape" || event.key === "Tab") {
        setOpen(false);
        if (event.key === "Escape") event.preventDefault();
        triggerRef.current?.focus();
        return;
      }
      const entries = menuItems();
      const index = entries.indexOf(document.activeElement as HTMLElement);
      let next: number | undefined;
      if (event.key === "ArrowDown") next = (index + 1) % entries.length;
      if (event.key === "ArrowUp") next = (index - 1 + entries.length) % entries.length;
      if (event.key === "Home") next = 0;
      if (event.key === "End") next = entries.length - 1;
      if (next !== undefined) {
        event.preventDefault();
        entries[next]?.focus();
        entries[next]?.scrollIntoView({ block: "nearest" });
      }
    }

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [open]);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  function handleAction(action: AccountMenuAction | undefined) {
    setOpen(false);

    if (action === "invite-user" && role === "admin") {
      setInviteOpen(true);
      return;
    }

    if (action === "monthly-bonuses" && role === "admin" && accountScope) {
      setBonusesOpen(true);
      return;
    }

    if (action === "account-settings") {
      openUserProfile({apiKeysProps:{hide:true}});
      return;
    }

    if (action === "logout") {
      void signOut({ redirectUrl: "/sign-in" });
    }
  }

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            openAtLast.current = event.key === "ArrowUp";
            setOpen(true);
          }
        }}
        aria-label={`Account menu for ${displayName}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        className={cn(
          "group flex items-center rounded-lg text-left transition-colors duration-75 focus-visible:outline-none",
          isCollapsed
            ? "size-[30px] justify-center rounded-full focus-visible:ring-2 focus-visible:ring-primary/40 focus-visible:ring-offset-2"
            : "w-full gap-3 px-2 py-2 focus-visible:ring-2 focus-visible:ring-primary/40",
          !isCollapsed && (open ? "bg-sidebar-accent" : "hover:bg-sidebar-accent/60")
        )}
      >
        <span
          role="img"
          aria-label={`${displayName} avatar`}
          className={cn("flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#0F766E] to-[#14B8A6] bg-cover bg-center font-semibold text-white", isCollapsed ? "size-[30px] text-[11px]" : "size-8 text-[12px]")}
          style={
            avatarUrl
              ? { backgroundImage: `url(${JSON.stringify(avatarUrl)})` }
              : undefined
          }
        >
          {avatarUrl ? null : initials}
        </span>
        {!isCollapsed ? (
          <>
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 leading-tight">
              <span className="truncate text-[14px] font-medium text-foreground">
                {displayName}
              </span>
              <span className="truncate text-[12px] text-sidebar-muted">
                {identityDetail}
              </span>
            </span>
            <ChevronsUpDown aria-hidden className="size-[15px] shrink-0 text-sidebar-muted" strokeWidth={1.75} />
          </>
        ) : null}
      </button>

      {open ? (
        <div
          id={menuId}
          role="menu"
          aria-label="Account actions"
          className={cn(
            "absolute z-[70] max-h-[calc(100dvh-100px)] overflow-y-auto rounded-xl border border-[#E5EAF0] bg-white pb-1.5 shadow-[0_8px_32px_rgba(23,32,51,0.12),0_2px_8px_rgba(23,32,51,0.06)]",
            isCollapsed
              ? "bottom-0 left-full ml-3 w-[224px]"
              : "bottom-full left-0 mb-2 w-[224px]"
          )}
        >
          <div role="presentation" className="mb-1.5 flex flex-col gap-0.5 border-b border-[#EDF0F4] px-3.5 pb-3 pt-3">
            <span className="truncate text-[14px] font-medium text-foreground">{displayName}</span>
            <span className="truncate text-[12.5px] text-sidebar-muted">{identityDetail}</span>
          </div>
          <AccountMenuItems sandboxWorkspace={sandboxWorkspace} role={role} inviteClassName={inviteMenuFont.className} onAction={handleAction} onNavigate={() => setOpen(false)} />
        </div>
      ) : null}
      {!sandboxWorkspace && role === "admin" && bonusesOpen && accountScope && user?.id ? <MonthlyBonusesModal key={`${accountScope}:${user.id}`} recoveryScope={`${accountScope}:${user.id}`} onClose={closeBonuses} returnFocusRef={triggerRef} /> : null}
      {!sandboxWorkspace && role === "admin" ? <InviteUserModal open={inviteOpen} onClose={closeInvite} returnFocusRef={triggerRef} /> : null}
    </div>
  );
}

function ExpandedSidebar({
  onToggleCollapsed,
  role,
  sandboxApplicationsPath,
  accountScope
}: {
  onToggleCollapsed: () => void;
  role: WorkspaceShellRole;
  sandboxApplicationsPath?: string;
  accountScope?: string;
}) {
  const isActive = useIsActive();

  return (
    <aside className={cn(inviteMenuFont.className, "group/sidebar relative flex h-full w-[248px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar-bg")}>
      <div className="flex h-[56px] shrink-0 items-center gap-2 px-5">
        <BrandLogo />
        <Tooltip delay="nav"><TooltipTrigger asChild><button
          type="button"
          onClick={onToggleCollapsed}
          aria-label="Collapse sidebar"
          aria-keyshortcuts="Meta+B Control+B"
          className="ml-auto flex size-[28px] items-center justify-center rounded-md text-sidebar-muted opacity-0 transition-[opacity,colors] duration-100 hover:bg-sidebar-accent hover:text-primary focus-visible:opacity-100 group-hover/sidebar:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <PanelLeftClose className="size-[17px]" strokeWidth={1.75} />
        </button></TooltipTrigger><TooltipContent side="right" className={cn(inviteMenuFont.className, "flex items-center gap-2")}>Collapse sidebar <kbd className="font-mono text-[11px] opacity-70">⌘B</kbd></TooltipContent></Tooltip>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <nav className="flex flex-col px-3 pb-4 pt-3" aria-label="Workspace navigation">
          <div className="flex flex-col gap-px">
            {workspaceNavItems(role, sandboxApplicationsPath).map((item) => (
              <NavRow
                key={item.label}
                item={item}
                isActive={isActive(item)}
              />
            ))}
          </div>
        </nav>
      </div>

      <div className="shrink-0 border-t border-sidebar-border px-3 py-3"><AccountAnchor sandboxWorkspace={!!sandboxApplicationsPath} role={role} accountScope={accountScope} /></div>
    </aside>
  );
}

function CollapsedRailTooltip({ label, children }: { label: string; children: ReactNode }) {
  return <Tooltip delay="nav"><TooltipTrigger asChild>{children}</TooltipTrigger>
    <TooltipContent side="right" className={inviteMenuFont.className}>{label}</TooltipContent>
  </Tooltip>;
}

function CollapsedSidebar({
  onToggleCollapsed,
  role,
  sandboxApplicationsPath,
  accountScope
}: {
  onToggleCollapsed: () => void;
  role: WorkspaceShellRole;
  sandboxApplicationsPath?: string;
  accountScope?: string;
}) {
  const isActive = useIsActive();

  return (
    <aside className={cn(inviteMenuFont.className, "relative flex h-full w-[60px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar-bg")}>
      <div className="group flex h-[56px] shrink-0 items-center justify-center">
        <CollapsedRailTooltip label="Expand sidebar">
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label="Expand sidebar"
            className="relative flex size-[36px] items-center justify-center rounded-lg transition-colors duration-75 hover:bg-[#F3F5F8]"
          >
            <span className="transition-opacity duration-75 group-hover:opacity-0">
              <FaviconTile />
            </span>
            <PanelLeftOpen
              className="absolute size-[17px] text-sidebar-foreground opacity-0 transition-opacity duration-75 group-hover:opacity-100"
              strokeWidth={1.75}
            />
          </button>
        </CollapsedRailTooltip>
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center gap-0.5 overflow-y-auto px-2.5 pt-2 [&>a]:shrink-0 [&>button]:shrink-0">
        {workspaceNavItems(role, sandboxApplicationsPath).map((item) => {
          const Icon = item.icon;
          const active = isActive(item);

          const railClassName = cn(
            "flex size-[36px] items-center justify-center rounded-lg transition-colors duration-75",
            active
              ? "bg-sidebar-accent text-sidebar-primary"
              : "text-sidebar-muted hover:bg-[#F3F5F8] hover:text-sidebar-foreground",
            !item.live && "cursor-default"
          );
          const railIcon = (
            <Icon className="size-[17px]" strokeWidth={active ? 1.75 : 1.5} />
          );

          if (item.live) {
            return (
              <CollapsedRailTooltip
                key={item.label}
                label={`${item.label}${item.soon ? " · Soon" : ""}`}
              >
                <Link
                  href={item.href}
                  prefetch={item.href === "/developers" ? false : true}
                  aria-current={active ? "page" : undefined}
                  aria-label={`${item.label}${item.soon ? " soon" : ""}`}
                  className={railClassName}
                >
                  {railIcon}
                </Link>
              </CollapsedRailTooltip>
            );
          }

          return (
            <CollapsedRailTooltip
              key={item.label}
              label={`${item.label}${item.soon ? " · Soon" : ""}`}
            >
              <button
                type="button"
                aria-disabled="true"
                aria-label={`${item.label}${item.soon ? " soon" : ""}`}
                className={railClassName}
              >
                {railIcon}
              </button>
            </CollapsedRailTooltip>
          );
        })}
      </div>

      <div className="flex shrink-0 flex-col items-center pb-3">
        <AccountAnchor sandboxWorkspace={!!sandboxApplicationsPath} isCollapsed role={role} accountScope={accountScope} />
      </div>
    </aside>
  );
}

function AppSidebar({
  isCollapsed,
  onToggleCollapsed,
  role,
  sandboxApplicationsPath,
  accountScope
}: {
  isCollapsed: boolean;
  onToggleCollapsed: () => void;
  role: WorkspaceShellRole;
  sandboxApplicationsPath?: string;
  accountScope?: string;
}) {
  return isCollapsed ? (
    <CollapsedSidebar
      onToggleCollapsed={onToggleCollapsed}
      role={role}
      sandboxApplicationsPath={sandboxApplicationsPath}
      accountScope={accountScope}
    />
  ) : (
    <ExpandedSidebar
      onToggleCollapsed={onToggleCollapsed}
      role={role}
      sandboxApplicationsPath={sandboxApplicationsPath}
      accountScope={accountScope}
    />
  );
}

function TopNav({
  isMobileNavOpen,
  onOpenMobileNav,
  mobileNavTriggerRef,
  isSearchOpen,
  onOpenSearch,
  searchTriggerRef,
  sandboxWorkspace = false
}: {
  sandboxWorkspace?: boolean;
  isMobileNavOpen: boolean;
  onOpenMobileNav: () => void;
  mobileNavTriggerRef: RefObject<HTMLButtonElement | null>;
  isSearchOpen: boolean;
  onOpenSearch: () => void;
  searchTriggerRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <header className={cn(inviteMenuFont.className, "flex h-[56px] shrink-0 items-center gap-2 border-b border-topnav-border bg-white px-3 sm:px-5")}>
      <div className="flex flex-1 basis-0 items-center">
      <button
        ref={mobileNavTriggerRef}
        type="button"
        onClick={onOpenMobileNav}
        aria-label="Open navigation menu"
        aria-expanded={isMobileNavOpen}
        aria-controls="mobile-workspace-navigation"
        className="flex size-[34px] items-center justify-center rounded-[9px] text-[#536170] transition-colors duration-75 hover:bg-[#F3F5F8] hover:text-[#172033] lg:hidden"
      >
        <Menu className="size-[18px]" strokeWidth={2} />
      </button>

      </div>
      {!sandboxWorkspace && <>
        <button
          ref={searchTriggerRef}
          type="button"
          onClick={onOpenSearch}
          aria-label="Search Two of Swords"
          aria-keyshortcuts="Meta+K Control+K"
          aria-haspopup="dialog"
          aria-expanded={isSearchOpen}
          className="flex h-[34px] min-w-0 w-full max-w-[360px] items-center gap-2.5 rounded-lg cursor-pointer border border-[#E2E7EE] bg-white px-2.5 text-left text-[13px] text-[#7A8696] transition-colors hover:border-[#CBD5E1]"
        >
          <Search
            className="size-[15px] shrink-0 text-primary"
            strokeWidth={2}
          />
          <span className="flex-1 truncate">Search Two of Swords</span>
          <kbd className="hidden h-[20px] items-center gap-0.5 rounded border border-[#E5EAF0] bg-white px-1.5 font-mono text-[10px] text-[#7A8696] sm:inline-flex"><span className="text-[11px]">⌘</span>K</kbd>
        </button>
        <div className="flex flex-1 basis-0 items-center justify-end"><NotificationBell side="bottom" /></div>
      </>}
    </header>
  );
}

export function DashboardShell({
  children,
  role,
  sandboxApplicationsPath,
  accountScope
}: {
  accountScope?: string;
  sandboxApplicationsPath?: string;
  children: React.ReactNode;
  role: WorkspaceShellRole;
}) {
  const sandboxWorkspace = !!sandboxApplicationsPath;
  const AssistantProvider = sandboxWorkspace ? Fragment : AssistantPageContextProvider;
  const Notifications = sandboxWorkspace ? Fragment : NotificationProvider;
  const pathname = usePathname();
  const [isAssistantOpen, setIsAssistantOpen] = useState(
    () => sandboxWorkspace ? false : assistantOpenMemory ?? false
  );
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => sandboxWorkspace ? false : assistantOpenMemory ?? false
  );
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const mobileNavTriggerRef = useRef<HTMLButtonElement>(null);
  const mobileNavRef = useRef<HTMLDivElement>(null);
  const desktopNavRef = useRef<HTMLDivElement>(null);
  const workspaceRef = useRef<HTMLElement>(null);
  const mobileNavigationRef = useRef<string | null>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const sidebarCollapsedBeforeAssistantRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (sandboxWorkspace) return;
    const storedAssistantOpen = readStoredAssistantOpen();
    const nextAssistantOpen = assistantOpenMemory ?? storedAssistantOpen ?? false;

    assistantOpenMemory = nextAssistantOpen;
    setIsAssistantOpen(nextAssistantOpen);
    setIsSidebarCollapsed(
      nextAssistantOpen ? true : readStoredSidebarCollapsed()
    );
  }, [sandboxWorkspace]);

  useEffect(() => {
    setIsMobileNavOpen(false);
    if (mobileNavigationRef.current !== pathname) return;
    mobileNavigationRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      if (
        document.activeElement === document.body ||
        document.activeElement === mobileNavTriggerRef.current ||
        mobileNavRef.current?.contains(document.activeElement)
      ) {
        workspaceRef.current?.focus();
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [pathname]);

  useEffect(() => {
    const desktop = window.matchMedia("(min-width: 1024px)");
    function handleBreakpoint() {
      if (!desktop.matches) {
        if (desktopNavRef.current?.contains(document.activeElement)) mobileNavTriggerRef.current?.focus();
        return;
      }
      if (mobileNavRef.current?.contains(document.activeElement)) {
        const destination = desktopNavRef.current?.querySelector<HTMLElement>('[aria-current="page"]')
          ?? desktopNavRef.current?.querySelector<HTMLElement>("button");
        destination?.focus();
      }
      mobileNavigationRef.current = null;
      setIsMobileNavOpen(false);
    }
    desktop.addEventListener("change", handleBreakpoint);
    return () => desktop.removeEventListener("change", handleBreakpoint);
  }, []);

  useEffect(() => {
    if (!isMobileNavOpen) {
      return;
    }

    const drawer = mobileNavRef.current;
    drawer?.querySelector<HTMLElement>('[aria-current="page"], button')?.focus();

    function handleTab(event: KeyboardEvent) {
      // Nested Clerk/Invite portals own their keyboard handling and focus.
      if (event.key !== "Tab" || event.defaultPrevented ||
          drawer?.closest("[inert]") ||
          (document.activeElement !== document.body && !drawer?.contains(document.activeElement))) return;
      if (!drawer) return;
      const controls = Array.from(drawer.querySelectorAll<HTMLElement>(
        'a[href], button:not(:disabled), [tabindex]'
      )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (document.activeElement === document.body) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }

    function handleEscape(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented) {
        return;
      }
      if (drawer?.closest("[inert]") ||
          (document.activeElement !== document.body && !drawer?.contains(document.activeElement))) return;

      event.preventDefault();
      setIsMobileNavOpen(false);
      window.requestAnimationFrame(() => mobileNavTriggerRef.current?.focus());
    }

    window.addEventListener("keydown", handleEscape);
    window.addEventListener("keydown", handleTab);
    return () => {
      window.removeEventListener("keydown", handleEscape);
      window.removeEventListener("keydown", handleTab);
    };
  }, [isMobileNavOpen]);

  useEffect(() => {
    if (isAssistantOpen) {
      if (sidebarCollapsedBeforeAssistantRef.current === null) {
        sidebarCollapsedBeforeAssistantRef.current = isSidebarCollapsed;
      }

      setIsMobileNavOpen(false);

      if (!isSidebarCollapsed) {
        setIsSidebarCollapsed(true);
      }

      return;
    }

    if (sidebarCollapsedBeforeAssistantRef.current !== null) {
      const restoredValue = sidebarCollapsedBeforeAssistantRef.current;

      sidebarCollapsedBeforeAssistantRef.current = null;
      setIsSidebarCollapsed(restoredValue);
      writeStoredSidebarCollapsed(restoredValue);
    }
  }, [isAssistantOpen, isSidebarCollapsed]);

  const handleToggleSidebar = useCallback(() => {
    if (isAssistantOpen) {
      return;
    }

    const focused = document.activeElement as HTMLElement | null;
    const restoreNavigationFocus = !!focused && !!desktopNavRef.current?.contains(focused);
    const focusedHref = focused?.closest("a")?.getAttribute("href");
    const focusedLabel = focused?.getAttribute("aria-label");
    setIsSidebarCollapsed((currentValue) => {
      const nextValue = !currentValue;

      writeStoredSidebarCollapsed(nextValue);

      return nextValue;
    });
    if (restoreNavigationFocus) {
      window.requestAnimationFrame(() => {
        const controls = Array.from(desktopNavRef.current?.querySelectorAll<HTMLElement>("a, button") ?? []);
        const equivalent = controls.find((element) => focusedHref
          ? element.getAttribute("href") === focusedHref
          : focusedLabel?.startsWith("Account menu for") && element.getAttribute("aria-label") === focusedLabel);
        (equivalent ?? controls.find((element) => /^(Expand|Collapse) sidebar$/.test(element.getAttribute("aria-label") ?? "")))?.focus();
      });
    }
  }, [isAssistantOpen]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (event.defaultPrevented || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "b" || target?.isContentEditable || target?.closest("input, textarea, select, [role=dialog], [aria-modal=true]")) return;
      event.preventDefault();
      handleToggleSidebar();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [handleToggleSidebar]);

  function handleCloseAssistant(reason: "close_button" | "escape" = "close_button") {
    assistantOpenMemory = false;
    writeStoredAssistantOpen(false);
    setIsAssistantOpen((isOpen) => {
      if (isOpen) {
        captureAssistantEvent("assistant_closed", {
          ...getAssistantShellRouteProperties(pathname),
          reason,
          source: "assistant_drawer"
        });
      }

      return false;
    });
  }

  function handleOpenSearch() {
    setIsMobileNavOpen(false);
    setIsSearchOpen(true);
  }

  function handleCloseSearch() {
    setIsSearchOpen(false);
    window.requestAnimationFrame(() => searchTriggerRef.current?.focus());
  }

  return (
    <AssistantProvider>
      <AppToastProvider>
      <Notifications>
        <div className="relative flex h-screen w-screen overflow-hidden bg-background text-foreground">
      <div ref={desktopNavRef} className="hidden lg:flex">
        <AppSidebar
          isCollapsed={isSidebarCollapsed}
          onToggleCollapsed={handleToggleSidebar}
          role={role}
          sandboxApplicationsPath={sandboxApplicationsPath}
          accountScope={accountScope}
        />
      </div>

      <div className="lg:hidden">
        <div
          aria-hidden="true"
          onClick={() => {
            setIsMobileNavOpen(false);
            window.requestAnimationFrame(() => mobileNavTriggerRef.current?.focus());
          }}
          className={cn(
            "fixed inset-0 z-40 bg-[#172033]/40 transition-opacity duration-200",
            isMobileNavOpen ? "opacity-100" : "pointer-events-none opacity-0"
          )}
        />
        <div
          ref={mobileNavRef}
          id="mobile-workspace-navigation"
          role={isMobileNavOpen ? "dialog" : undefined}
          aria-modal={isMobileNavOpen ? true : undefined}
          aria-label="Workspace navigation"
          inert={!isMobileNavOpen}
          onClickCapture={(event) => {
            const link = (event.target as Element).closest<HTMLAnchorElement>("a[href]");
            if (!isMobileNavOpen || !link || !event.currentTarget.contains(link) ||
                event.button !== 0 || event.metaKey || event.ctrlKey ||
                event.shiftKey || event.altKey || link.hasAttribute("download") ||
                (link.target && link.target !== "_self")) return;
            const destination = new URL(link.href);
            if (destination.origin !== window.location.origin) return;
            // Leave native Link navigation/prefetch intact; only dismiss its drawer.
            mobileNavigationRef.current = destination.pathname === pathname ? null : destination.pathname;
            setIsMobileNavOpen(false);
            window.requestAnimationFrame(() => mobileNavTriggerRef.current?.focus());
          }}
          className={cn(
            "fixed inset-y-0 left-0 z-50 flex transition-transform duration-200 ease-out",
            isMobileNavOpen ? "translate-x-0" : "-translate-x-full"
          )}
        >
          <AppSidebar
            isCollapsed={isSidebarCollapsed}
            onToggleCollapsed={() => {
              handleToggleSidebar();
              window.requestAnimationFrame(() => mobileNavRef.current?.querySelector("button")?.focus());
            }}
            role={role}
            sandboxApplicationsPath={sandboxApplicationsPath}
            accountScope={accountScope}
          />
        </div>
      </div>

      <div inert={isMobileNavOpen} className="flex min-w-0 flex-1 flex-col overflow-hidden transition-all duration-200">
        <TopNav
          sandboxWorkspace={sandboxWorkspace}
          isMobileNavOpen={isMobileNavOpen}
          onOpenMobileNav={() => setIsMobileNavOpen(true)}
          mobileNavTriggerRef={mobileNavTriggerRef}
          isSearchOpen={isSearchOpen}
          onOpenSearch={handleOpenSearch}
          searchTriggerRef={searchTriggerRef}
        />

        <main ref={workspaceRef} tabIndex={-1} className="relative min-w-0 max-w-full flex-1 overflow-x-hidden overflow-y-auto bg-white">
          {sandboxWorkspace ? children : <OnlineFormCreationProvider key={pathname}>{children}</OnlineFormCreationProvider>}
        </main>
      </div>

      {!sandboxWorkspace && isAssistantOpen ? (
        <DashboardAssistantDrawer onClose={handleCloseAssistant} />
      ) : null}
      {!sandboxWorkspace && <GlobalSearch
        open={isSearchOpen}
        onOpen={handleOpenSearch}
        onClose={handleCloseSearch}
      />}
        </div>
      </Notifications>
      </AppToastProvider>
    </AssistantProvider>
  );
}
