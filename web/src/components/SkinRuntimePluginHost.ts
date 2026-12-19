import { computed, defineComponent, h, nextTick, onMounted, onUnmounted, ref, shallowRef, Teleport, watch, type PropType, type VNodeChild } from "vue";
import type { SkinExtensionSessionStatus } from "../../../src/shared/skin-extension.js";
import { computeSkinRuntimePluginDigest, createSkinRuntimePluginApproval, isSkinRuntimePluginApproved, type SkinRuntimePluginApproval } from "../../../src/shared/skin-runtime-plugin-approval.js";
import type { SkinRuntimePlugin, SkinRuntimePluginDocument, SkinRuntimePluginPage } from "../../../src/shared/skin-runtime-plugins.js";
import { parseSkinExtensionUiInput, type SkinExtensionUiInput } from "../../../src/shared/skin-extension-ui-input.js";
import { SKIN_PLUGIN_ACTION_PERMISSIONS, SKIN_PLUGIN_PERMISSIONS, skinPluginActionPermissions, type SkinPluginAction, type SkinPluginDocument, type SkinPluginHostWidget, type SkinPluginPermission, type SkinPluginWidgetOptions } from "../../../src/shared/skin-plugin.js";
import { SKIN_RUNTIME_PLUGIN_DATA_PERMISSIONS } from "../../../src/shared/skin-runtime-plugin-context.js";
import SkinPluginOutlet from "./SkinPluginOutlet.js";
import { approveSkinRuntimePlugin, findStoredSkinRuntimePluginApproval, getSkinRuntimePluginApproval, revokeSkinRuntimePluginApprovals } from "../services/skin-runtime-plugin-approval.js";
import { diffSkinPermissions, groupSkinPermissions } from "../../../src/shared/skin-permission-groups.js";
import { PROMPT_FOR_SKIN_PERMISSIONS } from "../services/skin-permission-policy.js";
import { canUseSkin, openInstanceAuthorization } from '../services/instance-authorization.js';
import { useSkinEditorMode } from "../services/skin-editor-mode.js";
import { createSkinRuntimePluginSession } from "../services/skin-runtime-plugin-session.js";
import { createSkinRuntimePluginWasmSandbox } from "../services/skin-runtime-plugin-wasm.js";
import { skinRuntimePluginWasmGovernor } from "../services/skin-runtime-plugin-wasm-governor.js";
import type { SkinExtensionWasmSandboxHandle } from "../services/skin-extension-wasm-sandbox.js";
import { resolveSkinCssAssets } from "../services/skin-pack.js";

const EMPTY_DOCUMENT: SkinPluginDocument = { schemaVersion: 3, components: [] };
const SUPPORTED_PERMISSIONS = new Set([
  ...SKIN_RUNTIME_PLUGIN_DATA_PERMISSIONS,
  ...SKIN_PLUGIN_ACTION_PERMISSIONS,
  "ui.surface.replace",
  "ui.input.read",
  "plugin.storage.local",
]);
type HostActionHandler = (args: Record<string, string | number | boolean>) => void | Promise<void>;

type Session = ReturnType<typeof createSkinRuntimePluginSession>;
type RunHandle = { result: Promise<{ uiOutput: string | null }>; close(reason?: string): void };

function isSupported(plugin: SkinRuntimePlugin): boolean {
  return plugin.runtime === "wasm"
    && plugin.permissions.every((permission) => SUPPORTED_PERMISSIONS.has(permission));
}

function pluginReason(plugin: SkinRuntimePlugin): string {
  if (plugin.runtime !== "wasm") return "JavaScript plugins are not enabled. / JavaScript 插件尚未启用。";
  const permission = plugin.permissions.find((candidate) => !SUPPORTED_PERMISSIONS.has(candidate));
  return permission
    ? `This runtime does not implement ${permission}. / 当前运行时尚未实现 ${permission}。`
    : "";
}

function createRun(
  skinId: string,
  skinVersion: string,
  plugin: SkinRuntimePlugin,
  approval: SkinRuntimePluginApproval,
  files: Readonly<Record<string, Blob>>,
  context: unknown,
  readSessionStatus: (signal: AbortSignal) => SkinExtensionSessionStatus | Promise<SkinExtensionSessionStatus>,
  input: SkinExtensionUiInput,
): RunHandle {
  let sandbox: SkinExtensionWasmSandboxHandle | null = null;
  let cancelled = false;
  let releaseSlot: (() => void) | null = null;
  const abortController = new AbortController();
  const result = (async () => {
    releaseSlot = await skinRuntimePluginWasmGovernor.acquire(abortController.signal);
    try {
      if (cancelled) throw new Error("Plugin run was closed before startup.");
      const nextSandbox = await createSkinRuntimePluginWasmSandbox({
        skinId,
        skinVersion,
        plugin,
        approval,
        signal: abortController.signal,
        files,
        uiInput: input,
        context,
        readSessionStatus,
      });
      if (cancelled) {
        nextSandbox.close("page-or-skin-changed");
        throw new Error("Plugin run was closed before startup.");
      }
      sandbox = nextSandbox;
      await nextSandbox.ready;
      const outcome = await nextSandbox.result;
      return { uiOutput: outcome.uiOutput };
    } finally {
      releaseSlot?.();
      releaseSlot = null;
    }
  })();
  return {
    result,
    close(reason) {
      cancelled = true;
      abortController.abort(reason);
      sandbox?.close(reason);
    },
  };
}

export default defineComponent({
  name: "SkinRuntimePluginHost",
  props: {
    skinId: { type: String, required: true },
    skinVersion: { type: String, required: true },
    plugins: { type: Object as PropType<SkinRuntimePluginDocument | undefined>, default: undefined },
    files: { type: Object as PropType<Record<string, Blob>>, default: () => ({}) },
    styles: { type: Object as PropType<Record<string, string>>, default: () => ({}) },
    assets: { type: Object as PropType<Record<string, Blob>>, default: () => ({}) },
    page: { type: String as PropType<SkinRuntimePluginPage>, required: true },
    mountRevision: { type: String, default: "" },
    context: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    actions: { type: Object as PropType<Partial<Record<SkinPluginAction, HostActionHandler>>>, default: () => ({}) },
    serverAddLabel: { type: String, default: "添加服务器 / Add server" },
    onAddServer: { type: Function as PropType<() => void>, default: () => undefined },
    widgets: { type: Object as PropType<Partial<Record<SkinPluginHostWidget, (options?: SkinPluginWidgetOptions) => VNodeChild>>>, default: () => ({}) },
    readSessionStatus: { type: Function as PropType<(signal: AbortSignal) => SkinExtensionSessionStatus | Promise<SkinExtensionSessionStatus>>, required: true },
  },
  emits: {
    "surface-change": (_active: boolean) => typeof _active === "boolean",
    "restore-skin": () => true,
  },
  setup(props, { emit }) {
    const editorMode = useSkinEditorMode();
    const digests = ref<Record<string, string>>({});
    const digestErrors = ref<Record<string, string>>({});
    const revision = ref(0);
    const managerOpen = ref(false);
    const denied = ref(new Set<string>());
    const inMemoryApprovals = new Map<string, SkinRuntimePluginApproval>();
    const sessions = new Map<string, Session>();
    const stylesByPlugin = new Map<string, { element: HTMLStyleElement; objectUrls: string[] }>();
    const outputs = ref<Record<string, string | null>>({});
    const surfaces = ref(new Set<string>());
    const suppressedSurfaces = ref(new Set<string>());
    const mountTargets = shallowRef<Record<string, Element>>({});
    let digestRun = 0;
    let disposed = false;
    let contextRefreshTimer: number | undefined;

    const pagePlugins = computed(() => props.plugins?.plugins.filter((plugin) => plugin.page === props.page) ?? []);
    const approved = (plugin: SkinRuntimePlugin): SkinRuntimePluginApproval | null => {
      if (!canUseSkin(props.skinId)) return null;
      const digest = digests.value[plugin.id];
      if (!digest) return null;
      const memoryGrant = inMemoryApprovals.get(plugin.id);
      if (memoryGrant && isSkinRuntimePluginApproved(memoryGrant, props.skinId, props.skinVersion, plugin, digest)) return memoryGrant;
      return getSkinRuntimePluginApproval(props.skinId, props.skinVersion, plugin, digest);
    };
    const pending = computed(() => {
      revision.value;
      return pagePlugins.value.filter((plugin) => isSupported(plugin) && !approved(plugin) && !denied.value.has(plugin.id));
    });
    const activeSurface = computed(() => pagePlugins.value.some((plugin) => plugin.mode === "surface"
      && surfaces.value.has(plugin.id) && !suppressedSurfaces.value.has(plugin.id)));

    function refreshMountTargets(): void {
      if (typeof document === "undefined") return;
      const targets: Record<string, Element> = Object.create(null) as Record<string, Element>;
      for (const plugin of pagePlugins.value) {
        if (!plugin.mount) continue;
        const target = document.querySelector(`[data-ws-skin-mount="${plugin.mount}"]`);
        if (target) targets[plugin.id] = target;
      }
      mountTargets.value = targets;
    }

    function publishSurfaceState(): void {
      emit("surface-change", activeSurface.value);
    }

    function removeStyle(pluginId: string): void {
      const style = stylesByPlugin.get(pluginId);
      if (!style) return;
      style.element.remove();
      style.objectUrls.forEach((url) => URL.revokeObjectURL(url));
      stylesByPlugin.delete(pluginId);
    }

    function stopPlugin(pluginId: string, reason: string): void {
      sessions.get(pluginId)?.close(reason);
      sessions.delete(pluginId);
      outputs.value = { ...outputs.value, [pluginId]: null };
      surfaces.value.delete(pluginId);
      suppressedSurfaces.value.delete(pluginId);
      removeStyle(pluginId);
      publishSurfaceState();
    }

    function stopAll(reason: string): void {
      if (contextRefreshTimer !== undefined) {
        window.clearTimeout(contextRefreshTimer);
        contextRefreshTimer = undefined;
      }
      for (const pluginId of [...sessions.keys()]) stopPlugin(pluginId, reason);
      for (const pluginId of [...stylesByPlugin.keys()]) removeStyle(pluginId);
      outputs.value = {};
      surfaces.value = new Set();
      suppressedSurfaces.value = new Set();
      publishSurfaceState();
    }

    function pluginStyleAssets(plugin: SkinRuntimePlugin): Record<string, Blob> {
      const ownPrefix = `plugins/${plugin.id}/assets/`;
      return Object.fromEntries(Object.entries(props.assets).filter(([path]) => path.startsWith("assets/") || path.startsWith(ownPrefix)));
    }

    function installStyle(plugin: SkinRuntimePlugin): void {
      removeStyle(plugin.id);
      const css = props.styles[plugin.id];
      if (!css) return;
      const resolved = resolveSkinCssAssets(css, pluginStyleAssets(plugin));
      const element = document.createElement("style");
      element.dataset.wsRuntimePluginStyle = plugin.id;
      element.textContent = resolved.css;
      document.head.append(element);
      stylesByPlugin.set(plugin.id, { element, objectUrls: resolved.objectUrls });
    }

    function outputAssets(plugin: SkinRuntimePlugin): Record<string, Blob> {
      const result: Record<string, Blob> = Object.create(null) as Record<string, Blob>;
      const prefix = `plugins/${plugin.id}/assets/`;
      for (const path of plugin.assets) {
        const relative = path.slice(prefix.length);
        const blob = props.assets[path];
        if (blob) result[`assets/${relative}`] = blob;
      }
      return result;
    }

    function onRuntimeError(pluginId: string): void {
      if (disposed) return;
      stopPlugin(pluginId, "runtime-error");
      digestErrors.value = { ...digestErrors.value, [pluginId]: "The plugin stopped safely. / 插件已安全停止。" };
    }

    function startPlugin(plugin: SkinRuntimePlugin, grant: SkinRuntimePluginApproval): void {
      if (sessions.has(plugin.id) || !isSupported(plugin)) return;
      const session = createSkinRuntimePluginSession({
        plugin,
        createRun: (input) => createRun(props.skinId, props.skinVersion, plugin, grant, props.files, props.context, props.readSessionStatus, input),
        onAction: async (action) => {
          const requiredPermissions = skinPluginActionPermissions(action.type);
          const currentGrant = approved(plugin);
          if (!requiredPermissions.length || !requiredPermissions.some((permission) => plugin.permissions.includes(permission)) || !currentGrant
            || sessions.get(plugin.id) !== session || disposed) {
            throw new Error("The plugin action is no longer approved.");
          }
          const handler = props.actions[action.type];
          if (!handler) throw new Error("The host does not provide this action.");
          await handler(action.args);
        },
        onOutput: () => {
          if (!canUseSkin(props.skinId) || disposed || sessions.get(plugin.id) !== session) return;
          installStyle(plugin);
          outputs.value = { ...outputs.value, [plugin.id]: session.output };
          digestErrors.value = { ...digestErrors.value, [plugin.id]: "" };
        },
        onError: () => onRuntimeError(plugin.id),
      });
      sessions.set(plugin.id, session);
      void session.start().then((started) => {
        if (!started && sessions.get(plugin.id) === session) onRuntimeError(plugin.id);
      }).catch(() => onRuntimeError(plugin.id));
    }

    function reconcile(): void {
      if (disposed) return;
      if (!canUseSkin(props.skinId)) { stopAll('instance-authorization-revoked'); return; }
      const currentIds = new Set(pagePlugins.value.map((plugin) => plugin.id));
      for (const pluginId of [...sessions.keys()]) if (!currentIds.has(pluginId)) stopPlugin(pluginId, "page-changed");
      for (const plugin of pagePlugins.value) {
        const grant = approved(plugin);
        if (grant && isSupported(plugin)) startPlugin(plugin, grant);
      }
    }

    function approvePending(): void {
      if (!canUseSkin(props.skinId)) return;
      for (const plugin of pending.value) {
        const digest = digests.value[plugin.id];
        if (!digest) continue;
        approveSkinRuntimePlugin(props.skinId, props.skinVersion, plugin, digest);
        const stored = getSkinRuntimePluginApproval(props.skinId, props.skinVersion, plugin, digest);
        inMemoryApprovals.set(plugin.id, stored ?? createSkinRuntimePluginApproval(props.skinId, props.skinVersion, plugin, digest));
      }
      denied.value = new Set([...denied.value].filter((id) => !pending.value.some((plugin) => plugin.id === id)));
      managerOpen.value = false;
      revision.value += 1;
      reconcile();
    }

    function keepDisabled(): void {
      denied.value = new Set([...denied.value, ...pending.value.map((plugin) => plugin.id)]);
      managerOpen.value = false;
    }

    function revokeAll(): void {
      revokeSkinRuntimePluginApprovals(props.skinId);
      for (const plugin of props.plugins?.plugins ?? []) inMemoryApprovals.delete(plugin.id);
      denied.value = new Set((props.plugins?.plugins ?? []).filter(isSupported).map((plugin) => plugin.id));
      stopAll("approval-revoked");
      managerOpen.value = false;
      revision.value += 1;
    }

    function openManager(): void {
      openInstanceAuthorization();
    }

    function dispatch(pluginId: string, value: unknown): void {
      if (!value || typeof value !== "object") return;
      const input = (value as Record<string, unknown>).input;
      const session = sessions.get(pluginId);
      if (session && input) void session.dispatch(input);
    }

    function surfaceChanged(pluginId: string, active: boolean): void {
      if (active) surfaces.value.add(pluginId);
      else surfaces.value.delete(pluginId);
      publishSurfaceState();
    }

    function toggleSurface(pluginId: string): void {
      const next = new Set(suppressedSurfaces.value);
      if (next.has(pluginId)) next.delete(pluginId);
      else next.add(pluginId);
      suppressedSurfaces.value = next;
      publishSurfaceState();
    }

    function permissionLabel(permission: SkinPluginPermission): string {
      return SKIN_PLUGIN_PERMISSIONS[permission]?.description ?? permission;
    }

    function renderPermissionDetails(plugin: SkinRuntimePlugin): VNodeChild {
      const groups = groupSkinPermissions(plugin.permissions);
      const previous = findStoredSkinRuntimePluginApproval(props.skinId, plugin.id);
      const diff = diffSkinPermissions(previous ? Object.keys(previous.permissions) : undefined, plugin.permissions);
      return h("div", { class: "ws-permission-details" }, [
        diff.added.length > 0 ? h("div", { class: "ws-permission-diff is-added" }, [
          h("strong", null, "本版本新增 / New in this version"),
          h("ul", null, diff.added.map((permission) => h("li", { key: permission }, [
            h("code", null, permission),
            h("span", null, ` — ${permissionLabel(permission)}`),
          ]))),
        ]) : null,
        diff.removed.length > 0 ? h("div", { class: "ws-permission-diff is-removed" }, [
          h("strong", null, "不再申请 / Removed"),
          h("span", null, ` ${diff.removed.join(", ")}`),
        ]) : null,
        ...groups.map((group) => h("section", { class: "ws-permission-group", key: group.id }, [
          h("h4", null, group.title),
          h("p", { class: "ws-permission-group-help" }, group.description),
          h("ul", null, group.permissions.map((permission) => h("li", { key: permission }, [
            h("code", null, permission),
            h("span", null, ` — ${permissionLabel(permission)}`),
          ]))),
        ])),
      ]);
    }

    watch(() => [props.skinId, props.skinVersion, props.plugins, props.files], async () => {
      const currentRun = ++digestRun;
      stopAll("skin-changed");
      inMemoryApprovals.clear();
      denied.value = new Set();
      managerOpen.value = false;
      digests.value = {};
      digestErrors.value = {};
      const plugins = props.plugins?.plugins ?? [];
      const nextDigests: Record<string, string> = Object.create(null) as Record<string, string>;
      const nextErrors: Record<string, string> = Object.create(null) as Record<string, string>;
      await Promise.all(plugins.map(async (plugin) => {
        try { nextDigests[plugin.id] = await computeSkinRuntimePluginDigest(plugin, props.files); }
        catch { nextErrors[plugin.id] = "The package files could not be verified. / 无法校验插件文件。"; }
      }));
      if (disposed || currentRun !== digestRun) return;
      digests.value = nextDigests;
      digestErrors.value = nextErrors;
      revision.value += 1;
      if (PROMPT_FOR_SKIN_PERMISSIONS) reconcile();
      else approvePending();
    }, { immediate: true });

    watch(() => [props.page, digests.value, revision.value], reconcile, { deep: true });
    watch(() => canUseSkin(props.skinId), allowed => {
      if (!allowed) { stopAll('instance-authorization-revoked'); managerOpen.value = false; }
      else approvePending();
    }, { flush: 'sync' });
    watch(editorMode.isEnabled, (enabled) => { if (!enabled) managerOpen.value = false; });
    watch(() => props.context, () => {
      if (disposed) return;
      if (contextRefreshTimer !== undefined) window.clearTimeout(contextRefreshTimer);
      contextRefreshTimer = window.setTimeout(() => {
        contextRefreshTimer = undefined;
        for (const session of sessions.values()) void session.refresh();
      }, 100);
    }, { deep: true });
    watch(activeSurface, publishSurfaceState, { flush: "sync" });
    onMounted(() => { void nextTick(refreshMountTargets); });
    watch([() => props.page, () => props.mountRevision, activeSurface], () => { void nextTick(refreshMountTargets); }, { flush: "post" });
    onUnmounted(() => {
      disposed = true;
      digestRun += 1;
      stopAll("host-unmounted");
    });

    return () => {
      const currentPlugins = pagePlugins.value;
      const nodes: VNodeChild[] = [];
      for (const plugin of currentPlugins) {
        const generatedOutput = suppressedSurfaces.value.has(plugin.id) ? null : outputs.value[plugin.id] ?? null;
        const pluginAssets = outputAssets(plugin);
        const layoutRoot = h("div", {
          key: `${props.skinId}:${plugin.id}:layout-root:${props.page}`,
          class: "ws-runtime-plugin-root",
          "data-ws-runtime-plugin-root": plugin.id,
          "data-ws-part": `skin.${props.page}.runtime_plugin_root_${plugin.id}`,
        }, [h(SkinPluginOutlet, {
          key: `${props.skinId}:${plugin.id}:${props.page}`,
          skinId: props.skinId,
          skinVersion: props.skinVersion,
          document: EMPTY_DOCUMENT,
          extensionOutput: generatedOutput,
          extensionMode: plugin.mode,
          componentNamespace: plugin.id,
          manageSurfaceRecovery: false,
          page: props.page,
          data: {},
          assets: pluginAssets,
          actions: {},
          serverAddLabel: props.serverAddLabel,
          onAddServer: props.onAddServer,
          extensionPermissions: plugin.permissions,
          widgets: props.widgets,
          onExtensionEvent: (event: unknown) => dispatch(plugin.id, event),
          onSurfaceChange: (active: boolean) => surfaceChanged(plugin.id, active),
          onRestoreSkin: () => emit("restore-skin"),
        })]);
        const mountTarget = plugin.mount ? mountTargets.value[plugin.id] : undefined;
        nodes.push(mountTarget ? h(Teleport, { to: mountTarget }, [layoutRoot]) : layoutRoot);
      }

      const controls: VNodeChild[] = [];
      if (currentPlugins.length && editorMode.isEnabled.value) {
        controls.push(h(Teleport, { to: "body" }, [h("button", {
          type: "button",
          class: "ws-plugin-access-toggle",
          "aria-label": "管理运行时插件权限 / Manage runtime plugin access",
          onClick: openManager,
        }, "插件权限 / Plugin access")]));
      }
      for (const plugin of currentPlugins) {
        if (!editorMode.isEnabled.value || plugin.mode !== "surface" || !outputs.value[plugin.id]) continue;
        const suppressed = suppressedSurfaces.value.has(plugin.id);
        controls.push(h(Teleport, { to: "body" }, [h("button", {
          type: "button",
          class: "ws-plugin-surface-recovery",
          "aria-label": suppressed ? "恢复自定义界面 / Restore custom interface" : "返回 WebSpeak 标准界面 / Return to built-in interface",
          onClick: () => toggleSurface(plugin.id),
        }, suppressed ? "恢复自定义界面 / Restore custom UI" : "标准界面 / Built-in UI")]));
        controls.push(h(Teleport, { to: "body" }, [h("button", {
          type: "button",
          class: "ws-plugin-surface-reset",
          "aria-label": "恢复内置皮肤 / Restore the built-in skin",
          onClick: () => emit("restore-skin"),
        }, "恢复内置皮肤 / Reset skin")]));
      }

      const showConsent = (PROMPT_FOR_SKIN_PERMISSIONS && pending.value.length > 0) || managerOpen.value;
      if (!showConsent) return h("div", { class: "ws-runtime-plugin-host" }, [...nodes, ...controls]);

      const showApproval = PROMPT_FOR_SKIN_PERMISSIONS && pending.value.length > 0;
      const listed = showApproval ? pending.value : currentPlugins;
      const consent = h(Teleport, { to: "body" }, [h("div", { class: "ws-plugin-consent-backdrop", "data-ws-runtime-plugin-consent": "true" }, [
        h("section", { class: "ws-plugin-consent", role: "dialog", "aria-modal": "true", "aria-labelledby": "ws-runtime-plugin-consent-title" }, [
          h("h2", { id: "ws-runtime-plugin-consent-title" }, showApproval ? "运行时插件授权 / Runtime plugin approval" : "运行时插件权限 / Runtime plugin access"),
          h("p", null, "插件只在隔离的 Wasm Worker 中运行。每次执行均有时限和内存上限；除非明确授予本地偏好存储权限，否则不能持久化数据，也不能访问网络、其他插件存储、连接地址、密码或身份材料。/ Plugins run in a bounded Wasm worker. Without explicit local-storage permission they cannot persist data, and they cannot access network, other plugin storage, connection targets, passwords, or identity material."),
          ...listed.map((plugin) => {
            const grant = approved(plugin);
            const error = digestErrors.value[plugin.id];
            const unsupported = pluginReason(plugin);
            const status = error || unsupported || (grant ? "已授权 / Approved" : "等待授权 / Approval required");
            return h("div", { class: "ws-plugin-consent-item", key: plugin.id }, [
              h("strong", null, `${plugin.name} · ${plugin.mode === "surface" ? "整页界面 / surface" : "组件 / widget"}`),
              renderPermissionDetails(plugin),
              h("p", { class: "ws-plugin-consent-status" }, status),
            ]);
          }),
          h("p", { class: "ws-plugin-consent-note" }, "插件在隔离的 Wasm worker 中运行；界面与数据能力由 WebSpeak 按下列权限控制。宿主动作只能由可信的明确用户操作触发，并仍会按当前会话和参数校验。数据字段只按清单中的读取权限投影，授权绑定到此皮肤版本、插件清单和所有插件文件的 SHA-256。/ Plugins run in an isolated Wasm worker. WebSpeak gates UI and data capabilities by the permissions below. Host actions require a trusted explicit user event and are still validated against the current session and arguments. Data is projected by the read permissions in the descriptor, and approval is bound to this skin version, descriptor, and every plugin file by SHA-256."),
          h("div", { class: "ws-plugin-consent-actions" }, showApproval
            ? [
              h("button", { type: "button", class: "secondary", onClick: keepDisabled }, "暂不启用 / Keep disabled"),
              h("button", { type: "button", class: "primary", disabled: listed.some((plugin) => !digests.value[plugin.id] || Boolean(digestErrors.value[plugin.id])) || listed.some((plugin) => !isSupported(plugin)), onClick: approvePending }, "批准所列插件 / Approve listed plugins"),
            ]
            : [
              h("button", { type: "button", class: "secondary", onClick: revokeAll }, "撤销全部授权 / Revoke all access"),
              h("button", { type: "button", class: "primary", onClick: () => { managerOpen.value = false; } }, "关闭 / Close"),
            ]),
        ]),
      ])]);
      return h("div", { class: "ws-runtime-plugin-host" }, [...nodes, ...controls, consent]);
    };
  },
});
