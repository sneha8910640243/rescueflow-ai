import type { DbExecutor } from "@/lib/db";
import { safeLog } from "@/lib/security/crypto";
import {
  TmsNdrPageSchema,
  TmsPincodeResponseSchema,
  TmsShipmentSchema,
  TmsWriteResponseSchema,
  TmsNdrEventSchema,
  type TmsNdrEvent,
  type TmsNdrPage,
  type TmsPincodeResponse,
  type TmsShipment,
  type TmsWriteResponse,
} from "@/lib/types";
import {
  RateLimitExceededError,
  waitForRateLimitSlot,
} from "@/lib/tms/rate-limiter";

export type TmsErrorKind =
  | "RATE_LIMIT"
  | "TRANSIENT_SERVER"
  | "TIMEOUT"
  | "NETWORK_OR_LOST_RESPONSE"
  | "CLIENT_VALIDATION"
  | "UNAUTHORIZED"
  | "NOT_FOUND"
  | "UNKNOWN";

export class TmsApiError extends Error {
  readonly kind: TmsErrorKind;
  readonly httpStatus: number | null;
  readonly retryable: boolean;
  readonly ambiguousWrite: boolean;
  readonly responseBody: unknown;

  constructor(
    message: string,
    opts: {
      kind: TmsErrorKind;
      httpStatus?: number | null;
      retryable?: boolean;
      ambiguousWrite?: boolean;
      responseBody?: unknown;
    }
  ) {
    super(message);
    this.name = "TmsApiError";
    this.kind = opts.kind;
    this.httpStatus = opts.httpStatus ?? null;
    this.retryable = opts.retryable ?? false;
    this.ambiguousWrite = opts.ambiguousWrite ?? false;
    this.responseBody = opts.responseBody ?? null;
  }
}

export interface TmsClientConfig {
  baseUrl?: string;
  apiKey: string;
  db?: DbExecutor;
  timeoutMs?: number;
  maxRetries?: number;
  baseBackoffMs?: number;
  fetchImpl?: typeof fetch;
  rateLimitMaxWaitMs?: number;
  rateLimitPerMinute?: number;
  skipSleep?: boolean;
}

function parseRetryAfterMs(headerVal: string | null): number | null {
  if (!headerVal) return null;
  const seconds = Number(headerVal);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(Math.max(seconds * 1000, 200), 15000);
  }
  const dateMs = Date.parse(headerVal);
  if (Number.isFinite(dateMs)) {
    return Math.min(Math.max(dateMs - Date.now(), 200), 15000);
  }
  return null;
}

function computeBackoffWithJitterMs(attempt: number, baseMs: number): number {
  const exp = Math.min(baseMs * Math.pow(2, attempt), 8000);
  const jitter = Math.random() * (exp * 0.35);
  return Math.round(exp + jitter);
}

export class TmsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly db?: DbExecutor;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly baseBackoffMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly rateLimitMaxWaitMs: number;
  private readonly rateLimitPerMinute?: number;
  private readonly skipSleep: boolean;

  constructor(config: TmsClientConfig) {
    this.baseUrl = (
      config.baseUrl ||
      process.env.TMS_BASE_URL ||
      "https://d2fx6o52qv8n2b.cloudfront.net"
    ).replace(/\/+$/, "");
    this.apiKey = config.apiKey;
    this.db = config.db;
    this.timeoutMs =
      config.timeoutMs ?? Number(process.env.TMS_REQUEST_TIMEOUT_MS || 8000);
    this.maxRetries =
      config.maxRetries ?? Number(process.env.TMS_MAX_RETRIES || 3);
    this.baseBackoffMs = config.baseBackoffMs ?? 250;
    this.fetchImpl = config.fetchImpl ?? fetch;
    this.rateLimitMaxWaitMs = config.rateLimitMaxWaitMs ?? 12000;
    this.rateLimitPerMinute = config.rateLimitPerMinute;
    this.skipSleep = config.skipSleep ?? false;
  }

  private async sleep(ms: number): Promise<void> {
    if (this.skipSleep || ms <= 0) return;
    await new Promise((r) => setTimeout(r, ms));
  }

  private async requestJson(
    method: "GET" | "POST",
    path: string,
    opts?: {
      body?: Record<string, unknown>;
      idempotencyKey?: string;
      isWrite?: boolean;
      maxRetriesOverride?: number;
    }
  ): Promise<{ status: number; data: unknown; attempts: number }> {
    const url = `${this.baseUrl}${path}`;
    const maxAttempts = (opts?.maxRetriesOverride ?? this.maxRetries) + 1;
    let lastError: TmsApiError | null = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (this.db) {
        try {
          await waitForRateLimitSlot(
            this.db,
            this.apiKey,
            this.rateLimitMaxWaitMs,
            this.rateLimitPerMinute
          );
        } catch (err) {
          if (err instanceof RateLimitExceededError) {
            throw new TmsApiError(err.message, {
              kind: "RATE_LIMIT",
              httpStatus: 429,
              retryable: true,
              ambiguousWrite: false,
            });
          }
          throw err;
        }
      }

      const headers: Record<string, string> = {
        Authorization: `Bearer ${this.apiKey}`,
        Accept: "application/json",
      };
      if (method === "POST") {
        headers["Content-Type"] = "application/json";
      }
      if (opts?.idempotencyKey) {
        headers["Idempotency-Key"] = opts.idempotencyKey;
      }

      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const res = await this.fetchImpl(url, {
          method,
          headers,
          body: opts?.body ? JSON.stringify(opts.body) : undefined,
          signal: controller.signal,
        });
        clearTimeout(timeoutHandle);

        const rawText = await res.text();
        let parsed: unknown = null;
        if (rawText) {
          try {
            parsed = JSON.parse(rawText);
          } catch {
            parsed = { raw: rawText.slice(0, 500) };
          }
        }

        if (res.ok) {
          return { status: res.status, data: parsed, attempts: attempt + 1 };
        }

        if (res.status === 429) {
          const retryMs =
            parseRetryAfterMs(res.headers.get("retry-after")) ??
            computeBackoffWithJitterMs(attempt, this.baseBackoffMs);
          lastError = new TmsApiError("TMS rate limited (HTTP 429)", {
            kind: "RATE_LIMIT",
            httpStatus: 429,
            retryable: true,
            ambiguousWrite: false,
            responseBody: parsed,
          });
          safeLog("warn", "tms_rate_limited", {
            method,
            path,
            attempt: attempt + 1,
            retryMs,
          });
          if (attempt + 1 < maxAttempts) {
            await this.sleep(retryMs);
            continue;
          }
          throw lastError;
        }

        if (res.status >= 500) {
          lastError = new TmsApiError(`TMS server error (HTTP ${res.status})`, {
            kind: "TRANSIENT_SERVER",
            httpStatus: res.status,
            retryable: true,
            ambiguousWrite: Boolean(opts?.isWrite),
            responseBody: parsed,
          });
          safeLog("warn", "tms_server_error", {
            method,
            path,
            httpStatus: res.status,
            attempt: attempt + 1,
          });
          if (attempt + 1 < maxAttempts) {
            await this.sleep(
              computeBackoffWithJitterMs(attempt, this.baseBackoffMs)
            );
            continue;
          }
          throw lastError;
        }

        if (res.status === 401 || res.status === 403) {
          throw new TmsApiError(`TMS auth failed (HTTP ${res.status})`, {
            kind: "UNAUTHORIZED",
            httpStatus: res.status,
            retryable: false,
            ambiguousWrite: false,
            responseBody: parsed,
          });
        }

        if (res.status === 404) {
          throw new TmsApiError(`TMS resource not found (HTTP 404)`, {
            kind: "NOT_FOUND",
            httpStatus: 404,
            retryable: false,
            ambiguousWrite: false,
            responseBody: parsed,
          });
        }

        throw new TmsApiError(`TMS client error (HTTP ${res.status})`, {
          kind: "CLIENT_VALIDATION",
          httpStatus: res.status,
          retryable: false,
          ambiguousWrite: false,
          responseBody: parsed,
        });
      } catch (err) {
        clearTimeout(timeoutHandle);
        if (err instanceof TmsApiError) {
          throw err;
        }

        const isAbort =
          err instanceof Error &&
          (err.name === "AbortError" || err.message.toLowerCase().includes("abort"));
        lastError = new TmsApiError(
          isAbort ? "TMS request timed out" : "TMS network / lost response error",
          {
            kind: isAbort ? "TIMEOUT" : "NETWORK_OR_LOST_RESPONSE",
            httpStatus: null,
            retryable: true,
            ambiguousWrite: Boolean(opts?.isWrite),
          }
        );
        safeLog("warn", "tms_network_error", {
          method,
          path,
          kind: lastError.kind,
          attempt: attempt + 1,
          isWrite: Boolean(opts?.isWrite),
        });
        if (attempt + 1 < maxAttempts) {
          await this.sleep(
            computeBackoffWithJitterMs(attempt, this.baseBackoffMs)
          );
          continue;
        }
        throw lastError;
      }
    }

    throw lastError ?? new TmsApiError("TMS request failed", { kind: "UNKNOWN" });
  }

  // ------------------------------------------------------------------
  // Read Endpoints
  // ------------------------------------------------------------------

  async listNdr(params?: {
    status?: "open" | "closed";
    page?: number;
    perPage?: number;
    awb?: string;
  }): Promise<TmsNdrPage> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set("status", params.status);
    if (params?.page) qs.set("page", String(params.page));
    if (params?.perPage) qs.set("per_page", String(params.perPage));
    if (params?.awb) qs.set("awb", params.awb);
    const query = qs.toString();
    const { data } = await this.requestJson("GET", `/v1/ndr${query ? `?${query}` : ""}`);
    return TmsNdrPageSchema.parse(data);
  }

  async getShipment(awb: string): Promise<TmsShipment> {
    const { data } = await this.requestJson(
      "GET",
      `/v1/shipments/${encodeURIComponent(awb)}`
    );
    return TmsShipmentSchema.parse(data);
  }

  async checkPincode(pincode: string): Promise<TmsPincodeResponse> {
    const { status, data } = await this.requestJson(
      "GET",
      `/v1/pincodes/${encodeURIComponent(pincode)}`,
      { maxRetriesOverride: 2 }
    );
    void status;
    return TmsPincodeResponseSchema.parse(data);
  }

  // ------------------------------------------------------------------
  // Idempotent Write Endpoints
  // ------------------------------------------------------------------

  async scheduleReattempt(
    awb: string,
    payload: { date: string; slot: "morning" | "afternoon" | "evening"; note: string },
    idempotencyKey: string
  ): Promise<{ data: TmsWriteResponse; httpStatus: number; attempts: number }> {
    const res = await this.requestJson(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/reattempt`,
      { body: payload, idempotencyKey, isWrite: true }
    );
    return {
      data: TmsWriteResponseSchema.parse(res.data),
      httpStatus: res.status,
      attempts: res.attempts,
    };
  }

  async updateAddress(
    awb: string,
    payload: { line1: string; landmark: string; city: string; pincode: string },
    idempotencyKey: string
  ): Promise<{ data: TmsWriteResponse; httpStatus: number; attempts: number }> {
    const res = await this.requestJson(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/address`,
      { body: payload, idempotencyKey, isWrite: true }
    );
    return {
      data: TmsWriteResponseSchema.parse(res.data),
      httpStatus: res.status,
      attempts: res.attempts,
    };
  }

  async switchToPrepaid(
    awb: string,
    idempotencyKey: string
  ): Promise<{ data: TmsWriteResponse; httpStatus: number; attempts: number }> {
    const res = await this.requestJson(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/payment-mode`,
      { body: { mode: "prepaid" }, idempotencyKey, isWrite: true }
    );
    return {
      data: TmsWriteResponseSchema.parse(res.data),
      httpStatus: res.status,
      attempts: res.attempts,
    };
  }

  async confirmRto(
    awb: string,
    payload: { reason: string },
    idempotencyKey: string
  ): Promise<{ data: TmsWriteResponse; httpStatus: number; attempts: number }> {
    const res = await this.requestJson(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/rto`,
      { body: payload, idempotencyKey, isWrite: true }
    );
    return {
      data: TmsWriteResponseSchema.parse(res.data),
      httpStatus: res.status,
      attempts: res.attempts,
    };
  }

  async optOut(
    awb: string,
    idempotencyKey: string
  ): Promise<{ data: TmsWriteResponse; httpStatus: number; attempts: number }> {
    const res = await this.requestJson(
      "POST",
      `/v1/shipments/${encodeURIComponent(awb)}/opt-out`,
      { body: {}, idempotencyKey, isWrite: true }
    );
    return {
      data: TmsWriteResponseSchema.parse(res.data),
      httpStatus: res.status,
      attempts: res.attempts,
    };
  }

  // ------------------------------------------------------------------
  // Webhook & Sandbox Helper Endpoints
  // ------------------------------------------------------------------

  async registerWebhook(url: string): Promise<unknown> {
    const res = await this.requestJson("POST", `/v1/webhooks`, {
      body: { url },
      isWrite: true,
    });
    return res.data;
  }

  async createSandboxNdr(payload: {
    reason_code: string;
    language: "en" | "hi" | "ta";
    customer_name: string;
  }): Promise<TmsNdrEvent> {
    const res = await this.requestJson("POST", `/v1/sandbox/ndr`, {
      body: payload,
      isWrite: true,
    });
    return TmsNdrEventSchema.parse(res.data);
  }
}
