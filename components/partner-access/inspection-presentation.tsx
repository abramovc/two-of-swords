"use client";

import { createContext, useContext, type ReactNode } from "react";

/** Presentation only. Every read/download independently resolves server authority. */
export type InspectionPresentation = {
  scopeKey: string;
  listPath: string;
  applicationPath(id: string, details?: boolean): string;
  refresh(): void;
  download(path: string): Promise<void>;
};
const Context = createContext<InspectionPresentation | null>(null);
export function InspectionPresentationProvider({ value, children }: { value: InspectionPresentation; children: ReactNode }) {
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useInspectionPresentation() { return useContext(Context); }
