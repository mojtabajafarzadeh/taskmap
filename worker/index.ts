// @ts-ignore .open-next/worker.js در زمان build ساخته می‌شود.
import handler from "../.open-next/worker.js";
import { exposeWorkerEnv } from "../src/lib/worker-env";
import { TaskmapStore } from "./durable";

export { TaskmapStore };

export default {
  async fetch(request: Request, env: unknown, ctx: unknown) {
    exposeWorkerEnv(env);
    return (handler as { fetch: (req: Request, env: unknown, ctx: unknown) => Promise<Response> }).fetch(request, env, ctx);
  },
};
