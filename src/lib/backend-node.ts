import { runApiOperation } from "./api-operation";
import type { OperationInput, OperationResult } from "./operation-types";
import { ensureNodeDatabase } from "@/db/node";

export function executeOnNode(kind: string, input: OperationInput): OperationResult {
  ensureNodeDatabase();
  return runApiOperation(kind, input);
}
