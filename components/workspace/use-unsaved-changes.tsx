"use client";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  WORKSPACE_NAVIGATION_REQUEST,
  type WorkspaceNavigationRequest,
} from "./guarded-navigation";
import styles from "@/components/applications/application-level2.module.css";
const primaryButton =
  "inline-flex h-8 items-center rounded-md bg-[#0F766E] px-3.5 text-sm font-semibold text-white";
/** Level 2 enters/exits by document navigation so native unload guards history too. */
export function useUnsavedChanges(blocked: boolean) {
  const [pendingNavigation, setPendingNavigation] = useState<
    (() => void) | null
  >(null);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (pendingNavigation && blocked) dialog.current?.showModal();
    else dialog.current?.close();
  }, [pendingNavigation, blocked]);
  useEffect(() => {
    if (!blocked) setPendingNavigation(null);
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "Unsaved changes";
    };
    const leave = (destination: URL) => {
      window.removeEventListener("beforeunload", unload);
      location.assign(destination.href);
    };
    // Overview already enters Level 2 with a plain anchor. Keep every workspace
    // exit a document navigation, even while clean, so Back/Forward cannot later
    // discard a dirty editor through a same-document router history entry.
    const navigate = (event: MouseEvent) => {
      const anchor =
        event.target instanceof Element
          ? event.target.closest("a[href]")
          : null;
      if (
        !(anchor instanceof HTMLAnchorElement) ||
        anchor.target === "_blank" ||
        anchor.hasAttribute("download") ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const destination = new URL(anchor.href);
      if (
        destination.href === location.href ||
        (destination.pathname === location.pathname &&
          destination.search === location.search &&
          destination.hash)
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      if (blocked) setPendingNavigation(() => () => leave(destination));
      else leave(destination);
    };
    const requestNavigation = (event: Event) => {
      const request = event as WorkspaceNavigationRequest;
      const destination = new URL(request.detail.destination, location.href);
      if (
        destination.pathname === location.pathname &&
        destination.search === location.search
      )
        return;
      event.preventDefault();
      if (blocked) setPendingNavigation(() => () => leave(destination));
      else leave(destination);
    };
    if (blocked) window.addEventListener("beforeunload", unload);
    window.addEventListener(WORKSPACE_NAVIGATION_REQUEST, requestNavigation);
    document.addEventListener("click", navigate, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      window.removeEventListener(
        WORKSPACE_NAVIGATION_REQUEST,
        requestNavigation,
      );
      document.removeEventListener("click", navigate, true);
    };
  }, [blocked]);
  return (
    <dialog
      ref={dialog}
      aria-labelledby="unsaved-title"
      aria-describedby="unsaved-description"
      onCancel={() => setPendingNavigation(null)}
      className={cn(
        styles.navigationDialog,
        "w-[calc(100vw-40px)] max-w-sm rounded-xl border border-[#E4EAF0] bg-white p-6 text-[#25313E] shadow-xl",
      )}
    >
      <h2 id="unsaved-title" className="text-base font-semibold">
        Leave without saving?
      </h2>
      <p id="unsaved-description" className="mt-2 text-sm text-[#6B7684]">
        Your changes to this section have not been saved.
      </p>
      <div className="mt-6 flex justify-end gap-4">
        <button
          type="button"
          autoFocus
          onClick={() => setPendingNavigation(null)}
          className="text-sm font-semibold text-[#0F766E]"
        >
          Keep editing
        </button>
        <button
          type="button"
          onClick={() => {
            setPendingNavigation(null);
            pendingNavigation?.();
          }}
          className={primaryButton}
        >
          Leave without saving
        </button>
      </div>
    </dialog>
  );
}
