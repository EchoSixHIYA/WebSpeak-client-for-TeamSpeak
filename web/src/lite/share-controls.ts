import {
  adaptiveOptions, audioOptions, bitrateOptions, codecOptions, frameRateOptions, preferenceOptions, resolutionOptions,
  loadSharePreferences, saveSharePreferences, shareRequest,
} from "../voice/screen-share-preferences.js";

// Both lightweight clients use the same native controls. No dialog or option
// nodes are needed while talking, viewing a stream or using one-click share.
export function createShareControls(
  t: (key: string) => string,
  capture: (...args: ReturnType<typeof shareRequest>) => Promise<void>,
  gateway: () => boolean,
  active: () => boolean,
  update: (output: ReturnType<typeof shareRequest>[1]) => Promise<boolean>,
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
    const live = active();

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

    if (!live) field("screenShareResolution", resolutionOptions.map(o => o.value), draft.resolutionPreset,
      value => t(resolutionOptions.find(o => o.value === value)!.label), value => draft.resolutionPreset = value);
    if (!live) field("screenShareFrameRate", frameRateOptions, draft.frameRate, fps => fps + " FPS", value => draft.frameRate = value);
    field("screenShareBitrate", bitrateOptions.map(o => o.value), draft.bitratePreset,
      value => t(bitrateOptions.find(o => o.value === value)!.label), value => draft.bitratePreset = value);
    if (!live) field("screenShareCodec", codecOptions, draft.codec,
      value => value === "auto" ? t("screenShareCodecAuto") : value === "h264" ? "H.264" : value.toUpperCase(),
      value => draft.codec = value);
    field("screenSharePreference", preferenceOptions.map(o => o.value), draft.preference,
      value => t(preferenceOptions.find(o => o.value === value)!.label), value => draft.preference = value);
    field("screenShareAdaptive", adaptiveOptions.map(o => o.value), draft.adaptive,
      value => t(adaptiveOptions.find(o => o.value === value)!.label), value => draft.adaptive = value);
    if (!live) field("screenShareAudio", audioOptions, draft.audioKbps,
      rate => rate ? rate + " kbps" : t("screenShareAudioOff"), value => draft.audioKbps = value);

    const note = document.createElement("small");
    note.textContent = [t("screenShareAdaptiveNote"), t(live ? "screenShareLiveHint" : "screenShareSettingsNote"),
      !live && gateway() ? t("screenShareGateway") : ""].join(" ").trim();
    const actions = document.createElement("div");
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = t("cancel");
    cancel.onclick = close;
    const submit = document.createElement("button");
    submit.className = "primary";
    submit.textContent = t(live ? "screenShareApply" : "startScreenShare");
    actions.append(cancel, submit);
    form.append(fields, note, actions);
    form.onsubmit = async event => {
      event.preventDefault();
      if (live !== active()) return close();
      if (live) {
        submit.disabled = true;
        const applied = await update(shareRequest(draft)[1]);
        if (dialog !== panel) return;
        submit.disabled = false;
        if (!applied) {
          note.setAttribute("role", "alert");
          note.textContent = t("screenShareApplyFailed");
          return;
        }
      }
      settings = draft;
      saveSharePreferences(settings);
      close();
      if (!live) start();
    };
    panel.append(title, form);
    document.body.append(panel);
    panel.showModal();
  }
  return { open, close, start };
}
