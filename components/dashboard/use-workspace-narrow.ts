"use client";

import { useCallback, useLayoutEffect, useState } from "react";

export const WORKSPACE_NARROW_BREAKPOINT = 1024;

type WorkspaceRect = {
  left: number;
  width: number;
};

export function useWorkspaceNarrow(
  breakpoint: number = WORKSPACE_NARROW_BREAKPOINT
) {
  const [containerElement, setContainerElement] = useState<HTMLElement | null>(
    null
  );
  const [hasMeasuredWorkspaceWidth, setHasMeasuredWorkspaceWidth] =
    useState(false);
  const [isWorkspaceNarrow, setIsWorkspaceNarrow] = useState(false);
  const [isViewportNarrow, setIsViewportNarrow] = useState(false);
  const [workspaceRect, setWorkspaceRect] = useState<WorkspaceRect | null>(null);

  const containerRef = useCallback((element: HTMLElement | null) => {
    setContainerElement(element);
  }, []);

  useLayoutEffect(() => {
    if (!containerElement) {
      return;
    }

    const measuredElement = containerElement;

    function updateWorkspaceWidth() {
      const rect = measuredElement.getBoundingClientRect();
      const nextIsWorkspaceNarrow = rect.width < breakpoint;

      setIsWorkspaceNarrow(nextIsWorkspaceNarrow);
      setWorkspaceRect({ left: rect.left, width: rect.width });
      setHasMeasuredWorkspaceWidth(true);
    }

    updateWorkspaceWidth();

    const resizeObserver =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(updateWorkspaceWidth);

    resizeObserver?.observe(measuredElement);
    window.addEventListener("resize", updateWorkspaceWidth);

    return () => {
      resizeObserver?.disconnect();
      window.removeEventListener("resize", updateWorkspaceWidth);
    };
  }, [breakpoint, containerElement]);

  useLayoutEffect(() => {
    const mediaQuery = window.matchMedia(`(max-width: ${breakpoint - 1}px)`);
    const updateViewportWidth = () => {
      setIsViewportNarrow(mediaQuery.matches);
    };

    updateViewportWidth();
    mediaQuery.addEventListener("change", updateViewportWidth);

    return () => {
      mediaQuery.removeEventListener("change", updateViewportWidth);
    };
  }, [breakpoint]);

  return {
    containerRef,
    hasMeasuredWorkspaceWidth,
    isViewportNarrow,
    isWorkspaceNarrow,
    workspaceRect
  };
}
