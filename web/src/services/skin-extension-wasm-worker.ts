import {
  sanitizeSkinExtensionSessionStatus,
  type SkinExtensionSessionStatus,
} from "../../../src/shared/skin-extension.js";
import {
  SKIN_EXTENSION_WASM_MEMORY_LIMIT_PAGES,
  SKIN_EXTENSION_WASM_FUEL_LIMIT,
  SKIN_EXTENSION_WASM_MESSAGE_LIMIT,
  SKIN_EXTENSION_WASM_STATUS_BYTES_LIMIT,
  SKIN_EXTENSION_WASM_STATUS_READ_LIMIT,
  SKIN_EXTENSION_WASM_UI_OUTPUT_LIMIT_BYTES,
  validateSkinExtensionWasmImportsAndExports,
} from "./skin-extension-wasm-policy.js";
import {
  parseSkinExtensionUiInput,
  SKIN_EXTENSION_UI_INPUT_LIMIT_BYTES,
} from "../../../src/shared/skin-extension-ui-input.js";
import {
  decodeSkinPluginStorageMutations,
  encodeSkinPluginStorageSnapshot,
  SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT,
  type SkinPluginStorageValue,
  type SkinPluginStorageWireMutation,
} from "../../../src/shared/skin-plugin-storage.js";

interface RunMessage {
  type: "run";
  bytes: ArrayBuffer;
  approvedPermissions: string[];
  input: string;
  storage?: string;
  storageGranted?: boolean;
}

interface CapabilityResponse {
  type: "capability-response";
  requestId: string;
  approved: boolean;
  status?: unknown;
}

interface WasmiInterpreterExports extends WebAssembly.Exports {
  memory: WebAssembly.Memory;
  alloc: (size: number) => number;
  run: (modulePointer: number, moduleLength: number, statusPointer: number, statusLength: number,
    uiInputPointer: number, uiInputLength: number, statusPermissionGranted: number,
    memoryMaximumPages: number, fuel: bigint, storagePointer: number, storageLength: number,
    storagePermissionGranted: number) => bigint;
  last_error_code: () => number;
  last_status_read_count: () => number;
  last_ui_input_read_count: () => number;
  last_guest_memory_bytes: () => number;
  last_ui_output_pointer: () => number;
  last_ui_output_length: () => number;
  last_storage_output_pointer: () => number;
  last_storage_output_length: () => number;
}

const scope = self as unknown as {
  addEventListener(type: string, listener: (event: MessageEvent<unknown>) => void): void;
  postMessage(message: unknown): void;
};
let started = false;
let pendingCapability: { requestId: string; resolve: (message: CapabilityResponse) => void } | null = null;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function sendError(code: string, message: string): void {
  scope.postMessage({ type: "error", code, message });
}

scope.addEventListener("message", (event: MessageEvent<unknown>) => {
  const value = event.data;
  if (isPlainRecord(value) && value.type === "capability-response" && pendingCapability
    && value.requestId === pendingCapability.requestId && typeof value.approved === "boolean") {
    const resolve = pendingCapability.resolve;
    pendingCapability = null;
    resolve(value as unknown as CapabilityResponse);
    return;
  }
  if (started || !isPlainRecord(value) || value.type !== "run" || !(value.bytes instanceof ArrayBuffer)
    || typeof value.input !== "string"
    || !Array.isArray(value.approvedPermissions) || value.approvedPermissions.some((permission) => typeof permission !== "string")
    || Object.keys(value).some((key) => !["type", "bytes", "approvedPermissions", "input", "storage", "storageGranted"].includes(key))
    || (value.storage !== undefined && typeof value.storage !== "string")
    || (value.storageGranted !== undefined && typeof value.storageGranted !== "boolean")) {
    sendError("SKIN_EXTENSION_WASM_JOB_INVALID", "The isolated Wasm job message is invalid.");
    return;
  }
  started = true;
  void run(value as unknown as RunMessage);
});

async function requestSessionStatus(): Promise<SkinExtensionSessionStatus> {
  const requestId = "session-status-1";
  const response = await new Promise<CapabilityResponse>((resolve) => {
    pendingCapability = { requestId, resolve };
    scope.postMessage({ type: "capability-request", requestId, permission: "session.status.read" });
  });
  if (!response.approved) throw new Error("The host denied session.status.read.");
  return sanitizeSkinExtensionSessionStatus(response.status);
}

async function run(job: RunMessage): Promise<void> {
  try {
    const bytes = new Uint8Array(job.bytes);
    const input = parseSkinExtensionUiInput(job.input);
    const inputBytes = new TextEncoder().encode(JSON.stringify(input));
    if (inputBytes.byteLength > SKIN_EXTENSION_UI_INPUT_LIMIT_BYTES) {
      sendError("SKIN_EXTENSION_UI_INPUT_INVALID", "The local UI input exceeds its bounded size.");
      return;
    }
    let storageBytes: Uint8Array | null = null;
    if (job.storageGranted) {
      if (typeof job.storage !== "string"
        || new TextEncoder().encode(job.storage).byteLength > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT * 2) {
        sendError("SKIN_EXTENSION_WASM_STORAGE_INVALID", "The approved storage snapshot is missing or too large.");
        return;
      }
      try {
        const snapshot = JSON.parse(job.storage) as Record<string, SkinPluginStorageValue>;
        if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) throw new Error("invalid");
        storageBytes = encodeSkinPluginStorageSnapshot(snapshot);
      } catch {
        sendError("SKIN_EXTENSION_WASM_STORAGE_INVALID", "The approved storage snapshot is invalid.");
        return;
      }
    }
    const approvedPermissions = job.storageGranted
      ? [...job.approvedPermissions, "plugin.storage.local"]
      : job.approvedPermissions;
    const metadata = validateSkinExtensionWasmImportsAndExports(bytes, approvedPermissions);
    const interpreter = await loadWasmiInterpreter();
    const status = metadata.usesSessionStatus ? await requestSessionStatus() : null;
    const statusBytes = status ? new TextEncoder().encode(JSON.stringify(status)) : null;
    if (statusBytes && statusBytes.byteLength > SKIN_EXTENSION_WASM_STATUS_BYTES_LIMIT) {
      sendError("SKIN_EXTENSION_WASM_STATUS_SIZE", "The approved session snapshot exceeds its size limit.");
      return;
    }

    const storageLength = storageBytes?.byteLength ?? 0;
    const payloadLength = bytes.byteLength + (statusBytes?.byteLength ?? 0) + inputBytes.byteLength + storageLength;
    const pointer = interpreter.alloc(payloadLength);
    if (!pointer) {
      sendError("SKIN_EXTENSION_WASM_INTERPRETER_MEMORY_LIMIT", "The extension input exceeds the interpreter's bounded memory.");
      return;
    }
    new Uint8Array(interpreter.memory.buffer, pointer, bytes.byteLength).set(bytes);
    const statusPointer = statusBytes ? pointer + bytes.byteLength : 0;
    if (statusBytes) new Uint8Array(interpreter.memory.buffer, statusPointer, statusBytes.byteLength).set(statusBytes);
    const uiInputPointer = pointer + bytes.byteLength + (statusBytes?.byteLength ?? 0);
    new Uint8Array(interpreter.memory.buffer, uiInputPointer, inputBytes.byteLength).set(inputBytes);
    const storagePointer = uiInputPointer + inputBytes.byteLength;
    if (storageBytes) {
      new Uint8Array(interpreter.memory.buffer, storagePointer, storageLength).set(storageBytes);
    }

    scope.postMessage({ type: "running" });
    const rawResult = interpreter.run(pointer, bytes.byteLength, statusPointer, statusBytes?.byteLength ?? 0,
      uiInputPointer, inputBytes.byteLength, metadata.usesSessionStatus ? 1 : 0,
      metadata.memoryMaximumPages, SKIN_EXTENSION_WASM_FUEL_LIMIT,
      storagePointer, storageLength, job.storageGranted ? 1 : 0);
    const errorCode = interpreter.last_error_code();
    if (errorCode !== 0) {
      const code = errorCode === 5 ? "SKIN_EXTENSION_WASM_EXECUTION_LIMIT"
        : errorCode === 6 ? "SKIN_EXTENSION_WASM_MEMORY_LIMIT"
          : errorCode === 10 ? "SKIN_EXTENSION_WASM_IMPORT_INVALID"
            : errorCode === 11 ? "SKIN_EXTENSION_WASM_PERMISSION_INVALID"
          : errorCode === 12 ? "SKIN_EXTENSION_WASM_UI_OUTPUT_INVALID"
            : errorCode === 13 ? "SKIN_EXTENSION_WASM_UI_INPUT_INVALID"
              : errorCode === 14 ? "SKIN_EXTENSION_WASM_STORAGE_INVALID"
                : "SKIN_EXTENSION_WASM_INTERPRETER_FAILED";
      sendError(code, "The extension was rejected or stopped inside the bounded Wasmi interpreter.");
      return;
    }

    const result = Number(rawResult);
    const statusReadCount = interpreter.last_status_read_count();
    const uiInputReadCount = interpreter.last_ui_input_read_count();
    const linearMemoryBytes = interpreter.last_guest_memory_bytes();
    const uiOutputPointer = interpreter.last_ui_output_pointer();
    const uiOutputLength = interpreter.last_ui_output_length();
    if (!Number.isSafeInteger(result) || !Number.isSafeInteger(statusReadCount) || statusReadCount < 0
      || statusReadCount > SKIN_EXTENSION_WASM_STATUS_READ_LIMIT || !Number.isSafeInteger(linearMemoryBytes)
      || !Number.isSafeInteger(uiInputReadCount) || uiInputReadCount < 0 || uiInputReadCount > 1
      || (uiInputReadCount > 0 && !metadata.usesUiInput)
      || linearMemoryBytes < 0 || linearMemoryBytes > metadata.memoryMaximumPages * 64 * 1024
      || linearMemoryBytes > SKIN_EXTENSION_WASM_MEMORY_LIMIT_PAGES * 64 * 1024) {
      sendError("SKIN_EXTENSION_WASM_RESULT_INVALID", "The interpreter returned a value outside the allowed resource policy.");
      return;
    }
    if (!Number.isSafeInteger(uiOutputPointer) || uiOutputPointer < 0 || !Number.isSafeInteger(uiOutputLength)
      || uiOutputLength < 0 || uiOutputLength > SKIN_EXTENSION_WASM_UI_OUTPUT_LIMIT_BYTES
      || (uiOutputLength > 0 && !metadata.usesUiOutput)
      || uiOutputPointer > interpreter.memory.buffer.byteLength
      || uiOutputLength > interpreter.memory.buffer.byteLength - uiOutputPointer) {
      sendError("SKIN_EXTENSION_WASM_UI_OUTPUT_INVALID", "The interpreter returned UI output outside its bounded memory range.");
      return;
    }
    let uiOutput: string | null = null;
    if (uiOutputLength > 0) {
      try {
        const decodedOutput = new TextDecoder("utf-8", { fatal: true }).decode(
          new Uint8Array(interpreter.memory.buffer, uiOutputPointer, uiOutputLength),
        );
        JSON.parse(decodedOutput);
        uiOutput = decodedOutput;
      } catch {
        sendError("SKIN_EXTENSION_WASM_UI_OUTPUT_INVALID", "The extension returned malformed UTF-8 or JSON UI output.");
        return;
      }
    }

    const storageOutputPointer = interpreter.last_storage_output_pointer();
    const storageOutputLength = interpreter.last_storage_output_length();
    if (!Number.isSafeInteger(storageOutputPointer) || storageOutputPointer < 0
      || !Number.isSafeInteger(storageOutputLength) || storageOutputLength < 0
      || storageOutputLength > SKIN_PLUGIN_STORAGE_TOTAL_BYTES_LIMIT + 4096
      || (storageOutputLength > 0 && !metadata.usesStorage)
      || storageOutputPointer > interpreter.memory.buffer.byteLength
      || storageOutputLength > interpreter.memory.buffer.byteLength - storageOutputPointer) {
      sendError("SKIN_EXTENSION_WASM_STORAGE_INVALID", "The interpreter returned storage mutations outside its bounded memory range.");
      return;
    }
    let storageMutations: SkinPluginStorageWireMutation[] = [];
    if (storageOutputLength > 0) {
      try {
        storageMutations = decodeSkinPluginStorageMutations(
          new Uint8Array(interpreter.memory.buffer, storageOutputPointer, storageOutputLength),
        );
      } catch {
        sendError("SKIN_EXTENSION_WASM_STORAGE_INVALID", "The interpreter returned malformed storage mutations.");
        return;
      }
    }

    const message = {
      type: "complete",
      result,
      linearMemoryBytes,
      statusReadCount,
      uiInputReadCount,
      uiOutput,
      storageMutations,
    };
    if (new TextEncoder().encode(JSON.stringify(message)).byteLength > SKIN_EXTENSION_WASM_MESSAGE_LIMIT) {
      sendError("SKIN_EXTENSION_WASM_MESSAGE_SIZE", "The module result exceeds its message limit.");
      return;
    }
    scope.postMessage(message);
  } catch (error) {
    const candidate = error as { code?: unknown; message?: unknown };
    const code = typeof candidate?.code === "string" ? candidate.code : "SKIN_EXTENSION_WASM_FAILED";
    const detail = typeof candidate?.message === "string" ? ` ${candidate.message.slice(0, 240)}` : "";
    sendError(code, `The bounded Wasm extension failed validation or execution.${detail}`);
  }
}

async function loadWasmiInterpreter(): Promise<WasmiInterpreterExports> {
  const response = await fetch(new URL("/skin-wasm-interpreter.wasm", self.location.origin), { cache: "force-cache" });
  if (!response.ok) throw new Error("The bounded Wasmi interpreter asset could not be loaded.");
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && (contentLength < 8 || contentLength > 8 * 1024 * 1024)) {
    throw new Error("The bounded Wasmi interpreter asset has an invalid size.");
  }
  const artifact = await response.arrayBuffer();
  if (artifact.byteLength < 8 || artifact.byteLength > 8 * 1024 * 1024) {
    throw new Error("The bounded Wasmi interpreter asset has an invalid size.");
  }
  const { instance } = await WebAssembly.instantiate(artifact);
  const exports = instance.exports as unknown as WasmiInterpreterExports;
  if (!(exports.memory instanceof WebAssembly.Memory) || typeof exports.alloc !== "function"
    || typeof exports.run !== "function" || typeof exports.last_error_code !== "function"
    || typeof exports.last_status_read_count !== "function" || typeof exports.last_guest_memory_bytes !== "function"
    || typeof exports.last_ui_input_read_count !== "function"
    || typeof exports.last_ui_output_pointer !== "function" || typeof exports.last_ui_output_length !== "function"
    || typeof exports.last_storage_output_pointer !== "function" || typeof exports.last_storage_output_length !== "function") {
    throw new Error("The bounded Wasmi interpreter exposes an incompatible runtime interface.");
  }
  return exports;
}
