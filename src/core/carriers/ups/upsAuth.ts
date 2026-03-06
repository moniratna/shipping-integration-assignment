import { z } from "zod";
import { CarrierError } from "../../errors/carrierError";
import { HttpClient, HttpClientError } from "../../../infrastructure/httpClient";

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  token_type: z.string().optional(),
  expires_in: z.number().int().positive(),
});

interface UpsAuthConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  timeoutMs: number;
}

interface CachedToken {
  token: string;
  expiresAtMs: number;
}

export class UpsAuthManager {
  private cached: CachedToken | null = null;
  private inFlight: Promise<string> | null = null;

  constructor(
    private readonly http: HttpClient,
    private readonly config: UpsAuthConfig,
    private readonly now: () => number = () => Date.now(),
  ) {}

  async getToken(): Promise<string> {
    if (this.cached && this.now() < this.cached.expiresAtMs) {
      return this.cached.token;
    }

    if (this.inFlight) {
      return this.inFlight;
    }

    this.inFlight = this.fetchToken();

    try {
      return await this.inFlight;
    } finally {
      this.inFlight = null;
    }
  }

  private async fetchToken(): Promise<string> {
    const basic = Buffer.from(
      `${this.config.clientId}:${this.config.clientSecret}`,
      "utf8",
    ).toString("base64");

    try {
      const raw = await this.http.post<unknown>(
        `${this.config.baseUrl}/security/v1/oauth/token`,
        "grant_type=client_credentials",
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: `Basic ${basic}`,
          },
          timeoutMs: this.config.timeoutMs,
        },
      );

      const parsed = TokenResponseSchema.parse(raw);
      const expirySkewMs = 30_000;
      this.cached = {
        token: parsed.access_token,
        expiresAtMs: this.now() + parsed.expires_in * 1000 - expirySkewMs,
      };

      return parsed.access_token;
    } catch (error) {
      if (error instanceof HttpClientError) {
        if (error.isTimeout) {
          throw new CarrierError(
            "TIMEOUT_ERROR",
            "UPS_AUTH_TIMEOUT",
            "UPS auth request timed out",
            "UPS",
            undefined,
            undefined,
            true,
          );
        }

        throw new CarrierError(
          "AUTH_ERROR",
          "UPS_AUTH_FAILED",
          "UPS auth request failed",
          "UPS",
          error.statusCode,
          error.responseBody,
          error.statusCode ? error.statusCode >= 500 : true,
        );
      }

      throw new CarrierError(
        "MALFORMED_RESPONSE",
        "UPS_AUTH_BAD_PAYLOAD",
        "UPS auth response payload was malformed",
        "UPS",
      );
    }
  }
}
