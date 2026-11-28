export function isSentryPrivacyQaEnabled(
  buildEnvironment = process.env.NEXT_PUBLIC_VERCEL_ENV,
  runtimeEnvironment = process.env.VERCEL_ENV,
  branch = process.env.VERCEL_GIT_COMMIT_REF,
) {
  return buildEnvironment === "preview" && runtimeEnvironment === "preview"
    && branch === "codex/10n-586-sentry-privacy";
}
