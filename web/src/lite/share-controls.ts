import {
  audioOptions, bitrateOptions, codecOptions, frameRateOptions, preferenceOptions, resolutionOptions,
  loadSharePreferences, saveSharePreferences, shareRequest,
} from "../voice/screen-share-preferences.js";

// Both lightweight clients use the same native controls. No dialog or option
// nodes are needed while talking, viewing a stream or using one-click share.
export function createShareControls(
  t: (key: string) => string,
  capture: (...args: ReturnType<typeof shareRequest>) => Promise<void>,
  gateway: () => boolean,
) {
  let dialog: HTMLDialogElement | undefined;
  let settings = loadSharePreferences();

  function start() {
    void capture(...shareRequest(settings));
  }

  function close() {
    dialog?.close();
    dialog?.remove();
    dialog = undefined;
  }

  function open() {
    if (dialog) return;
    const panel = document.createElement("dialog");
    dialog = panel;
    panel.className = "share-settings";
    panel.setAttribute("aria-labelledby", "share-title");
    panel.oncancel = close;
    const title = document.createElement("h2");
    title.id = "share-title";
    title.textContent = t("screenShareSettings");
    const form = document.createElement("form");
    const fields = document.createElement("div");
    fields.className = "share-fields";
    const draft = { ...settings };

    function field<T extends string | number>(
      name: string, values: readonly T[], selected: T, display: (value: T) => string, change: (value: T) => void,
    ) {
      const label = document.createElement("label");
      const select = document.createElement("select");
      select.name = name;
      for (const value of values) select.add(new Option(display(value), String(value), false, value === selected));
      select.onchange = () => change(values[select.selectedIndex]);
      label.append(t(name), select);
      fields.append(label);
    }

    field("screenShareResolution", resolutionOptions.map(o => o.value), draft.resolutionPreset,
      value => t(resolutionOptions.find(o => o.value === value)!.label), value => draft.resolutionPreset = value);
    field("screenShareFrameRate", frameRateOptions, draft.frameRate, fps => fps + " FPS", value => draft.frameRate = value);
    field("screenShareBitrate", bitrateOptions.map(o => o.value), draft.bitratePreset,
      value => t(bitrateOptions.find(o => o.value === value)!.label), value => draft.bitratePreset = value);
    field("screenShareCodec", codecOptions, draft.codec,
      value => value === "auto" ? t("screenShareCodecAuto") : value === "h264" ? "H.264" : value.toUpperCase(),
      value => draft.codec = value);
    field("screenSharePreference", preferenceOptions, draft.preference,
      value => t(value === "motion" ? "screenShareMotion" : "screenShareDetail"), value => draft.preference = value);
    field("screenShareAudio", audioOptions, draft.audioKbps,
      rate => rate ? rate + " kbps" : t("screenShareAudioOff"), value => draft.audioKbps = value);

    const adaptive = document.createElement("label");
    const check = document.createElement("input");
    check.type = "checkbox";
    check.checked = draft.autoDowngrade;
    adaptive.append(check, t("screenShareAdaptive"));
    const note = document.createElement("small");
    note.textContent = [t("screenShareSettingsNote"), gateway() ? t("screenShareGateway") : ""].join(" ").trim();
    const actions = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("cancel");
    cancel.onclick = close;
    const submit = document.createElement("button");
    submit.className = "primary";
    submit.textContent = t("startScreenShare");
    actions.append(cancel, submit);
    form.append(fields, adaptive, note, actions);
    form.onsubmit = event => {
      event.preventDefault();
      draft.autoDowngrade = check.checked;
      settings = draft;
      saveSharePreferences(settings);
      close();
      start();
    };
    panel.append(title, form);
    document.body.append(panel);
    panel.showModal();
  }
  return { open, close, start };
}
