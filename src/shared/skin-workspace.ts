/** Public workspace API v1. No skin IDs or connection credentials belong here. */
export interface SkinWorkspacePolicy {
  apiVersion: 1;
  mode?: "persistent";
  /** Opt in to the common tabbed voice workspace while retaining the skin's layout. */
  stage?: "tabs";
}

export function parseSkinWorkspacePolicy(value: unknown, schemaVersion: number): SkinWorkspacePolicy | undefined {
  if (value === undefined) return undefined;
  if (schemaVersion < 3 || !value || typeof value !== "object" || Array.isArray(value)) throw new Error("Workspace policy requires an open-skin package.");
  const policy = value as Record<string, unknown>;
  if (Object.keys(policy).some(key => key !== "apiVersion" && key !== "mode" && key !== "stage")
    || policy.apiVersion !== 1 || (policy.mode !== undefined && policy.mode !== "persistent")
    || (policy.stage !== undefined && policy.stage !== "tabs")
    || (policy.stage === undefined && policy.mode === undefined)) {
    throw new Error("Unsupported workspace policy or API version.");
  }
  return { apiVersion: 1, ...(policy.mode === "persistent" ? { mode: policy.mode } : {}), ...(policy.stage === "tabs" ? { stage: policy.stage } : {}) };
}
