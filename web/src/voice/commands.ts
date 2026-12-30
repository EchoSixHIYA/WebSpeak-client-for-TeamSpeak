import type { ClientCommandPayloads, ClientCommandType } from "../../../src/shared/client-commands.js";

interface CommandOptions {
  socket(): WebSocket | null;
  generation(): number;
}

interface PendingCommand {
  switchTarget?: string;
  isCurrent(): boolean;
  finish(error?: unknown): void;
}

// Every outcome goes through the same finish operation, including a synchronous
// send error. Neither stale replies nor queued deadlines can finish a successor.
export function createVoiceCommands(options: CommandOptions) {
  const pending = new Map<string, PendingCommand>();
  let sequence = 0;

  function send<K extends ClientCommandType>(type: K, payload: ClientCommandPayloads[K]): void {
    const socket = options.socket();
    if (socket?.readyState !== WebSocket.OPEN) return;
    // A socket that closes between the state check and the write throws
    // synchronously. Fire-and-forget commands (the 20 s liveness ping among
    // them) must never let that escape into a timer callback.
    try { socket.send(JSON.stringify({ type, payload })); }
    catch { /* the next close/close handler owns the recovery */ }
  }

  function sendAndWait<K extends ClientCommandType>(type: K, payload: ClientCommandPayloads[K], timeoutMs = 8_000): Promise<void> {
    const socket = options.socket();
    if (!socket || socket.readyState !== WebSocket.OPEN) return Promise.reject(new Error("语音连接尚未就绪"));
    const generation = options.generation();
    const requestId = `command-${Date.now().toString(36)}-${(sequence++).toString(36)}`;
    return new Promise<void>((resolve, reject) => {
      let settled = false;
      const finish = (error?: unknown): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        pending.delete(requestId);
        if (error !== undefined) reject(error);
        else resolve();
      };
      const timer = setTimeout(() => {
        const error = new Error("操作超时，请稍后重试");
        if (type === "switchChannel") Object.assign(error, { code: "CHANNEL_SWITCH_TIMEOUT" });
        finish(error);
      }, timeoutMs);
      pending.set(requestId, {
        switchTarget: type === "switchChannel" && "channelId" in payload ? payload.channelId : undefined,
        isCurrent: () => options.socket() === socket && options.generation() === generation,
        finish,
      });
      try { socket.send(JSON.stringify({ type, payload, requestId })); }
      catch (error) { finish(error instanceof Error ? error : new Error(String(error))); }
    });
  }

  return {
    send, sendAndWait,
    settle(requestId: string, error?: Error, switchedChannelId?: string): boolean {
      const command = pending.get(requestId);
      if (!command) return false;
      if (!command.isCurrent()) {
        command.finish(new Error("语音连接已关闭"));
        return false;
      }
      // A channel switch needs a channelSwitched reply for its exact target.
      // Generic commandCompleted replies cannot confirm membership or a password.
      if (!error && command.switchTarget !== switchedChannelId) return false;
      command.finish(error);
      return true;
    },
    clear(error: Error): void {
      for (const command of pending.values()) command.finish(error);
    },
  };
}
