"use client";

import { useAuth } from "@clerk/nextjs";
import { useEffect, useRef } from "react";

import { getClerkSignInPathWithReturnTarget } from "@/lib/auth-redirects";

type WorkspaceLocation = {
  pathname: string;
  search: string;
  assign(url: string): void;
};

type RedirectState = {
  current: boolean;
};

export function redirectSignedOutWorkspace(
  isLoaded: boolean,
  isSignedIn: boolean | undefined,
  location: WorkspaceLocation,
  redirectStarted: RedirectState
) {
  if (!isLoaded || isSignedIn !== false || redirectStarted.current) {
    return;
  }

  redirectStarted.current = true;
  location.assign(getClerkSignInPathWithReturnTarget(location));
}

export function WorkspaceSessionGuard() {
  const { isLoaded, isSignedIn } = useAuth();
  const redirectStarted = useRef(false);

  useEffect(() => {
    redirectSignedOutWorkspace(
      isLoaded,
      isSignedIn,
      window.location,
      redirectStarted
    );
  }, [isLoaded, isSignedIn]);

  return null;
}
