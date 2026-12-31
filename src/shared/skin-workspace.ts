/** Public workspace API v1. No skin IDs or connection credentials belong here. */
export interface SkinWorkspacePolicy {
  apiVersion: 1;
  mode?: "persistent";
  /** Opt in to the common tabbed voice workspace while retaining the skin's layout. */
  stage?: "tabs";
  /** Optional host layouts. Packages can request either independently. */
  layout?: "split";
  joinForm?: "compact";
}

export function parseSkinWorkspacePolicy(value: unknown, schemaVersion: number): SkinWorkspacePolicy | undefined {
  if (value === undefined) return undefined;
  if (schemaVersion < 3 || !value || typeof value !== "object" || Array.isArray(value)) throw new Error("Workspace policy requires an open-skin package.");
  const policy = value as Record<string, unknown>;
  if (Object.keys(policy).some(key => key !== "apiVersion" && key !== "mode" && key !== "stage" && key !== "layout" && key !== "joinForm")
    || policy.apiVersion !== 1 || (policy.mode !== undefined && policy.mode !== "persistent")
    || (policy.stage !== undefined && policy.stage !== "tabs")
    || (policy.layout !== undefined && (policy.layout !== "split" || policy.stage !== "tabs"))
    || (policy.joinForm !== undefined && policy.joinForm !== "compact")
    || (policy.stage === undefined && policy.mode === undefined && policy.joinForm === undefined)) {
    throw new Error("Unsupported workspace policy or API version.");
  }
  return {
    apiVersion: 1,
    ...(policy.mode === "persistent" ? { mode: policy.mode } : {}),
    ...(policy.stage === "tabs" ? { stage: policy.stage } : {}),
    ...(policy.layout === "split" ? { layout: policy.layout } : {}),
    ...(policy.joinForm === "compact" ? { joinForm: policy.joinForm } : {}),
  };
}
