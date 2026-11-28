"use client"

import { getDeveloperDocsUrl } from "@/lib/developer-docs-url";

import Link from "next/link"
import { ArrowUpRight } from "lucide-react"
import { cn } from "@/lib/utils"
import { ListPageHeader } from "@/components/lists/list-page-header"
import { environmentQuery, type Environment } from "./environment"
const ENV_CONFIG = { production: { label: "Production" }, sandbox: { label: "Test" } }

export type DevelopersSection = "credentials" | "logs"

const SECTIONS: { id: DevelopersSection; label: string; href: string }[] = [
  { id: "credentials", label: "Credentials", href: "/developers/credentials" },
  { id: "logs", label: "API logs", href: "/developers/logs" },
]

const ENVIRONMENT_ORDER: Environment[] = ["production", "sandbox"]

export function DevelopersHeader({
  section,
  environment,
  onEnvironmentChange,
  onSectionChange,
  helper,
}: {
  section: DevelopersSection
  environment: Environment
  onEnvironmentChange: (environment: Environment) => void
  onSectionChange: (section: DevelopersSection) => void
  helper: string
}) {
  return (
    <>
      <ListPageHeader
        title="Developers"
        helper={helper}
        action={
          <a
            href={getDeveloperDocsUrl()}
            aria-disabled={!getDeveloperDocsUrl()}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-9 items-center gap-1 whitespace-nowrap rounded-lg px-2 text-[13px] font-medium text-[#0F766E] transition-colors hover:bg-[#F0F7F6] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40"
          >
            View docs
            <ArrowUpRight className="size-4" aria-hidden />
            {getDeveloperDocsUrl() && <span className="sr-only">(opens in a new tab)</span>}
          </a>
        }
      />

      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2 border-b border-[#E5EAF0] px-4 sm:px-5">
        <nav aria-label="Developers sections" className="flex h-10 items-stretch gap-2">
          {SECTIONS.map((item) => {
            const active = item.id === section
            return (
              <Link
                key={item.id}
                href={`${item.href}${environmentQuery(environment)}`}
                prefetch={false}
                onClick={event => {
                  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
                  event.preventDefault()
                  if (!active) onSectionChange(item.id)
                }}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center px-4 text-[13px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/40",
                  active
                    ? "font-medium text-primary shadow-[inset_0_-2px_0_#0F766E]"
                    : "text-sidebar-muted hover:bg-sidebar-accent hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="flex items-center gap-2 pb-1.5">
            <span aria-hidden={environment !== "sandbox"} className={cn("rounded-md bg-[#FCF3E6] px-2 py-0.5 text-[11.5px] font-semibold text-[#B45309]", environment !== "sandbox" && "invisible")}>
              Test data
            </span>
          <div
            role="group"
            aria-label="Environment"
            className="flex items-center gap-0.5 rounded-lg border border-[#E5EAF0] bg-white p-0.5"
          >
            {ENVIRONMENT_ORDER.map((env) => {
              const active = env === environment
              return (
                <button
                  key={env}
                  type="button"
                  aria-pressed={active}
                  onClick={() => !active && onEnvironmentChange(env)}
                  className={cn(
                    "h-7 rounded-md px-3 text-[12.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0F766E]/40",
                    active ? "bg-[#F0F7F6] font-medium text-[#0F766E]" : "text-sidebar-muted hover:text-foreground",
                  )}
                >
                  {ENV_CONFIG[env].label}
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
