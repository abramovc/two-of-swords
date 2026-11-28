"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

import type { AssistantPageContextSnapshot } from "@/modules/assistant/page-context-snapshot";

type AssistantPageContextValue = {
  snapshot: AssistantPageContextSnapshot | null;
  registerSnapshot: (
    registrationId: string,
    snapshot: AssistantPageContextSnapshot | null
  ) => void;
  unregisterSnapshot: (registrationId: string) => void;
};

const AssistantPageContext = createContext<AssistantPageContextValue | null>(null);

export function AssistantPageContextProvider({
  children
}: {
  children: ReactNode;
}) {
  const [currentRegistration, setCurrentRegistration] = useState<{
    id: string;
    snapshot: AssistantPageContextSnapshot | null;
  } | null>(null);

  const registerSnapshot = useCallback(
    (registrationId: string, snapshot: AssistantPageContextSnapshot | null) => {
      setCurrentRegistration({
        id: registrationId,
        snapshot
      });
    },
    []
  );

  const unregisterSnapshot = useCallback((registrationId: string) => {
    setCurrentRegistration((current) =>
      current?.id === registrationId ? null : current
    );
  }, []);

  const value = useMemo(
    () => ({
      snapshot: currentRegistration?.snapshot ?? null,
      registerSnapshot,
      unregisterSnapshot
    }),
    [currentRegistration?.snapshot, registerSnapshot, unregisterSnapshot]
  );

  return (
    <AssistantPageContext.Provider value={value}>
      {children}
    </AssistantPageContext.Provider>
  );
}

export function useAssistantPageContext() {
  const context = useContext(AssistantPageContext);

  if (!context) {
    return null;
  }

  return context.snapshot;
}

export function useAssistantPageContextRegistration(
  snapshot: AssistantPageContextSnapshot | null
) {
  const context = useContext(AssistantPageContext);
  const registerSnapshot = context?.registerSnapshot;
  const unregisterSnapshot = context?.unregisterSnapshot;
  const registrationIdRef = useRef(
    `assistant-page-context-${Date.now()}-${Math.random().toString(36).slice(2)}`
  );

  useEffect(() => {
    if (!registerSnapshot || !unregisterSnapshot) {
      return;
    }

    const registrationId = registrationIdRef.current;
    registerSnapshot(registrationId, snapshot);

    return () => {
      unregisterSnapshot(registrationId);
    };
  }, [registerSnapshot, snapshot, unregisterSnapshot]);
}
