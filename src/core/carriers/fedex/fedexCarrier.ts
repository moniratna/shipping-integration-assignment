import { CarrierRateAdapter } from "../base/carrier";
import { RateRequest, RateQuote } from "../../domain/rate";
import { CarrierError } from "../../errors/carrierError";
import { HttpClient, HttpClientError } from "../../../infrastructure/httpClient";
import { FedexAuthManager } from "./fedexAuth";
import { mapFedexResponse, mapToFedexRequest } from "./fedexMapper";

interface FedexCarrierConfig {
  baseUrl: string;
  timeoutMs: number;
}

export class FedexCarrier implements CarrierRateAdapter {
  readonly carrierId = "FEDEX";

  constructor(
    private readonly http: HttpClient,
    private readonly auth: FedexAuthManager,
    private readonly config: FedexCarrierConfig,
  ) {}

  async getRates(request: RateRequest): Promise<RateQuote[]> {
    const token = await this.auth.getToken();
    const payload = mapToFedexRequest(request);

    try {
      const raw = await this.http.post<unknown>(
        `${this.config.baseUrl}/rate/v1/rates/quotes`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
          },
          timeoutMs: this.config.timeoutMs,
        },
      );

      return mapFedexResponse(raw);
    } catch (error) {
      if (error instanceof CarrierError) {
        throw error;
      }

      if (error instanceof HttpClientError) {
        if (error.isTimeout) {
          throw new CarrierError(
            "TIMEOUT_ERROR",
            "FEDEX_RATE_TIMEOUT",
            "FedEx rating request timed out",
            "FEDEX",
            undefined,
            undefined,
            true,
          );
        }

        if (error.statusCode === 429) {
          throw new CarrierError(
            "RATE_LIMITED",
            "FEDEX_RATE_LIMITED",
            "FedEx rate limit exceeded",
            "FEDEX",
            error.statusCode,
            error.responseBody,
            true,
          );
        }

        if (error.statusCode === 401 || error.statusCode === 403) {
          throw new CarrierError(
            "AUTH_ERROR",
            "FEDEX_AUTH_UNAUTHORIZED",
            "FedEx rejected auth credentials",
            "FEDEX",
            error.statusCode,
            error.responseBody,
            false,
          );
        }

        throw new CarrierError(
          "UPSTREAM_ERROR",
          "FEDEX_RATE_HTTP_ERROR",
          "FedEx rating request failed",
          "FEDEX",
          error.statusCode,
          error.responseBody,
          error.statusCode ? error.statusCode >= 500 : true,
        );
      }

      throw new CarrierError(
        "NETWORK_ERROR",
        "FEDEX_RATE_UNKNOWN_ERROR",
        "Unexpected FedEx rating failure",
        "FEDEX",
        undefined,
        error,
        true,
      );
    }
  }
}
