"use client";

import { getDeveloperDocsUrl } from "@/lib/developer-docs-url";

import { BookOpen, Code, ExternalLink, Gift, Wallet, History, LogOut, Radar, Settings, UserPlus } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { cn } from "@/lib/utils";

type IconComponent = ComponentType<{ className?: string; strokeWidth?: number }>;

export type AccountMenuAction = "account-settings" | "logout" | "invite-user" | "developer-settings" | "monthly-bonuses";

type AccountMenuItem = {
  label: string;
  icon: IconComponent;
  href?: string;
  newTab?: boolean;
  action?: AccountMenuAction;
  separated?: boolean;
  danger?: boolean;
  adminOnly?: boolean;
  standardOnly?: boolean;
};

const developerDocsItem: AccountMenuItem = {
  label: "Developer Docs",
  icon: BookOpen,
  href: getDeveloperDocsUrl(),
  newTab: true
};

const accountMenuItems: AccountMenuItem[] = [
  { label: "Invite User", icon: UserPlus, action: "invite-user", adminOnly: true },
  { label: "Monthly Bonuses", icon: Gift, action: "monthly-bonuses", adminOnly: true },
  {
    label: "Software Intelligence",
    icon: Radar,
    href: "/software-intelligence",
    adminOnly: true
  },
  { label: "Activity", icon: History, href: "/activity" },
  { label: "My Economics", icon: Wallet, href: "/partners/me", standardOnly: true },
  { label: "Account Settings", icon: Settings, action: "account-settings" },
  developerDocsItem,
  {
    label: "Log out",
    icon: LogOut,
    action: "logout",
    separated: true
  }
];

function getAccountMenuItems(role: "admin" | "standard") {
  return accountMenuItems.filter(
    (item) => (!item.adminOnly || role === "admin") && (!item.standardOnly || role === "standard")
  );
}

export function AccountMenuItems({ role, inviteClassName, onAction, onNavigate, partnerCallerId, sandboxWorkspace = false }: {
  role: "admin" | "standard";
  inviteClassName: string;
  onAction: (action: AccountMenuAction | undefined) => void;
  onNavigate: () => void;
  partnerCallerId?: string;
  sandboxWorkspace?: boolean;
}) {
  const items: AccountMenuItem[] = sandboxWorkspace ? [developerDocsItem, ...accountMenuItems.filter(item => item.action === "logout")] : partnerCallerId ? [
    { label: "Developer Settings", icon: Code, action: "developer-settings" },
    developerDocsItem,
    ...accountMenuItems.filter(item => item.action === "account-settings" || item.action === "logout"),
  ] : getAccountMenuItems(role);
  return items.map((item) => {
    const Icon = item.icon;
    const rowClassName = cn(
      "flex w-full items-center gap-3 px-3.5 py-2 text-left transition-colors duration-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#0F766E]",
      partnerCallerId || sandboxWorkspace ? "text-[13.5px]" : "text-[14px]",
      item.action === "invite-user" && inviteClassName,
      item.danger
        ? "text-[#B42318] hover:bg-[#FDECEC] focus-visible:bg-[#FDECEC]"
        : "text-sidebar-foreground hover:bg-sidebar-accent focus-visible:bg-sidebar-accent"
    );
    const rowContent = (
      <>
        <Icon
          className={cn(
            "size-[15px] shrink-0",
            item.danger ? "text-[#B42318]" : "text-sidebar-muted"
          )}
          strokeWidth={1.75}
        />
        <span className="flex-1">{item.label}</span>
        {item.newTab && <ExternalLink className="size-[13px] shrink-0 text-sidebar-muted" strokeWidth={1.75} />}
      </>
    );

    return (
      <div key={item.label}>
        {item.separated ? (
          <div className="my-1.5 h-px bg-[#EDF0F4]" aria-hidden />
        ) : null}
        {item.href ? (
          <Link
            href={item.href}
            target={item.newTab ? "_blank" : undefined}
            rel={item.newTab ? "noopener noreferrer" : undefined}
            prefetch={item.href === "/activity" ? true : undefined}
            role="menuitem"
            tabIndex={-1}
            onClick={onNavigate}
            className={rowClassName}
          >
            {rowContent}
          </Link>
        ) : (
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            disabled={!item.action}
            onClick={() => onAction(item.action)}
            className={rowClassName}
          >
            {rowContent}
          </button>
        )}
      </div>
    );
  });
}
