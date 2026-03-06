import { UpsAuthManager } from "../core/carriers/ups/upsAuth";
import { UpsCarrier } from "../core/carriers/ups/upsCarrier";
import { CarrierError } from "../core/errors/carrierError";
import { RateService } from "../core/services/rateService";
import { HttpClient, HttpClientError, HttpRequestConfig } from "../infrastructure/httpClient";
import { RateRequest } from "../core/domain/rate";

const baseRequest: RateRequest = {
  origin: {
    street1: "123 Main St",
    city: "New York",
    state: "NY",
    postalCode: "10001",
    country: "US",
  },
  destination: {
    street1: "456 Broad St",
    city: "Los Angeles",
    state: "CA",
    postalCode: "90001",
    country: "US",
  },
  parcel: {
    weight: 2,
    length: 10,
    width: 10,
    height: 10,
  },
};

class StubHttpClient implements HttpClient {
  readonly postMock = jest.fn<Promise<unknown>, [string, unknown, HttpRequestConfig?]>();

  async post<TResponse>(
    url: string,
    body: unknown,
    config?: HttpRequestConfig,
  ): Promise<TResponse> {
    return (await this.postMock(url, body, config)) as TResponse;
  }
}

describe("UPS integration flow", () => {
  test("builds UPS request payload and normalizes rate response", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({
        access_token: "token-1",
        expires_in: 3600,
      })
      .mockResolvedValueOnce({
        RateResponse: {
          RatedShipment: [
            {
              Service: { Code: "03" },
              TotalCharges: { MonetaryValue: "10.50", CurrencyCode: "USD" },
            },
          ],
        },
      });

    const auth = new UpsAuthManager(http, {
      baseUrl: "https://ups.test",
      clientId: "id",
      clientSecret: "secret",
      timeoutMs: 5000,
    });
    const carrier = new UpsCarrier(http, auth, {
      baseUrl: "https://ups.test",
      timeoutMs: 5000,
    });
    const service = new RateService([carrier]);

    const rates = await service.shopRates({ ...baseRequest, serviceLevel: "03" });

    expect(rates).toEqual([
      {
        carrier: "UPS",
        service: "03",
        amount: 10.5,
        currency: "USD",
        deliveryDays: undefined,
      },
    ]);

    const secondCall = http.postMock.mock.calls[1];
    expect(secondCall).toBeDefined();
    expect(secondCall![0]).toBe("https://ups.test/api/rating/v1/rate");
    const payload = secondCall![1] as Record<string, unknown>;
    expect((payload.RateRequest as any).Shipment.Service).toEqual({ Code: "03" });
    expect((payload.RateRequest as any).Shipment.Package.PackageWeight.Weight).toBe("2");
  });

  test("reuses token and refreshes on expiry", async () => {
    let nowMs = 1_000;
    const now = () => nowMs;

    const http = new StubHttpClient();
    http.postMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/oauth/token")) {
        const tokenNumber = http.postMock.mock.calls.filter((x) => String(x[0]).includes("oauth/token")).length;
        return { access_token: `token-${tokenNumber}`, expires_in: 60 };
      }

      return {
        RateResponse: {
          RatedShipment: {
            Service: { Code: "03" },
            TotalCharges: { MonetaryValue: "12.00", CurrencyCode: "USD" },
          },
        },
      };
    });

    const auth = new UpsAuthManager(
      http,
      {
        baseUrl: "https://ups.test",
        clientId: "id",
        clientSecret: "secret",
        timeoutMs: 5000,
      },
      now,
    );
    const carrier = new UpsCarrier(http, auth, {
      baseUrl: "https://ups.test",
      timeoutMs: 5000,
    });

    await carrier.getRates(baseRequest);
    nowMs += 10_000;
    await carrier.getRates(baseRequest);

    const authCallsAfterReuse = http.postMock.mock.calls.filter((call) => String(call[0]).includes("oauth/token")).length;
    expect(authCallsAfterReuse).toBe(1);

    nowMs += 70_000;
    await carrier.getRates(baseRequest);

    const authCallsAfterRefresh = http.postMock.mock.calls.filter((call) => String(call[0]).includes("oauth/token")).length;
    expect(authCallsAfterRefresh).toBe(2);
  });

  test("maps 429 as structured rate limit error", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "token", expires_in: 3600 })
      .mockRejectedValueOnce(new HttpClientError("rate limited", 429, { message: "slow down" }));

    const auth = new UpsAuthManager(http, {
      baseUrl: "https://ups.test",
      clientId: "id",
      clientSecret: "secret",
      timeoutMs: 5000,
    });
    const carrier = new UpsCarrier(http, auth, {
      baseUrl: "https://ups.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "RATE_LIMITED",
      code: "UPS_RATE_LIMITED",
      statusCode: 429,
    });
  });

  test("fails with malformed response error for invalid UPS payload", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "token", expires_in: 3600 })
      .mockResolvedValueOnce({ notRateResponse: true });

    const auth = new UpsAuthManager(http, {
      baseUrl: "https://ups.test",
      clientId: "id",
      clientSecret: "secret",
      timeoutMs: 5000,
    });
    const carrier = new UpsCarrier(http, auth, {
      baseUrl: "https://ups.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "MALFORMED_RESPONSE",
      code: "UPS_RATE_BAD_PAYLOAD",
    });
  });

  test("maps timeout into structured timeout error", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "token", expires_in: 3600 })
      .mockRejectedValueOnce(new HttpClientError("timeout", undefined, undefined, true));

    const auth = new UpsAuthManager(http, {
      baseUrl: "https://ups.test",
      clientId: "id",
      clientSecret: "secret",
      timeoutMs: 5000,
    });
    const carrier = new UpsCarrier(http, auth, {
      baseUrl: "https://ups.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "TIMEOUT_ERROR",
      code: "UPS_RATE_TIMEOUT",
      retryable: true,
    });
  });
});
