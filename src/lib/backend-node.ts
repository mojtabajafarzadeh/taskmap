import { runApiOperation } from "./api-operation";
import type { OperationInput, OperationResult } from "./operation-types";
import { getConfig } from "./config";
import { ensureNodeDatabase } from "@/db/node";
import { updateHeartbeat, type TelegramWorkerRuntime } from "./telegram/worker-core";

const nodeRuntime: TelegramWorkerRuntime = {
  workerId: "node-api",
  inboxRunning: false,
  outboxRunning: false,
  ticks: 0,
  lastChatAttemptAt: new Map<number, number>(),
};
let lastHeartbeatAt = 0;

function ensureNodeHeartbeat() {
  const now = Date.now();
  if (now - lastHeartbeatAt < 5000) return;
  const config = getConfig();
  if ((config.mode !== "telegram" && config.mode !== "vps") || config.error) return;
  try {
    updateHeartbeat(config.botKey, nodeRuntime);
    lastHeartbeatAt = now;
  } catch (error) {
    console.error(
      "[telegram] heartbeat failed:",
      error instanceof Error ? error.message : error,
    );
  }
}

export function executeOnNode(kind: string, input: OperationInput): OperationResult {
  ensureNodeDatabase();
  ensureNodeHeartbeat();
  return runApiOperation(kind, input);
}
