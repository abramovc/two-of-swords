export const ASSISTANT_MESSAGES_STORAGE_KEY =
  "tennickels.assistantMessages.v1";
export const ASSISTANT_OPEN_STORAGE_KEY = "tennickels.assistantOpen";
export const ASSISTANT_DRAWER_WIDTH_STORAGE_KEY =
  "tennickels.assistantDrawerWidth";

export function clearAssistantSessionStorage() {
  if (typeof window === "undefined") {
    return;
  }

  try {
    window.sessionStorage.removeItem(ASSISTANT_MESSAGES_STORAGE_KEY);
    window.sessionStorage.removeItem(ASSISTANT_OPEN_STORAGE_KEY);
    window.sessionStorage.removeItem(ASSISTANT_DRAWER_WIDTH_STORAGE_KEY);
  } catch {
    return;
  }
}
