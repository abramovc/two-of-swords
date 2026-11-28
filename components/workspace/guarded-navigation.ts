/** Let an active editor confirm a programmatic workspace navigation. */
export const WORKSPACE_NAVIGATION_REQUEST = "workspace:navigation-request";

export type WorkspaceNavigationRequest = CustomEvent<{
  destination: string;
  proceed: () => void;
}>;

export function requestWorkspaceNavigation(
  destination: string,
  proceed: () => void,
) {
  const request: WorkspaceNavigationRequest = new CustomEvent(
    WORKSPACE_NAVIGATION_REQUEST,
    { cancelable: true, detail: { destination, proceed } },
  );
  if (window.dispatchEvent(request)) proceed();
}
