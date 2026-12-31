<template>
  <div
    v-if="memberMenu && isMobileViewport"
    class="member-menu-backdrop"
    data-ws-part="voice.context-menu-backdrop"
    @click="closeMenu"
  ></div>
  <div
    v-if="memberMenu"
    v-show="!(isMobileViewport && memberMoveMenuOpen)"
    ref="menuElement"
    class="member-context-menu"
    data-ws-part="voice.context-menu"
    role="dialog"
    :aria-label="`${memberMenu.member.nickname}`"
    :style="menuStyle"
    @click.stop
    @keydown="onRootKeyDown"
  >
    <div class="ws-sheet-grabber" v-if="isMobileViewport" aria-hidden="true"></div>
    <div
      class="member-menu-header"
      data-ws-part="voice.context-menu.header"
    >
      <div class="member-menu-ident">
        <span
          v-if="avatarInitial"
          class="member-menu-avatar"
          :style="avatarStyle ? avatarStyle(memberMenu.member.nickname, memberMenu.member.isSelf, memberMenu.member.avatar) : undefined"
        ><MemberAvatarContent :avatar="memberMenu.member.avatar" :initial="avatarInitial(memberMenu.member.nickname)" /></span>
        <div class="member-menu-copy">
          <strong>{{ memberMenu.member.nickname }}</strong>
          <small v-if="resolvedChannelName">{{ resolvedChannelName }}</small>
        </div>
      </div>
      <button
        type="button"
        class="member-menu-close"
        :aria-label="t('close')"
        @click="closeMenu"
      ><Icon name="close" :size="14" /></button>
    </div>
    <label class="menu-volume">
      <span class="control-line">
        <span>{{ t("memberVolume") }}</span>
        <output>{{ Math.round((volumes[memberMenu.member.id] ?? 1) * 100) }}%</output>
      </span>
      <input
        class="range"
        type="range"
        min="0"
        max="400"
        :value="(volumes[memberMenu.member.id] ?? 1) * 100"
        :style="rangeStyle((volumes[memberMenu.member.id] ?? 1) / 4, 1)"
        :aria-label="t('memberVolume')"
        @input="emit('volumeInput', memberMenu.member.id, $event)"
      />
    </label>
    <div class="menu-separator" role="separator"></div>
    <div class="member-menu-group" role="menu" :aria-label="memberMenu.member.nickname">
      <button
        type="button"
        role="menuitem"
        class="member-menu-row"
        @click="
          emit('privateChat', memberMenu.member.id);
          closeMenu();
        "
      ><Icon name="message" :size="16" /><span class="menu-label">{{ t("privateMessage") }}</span><span class="menu-accessory"></span></button>
      <button
        type="button"
        role="menuitem"
        class="member-menu-row"
        @click="
          pokeMember(memberMenu.member);
          closeMenu();
        "
      ><Icon name="bell" :size="16" /><span class="menu-label">{{ t("poke") }}</span><span class="menu-accessory"></span></button>
      <button
        type="button"
        role="menuitem"
        class="member-menu-row"
        @click="
          toggleWhisperTarget(memberMenu.member);
          closeMenu();
        "
      ><Icon name="mic" :size="16" /><span class="menu-label">{{
        whisperTargetIds.has(memberMenu.member.id)
          ? t("removeWhisperTarget")
          : t("setWhisperTarget")
      }}</span><span class="menu-accessory"></span></button>
      <div class="menu-separator" role="separator"></div>
      <button
        type="button"
        role="menuitem"
        class="member-menu-row"
        @click="
          copyMemberName(memberMenu.member);
          closeMenu();
        "
      ><Icon name="copy" :size="16" /><span class="menu-label">{{ t("copyNickname") }}</span><span class="menu-accessory"></span></button>
      <div
        class="member-menu-submenu"
        @pointerenter="onMoveTriggerEnter"
        @pointerleave="onMoveAreaLeave"
      >
        <button
          ref="moveTriggerElement"
          type="button"
          role="menuitem"
          class="member-menu-row member-menu-submenu-trigger"
          aria-haspopup="menu"
          :aria-expanded="memberMoveMenuOpen"
          @click="onMoveTriggerClick"
        ><Icon name="move" :size="16" /><span class="menu-label">{{ t("moveMemberMenu") }}</span><span class="menu-accessory"><Icon name="chevron-right" :size="13" class="member-menu-submenu-arrow" /></span></button>
      </div>
    </div>
  </div>
  <div
    v-if="memberMenu && memberMoveMenuOpen"
    ref="submenuElement"
    :style="submenuStyle"
    class="member-submenu-panel"
    role="menu"
    :aria-label="t('moveMemberMenu')"
    data-ws-part="voice.context-menu.move-submenu"
    @click.stop
    @pointerenter="clearSubmenuTimers"
    @pointerleave="onMoveAreaLeave"
    @keydown="onSubmenuKeyDown"
  >
    <div class="ws-sheet-grabber" v-if="isMobileViewport" aria-hidden="true"></div>
    <button
      v-if="isMobileViewport"
      type="button"
      class="submenu-back"
      @click="closeSubmenu(true)"
    ><Icon name="chevron-left" :size="16" /><span>{{ t("moveMemberMenu") }}</span></button>
    <button
      v-if="memberMoveMenuCurrentChannel"
      type="button"
      role="menuitem"
      class="member-menu-row channel-choice"
      :disabled="memberMoveMenuCurrentSameChannel"
      @click="moveMemberDirect(memberMenu.member, memberMoveMenuCurrentChannel.id)"
    ><Icon name="volume" :size="16" /><span class="menu-label">{{ memberMoveMenuCurrentChannel.name }}</span><span v-if="memberMoveMenuCurrentSameChannel" class="current-tag">{{ t("currentTag") }}</span><small v-else class="current-tag">{{ t("moveMemberMyChannel") }}</small></button>
    <button
      v-for="targetChannel in memberMoveMenuOtherChannels"
      :key="targetChannel.id"
      type="button"
      role="menuitem"
      class="member-menu-row channel-choice"
      @click="moveMemberDirect(memberMenu.member, targetChannel.id)"
    ><Icon name="volume" :size="16" /><span class="menu-label">{{ targetChannel.name }}</span><span class="current-tag"></span></button>
    <span
      v-if="!memberMoveMenuCurrentChannel && !memberMoveMenuOtherChannels.length"
      class="member-submenu-empty"
    >{{ t("moveMemberNoChannels") }}</span>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch, type CSSProperties } from "vue";
import { placeMemberMenu, placeMemberSubmenu } from "../../services/member-menu-placement.js";
import Icon from "../Icon.vue";
import MemberAvatarContent from "./MemberAvatarContent.vue";
import type { useWebClientMembers } from "../../composables/useWebClientMembers.js";

type MemberMenuModel = Pick<ReturnType<typeof useWebClientMembers>,
  | "memberMenu"
  | "memberMoveMenuOpen"
  | "memberMoveMenuCurrentChannel"
  | "memberMoveMenuCurrentSameChannel"
  | "memberMoveMenuOtherChannels"
  | "toggleMemberMoveMenu"
  | "moveMemberDirect"
  | "pokeMember"
  | "toggleWhisperTarget"
  | "copyMemberName"
>;
const props = defineProps<{
  model: MemberMenuModel;
  isMobileViewport: boolean;
  volumes: Record<number, number>;
  whisperTargetIds: ReadonlySet<number>;
  rangeStyle: (value: number, max: number) => CSSProperties;
  avatarStyle?: (name: string, isSelf?: boolean, avatar?: string) => CSSProperties;
  avatarInitial?: (name: string) => string;
  memberChannelName?: (clientId: number) => string;
  t: (key: string, variables?: Record<string, string | number>) => string;
}>();
const emit = defineEmits<{
  privateChat: [clientId: number];
  volumeInput: [clientId: number, event: Event];
}>();

// Reuse the page's controller; opening chat can also close this same menu ref.
const {
  memberMenu,
  memberMoveMenuOpen,
  memberMoveMenuCurrentChannel,
  memberMoveMenuCurrentSameChannel,
  memberMoveMenuOtherChannels,
  toggleMemberMoveMenu,
  moveMemberDirect,
  pokeMember,
  toggleWhisperTarget,
  copyMemberName,
} = props.model;

const resolvedChannelName = computed(() => {
  if (!memberMenu.value || !props.memberChannelName) return "";
  return props.memberChannelName(memberMenu.value.member.id);
});

const menuElement = ref<HTMLElement | null>(null);
const submenuElement = ref<HTMLElement | null>(null);
const moveTriggerElement = ref<HTMLButtonElement | null>(null);
const menuStyle = shallowRef<CSSProperties>({});
const submenuStyle = shallowRef<CSSProperties>({});
let observer: ResizeObserver | undefined;
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

function clearSubmenuTimers(): void {
  if (openTimer) clearTimeout(openTimer);
  if (closeTimer) clearTimeout(closeTimer);
  openTimer = undefined;
  closeTimer = undefined;
}

function closeMenu(): void {
  clearSubmenuTimers();
  memberMoveMenuOpen.value = false;
  memberMenu.value = null;
}

function openSubmenu(focusFirst = false): void {
  clearSubmenuTimers();
  memberMoveMenuOpen.value = true;
  if (focusFirst) {
    void nextTick(() => focusableMenuItems(submenuElement.value)[0]?.focus({ preventScroll: true }));
  }
}

function closeSubmenu(returnFocus = false): void {
  clearSubmenuTimers();
  memberMoveMenuOpen.value = false;
  if (returnFocus) {
    void nextTick(() => moveTriggerElement.value?.focus({ preventScroll: true }));
  }
}

function onMoveTriggerEnter(): void {
  if (props.isMobileViewport) return;
  clearSubmenuTimers();
  openTimer = setTimeout(() => openSubmenu(false), 150);
}

function onMoveAreaLeave(): void {
  if (props.isMobileViewport) return;
  if (openTimer) clearTimeout(openTimer);
  openTimer = undefined;
  closeTimer = setTimeout(() => {
    const hoveringTrigger = moveTriggerElement.value?.matches(":hover");
    const hoveringSubmenu = submenuElement.value?.matches(":hover");
    if (!hoveringTrigger && !hoveringSubmenu) closeSubmenu(false);
  }, 240);
}

function onMoveTriggerClick(event: MouseEvent): void {
  if (props.isMobileViewport && memberMoveMenuOpen.value) {
    closeSubmenu(true);
    return;
  }
  toggleMemberMoveMenu();
  if (event.detail === 0 && memberMoveMenuOpen.value) {
    void nextTick(() => focusableMenuItems(submenuElement.value)[0]?.focus({ preventScroll: true }));
  }
}

function focusableMenuItems(container: HTMLElement | null): HTMLButtonElement[] {
  if (!container) return [];
  return Array.from(container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)'));
}

function moveMenuFocus(container: HTMLElement | null, key: string): void {
  const items = focusableMenuItems(container);
  if (!items.length) return;
  const active = document.activeElement as HTMLButtonElement;
  const current = items.indexOf(active);
  if (key === "Home") items[0]?.focus({ preventScroll: true });
  else if (key === "End") items[items.length - 1]?.focus({ preventScroll: true });
  else if (key === "ArrowDown") items[(current + 1) % items.length]?.focus({ preventScroll: true });
  else if (key === "ArrowUp") items[(current - 1 + items.length) % items.length]?.focus({ preventScroll: true });
}

function onRootKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    event.stopPropagation();
    if (memberMoveMenuOpen.value) closeSubmenu(true);
    else closeMenu();
    return;
  }
  if (event.key === "ArrowRight" && document.activeElement === moveTriggerElement.value) {
    event.preventDefault();
    openSubmenu(true);
    return;
  }
  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) && (event.target as Element | null)?.closest('[role="menu"]')) {
    event.preventDefault();
    moveMenuFocus(menuElement.value?.querySelector('[role="menu"]') ?? null, event.key);
  }
}

function onSubmenuKeyDown(event: KeyboardEvent): void {
  if (event.key === "Escape" || event.key === "ArrowLeft") {
    event.preventDefault();
    event.stopPropagation();
    closeSubmenu(true);
    return;
  }
  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
    event.preventDefault();
    moveMenuFocus(submenuElement.value, event.key);
  }
}

function updatePlacement(): void {
  const menu = menuElement.value;
  if (!menu || !memberMenu.value || props.isMobileViewport) {
    menuStyle.value = {};
    submenuStyle.value = {};
    return;
  }
  const scale = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--ui-scale")) || 1;
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const bounds = menu.getBoundingClientRect();
  const point = placeMemberMenu(memberMenu.value, bounds, viewport, 8 * scale);
  const limits: CSSProperties = {
    maxHeight: `${Math.max(0, viewport.height - 16) / scale}px`,
    maxWidth: `${Math.max(0, viewport.width - 16) / scale}px`,
    overflowY: "auto",
  };
  menuStyle.value = { ...limits, left: `${point.x / scale}px`, top: `${point.y / scale}px` };
  const submenu = submenuElement.value;
  const trigger = moveTriggerElement.value;
  if (!submenu || !trigger) return;
  const anchor = trigger.getBoundingClientRect();
  // Account for the main menu position being committed in this same Vue tick.
  const submenuPoint = placeMemberSubmenu({
    left: anchor.left + point.x - bounds.left,
    right: anchor.right + point.x - bounds.left,
    top: anchor.top + point.y - bounds.top,
  }, submenu.getBoundingClientRect(), viewport, 4 * scale);
  submenuStyle.value = {
    ...limits,
    position: "fixed",
    right: "auto",
    left: `${submenuPoint.x / scale}px`,
    top: `${submenuPoint.y / scale}px`,
  };
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || !memberMenu.value || event.key !== "Escape") return;
  event.preventDefault();
  if (memberMoveMenuOpen.value) closeSubmenu(true);
  else closeMenu();
}

function observeElements(): void {
  observer?.disconnect();
  if (menuElement.value) observer?.observe(menuElement.value);
  if (submenuElement.value) observer?.observe(submenuElement.value);
  updatePlacement();
}
watch([menuElement, submenuElement], observeElements, { flush: "post" });
watch([memberMenu, memberMoveMenuOpen, () => props.isMobileViewport], updatePlacement, { flush: "post" });
onMounted(() => {
  observer = new ResizeObserver(updatePlacement);
  observeElements();
  document.addEventListener("keydown", onDocumentKeyDown);
  window.addEventListener("resize", updatePlacement);
});
onUnmounted(() => {
  clearSubmenuTimers();
  observer?.disconnect();
  document.removeEventListener("keydown", onDocumentKeyDown);
  window.removeEventListener("resize", updatePlacement);
});
</script>

<style scoped>
.member-submenu-panel {
  z-index: 42;
}
</style>
