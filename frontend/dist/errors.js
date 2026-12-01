// 統一的 API 錯誤物件，格式與處理規則見 docs/api-errors.md。
// status 為 HTTP 狀態碼；前端自行產生的錯誤（網路、逾時、格式、程式錯誤）為 0。
import { t, hasMessage } from "./i18n.js";

// 依狀態碼的預設訊息（後端沒回規範格式時使用），文字在 locales/ 的 http
export function fallbackMessage(status) {
  return hasMessage(`http.${status}`) ? t(`http.${status}`) : t("http.other");
}
// 錯誤代碼的翻譯；字典沒有這個代碼時回傳 null，改用後端原本的 message
export const codeMessage = (code) =>
  code && hasMessage(`errors.${code}`) ? t(`errors.${code}`) : null;

export class ApiError extends Error {
  constructor({
    status = 0,
    code,
    message,
    details = null,
    requestId = null,
    retryAfter = null,
  }) {
    super(message || fallbackMessage(status));
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.requestId = requestId;
    this.retryAfter = retryAfter;
  }
  // 重試可能有不同結果：網路／前端錯誤、429、5xx
  get retryable() {
    return this.status === 0 || this.status === 429 || this.status >= 500;
  }
}

export const invalidResponse = (message = t("invalid.data")) =>
  new ApiError({ code: "INVALID_RESPONSE", message });

// fetch 或讀取內容時被中斷：逾時或連線失敗
export function networkError(cause) {
  return cause?.name === "TimeoutError"
    ? new ApiError({ code: "TIMEOUT", message: t("errors.TIMEOUT") })
    : new ApiError({ code: "NETWORK_ERROR", message: t("errors.NETWORK_ERROR") });
}

// 任何錯誤轉成 ApiError；非預期的程式錯誤不把原文顯示給使用者
export function toApiError(error) {
  if (error instanceof ApiError) return error;
  console.error(error);
  return new ApiError({
    code: "CLIENT_ERROR",
    message: t("errors.CLIENT_ERROR"),
  });
}

export function parseRetryAfter(value) {
  if (!value || !value.trim()) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds)) return seconds > 0 ? Math.ceil(seconds) : null;
  const at = Date.parse(value);
  if (Number.isNaN(at)) return null;
  const left = Math.ceil((at - Date.now()) / 1000);
  return left > 0 ? left : null;
}

const text = (value, max) =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;

// 非 2xx 回應：符合規範的 { error: { code, message } } 採用其 code，訊息依 code 翻成目前語言
// （字典沒有的新代碼才顯示後端的 message）；不符合規範則依狀態碼給預設訊息
export async function errorFromResponse(response) {
  const header = (name) => response.headers?.get?.(name) ?? null;
  let body = null;
  try {
    body = await response.json();
  } catch {
    // 非 JSON（純文字、空內容）：使用預設訊息
  }
  const info = body && typeof body === "object" ? body.error : null;
  const code = text(info?.code, 64);
  const message = text(info?.message, 200);
  const valid = Boolean(code && message);
  const details =
    valid &&
    info.details &&
    typeof info.details === "object" &&
    !Array.isArray(info.details)
      ? info.details
      : null;
  return new ApiError({
    status: response.status,
    code: valid ? code : `HTTP_${response.status}`,
    message: valid ? (codeMessage(code) ?? message) : fallbackMessage(response.status),
    details,
    requestId:
      (valid && text(info.request_id, 100)) || text(header("X-Request-Id"), 100),
    retryAfter: parseRetryAfter(header("Retry-After")),
  });
}
