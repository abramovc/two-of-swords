type Environment = Readonly<Record<string, string | undefined>>;

export function deploymentHost(env: Environment = process.env) {
  const host = env.SOFTWARE_INTELLIGENCE_HOST?.trim().toLowerCase();
  return host && /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9-]+$/.test(host) ? host : "";
}
export function deploymentProjectId(env: Environment = process.env) {
  const value = env.SOFTWARE_INTELLIGENCE_VERCEL_PROJECT_ID?.trim();
  return value && /^prj_[A-Za-z0-9]+$/.test(value) ? value : "";
}
