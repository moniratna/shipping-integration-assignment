import { CarrierRateAdapter } from "../base/carrier";
import { RateRequest, RateQuote } from "../../domain/rate";
import { CarrierError } from "../../errors/carrierError";
import { HttpClient, HttpClientError } from "../../../infrastructure/httpClient";
import { mapToUpsRequest, mapUpsResponse } from "./upsMapper";
import { UpsAuthManager } from "./upsAuth";

interface UpsCarrierConfig {
  baseUrl: string;
  timeoutMs: number;
}

export class UpsCarrier implements CarrierRateAdapter {
  readonly carrierId = "UPS";

  constructor(
    private readonly http: HttpClient,
    private readonly auth: UpsAuthManager,
    private readonly config: UpsCarrierConfig,
  ) {}

  async getRates(request: RateRequest): Promise<RateQuote[]> {
    const token = await this.auth.getToken();
    const payload = mapToUpsRequest(request);

    try {
      const response = await this.http.post<unknown>(
        `${this.config.baseUrl}/api/rating/v1/rate`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          timeoutMs: this.config.timeoutMs,
        },
      );

      return mapUpsResponse(response);
    } catch (error) {
      if (error instanceof CarrierError) {
        throw error;
      }

      if (error instanceof HttpClientError) {
        if (error.isTimeout) {
          throw new CarrierError(
            "TIMEOUT_ERROR",
            "UPS_RATE_TIMEOUT",
            "UPS rating request timed out",
            "UPS",
            undefined,
            undefined,
            true,
          );
        }

        if (error.statusCode === 429) {
          throw new CarrierError(
            "RATE_LIMITED",
            "UPS_RATE_LIMITED",
            "UPS rate limit exceeded",
            "UPS",
            error.statusCode,
            error.responseBody,
            true,
          );
        }

        if (error.statusCode === 401 || error.statusCode === 403) {
          throw new CarrierError(
            "AUTH_ERROR",
            "UPS_AUTH_UNAUTHORIZED",
            "UPS rejected auth credentials",
            "UPS",
            error.statusCode,
            error.responseBody,
            false,
          );
        }

        throw new CarrierError(
          "UPSTREAM_ERROR",
          "UPS_RATE_HTTP_ERROR",
          "UPS rating request failed",
          "UPS",
          error.statusCode,
          error.responseBody,
          error.statusCode ? error.statusCode >= 500 : true,
        );
      }

      throw new CarrierError(
        "NETWORK_ERROR",
        "UPS_RATE_UNKNOWN_ERROR",
        "Unexpected UPS rating failure",
        "UPS",
        undefined,
        error,
        true,
      );
    }
  }
}
