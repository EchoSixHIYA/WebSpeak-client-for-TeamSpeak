import labels from "virtual:webspeak-plain-labels";
import { getInitialLanguage } from "../i18n/language.js";

const lang = getInitialLanguage();
document.documentElement.lang = lang;
export const t = (key: string) => labels[lang][key] ?? key;
export const el = (id: string) => document.getElementById(id)!;
export const input = (id: string) => el(id) as HTMLInputElement;
export const button = (id: string) => el(id) as HTMLButtonElement;

export function action(text: string, click: () => void) {
  const node = document.createElement("button");
  node.type = "button";
  node.textContent = text;
  node.onclick = click;
  return node;
}
export function text(tag: string, value: string) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}
export function oncePerTurn(callback: () => void) {
  let queued = false;
  return () => {
    if (queued) return;
    queued = true;
    queueMicrotask(() => { queued = false; callback(); });
  };
}

for (const label of document.querySelectorAll<HTMLElement>("[data-t]")) label.textContent = t(label.dataset.t!);
