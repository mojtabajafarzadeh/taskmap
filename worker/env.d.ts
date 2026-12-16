export type TaskmapEnv = {
  TASKMAP_MODE?: string;
  TASKMAP_RUNTIME?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_WEBHOOK_SECRET?: string;
  TELEGRAM_WEBAPP_URL?: string;
  TELEGRAM_BOT_USERNAME?: string;
  TELEGRAM_DEFAULT_TIMEZONE?: string;
  TELEGRAM_INIT_DATA_MAX_AGE?: string;
  TELEGRAM_TEST_ENV?: string;
  TASKMAP_STORE: DurableObjectNamespace;
};

export type DurableObjectNamespace = {
  getByName(name: string): { execute(kind: string, input: unknown): Promise<unknown> };
};
