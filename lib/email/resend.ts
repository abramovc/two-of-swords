import "server-only";

import { Resend } from "resend";

let resendClient: Resend | null = null;
let cachedApiKey: string | null = null;

export function getResendClient(apiKey: string) {
  if (resendClient && cachedApiKey === apiKey) {
    return resendClient;
  }

  cachedApiKey = apiKey;
  resendClient = new Resend(apiKey);

  return resendClient;
}
