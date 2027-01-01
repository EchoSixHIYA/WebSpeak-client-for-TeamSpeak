import { CHANNEL_SWITCH_REPLY_TIMEOUT_MS } from "../../../src/shared/client-commands.js";
import { channelDisplayName } from "../../../src/shared/channel-spacer.js";
import type { ServerMessage } from "../../../src/shared/server-messages.js";
import type { createVoiceCommands } from "../voice/commands.js";
import { buildChannelTree } from "../voice/channel-tree.js";
import { createVoiceSessionState } from "../voice/session-state.js";
import { createChat } from "./chat.js";
import { action, button, el, input, oncePerTurn, t, text } from "./dom.js";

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

export function createRoom(commands: ReturnType<typeof createVoiceCommands>, report: (message: string) => void) {
  let self = 0;
  let current = "";
  let switching = "";
  const tree = el("tree");
  const speakers = new Map<number, number>();
  const rows = new Map<number, HTMLElement>();
  function silence(id: number) {
    window.clearTimeout(speakers.get(id));
    speakers.delete(id);
    rows.get(id)?.classList.remove("speaking");
  }
  const session = createVoiceSessionState({
    compact: true, selfId: () => self, onMemberRemoved: silence, onMembersChanged() {},
    onChatFlushed: () => chat.draw(),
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

  const refresh = oncePerTurn(() => {
    if (!self) return;
    const channels = buildChannelTree(session.channels, self);
    const own = channels.find(item => item.members.some(m => m.isSelf));
    current = own?.id ?? "";
    const fragment = document.createDocumentFragment();
    rows.clear();
    for (const item of channels) {
      const section = document.createElement("section");
      section.style.setProperty("--indent", Math.min(5, item.depth) * 12 + "px");
      const channel = action("", () => {
        if (item.id === current) return;
        if (item.passwordProtected) promptValue(t("channelPasswordTitle"), true, password => void move(item.id, password));
        else void move(item.id);
      });
      channel.className = "channel";
      channel.setAttribute("aria-current", String(current === item.id));
      channel.disabled = Boolean(switching);
      const icon = document.createElement("span");
      icon.className = item.passwordProtected ? "locked" : "voice";
      if (item.passwordProtected) {
        icon.setAttribute("role", "img");
        icon.setAttribute("aria-label", t("channelPasswordTitle"));
      }
      channel.append(icon, text("span", channelDisplayName(item)),
        text("small", switching === item.id ? "…" : String(item.members.length)));
      const members = document.createElement("div");
      members.className = "members";
      section.append(channel, members);
      for (const m of item.members) {
        const row = document.createElement("div");
        row.className = speakers.has(m.id) ? "member speaking" : "member";
        const dot = document.createElement("span");
        dot.className = "dot";
        row.append(dot, m.isSelf ? text("span", m.nickname + " · " + t("you"))
          : action(m.nickname, () => chat.open(m.id, m.nickname)));
        if (m.inputMuted) row.append(mutedIcon("microphoneMuted"));
        if (m.outputMuted) row.append(mutedIcon("outputMuted"));
        rows.set(m.id, row);
        members.append(row);
      }
      fragment.append(section);
    }
    tree.replaceChildren(fragment);
    chat.directory(self, current, own ? channelDisplayName(own) : t("voiceLobby"));
  });
  return {
    handle(msg: ServerMessage) {
      if (msg.type === "connected") {
        self = msg.tsClientId;
        session.connected(msg);
        refresh();
      } else if (msg.type === "voiceActivity") {
        for (const id of msg.clientIds) {
          const row = rows.get(id);
          if (!row) continue;
          row.classList.add("speaking");
          window.clearTimeout(speakers.get(id));
          speakers.set(id, window.setTimeout(() => silence(id), 380));
        }
      } else if (msg.type === "chatMessage") {
        if (msg.scope === "channel" && !msg.targetId && current) session.receive({ ...msg, targetId: current });
        else session.receive(msg);
      } else if (msg.type === "channelList" || msg.type === "memberEnter" || msg.type === "memberLeave") {
        session.receive(msg);
        refresh();
      }
    },
    reset() {
      self = 0;
      current = switching = "";
      closePrompt();
      session.reset();
      for (const id of speakers.keys()) silence(id);
      rows.clear();
      tree.replaceChildren();
      chat.reset();
    },
  };
}
