import type { OperationInput, OperationResult } from "./operation-types";
import { getWorkerStoreStub } from "./worker-env";

export async function executeOnWorker(kind: string, input: OperationInput): Promise<OperationResult> {
  const stub = getWorkerStoreStub();
  if (!stub) throw new Error("TASKMAP_STORE binding is unavailable");
  return stub.execute(kind, input);
}
