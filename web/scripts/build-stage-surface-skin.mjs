import { readFile, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";
const directory = new URL("../../docs/examples/stage-surface/", import.meta.url);
const files = Object.fromEntries(await Promise.all(["manifest.json", "components.json", "skin.css", "theme.json"].map(async name => [
  name, await readFile(new URL(name, directory)),
])));
await writeFile(new URL("../../docs/examples/stage-surface.wskin", import.meta.url), zipSync(files, {level: 9}));
