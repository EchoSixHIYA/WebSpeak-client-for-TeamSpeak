import type { InjectionKey, Ref } from "vue";

/** Built-in surfaces use a real image with a load/error fallback. Open skins
 * retain their existing background-image styling and avatar DOM hooks. */
export const nativeMemberAvatars: InjectionKey<Readonly<Ref<boolean>>> = Symbol("nativeMemberAvatars");
