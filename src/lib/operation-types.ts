export type OperationInput = {
  method: string;
  url: string;
  headers: Record<string, string>;
  bodyText: string;
  params?: Record<string, string>;
};

export type OperationResult = {
  status: number;
  headers: Record<string, string>;
  body: string;
};

export class ApiOperationError extends Error {
  status: number;
  headers?: Record<string, string>;

  constructor(status: number, message: string, headers?: Record<string, string>) {
    super(message);
    this.name = "ApiOperationError";
    this.status = status;
    this.headers = headers;
  }
}
