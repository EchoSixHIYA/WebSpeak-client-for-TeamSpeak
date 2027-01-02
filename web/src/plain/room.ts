import { CHANNEL_SWITCH_REPLY_TIMEOUT_MS } from "../../../src/shared/client-commands.js";
import { channelDisplayName } from "../../../src/shared/channel-spacer.js";
import type { ServerMessage } from "../../../src/shared/server-messages.js";
import type { createVoiceCommands } from "../voice/commands.js";
import { buildChannelTree, type TreeChannel } from "../voice/channel-tree.js";
import { createVoiceSessionState } from "../voice/session-state.js";
import { createChat } from "./chat.js";
import { button, el, input, oncePerTurn, t } from "./dom.js";

export function promptValue(title: string, secret: boolean, submit: (value: string) => void) {
  const dialog = el("dialog") as HTMLDialogElement;
  const answer = input("answer");
  el("prompt-title").textContent = title;
  answer.value = "";
  answer.type = secret ? "password" : "text";
  if (secret) answer.removeAttribute("list");
  else answer.setAttribute("list", "recent");
  button("dismiss").onclick = () => dialog.close();
  el("prompt").onsubmit = event => {
    event.preventDefault();
    const value = secret ? answer.value : answer.value.trim();
    if (!value) return;
    answer.value = "";
    dialog.close();
    submit(value);
  };
  if (!dialog.open) dialog.showModal();
  answer.focus();
}
export function closePrompt() {
  const dialog = el("dialog") as HTMLDialogElement;
  dialog.close();
  input("answer").value = "";
  el("prompt").onsubmit = null;
}
el("dialog").addEventListener("close", () => {
  if (!(el("dialog") as HTMLDialogElement).open) closePrompt();
});

function mutedIcon(key: "microphoneMuted" | "outputMuted") {
  const icon = document.createElement("span");
  icon.className = key;
  icon.title = t(key);
  icon.setAttribute("role", "img");
  icon.setAttribute("aria-label", icon.title);
  return icon;
}

function createSection(id: string) {
  const section = document.createElement("section");
  const channel = document.createElement("button");
  channel.type = "button";
  channel.className = "channel";
  channel.dataset.channel = id;
  const icon = document.createElement("span");
  const name = document.createElement("span");
  const count = document.createElement("small");
  channel.append(icon, name, count);
  const members = document.createElement("div");
  members.className = "members";
  section.append(channel, members);
  return { section, channel, icon, name, count, members };
}

function createRow(id: number, isSelf: boolean, key: string | undefined) {
  const row = document.createElement("div");
  row.className = "member";
  const dot = document.createElement("span");
  dot.className = "dot";
  const name = document.createElement(isSelf ? "span" : "button");
  if (name instanceof HTMLButtonElement) {
    name.type = "button";
    name.dataset.member = String(id);
  }
  row.append(dot, name);
  return { row, name, isSelf, key, inputMuted: false, outputMuted: false };
}

function place(parent: HTMLElement, child: HTMLElement, index: number) {
  const at = parent.children.item(index);
  if (at !== child) parent.insertBefore(child, at);
}

function updateText(node: HTMLElement, value: string) {
  if (node.textContent !== value) node.textContent = value;
}

type SectionView = ReturnType<typeof createSection>;
type MemberView = ReturnType<typeof createRow>;

function updateSection(view: SectionView, item: TreeChannel, current: string, switching: string) {
  const { section, channel, icon, name, count } = view;
  const indent = Math.min(5, item.depth) * 12 + "px";
  if (section.style.getPropertyValue("--indent") !== indent) section.style.setProperty("--indent", indent);
  const active = String(current === item.id);
  if (channel.getAttribute("aria-current") !== active) channel.setAttribute("aria-current", active);
  if (channel.disabled !== Boolean(switching)) channel.disabled = Boolean(switching);
  const state = item.passwordProtected ? "locked" : "voice";
  if (icon.className !== state) {
    icon.className = state;
    if (item.passwordProtected) {
      icon.setAttribute("role", "img");
      icon.setAttribute("aria-label", t("channelPasswordTitle"));
    } else {
      icon.removeAttribute("role");
      icon.removeAttribute("aria-label");
    }
  }
  updateText(name, channelDisplayName(item));
  updateText(count, switching === item.id ? "…" : String(item.members.length));
}

function updateMember(entry: MemberView, m: TreeChannel["members"][number]) {
  const { row, name, isSelf } = entry;
  updateText(name, isSelf ? m.nickname + " · " + t("you") : m.nickname);
  if (entry.inputMuted !== !!m.inputMuted || entry.outputMuted !== !!m.outputMuted) {
    entry.inputMuted = !!m.inputMuted;
    entry.outputMuted = !!m.outputMuted;
    while (name.nextSibling) name.nextSibling.remove();
    if (entry.inputMuted) row.append(mutedIcon("microphoneMuted"));
    if (entry.outputMuted) row.append(mutedIcon("outputMuted"));
  }
}

// Quick tab switches should not pay to reconstruct the room.
const BACKGROUND_TRIM_MS = 5_000;

export function createRoom(commands: ReturnType<typeof createVoiceCommands>, report: (message: string) => void) {
  let self = 0;
  let current = "";
  let switching = "";
  const tree = el("tree");
  let trimTimer: number | undefined;
  let directoryDirty = false;
  let treeScroll: number | undefined;
  const speakers = new Map<number, number>();
  let sections = new Map<string, SectionView>();
  let rows = new Map<number, MemberView>();
  function releaseDirectory() {
    sections.clear();
    rows.clear();
    tree.replaceChildren();
  }
  function silence(id: number) {
    window.clearTimeout(speakers.get(id));
    speakers.delete(id);
    rows.get(id)?.row.classList.remove("speaking");
  }
  const session = createVoiceSessionState({
    compact: true, selfId: () => self, onMemberRemoved: silence, onMembersChanged() {},
    onChatFlushed() { if (!document.hidden) chat.draw(); },
  });
  const chat = createChat(session, commands);

  async function move(id: string, password = "") {
    if (!self || switching || current === id) return;
    const epoch = session.epoch.value;
    switching = id;
    report("");
    refresh();
    try {
      await commands.sendAndWait("switchChannel", { channelId: id, ...(password ? { password } : {}) }, CHANNEL_SWITCH_REPLY_TIMEOUT_MS);
    } catch (reason) {
      if (session.epoch.value !== epoch || current === id) return;
      const code = reason instanceof Error ? reason.message : "";
      if (code.includes("PASSWORD")) promptValue(t("channelPasswordTitle"), true, value => void move(id, value));
      else report(code || t("quickConnectFailed"));
    } finally {
      if (session.epoch.value === epoch) {
        switching = "";
        refresh();
      }
    }
  }

  // Read from the current session so reused buttons never retain old snapshots.
  tree.addEventListener("click", event => {
    const target = event.target instanceof Element ? event.target.closest("button") : null;
    if (!target || target.disabled) return;
    if (target.dataset.member !== undefined) {
      const id = Number(target.dataset.member);
      if (rows.get(id)?.key !== session.memberConversationKey(id)) return;
      const member = session.members.find(m => m.id === id);
      if (member && id !== self) chat.open(id, member.nickname);
      return;
    }
    const item = session.channels.find(c => c.id === target.dataset.channel);
    if (!item || item.id === current) return;
    const id = item.id;
    if (item.passwordProtected) promptValue(t("channelPasswordTitle"), true, password => void move(id, password));
    else void move(id);
  });

  const refresh = oncePerTurn(() => {
    if (!self) return;
    if (document.hidden) {
      directoryDirty = true;
      return;
    }
    directoryDirty = false;
    const channels = buildChannelTree(session.channels, self);
    const own = channels.find(item => item.id === current);
    // Full snapshots are frequent, even when only one mute state changed.
    const nextSections = new Map<string, SectionView>();
    const nextRows = new Map<number, MemberView>();
    for (const [index, item] of channels.entries()) {
      const view = sections.get(item.id) ?? createSection(item.id);
      nextSections.set(item.id, view);
      updateSection(view, item, current, switching);
      let position = 0;
      for (const m of item.members) {
        if (nextRows.has(m.id)) continue;
        const isSelf = m.id === self;
        const cached = rows.get(m.id);
        // A reused TeamSpeak ID must not inherit the old private-chat button.
        const key = session.memberConversationKey(m.id);
        const entry = cached?.isSelf === isSelf && cached.key === key ? cached : createRow(m.id, isSelf, key);
        nextRows.set(m.id, entry);
        updateMember(entry, m);
        place(view.members, entry.row, position++);
      }
      place(tree, view.section, index);
    }
    for (const [id, entry] of rows) if (nextRows.get(id) !== entry) entry.row.remove();
    for (const [id, view] of sections) if (!nextSections.has(id)) view.section.remove();
    sections = nextSections;
    rows = nextRows;
    if (treeScroll !== undefined) {
      tree.parentElement!.scrollTop = treeScroll;
      treeScroll = undefined;
    }
    chat.directory(self, current, own ? channelDisplayName(own) : t("voiceLobby"));
  });

  document.addEventListener("visibilitychange", () => {
    window.clearTimeout(trimTimer);
    if (!self) return;
    if (!document.hidden) {
      if (directoryDirty) refresh();
      else chat.draw();
      return;
    }
    for (const id of speakers.keys()) silence(id);
    trimTimer = window.setTimeout(() => {
      if (!self || !document.hidden) return;
      treeScroll = tree.parentElement!.scrollTop;
      chat.releaseView();
      releaseDirectory();
      directoryDirty = true;
    }, BACKGROUND_TRIM_MS);
  });

  return {
    handle(msg: ServerMessage) {
      if (msg.type === "connected") {
        self = msg.tsClientId;
        current = "";
        session.connected(msg);
        refresh();
      } else if (msg.type === "voiceActivity") {
        if (document.hidden) return;
        for (const id of msg.clientIds) {
          const entry = rows.get(id);
          if (!entry) continue;
          if (!speakers.has(id)) entry.row.classList.add("speaking");
          window.clearTimeout(speakers.get(id));
          speakers.set(id, window.setTimeout(() => silence(id), 380));
        }
      } else if (msg.type === "chatMessage") {
        if (msg.scope === "channel" && (!msg.targetId || msg.targetId === "0") && current) session.receive({ ...msg, targetId: current });
        else session.receive(msg);
      } else if (msg.type === "channelList" || msg.type === "memberEnter" || msg.type === "memberLeave") {
        session.receive(msg);
        // An untargeted message can follow a move before the next paint.
        // Bind it to the actual channel even when the room view is asleep.
        current = session.channels.find(c => c.members?.some(m => m.isSelf))?.id ?? "";
        refresh();
      }
    },
    reset() {
      window.clearTimeout(trimTimer);
      treeScroll = undefined;
      directoryDirty = false;
      self = 0;
      current = switching = "";
      closePrompt();
      session.reset();
      for (const id of speakers.keys()) silence(id);
      releaseDirectory();
      chat.reset();
    },
  };
}
