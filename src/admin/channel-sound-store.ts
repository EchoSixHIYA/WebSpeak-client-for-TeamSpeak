import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, stat, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  CHANNEL_SOUND_MAX_BYTES,
  CHANNEL_SOUND_MAX_SECONDS,
  CHANNEL_SOUND_SLOTS,
  isChannelSoundLanguage,
  isChannelSoundSlot,
  type ChannelSoundInfo,
  type ChannelSoundLanguage,
  type ChannelSoundSlot,
} from "../shared/channel-sounds.js";

export type ChannelSoundStoreErrorCode =
  | "SOUND_SLOT_INVALID"
  | "SOUND_LANGUAGE_INVALID"
  | "SOUND_EMPTY"
  | "SOUND_TOO_LARGE"
  | "SOUND_TYPE_UNSUPPORTED"
  | "SOUND_TOO_LONG"
  | "SOUND_STORAGE_UNAVAILABLE";

export class ChannelSoundStoreError extends Error {
  constructor(readonly code: ChannelSoundStoreErrorCode, message: string = code) {
    super(message);
    this.name = "ChannelSoundStoreError";
  }
}

interface StoredSoundMetadata {
  schemaVersion: 1;
  slot: ChannelSoundSlot;
  file: string;
  name: string;
  mime: string;
  size: number;
  sha256: string;
  updatedAt: string;
}

interface StoredSoundConfig {
  schemaVersion: 1;
  defaultLanguage: ChannelSoundLanguage;
}

interface AudioFormat {
  mime: string;
  extension: string;
}

export interface StoredChannelSound {
  bytes: Buffer;
  mime: string;
  name: string;
  version: string;
}

const AUDIO_FORMATS: readonly AudioFormat[] = [
  { mime: "audio/wav", extension: "wav" },
  { mime: "audio/mpeg", extension: "mp3" },
  { mime: "audio/ogg", extension: "ogg" },
  { mime: "audio/mp4", extension: "m4a" },
  { mime: "audio/flac", extension: "flac" },
];
const EXTENSIONS = new Set(AUDIO_FORMATS.map(format => format.extension));
const MIME_BY_EXTENSION = new Map(AUDIO_FORMATS.map(format => [format.extension, format.mime]));
const AUDIO_FILE = /^(channel-enter|channel-exit|channel-disconnect)\.(wav|mp3|ogg|m4a|flac)$/;
const VERSION = /^[a-f0-9]{64}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;
const CONFIG_FILE = "config.json";

const fail = (code: ChannelSoundStoreErrorCode, message?: string): never => {
  throw new ChannelSoundStoreError(code, message);
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function sha256(bytes: Buffer): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/** Identify audio by its container header, never by the uploaded file name. */
export function detectChannelSound(bytes: Buffer): AudioFormat | null {
  if (bytes.length >= 12 && bytes.toString("latin1", 0, 4) === "RIFF" && bytes.toString("latin1", 8, 12) === "WAVE") {
    return { mime: "audio/wav", extension: "wav" };
  }
  if (bytes.length >= 4) {
    const magic = bytes.toString("latin1", 0, 4);
    if (magic === "OggS") return { mime: "audio/ogg", extension: "ogg" };
    if (magic === "fLaC") return { mime: "audio/flac", extension: "flac" };
  }
  if (bytes.length >= 3 && bytes.toString("latin1", 0, 3) === "ID3") return { mime: "audio/mpeg", extension: "mp3" };
  if (bytes.length >= 8 && bytes.toString("latin1", 4, 8) === "ftyp") return { mime: "audio/mp4", extension: "m4a" };
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0 && ((bytes[1] >> 1) & 0x03) !== 0) {
    return { mime: "audio/mpeg", extension: "mp3" };
  }
  return null;
}

/**
 * Read the PCM duration straight from the RIFF chunk table. Other containers
 * are left alone: browsers decode them, while a malformed WAV would otherwise
 * produce a silent slot that looks healthy in the console.
 */
export function wavDurationSeconds(bytes: Buffer): number | null {
  if (bytes.length < 12 || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.toString("latin1", 8, 12) !== "WAVE") return null;
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (offset + 8 <= bytes.length) {
    const id = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt " && size >= 16 && body + 16 <= bytes.length) {
      byteRate = bytes.readUInt32LE(body + 8);
    } else if (id === "data") {
      dataSize = Math.min(size, bytes.length - body);
      break;
    }
    if (body + size > bytes.length) break;
    offset = body + size + (size % 2);
  }
  if (byteRate <= 0 || dataSize <= 0) return null;
  return dataSize / byteRate;
}

function sanitizeName(value: string | undefined, fallback: string): string {
  const base = (value ?? "").replace(/\\/g, "/").split("/").pop() ?? "";
  const cleaned = base.replace(CONTROL, "").trim().slice(0, 120);
  return cleaned || fallback;
}

/**
 * Files live beside a sidecar JSON that is written last. A crash between the
 * two writes leaves the previous version in service instead of a half-written
 * prompt, and `read` verifies both the size and the checksum before serving it.
 */
export class ChannelSoundStore {
  private mutation: Promise<unknown> = Promise.resolve();

  constructor(private readonly directory: string) {}

  private audioPath(file: string): string {
    return path.join(this.directory, file);
  }

  private metadataPath(slot: ChannelSoundSlot): string {
    return path.join(this.directory, `${slot}.json`);
  }

  private configPath(): string {
    return path.join(this.directory, CONFIG_FILE);
  }

  private mutate<T>(run: () => Promise<T>): Promise<T> {
    const next = this.mutation.then(run, run);
    this.mutation = next.catch(() => undefined);
    return next;
  }

  private async metadata(slot: ChannelSoundSlot): Promise<StoredSoundMetadata | null> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.metadataPath(slot), "utf8"));
      if (!isRecord(parsed) || parsed.schemaVersion !== 1 || parsed.slot !== slot) return null;
      const file = parsed.file, name = parsed.name, mime = parsed.mime, size = parsed.size, version = parsed.sha256, updatedAt = parsed.updatedAt;
      if (typeof file !== "string" || !AUDIO_FILE.test(file) || !file.startsWith(`${slot}.`)) return null;
      const extension = file.slice(slot.length + 1);
      if (typeof mime !== "string" || !EXTENSIONS.has(extension) || mime !== MIME_BY_EXTENSION.get(extension)) return null;
      if (typeof name !== "string" || !name || name.length > 120 || CONTROL.test(name)) return null;
      if (typeof size !== "number" || !Number.isSafeInteger(size) || size <= 0 || size > CHANNEL_SOUND_MAX_BYTES) return null;
      if (typeof version !== "string" || !VERSION.test(version)) return null;
      if (typeof updatedAt !== "string" || Number.isNaN(Date.parse(updatedAt))) return null;
      return { schemaVersion: 1, slot, file, name, mime, size, sha256: version, updatedAt };
    } catch {
      return null;
    }
  }

  async defaultLanguage(): Promise<ChannelSoundLanguage> {
    try {
      const parsed: unknown = JSON.parse(await readFile(this.configPath(), "utf8"));
      if (isRecord(parsed) && parsed.schemaVersion === 1 && isChannelSoundLanguage(parsed.defaultLanguage)) {
        return parsed.defaultLanguage;
      }
    } catch {
      // Missing or damaged configuration keeps the bundled Chinese default.
    }
    return "zh";
  }

  async setDefaultLanguage(language: ChannelSoundLanguage): Promise<ChannelSoundLanguage> {
    if (!isChannelSoundLanguage(language)) return fail("SOUND_LANGUAGE_INVALID");
    return this.mutate(async () => {
      const temporary = path.join(this.directory, `.config-${randomUUID()}.json.tmp`);
      const config: StoredSoundConfig = { schemaVersion: 1, defaultLanguage: language };
      try {
        await mkdir(this.directory, { recursive: true });
        await writeFile(temporary, JSON.stringify(config), { mode: 0o600 });
        await rename(temporary, this.configPath());
      } catch {
        await removeIfPresent(temporary);
        fail("SOUND_STORAGE_UNAVAILABLE", "The sound language could not be stored.");
      }
      return language;
    });
  }

  async info(slot: ChannelSoundSlot): Promise<ChannelSoundInfo> {
    const metadata = await this.metadata(slot);
    if (!metadata) return { slot, custom: false };
    try {
      const details = await stat(this.audioPath(metadata.file));
      if (!details.isFile() || details.size !== metadata.size) return { slot, custom: false };
    } catch {
      return { slot, custom: false };
    }
    return {
      slot,
      custom: true,
      name: metadata.name,
      mime: metadata.mime,
      size: metadata.size,
      updatedAt: metadata.updatedAt,
      version: metadata.sha256,
    };
  }

  async list(): Promise<ChannelSoundInfo[]> {
    return Promise.all(CHANNEL_SOUND_SLOTS.map(slot => this.info(slot)));
  }

  /** Returns the verified bytes, or null when the slot uses the bundled default. */
  async read(slot: ChannelSoundSlot): Promise<StoredChannelSound | null> {
    if (!isChannelSoundSlot(slot)) return null;
    const metadata = await this.metadata(slot);
    if (!metadata) return null;
    try {
      const bytes = await readFile(this.audioPath(metadata.file));
      if (bytes.byteLength !== metadata.size || sha256(bytes) !== metadata.sha256) return null;
      return { bytes, mime: metadata.mime, name: metadata.name, version: metadata.sha256 };
    } catch {
      return null;
    }
  }

  async save(slot: ChannelSoundSlot, bytes: Buffer, filename?: string): Promise<ChannelSoundInfo> {
    if (!isChannelSoundSlot(slot)) return fail("SOUND_SLOT_INVALID");
    if (!Buffer.isBuffer(bytes) || bytes.length === 0) return fail("SOUND_EMPTY", "The uploaded sound is empty.");
    if (bytes.length > CHANNEL_SOUND_MAX_BYTES) return fail("SOUND_TOO_LARGE", "The uploaded sound exceeds 2 MB.");
    const format = detectChannelSound(bytes);
    if (!format) return fail("SOUND_TYPE_UNSUPPORTED", "The uploaded file is not a supported audio file.");
    if (format.extension === "wav") {
      const duration = wavDurationSeconds(bytes);
      if (duration === null) return fail("SOUND_TYPE_UNSUPPORTED", "The WAV header could not be read.");
      if (duration > CHANNEL_SOUND_MAX_SECONDS) return fail("SOUND_TOO_LONG", "The uploaded sound is longer than 10 seconds.");
    }
    return this.mutate(async () => {
      await mkdir(this.directory, { recursive: true });
      const file = `${slot}.${format.extension}`;
      const token = randomUUID();
      const temporaryAudio = path.join(this.directory, `.${slot}-${token}.${format.extension}.tmp`);
      const temporaryMetadata = path.join(this.directory, `.${slot}-${token}.json.tmp`);
      const metadata: StoredSoundMetadata = {
        schemaVersion: 1,
        slot,
        file,
        name: sanitizeName(filename, `${slot}.${format.extension}`),
        mime: format.mime,
        size: bytes.length,
        sha256: sha256(bytes),
        updatedAt: new Date().toISOString(),
      };
      try {
        await writeFile(temporaryAudio, bytes, { mode: 0o600 });
        await rename(temporaryAudio, this.audioPath(file));
        await writeFile(temporaryMetadata, JSON.stringify(metadata), { mode: 0o600 });
        await rename(temporaryMetadata, this.metadataPath(slot));
      } catch {
        await removeIfPresent(temporaryAudio);
        await removeIfPresent(temporaryMetadata);
        fail("SOUND_STORAGE_UNAVAILABLE", "The sound could not be stored.");
      }
      await this.removeAudioFiles(slot, file);
      return this.info(slot);
    });
  }

  async remove(slot: ChannelSoundSlot): Promise<boolean> {
    if (!isChannelSoundSlot(slot)) fail("SOUND_SLOT_INVALID");
    return this.mutate(async () => {
      const metadata = await this.metadata(slot);
      let removed = await removeIfPresent(this.metadataPath(slot));
      if (metadata && await removeIfPresent(this.audioPath(metadata.file))) removed = true;
      const leftovers = await this.removeAudioFiles(slot, null);
      return removed || leftovers;
    });
  }

  /** Drop the previous extension after a replacement (for example wav -> mp3). */
  private async removeAudioFiles(slot: ChannelSoundSlot, keep: string | null): Promise<boolean> {
    let removed = false;
    let entries: string[];
    try { entries = await readdir(this.directory); }
    catch { return false; }
    for (const entry of entries) {
      if (entry === keep) continue;
      if (!entry.startsWith(`${slot}.`) && !entry.startsWith(`.${slot}-`)) continue;
      const suffix = entry.slice(entry.lastIndexOf(".") + 1);
      const temporary = entry.startsWith(`.${slot}-`) && entry.endsWith(".tmp");
      if (!temporary && !EXTENSIONS.has(suffix)) continue;
      if (await removeIfPresent(path.join(this.directory, entry))) removed = true;
    }
    return removed;
  }
}

async function removeIfPresent(file: string): Promise<boolean> {
  try {
    await unlink(file);
    return true;
  } catch (error: unknown) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return false;
    throw error;
  }
}
