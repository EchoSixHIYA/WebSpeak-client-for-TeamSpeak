import {
  createSkinPluginApproval,
  isSkinPluginPermissionApproved,
  type SkinPluginApproval,
  type SkinPluginComponent,
  type SkinPluginDocument,
} from "../../../src/shared/skin-plugin.js";

const STORAGE_KEY = "webspeak:skin-plugin-approvals";
interface ApprovalStore { schemaVersion: 1; grants: Record<string, SkinPluginApproval> }
const inMemoryGrants = new Set<string>();

function approvalKey(skinId: string, skinVersion: string, component: SkinPluginComponent): string {
  return `${skinId}@${skinVersion}/${component.page}/${component.id}`;
}

function permissionKey(componentKey: string, permission: string): string {
  return `${componentKey}\u0000${permission}`;
}

function readStore(): ApprovalStore {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "null");
    if (!raw || typeof raw !== "object" || (raw as Record<string, unknown>).schemaVersion !== 1
      || !(raw as Record<string, unknown>).grants || typeof (raw as Record<string, unknown>).grants !== "object") {
      return { schemaVersion: 1, grants: {} };
    }
    return raw as ApprovalStore;
  } catch {
    return { schemaVersion: 1, grants: {} };
  }
}

function writeStore(store: ApprovalStore): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(store)); } catch { /* Approval persistence is optional. */ }
}

export function getMissingSkinPluginApprovals(skinId: string, skinVersion: string, document: SkinPluginDocument): SkinPluginComponent[] {
  const grants = readStore().grants;
  return document.components.filter((component) => {
    const key = approvalKey(skinId, skinVersion, component);
    return component.permissions.some((permission) => !inMemoryGrants.has(permissionKey(key, permission))
      && !isSkinPluginPermissionApproved(grants[key], key, permission));
  });
}

export function isSkinPluginComponentApproved(skinId: string, skinVersion: string, component: SkinPluginComponent): boolean {
  if (!component.permissions.length) return true;
  const pluginId = approvalKey(skinId, skinVersion, component);
  const grant = readStore().grants[pluginId];
  return component.permissions.every((permission) => inMemoryGrants.has(permissionKey(pluginId, permission))
    || isSkinPluginPermissionApproved(grant, pluginId, permission));
}

/** Finds the newest stored grant for the same page/component across skin versions for consent diffing. */
export function findStoredSkinPluginPermissions(
  skinId: string,
  component: SkinPluginComponent,
): readonly string[] {
  const suffix = `/${component.page}/${component.id}`;
  const prefix = `${skinId}@`;
  const grants = Object.entries(readStore().grants)
    .filter(([key]) => key.startsWith(prefix) && key.endsWith(suffix))
    .map(([, grant]) => grant);
  const latest = grants.sort((a, b) => a.pluginId.localeCompare(b.pluginId, undefined, { numeric: true })).at(-1);
  return latest ? Object.keys(latest.policyVersions) : [];
}

export function approveSkinPluginComponents(skinId: string, skinVersion: string, components: readonly SkinPluginComponent[]): void {
  const store = readStore();
  for (const component of components) {
    const pluginId = approvalKey(skinId, skinVersion, component);
    store.grants[pluginId] = createSkinPluginApproval(pluginId, component.permissions);
    component.permissions.forEach((permission) => inMemoryGrants.add(permissionKey(pluginId, permission)));
  }
  writeStore(store);
}

export function revokeSkinPluginApprovals(skinId: string): void {
  const store = readStore();
  for (const key of Object.keys(store.grants)) if (key.startsWith(`${skinId}@`)) delete store.grants[key];
  for (const key of inMemoryGrants) if (key.startsWith(`${skinId}@`)) inMemoryGrants.delete(key);
  writeStore(store);
}
