import { readFile, writeFile } from "node:fs/promises";
import { zipSync, strToU8 } from "fflate";
import { FIRST_PARTY_SKIN_PACKAGES } from "../../src/shared/skin-catalog.ts";
import { importSkinPack } from "../src/services/skin-pack.ts";

const source = new URL("../../docs/examples/modern/", import.meta.url);
const read = name => readFile(new URL(name, source), "utf8").then(text => text.replaceAll("\r\n", "\n"));
for (const mode of ["light", "dark"]) {
  const { file, previewKind: _previewKind, ...entry } = FIRST_PARTY_SKIN_PACKAGES.find(item => item.file === "modern-" + mode + ".wskin");
  const manifest = {
    ...entry, schemaVersion: 3, packageType: "open-skin", entry: "skin.css", theme: "theme.json",
    workspace: { apiVersion: 1, stage: "tabs", layout: "split", joinForm: "compact" },
  };
  const archive = zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
    "theme.json": strToU8(await read(mode + ".json")),
    "skin.css": strToU8(await read("skin.css") + "\n" + await read(mode + ".css")),
  }, { level: 9, mtime: new Date(2025, 0, 1) });
  await importSkinPack(new File([archive], file));
  await writeFile(new URL("../public/skins/" + file, import.meta.url), archive);
  console.log(file, archive.length);
}
