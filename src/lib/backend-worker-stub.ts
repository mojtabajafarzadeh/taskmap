import type { OperationInput, OperationResult } from "./operation-types";

export async function executeOnWorker(_kind: string, _input: OperationInput): Promise<OperationResult> {
  throw new Error("Worker backend is unavailable in the Node build");
}
