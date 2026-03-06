import axios, { AxiosError, AxiosInstance } from "axios";

export interface HttpRequestConfig {
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface HttpClient {
  post<TResponse>(
    url: string,
    body: unknown,
    config?: HttpRequestConfig,
  ): Promise<TResponse>;
}

export class HttpClientError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly responseBody?: unknown,
    public readonly isTimeout: boolean = false,
  ) {
    super(message);
    this.name = "HttpClientError";
  }
}

export class AxiosHttpClient implements HttpClient {
  private readonly client: AxiosInstance;

  constructor(defaultTimeoutMs: number) {
    this.client = axios.create({ timeout: defaultTimeoutMs });
  }

  async post<TResponse>(
    url: string,
    body: unknown,
    config: HttpRequestConfig = {},
  ): Promise<TResponse> {
    try {
      const response = await this.client.post<unknown>(url, body, {
        ...(config.headers ? { headers: config.headers } : {}),
        ...(config.timeoutMs ? { timeout: config.timeoutMs } : {}),
      });

      return response.data as TResponse;
    } catch (error) {
      const axiosError = error as AxiosError;

      if (axiosError.code === "ECONNABORTED") {
        throw new HttpClientError("HTTP request timed out", undefined, undefined, true);
      }

      throw new HttpClientError(
        axiosError.message,
        axiosError.response?.status,
        axiosError.response?.data,
        false,
      );
    }
  }
}
