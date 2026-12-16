import type { SkinPluginPermission } from "./skin-plugin.js";

export type SkinPermissionGroupId =
  | "interface"
  | "session"
  | "community"
  | "audio"
  | "voice"
  | "diagnostics"
  | "storage";

export interface SkinPermissionGroup {
  id: SkinPermissionGroupId;
  title: string;
  description: string;
  permissions: readonly SkinPluginPermission[];
}

export interface SkinPermissionDiff {
  added: SkinPluginPermission[];
  removed: SkinPluginPermission[];
  unchanged: SkinPluginPermission[];
}

const GROUP_METADATA: Readonly<Record<SkinPermissionGroupId, Pick<SkinPermissionGroup, "title" | "description">>> = Object.freeze({
  interface: {
    title: "界面与输入 / Interface & input",
    description: "自定义展示区域、读取插件自身输入或显示宿主通知。",
  },
  session: {
    title: "频道与成员 / Channels & members",
    description: "读取当前连接、频道树、可见成员和头像，或请求加入频道。",
  },
  community: {
    title: "聊天与服务器 / Chat & servers",
    description: "读取或发送当前频道消息，以及使用收藏和快速服务器入口。",
  },
  audio: {
    title: "音频与音量 / Audio & volume",
    description: "控制麦克风、降噪、扬声器、成员本地音量和音频设置。",
  },
  voice: {
    title: "通话与共享 / Voice & screen share",
    description: "管理连接状态、离开/耳语状态和屏幕共享能力。",
  },
  diagnostics: {
    title: "诊断导出 / Diagnostics",
    description: "通过宿主下载流程导出已脱敏的本地诊断信息。",
  },
  storage: {
    title: "本地偏好存储 / Local preferences",
    description: "仅在当前皮肤和插件命名空间内保存小型界面偏好。",
  },
});

const PERMISSION_GROUP: Readonly<Record<SkinPluginPermission, SkinPermissionGroupId>> = Object.freeze({
  "ui.surface.replace": "interface",
  "ui.input.read": "interface",
  "ui.toast.show": "interface",
  "session.status.read": "session",
  "session.invite.copy": "session",
  "session.channels.read": "session",
  "session.members.read": "session",
  "session.memberAvatars.read": "session",
  "session.channel.join": "session",
  "chat.channel.read": "community",
  "chat.channel.send": "community",
  "favorites.read": "community",
  "favorites.switch": "community",
  "servers.quickList.read": "community",
  "servers.quickList.switch": "community",
  "audio.status.read": "audio",
  "audio.microphone.control": "audio",
  "audio.noise.control": "audio",
  "audio.output.control": "audio",
  "member.volume.control": "audio",
  "audio.settings.open": "audio",
  "voice.presence.write": "voice",
  "voice.whisper.control": "voice",
  "voice.connect": "voice",
  "voice.disconnect": "voice",
  "voice.whisper.status.read": "voice",
  "voice.screenShare.status.read": "voice",
  "voice.screenShare.read": "voice",
  "voice.screenShare.control": "voice",
  "diagnostics.export": "diagnostics",
  "plugin.storage.local": "storage",
});

const GROUP_ORDER: readonly SkinPermissionGroupId[] = Object.freeze([
  "interface",
  "session",
  "community",
  "audio",
  "voice",
  "diagnostics",
  "storage",
]);

/** Groups requested permissions for consent UIs. Unknown values are ignored by callers' manifest validation. */
export function groupSkinPermissions(permissions: readonly SkinPluginPermission[]): SkinPermissionGroup[] {
  const grouped = new Map<SkinPermissionGroupId, SkinPluginPermission[]>();
  for (const permission of permissions) {
    const groupId = PERMISSION_GROUP[permission];
    if (!groupId) continue;
    const list = grouped.get(groupId) ?? [];
    if (!list.includes(permission)) list.push(permission);
    grouped.set(groupId, list);
  }
  return GROUP_ORDER
    .filter((id) => grouped.has(id))
    .map((id) => ({ id, ...GROUP_METADATA[id], permissions: Object.freeze(grouped.get(id) ?? []) }));
}

/** Compares a previously approved permission set with the current manifest. */
export function diffSkinPermissions(
  previous: readonly string[] | undefined,
  next: readonly SkinPluginPermission[],
): SkinPermissionDiff {
  const previousSet = new Set(previous ?? []);
  const nextSet = new Set(next);
  return {
    added: next.filter((permission) => !previousSet.has(permission)),
    removed: [...previousSet].filter((permission): permission is SkinPluginPermission =>
      nextSet.has(permission as SkinPluginPermission) === false
      && Object.hasOwn(PERMISSION_GROUP, permission)),
    unchanged: next.filter((permission) => previousSet.has(permission)),
  };
}
