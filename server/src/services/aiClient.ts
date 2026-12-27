import type { Env } from "../config/env.js";
import {
  analyzeRequestSchema,
  analyzeResponseSchema,
  parseExtractResponseSchema,
  type AnalyzeRequest,
  type AnalyzeResponse,
  type ParseExtractResponse,
} from "../contracts/aiSchemas.js";
import { AppError } from "../middleware/errorHandler.js";

const PARSE_TIMEOUT_MS = 45_000; // Covers cold model initialization on first upload
const ANALYZE_TIMEOUT_MS = 10_000;

interface AiErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
  };
}

async function parseErrorResponse(res: Response): Promise<{ code: string; message: string }> {
  try {
    const body = (await res.json()) as AiErrorEnvelope;
    return {
      code: body.error?.code ?? `AI_HTTP_${res.status}`,
      message: body.error?.message ?? "AI service rejected the request.",
    };
  } catch {
    return {
      code: `AI_HTTP_${res.status}`,
      message: "AI service returned an unexpected error response.",
    };
  }
}

export class AiServiceClient {
  private readonly baseUrl: string;
  private readonly serviceKey: string;

  constructor(env: Env) {
    this.baseUrl = env.AI_SERVICE_URL.replace(/\/+$/, "");
    this.serviceKey = env.INTERNAL_SERVICE_KEY;
  }

  private headers(requestId: string): Record<string, string> {
    const hdrs: Record<string, string> = {
      "X-Request-Id": requestId,
    };
    if (this.serviceKey) {
      hdrs["X-Internal-Service-Key"] = this.serviceKey;
    }
    return hdrs;
  }

  async parseAndExtract(
    pdfBuffer: Buffer,
    filename: string,
    mimeType: string,
    requestId: string,
  ): Promise<ParseExtractResponse> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(pdfBuffer)], { type: mimeType || "application/pdf" });
    form.append("file", blob, filename || "resume.pdf");

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), PARSE_TIMEOUT_MS);

    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/parse-extract`, {
        method: "POST",
        headers: this.headers(requestId),
        body: form,
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err instanceof Error && err.name === "AbortError";
      throw new AppError(
        503,
        isTimeout ? "AI_SERVICE_TIMEOUT" : "AI_SERVICE_UNAVAILABLE",
        isTimeout
          ? "The analysis service took too long to respond (it may be warming up). Please retry shortly or enter skills manually."
          : "The analysis service is currently unavailable. Please retry shortly or enter skills manually.",
      );
    }
    clearTimeout(timer);

    if (!res.ok) {
      const errInfo = await parseErrorResponse(res);
      if (res.status >= 500) {
        throw new AppError(
          503,
          "AI_SERVICE_UNAVAILABLE",
          "The analysis service encountered an error. Please retry shortly or enter skills manually.",
        );
      }
      throw new AppError(res.status, errInfo.code, errInfo.message);
    }

    const json: unknown = await res.json();
    const parsed = parseExtractResponseSchema.safeParse(json);
    if (!parsed.success) {
      throw new AppError(
        502,
        "AI_CONTRACT_MISMATCH",
        "AI service returned an unexpected response shape.",
      );
    }
    return parsed.data;
  }

  /**
   * Call stateless POST /analyze with 1 safe retry on transient network/502/503/504 errors.
   */
  async analyze(payload: AnalyzeRequest, requestId: string): Promise<AnalyzeResponse> {
    const validatedPayload = analyzeRequestSchema.parse(payload);
    let lastError: AppError | null = null;

    for (let attempt = 0; attempt < 2; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ANALYZE_TIMEOUT_MS);
      let res: Response;
      try {
        res = await fetch(`${this.baseUrl}/analyze`, {
          method: "POST",
          headers: {
            ...this.headers(requestId),
            "Content-Type": "application/json",
          },
          body: JSON.stringify(validatedPayload),
          signal: controller.signal,
        });
      } catch (err) {
        clearTimeout(timer);
        const isTimeout = err instanceof Error && err.name === "AbortError";
        lastError = new AppError(
          503,
          isTimeout ? "AI_SERVICE_TIMEOUT" : "AI_SERVICE_UNAVAILABLE",
          "The analysis service is warming up or temporarily unreachable. Please retry in a moment.",
        );
        continue;
      }
      clearTimeout(timer);

      if (res.status === 502 || res.status === 503 || res.status === 504) {
        lastError = new AppError(
          503,
          "AI_SERVICE_UNAVAILABLE",
          "The analysis service is temporarily unavailable. Please retry in a moment.",
        );
        continue;
      }

      if (!res.ok) {
        const errInfo = await parseErrorResponse(res);
        throw new AppError(res.status, errInfo.code, errInfo.message);
      }

      const json: unknown = await res.json();
      const parsed = analyzeResponseSchema.safeParse(json);
      if (!parsed.success) {
        throw new AppError(
          502,
          "AI_CONTRACT_MISMATCH",
          "AI service returned an unexpected analysis payload.",
        );
      }
      return parsed.data;
    }

    throw (
      lastError ??
      new AppError(503, "AI_SERVICE_UNAVAILABLE", "The analysis service is unavailable.")
    );
  }
}

// ==================== Phase 8 Contract Methods ====================
// Helper exported separately so existing AiServiceClient stays compact.
export async function postToAi<T>(
  baseUrl: string,
  serviceKey: string,
  path: string,
  body: unknown,
  requestId: string,
  timeoutMs = 30_000,
): Promise<T> {
  const url = `${baseUrl.replace(/\/+$/, "")}${path}`;
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Request-Id": requestId,
  };
  if (serviceKey) {
    headers["X-Internal-Service-Key"] = serviceKey;
  }

  let lastError: AppError | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers,
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err instanceof Error && err.name === "AbortError";
      lastError = new AppError(
        503,
        isTimeout ? "AI_SERVICE_TIMEOUT" : "AI_SERVICE_UNAVAILABLE",
        "The analysis service is warming up or temporarily unreachable. Please retry shortly.",
      );
      continue;
    }
    clearTimeout(timer);

    if (res.status === 502 || res.status === 503 || res.status === 504) {
      lastError = new AppError(
        503,
        "AI_SERVICE_UNAVAILABLE",
        "The analysis service is temporarily unavailable. Please retry shortly.",
      );
      continue;
    }

    if (!res.ok) {
      const errInfo = await parseErrorResponse(res);
      throw new AppError(res.status, errInfo.code, errInfo.message);
    }

    return (await res.json()) as T;
  }
  throw lastError ?? new AppError(503, "AI_SERVICE_UNAVAILABLE", "AI service unavailable.");
}
