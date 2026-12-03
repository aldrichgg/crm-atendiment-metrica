/** Envelope padronizado de respostas do gateway (Edge Function → n8n). */
export interface ApiError {
  code: string;
  message: string;
  trace_id?: string;
}

export type ApiResponse<T> =
  | { success: true; data: T; error: null }
  | { success: false; data: null; error: ApiError };

export const ok = <T,>(data: T): ApiResponse<T> => ({ success: true, data, error: null });
export const fail = (code: string, message: string, trace_id?: string): ApiResponse<never> => ({
  success: false,
  data: null,
  error: { code, message, trace_id },
});

export class GatewayError extends Error {
  constructor(
    public code: string,
    message: string,
    public trace_id?: string,
  ) {
    super(message);
  }
}
