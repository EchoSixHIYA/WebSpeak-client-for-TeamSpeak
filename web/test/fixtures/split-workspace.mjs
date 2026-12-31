// Use the real bundled archives and WebSpeak components. Only the server is a fixture.
export async function checkSplitWorkspace(f, { nextTick, until, visible, expect, selector, query }) {
  const mobile = innerWidth <= 740;
  const id = query.get("split");
  await f.onSkinChange(id);
  await until(() => f.activeSkinId.value === id && visible(selector(".disclosure-trigger")), "compact form");
  const more = selector(".disclosure-trigger");
  const port = selector("#server-port");
  port.focus();
  expect(document.activeElement !== port && port.closest("[inert]"), "closed port is focusable");
  more.click();
  await nextTick();
  port.focus();
  expect(document.activeElement === port, "expanded port is unreachable");
  for (const input of [port, selector("#channel"), selector("#server-password")]) {
    expect(input.closest('[data-ws-part="home.field"]'), "missing public field");
  }
  selector('[data-ws-part="home.favorite-toggle"]').click();
  const quick = await until(() => selector(".quick-pill-main"), "saved target");
  quick.click();
  await nextTick();
  expect(quick.closest(".is-selected") && port.value === "9987", "port-aware saved target selection");
  port.value = "9988";
  port.dispatchEvent(new Event("input", { bubbles: true }));
  await nextTick();
  expect(!quick.closest(".is-selected"), "different port still selected");
  more.click();
  await nextTick();
  expect(selector("#join-more-options").inert, "disclosure did not close");

  const people = [{ id: 2, nickname: "A very long member display name" }, { id: 1, nickname: "Lin", isSelf: true }];
  f.nickname.value = "Lin";
  f.members.push(...people);
  f.channels.push({ id: "1", parentID: "0", name: "Lobby", members: people });
  f.voiceState.tsClientId = 1;
  f.pluginSession.value = "a".repeat(43);
  f.pluginVoiceSocket.value = { url: location.origin };
  f.voiceState.connected = true;
  f.mobileSection.value = mobile ? "channels" : "chat";
  await until(() => visible(selector(".ws-split-shell")), "split layout");
  expect(f.activeStage.value === "chat", "unexpected initial stage");
  expect(selector(".ws-voice-member")?.dataset.wsMemberId === "1", "self not first in split panel");
  f.screenShareError.value = "Screen capture denied";
  await nextTick();
  const notice = '.workspace-banners [data-ws-part="voice.screen-share-error"]';
  expect(visible(selector(notice)), "sharing failure hidden outside player");
  f.screenShareError.value = "";
  f.screenShareActive.value = f.screenShareMissingAudio.value = f.screenShareReduced.value = true;
  await nextTick();
  expect(visible(selector('[data-ws-part="voice.screen-share-status"]')), "missing sharing warnings");
  f.screenShareActive.value = f.screenShareMissingAudio.value = f.screenShareReduced.value = false;

  if (mobile) {
    const trigger = selector('[data-ws-part="voice.mobile-server-trigger"]');
    trigger.focus();
    trigger.click();
    await until(() => visible(selector('[data-ws-part="voice.mobile-server-sheet"]')), "mobile server sheet");
    const dialog = selector('[data-ws-part="voice.mobile-server-sheet"]');
    expect(dialog.contains(document.activeElement), "server sheet did not take focus");
    dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await nextTick();
    expect(!dialog.isConnected && document.activeElement === trigger, "Escape did not restore server trigger focus");
    f.mobileSection.value = "voice";
    await until(() => visible(selector(".ws-voice-member")), "mobile voice page");
  } else {
    for (const side of ["left", "right"]) {
      const divider = selector('.ws-pane-splitter-' + side);
      expect(visible(divider), "missing divider " + side);
      const width = Number(divider.getAttribute("aria-valuenow"));
      divider.dispatchEvent(new KeyboardEvent("keydown", { key: side === "left" ? "ArrowRight" : "ArrowLeft" }));
      await nextTick();
      expect(Number(divider.getAttribute("aria-valuenow")) > width, "cannot widen " + side);
    }
    selector(".ws-pane-toggle").click();
    await nextTick();
    expect(!visible(selector(".ws-voice-panel")), "right panel not collapsed");
    selector(".ws-pane-toggle").click();
    await nextTick();
    selector(".ws-voice-heading").dispatchEvent(new MouseEvent("dblclick"));
    await until(() => visible(selector(".ws-center-voice-host .ws-voice-member")), "voice center");
    expect(visible(selector(".ws-side-chat-host .chat-panel")), "missing docked chat");
    selector(".ws-voice-heading").dispatchEvent(new MouseEvent("dblclick"));
    await until(() => visible(selector(".ws-voice-panel .ws-voice-member")), "restore chat center");
    await until(() => visible(selector(".ws-pinned-app button")), "pinned shortcut");
    selector(".ws-pinned-app button").click();
    await until(() => f.activeStage.value === "plugin" && visible(selector(".ws-plugin-browser iframe")), "docked plugin");
  }
  expect(document.documentElement.scrollWidth <= innerWidth + 1, "workspace overflows viewport");
  if (!mobile) selector('.stage-tab[data-ws-stage="chat"]').click();
  await f.onSkinChange("builtin.light");
  f.mobileSection.value = "voice";
  await until(() => visible(selector(".stage-panel-voice .voice-card")), "return to original workspace");
  expect(!selector(".ws-split-shell"), "split workspace leaked");
  expect(!localStorage.getItem("webspeak:workspace-panel-widths"), "original layout preference overwritten");
  f.voiceState.connected = false;
  await until(() => visible(selector(".identity-options")), "original join form");
  await f.onSkinChange("test.css-stage");
  await until(() => f.activeSkinId.value === "test.css-stage" && visible(selector(".identity-options")), "third-party form");
  expect(!selector(".compact-join-form"), "compact form leaked to unrelated skin");
}
