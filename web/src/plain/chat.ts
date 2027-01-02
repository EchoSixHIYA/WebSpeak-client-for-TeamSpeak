import type { ChatMessage } from "../../../src/shared/voice-models.js";
import type { createVoiceSessionState } from "../voice/session-state.js";
import type { createVoiceCommands } from "../voice/commands.js";
import { action, button, el, input, t, text } from "./dom.js";

export function createChat(session: ReturnType<typeof createVoiceSessionState>, commands: ReturnType<typeof createVoiceCommands>) {
  const tabs = el("tabs");
  const log = el("messages");
  const editor = input("text");
  const status = el("chat-status");
  const drafts = new Map<string, string>();
  let channelId = "";
  let channelName = "";
  let selected = "";
  let peerName = "";
  let senderId = 0;
  let pending = false;
  let following = true;
  let savedScroll: { top: number; left: number } | undefined;
  const channelKey = () => "channel:" + channelId;
  const peer = () => session.members.find(m => !m.isSelf && session.memberConversationKey(m.id) === selected);
  tabs.setAttribute("aria-label", t("chatTabs"));
  editor.setAttribute("aria-label", t("send"));
  log.onscroll = () => {
    if (!document.hidden && log.childElementCount) following = log.scrollHeight - log.scrollTop - log.clientHeight < 28;
  };

  // Keep the newest line in view when docking chat or opening a stream.
  new ResizeObserver(() => {
    if (!document.hidden && following && log.clientHeight) log.scrollTop = log.scrollHeight;
  }).observe(log);

  function select(key: string, name = "") {
    if (key !== selected) {
      drafts.delete(selected);
      if (selected && editor.value) drafts.set(selected, editor.value);
      if (drafts.size > 8) drafts.delete(drafts.keys().next().value!);
      editor.value = drafts.get(key) ?? "";
      status.hidden = true;
      following = true;
      savedScroll = undefined;
    }
    selected = key;
    peerName = name;
    draw();
    tabs.querySelector("[aria-pressed=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function visible(m: ChatMessage) {
    if (selected === channelKey()) return m.scope === "channel" && (!m.targetId || m.targetId === channelId);
    if (selected === "server") return m.scope === "server";
    return m.scope === "private" && m.conversationKey === selected;
  }
  function draw() {
    const people = new Map<string, string>();
    for (const m of session.chatMessages) {
      if (m.scope === "private" && m.conversationKey) people.set(m.conversationKey, m.conversationName || "?");
    }
    if (peerName) people.set(selected, peerName);
    const entries = new Map([[channelKey(), "# " + channelName], ["server", t("serverChat")]]);
    for (const [key, name] of people) entries.set(key, "@ " + name);
    let index = 0;
    for (const [key, label] of entries) {
      let tab = tabs.children[index++] as HTMLButtonElement | undefined;
      if (!tab || tab.dataset.key !== key || tab.textContent !== label) {
        const name = people.get(key);
        const fresh = action(label, () => select(key, name));
        fresh.dataset.key = key;
        if (tab) tab.replaceWith(fresh);
        else tabs.append(fresh);
        tab = fresh;
      }
      const pressed = String(selected === key);
      if (tab.getAttribute("aria-pressed") !== pressed) tab.setAttribute("aria-pressed", pressed);
    }
    while (tabs.childElementCount > index) tabs.lastChild!.remove();
    const scroll = savedScroll;
    savedScroll = undefined;
    if (scroll) tabs.scrollLeft = scroll.left;
    const offline = selected !== channelKey() && selected !== "server" && !peer();
    const disabled = offline || !senderId || (selected === channelKey() && !channelId);
    const placeholder = offline ? t("chatTargetUnavailable") : entries.get(selected) ?? "";
    if (editor.disabled !== disabled) editor.disabled = disabled;
    if (editor.placeholder !== placeholder) editor.placeholder = placeholder;
    const send = button("send");
    if (send.disabled !== (pending || disabled)) send.disabled = pending || disabled;
    const messages = session.chatMessages.filter(visible);
    if (!messages.length) {
      if (log.firstElementChild?.classList.contains("empty")) return;
      const empty = text("p", t("chatStart"));
      empty.className = "empty";
      log.replaceChildren(empty);
      return;
    }
    // Immutable messages only enter at the tail and expire at the head.
    // Rotate expired rows so one new line doesn't repaint all 50 messages.
    if (log.firstElementChild?.classList.contains("empty")) log.replaceChildren();
    const first = messages[0].id;
    if (log.firstElementChild?.getAttribute("data-id") === first) {
      if (log.lastElementChild?.getAttribute("data-id") === messages[messages.length - 1].id) return;
    } else {
      for (let i = 1; i < log.childElementCount; i++) {
        if (log.children[i].getAttribute("data-id") !== first) continue;
        for (let j = 0; j < i; j++) log.append(log.firstElementChild!);
        break;
      }
    }
    while (log.childElementCount > messages.length) log.lastChild!.remove();
    messages.forEach((m, i) => {
      let line = log.children[i] as HTMLElement;
      if (!line) {
        line = document.createElement("p");
        line.append(text("time", ""), text("strong", ""), text("span", ""));
        log.append(line);
      }
      if (line.dataset.id === m.id) return;
      line.dataset.id = m.id;
      const date = new Date(m.timestamp);
      line.children[0].textContent = date.toTimeString().slice(0, 5);
      line.children[1].textContent = m.isSelf ? t("you") : m.invokerName;
      line.children[2].textContent = m.message;
    });
    if (following) log.scrollTop = log.scrollHeight;
    else if (scroll) log.scrollTop = scroll.top;
  }
  el("composer").onsubmit = async event => {
    event.preventDefault();
    const message = editor.value.trim();
    if (!message || message.length > 500 || pending || !senderId || editor.disabled) return;
    const epoch = session.epoch.value;
    const key = selected;
    const raw = editor.value;
    const local = { message, invokerName: t("you"), senderId };
    pending = true;
    button("send").disabled = true;
    status.hidden = true;
    try {
      let sent: Omit<ChatMessage, "id" | "timestamp" | "isSelf">;
      if (key === channelKey()) {
        sent = { ...local, scope: "channel", targetId: channelId };
        await commands.sendAndWait("sendTextMessage", { message, channelId });
      } else if (key === "server") {
        sent = { ...local, scope: "server" };
        await commands.sendAndWait("sendServerMessage", { message });
      } else {
        const member = peer();
        if (!member) return;
        sent = { ...local, scope: "private", conversationId: String(member.id), conversationKey: key, conversationName: member.nickname };
        await commands.sendAndWait("sendPrivateMessage", {
          clientId: member.id, message, ...(member.uid ? { clientUid: member.uid } : {}),
        });
      }
      if (session.epoch.value !== epoch) return;
      if (selected === key && editor.value === raw) editor.value = "";
      if (drafts.get(key) === raw) drafts.delete(key);
      session.appendLocal(sent);
    } catch {
      if (epoch === session.epoch.value && selected === key) {
        status.textContent = t("chatSendFailed");
        status.hidden = false;
      }
    } finally {
      if (session.epoch.value === epoch) {
        pending = false;
        button("send").disabled = editor.disabled;
      }
    }
  };
  return {
    draw,
    open(id: number, name: string) {
      const key = session.memberConversationKey(id);
      if (key) select(key, name);
    },
    directory(self: number, id: string, name: string) {
      senderId = self;
      channelName = name;
      const changed = id !== channelId;
      channelId = id;
      if (changed || !selected) select(channelKey());
      else draw();
    },
    releaseView() {
      savedScroll = { top: log.scrollTop, left: tabs.scrollLeft };
      tabs.replaceChildren();
      log.replaceChildren();
    },
    reset() {
      editor.value = selected = channelId = channelName = peerName = status.textContent = "";
      senderId = 0;
      following = true;
      savedScroll = undefined;
      pending = false;
      status.hidden = true;
      drafts.clear();
      tabs.replaceChildren();
      log.replaceChildren();
    },
  };
}
