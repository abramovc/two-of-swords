// Test remains the runtime default; Production must be explicit in every tab URL.
export type Environment = "sandbox" | "production";
export function parseEnvironment(value: string | string[] | null | undefined): Environment {
  return value === "production" ? "production" : "sandbox";
}
export function environmentQuery(environment: Environment) {
  return `?env=${environment === "sandbox" ? "test" : "production"}`;
}
