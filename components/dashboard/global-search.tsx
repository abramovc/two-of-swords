"use client";

import {
  ArrowDown,
  ArrowUp,
  ClipboardList,
  CornerDownLeft,
  FileText,
  FolderOpen,
  Search,
  Store,
  Target,
  X,
  type LucideIcon
} from "lucide-react";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode
} from "react";

import { cn } from "@/lib/utils";
import { requestWorkspaceNavigation } from "@/components/workspace/guarded-navigation";
import {
  GLOBAL_SEARCH_MIN_QUERY_LENGTH,
  GLOBAL_SEARCH_TYPE_ORDER,
  isGlobalSearchResponse,
  type GlobalSearchResult,
  type GlobalSearchType
} from "@/modules/global-search/types";

type ViewState = "resting" | "results" | "empty" | "error";

type TypeMeta = {
  label: string;
  plural?: string;
  icon: LucideIcon;
  tint: string;
  chip: string;
};

const TYPE_META: Record<GlobalSearchType, TypeMeta> = {
  partner: { label: "Partner", icon: Store, tint: "text-[#0F766E]", chip: "bg-[#EAF6F4] text-[#0F766E]" },
  application: {
    label: "Application",
    icon: FolderOpen,
    tint: "text-[#0F766E]",
    chip: "bg-[#EAF6F4] text-[#0F766E]"
  },
  merchant: {
    label: "Merchant",
    icon: Store,
    tint: "text-[#2563A8]",
    chip: "bg-[#EAF2FF] text-[#2563A8]"
  },
  document: {
    label: "Document",
    icon: FileText,
    tint: "text-[#B45309]",
    chip: "bg-[#FFF3E9] text-[#B45309]"
  },
  form: {
    label: "Form",
    icon: ClipboardList,
    tint: "text-[#7A5AF8]",
    chip: "bg-[#F1EEFE] text-[#6941C6]"
  },
  opportunity: {
    label: "Opportunity",
    plural: "Opportunities",
    icon: Target,
    tint: "text-[#0F766E]",
    chip: "bg-[#EAF6F4] text-[#0F766E]"
  }
};

const SEARCH_DEBOUNCE_MS = 250;

type GlobalSearchProps = {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
};

export function GlobalSearch({ open, onOpen, onClose }: GlobalSearchProps) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [view, setView] = useState<ViewState>("resting");
  const [results, setResults] = useState<GlobalSearchResult[]>([]);
  const [emptyQuery, setEmptyQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(-1);
  const [isSearching, setIsSearching] = useState(false);
  const [liveStatus, setLiveStatus] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const requestIdentityRef = useRef(0);

  const grouped = useMemo(
    () =>
      GLOBAL_SEARCH_TYPE_ORDER.flatMap((type) => {
        const items = results.filter((result) => result.type === type);

        return items.length ? [{ type, items }] : [];
      }),
    [results]
  );
  const flat = useMemo(
    () => grouped.flatMap((group) => group.items),
    [grouped]
  );

  const executeSearch = useCallback(
    async (trimmedQuery: string, requestIdentity: number) => {
      const controller = new AbortController();

      abortControllerRef.current = controller;
      setIsSearching(true);
      setLiveStatus("Searching Two of Swords.");

      try {
        const response = await fetch("/api/global-search", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ query: trimmedQuery }),
          cache: "no-store",
          signal: controller.signal
        });
        const payload: unknown = await response.json();

        if (
          requestIdentity !== requestIdentityRef.current ||
          controller.signal.aborted
        ) {
          return;
        }

        if (!response.ok || !isGlobalSearchResponse(payload)) {
          throw new Error("Global Search response was unavailable.");
        }

        setResults(payload.results);
        setEmptyQuery(trimmedQuery);
        setActiveIdx(payload.results.length ? 0 : -1);
        setView(payload.results.length ? "results" : "empty");
        setLiveStatus(
          payload.results.length
            ? `${payload.results.length} search result${payload.results.length === 1 ? "" : "s"} available.`
            : `No matches for ${trimmedQuery}.`
        );
      } catch (error) {
        if (
          error instanceof DOMException &&
          error.name === "AbortError"
        ) {
          return;
        }

        if (requestIdentity !== requestIdentityRef.current) {
          return;
        }

        setResults([]);
        setActiveIdx(-1);
        setView("error");
        setLiveStatus("Search is temporarily unavailable.");
      } finally {
        if (requestIdentity === requestIdentityRef.current) {
          setIsSearching(false);
        }
      }
    },
    []
  );

  useEffect(() => {
    function handleShortcut(event: globalThis.KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();

        if (open) {
          inputRef.current?.focus();
        } else {
          onOpen();
        }
      }
    }

    document.addEventListener("keydown", handleShortcut);

    return () => document.removeEventListener("keydown", handleShortcut);
  }, [onOpen, open]);

  useEffect(() => {
    if (!open) {
      requestIdentityRef.current += 1;
      abortControllerRef.current?.abort();
      abortControllerRef.current = null;
      setIsSearching(false);
      return;
    }

    setQuery("");
    setView("resting");
    setResults([]);
    setEmptyQuery("");
    setActiveIdx(-1);
    setLiveStatus(
      "Search Two of Swords. Enter at least 2 characters to search."
    );

    const focusTimer = window.setTimeout(() => inputRef.current?.focus(), 30);

    return () => window.clearTimeout(focusTimer);
  }, [open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    const trimmedQuery = query.trim();
    const requestIdentity = requestIdentityRef.current + 1;

    requestIdentityRef.current = requestIdentity;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;

    if (trimmedQuery.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      setView("resting");
      setResults([]);
      setEmptyQuery("");
      setActiveIdx(-1);
      setIsSearching(false);
      setLiveStatus(
        "Search Two of Swords. Enter at least 2 characters to search."
      );
      return;
    }

    const debounceTimer = window.setTimeout(() => {
      void executeSearch(trimmedQuery, requestIdentity);
    }, SEARCH_DEBOUNCE_MS);

    return () => window.clearTimeout(debounceTimer);
  }, [executeSearch, open, query]);

  function handleClear() {
    setQuery("");
    inputRef.current?.focus();
  }

  function handleRetry() {
    const trimmedQuery = query.trim();

    if (trimmedQuery.length < GLOBAL_SEARCH_MIN_QUERY_LENGTH) {
      handleClear();
      return;
    }

    const requestIdentity = requestIdentityRef.current + 1;

    requestIdentityRef.current = requestIdentity;
    abortControllerRef.current?.abort();
    void executeSearch(trimmedQuery, requestIdentity);
    inputRef.current?.focus();
  }

  function openResult(result: GlobalSearchResult) {
    requestWorkspaceNavigation(result.destination, () => {
      router.push(result.destination);
      onClose();
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key === "ArrowDown") {
      event.preventDefault();

      if (flat.length) {
        setActiveIdx((index) => Math.min(index + 1, flat.length - 1));
      }

      return;
    }

    if (event.key === "ArrowUp") {
      event.preventDefault();

      if (flat.length) {
        setActiveIdx((index) => Math.max(index < 0 ? 0 : index - 1, 0));
      }

      return;
    }

    if (event.key === "Enter" && activeIdx >= 0 && flat[activeIdx]) {
      event.preventDefault();
      openResult(flat[activeIdx]);
      return;
    }

    if (event.key === "Tab") {
      const focusable = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'input:not([disabled]), button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
        ) ?? []
      ).filter((element) => !element.hasAttribute("aria-hidden"));

      if (!focusable.length) {
        event.preventDefault();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const focusIsInside = dialogRef.current?.contains(document.activeElement);

      if (!focusIsInside) {
        event.preventDefault();
        first.focus();
      } else if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  if (!open) {
    return null;
  }

  let runningIdx = -1;

  return (
    <div
      className="absolute inset-0 z-[70] flex justify-center bg-[#0B1524]/35 px-4 pt-[8vh] backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      aria-busy={isSearching}
      onClick={onClose}
    >
      <div
        ref={dialogRef}
        className="flex h-fit max-h-[76%] w-full max-w-[600px] flex-col overflow-hidden rounded-2xl border border-[#E2E7EE] bg-white shadow-[0_24px_60px_-12px_rgba(11,21,36,0.35)]"
        onClick={(event) => event.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-2.5 border-b border-[#EEF2F6] px-4">
          <Search
            className="size-[18px] shrink-0 text-[#0F766E]"
            strokeWidth={2}
          />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search applications, merchants, documents, forms, opportunities…"
            aria-label="Search Two of Swords"
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={view === "results"}
            aria-controls="global-search-results"
            aria-activedescendant={
              activeIdx >= 0 && flat[activeIdx]
                ? `global-search-result-${flat[activeIdx].type}-${flat[activeIdx].id}`
                : undefined
            }
            className="h-14 flex-1 bg-transparent text-[15px] text-[#172033] outline-none placeholder:text-[#94A3B8]"
          />
          <span className="hidden items-center gap-1 rounded-md bg-[#F1F4F7] px-1.5 py-0.5 text-[10.5px] font-medium text-[#7A8696] sm:inline-flex">
            Navigation only
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close search"
            className="flex size-7 items-center justify-center rounded-lg text-[#94A3B8] hover:bg-[#F3F5F8] hover:text-[#536170]"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        <div
          id="global-search-results"
          role={view === "results" ? "listbox" : undefined}
          className="min-h-0 flex-1 overflow-auto py-2"
        >
          {view === "resting" ? <RestingState /> : null}

          {view === "error" ? <ErrorState onRetry={handleRetry} /> : null}

          {view === "empty" ? (
            <NoResults query={emptyQuery} onClear={handleClear} />
          ) : null}

          {view === "results"
            ? grouped.map((group) => {
                const meta = TYPE_META[group.type];

                return (
                  <div
                    key={group.type}
                    role="group"
                    aria-label={meta.plural ?? `${meta.label}s`}
                    className="mb-1"
                  >
                    <div className="flex items-center gap-1.5 px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-[0.05em] text-[#A6B0BC]">
                      <meta.icon
                        className={cn("size-3", meta.tint)}
                        strokeWidth={2}
                      />
                      {meta.plural ?? `${meta.label}s`}
                    </div>
                    {group.items.map((result) => {
                      runningIdx += 1;
                      const currentIdx = runningIdx;

                      return (
                        <ResultRow
                          key={`${result.type}:${result.id}`}
                          result={result}
                          active={currentIdx === activeIdx}
                          onActivate={() => setActiveIdx(currentIdx)}
                          onOpen={() => openResult(result)}
                        />
                      );
                    })}
                  </div>
                );
              })
            : null}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-[#EEF2F6] bg-[#FBFCFD] px-4 py-2 text-[11.5px] text-[#7A8696]">
          <span className="flex items-center gap-1.5">
            <Kbd>
              <ArrowUp className="size-2.5" strokeWidth={2.5} />
            </Kbd>
            <Kbd>
              <ArrowDown className="size-2.5" strokeWidth={2.5} />
            </Kbd>
            to navigate
            <Kbd className="ml-1.5">
              <CornerDownLeft className="size-2.5" strokeWidth={2.5} />
            </Kbd>
            open
          </span>
          <span className="hidden sm:inline">
            Selecting a result navigates — it never filters this page.
          </span>
        </div>
      </div>
      <span className="sr-only" aria-live="polite" aria-atomic="true">
        {liveStatus}
      </span>
    </div>
  );
}

function ResultRow({
  result,
  active,
  onActivate,
  onOpen
}: {
  result: GlobalSearchResult;
  active: boolean;
  onActivate: () => void;
  onOpen: () => void;
}) {
  const meta = TYPE_META[result.type];

  return (
    <button
      type="button"
      id={`global-search-result-${result.type}-${result.id}`}
      role="option"
      aria-selected={active}
      onClick={onOpen}
      onMouseEnter={onActivate}
      onFocus={onActivate}
      className={cn(
        "mx-2 flex w-[calc(100%-1rem)] cursor-default items-center gap-3 rounded-lg px-2.5 py-2 text-left transition-colors",
        active ? "bg-[#EAF6F4]" : "hover:bg-[#F5F8FA]"
      )}
    >
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          meta.chip
        )}
      >
        <meta.icon className="size-4" strokeWidth={1.9} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-[13.5px] font-medium text-[#172033]">
            {result.title}
          </span>
        </span>
        <span className="block truncate text-[12px] text-[#7A8696]">
          {result.meta}
        </span>
      </span>
      <span className="hidden shrink-0 items-center gap-1 font-mono text-[11px] text-[#A6B0BC] sm:flex">
        {result.destination}
      </span>
    </button>
  );
}

function EmptyStateScaffold({
  title,
  body,
  actionLabel,
  onAction
}: {
  title: string;
  body: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="px-6 py-10 text-center">
      <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-[#F1F4F7]">
        <Search className="size-4 text-[#94A3B8]" strokeWidth={2} />
      </div>
      <p className="text-[13.5px] font-medium text-[#172033]">{title}</p>
      <p className="mx-auto mt-1 max-w-[340px] text-[12.5px] leading-relaxed text-[#7A8696]">
        {body}
      </p>
      {actionLabel && onAction ? (
        <button
          type="button"
          onClick={onAction}
          className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#D8DFE8] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#0F766E] hover:bg-[#F0F7F6]"
        >
          {actionLabel}
        </button>
      ) : null}
    </div>
  );
}

function RestingState() {
  return (
    <EmptyStateScaffold
      title="Search Two of Swords"
      body="Enter at least 2 characters to search applications, merchants, documents, online forms, and opportunities."
    />
  );
}

function NoResults({ query, onClear }: { query: string; onClear: () => void }) {
  return (
    <EmptyStateScaffold
      title={`No matches for \u201C${query}\u201D`}
      body="Try a different name, email, Application or Opportunity ID, document, or online form."
      actionLabel="Clear search"
      onAction={onClear}
    />
  );
}

function ErrorState({ onRetry }: { onRetry: () => void }) {
  return (
    <EmptyStateScaffold
      title="Search is temporarily unavailable"
      body="Try again in a moment."
      actionLabel="Try again"
      onAction={onRetry}
    />
  );
}

function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-flex h-4 min-w-4 items-center justify-center rounded border border-[#E5EAF0] bg-white px-1 font-mono text-[10px] text-[#7A8696]",
        className
      )}
    >
      {children}
    </kbd>
  );
}
