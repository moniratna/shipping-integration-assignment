import { FedexAuthManager } from "../core/carriers/fedex/fedexAuth";
import { FedexCarrier } from "../core/carriers/fedex/fedexCarrier";
import { CarrierError } from "../core/errors/carrierError";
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

describe("FedEx integration flow", () => {
  test("builds FedEx request payload and normalizes rate response", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({
        access_token: "fdx-token-1",
        expires_in: 3600,
      })
      .mockResolvedValueOnce({
        output: {
          rateReplyDetails: [
            {
              serviceType: "FEDEX_GROUND",
              ratedShipmentDetails: [
                {
                  shipmentRateDetail: {
                    totalNetCharge: {
                      amount: 14.75,
                      currency: "USD",
                    },
                  },
                },
              ],
            },
          ],
        },
      });

    const auth = new FedexAuthManager(http, {
      baseUrl: "https://fedex.test",
      clientId: "fdx-id",
      clientSecret: "fdx-secret",
      timeoutMs: 5000,
    });
    const carrier = new FedexCarrier(http, auth, {
      baseUrl: "https://fedex.test",
      timeoutMs: 5000,
    });

    const rates = await carrier.getRates({ ...baseRequest, serviceLevel: "FEDEX_GROUND" });

    expect(rates).toEqual([
      {
        carrier: "FEDEX",
        service: "FEDEX_GROUND",
        amount: 14.75,
        currency: "USD",
      },
    ]);

    const authCall = http.postMock.mock.calls[0];
    expect(authCall![0]).toBe("https://fedex.test/oauth/token");
    expect(String(authCall![1])).toContain("grant_type=client_credentials");
    expect(String(authCall![1])).toContain("client_id=fdx-id");

    const rateCall = http.postMock.mock.calls[1];
    expect(rateCall).toBeDefined();
    expect(rateCall![0]).toBe("https://fedex.test/rate/v1/rates/quotes");
    const payload = rateCall![1] as Record<string, any>;
    expect(payload.requestedShipment.serviceType).toBe("FEDEX_GROUND");
    expect(payload.requestedShipment.requestedPackageLineItems[0].weight.value).toBe(2);
  });

  test("reuses token and refreshes when expired", async () => {
    let nowMs = 1_000;
    const now = () => nowMs;

    const http = new StubHttpClient();
    http.postMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/oauth/token")) {
        const tokenNumber = http.postMock.mock.calls.filter((x) => String(x[0]).includes("/oauth/token")).length;
        return { access_token: `fdx-token-${tokenNumber}`, expires_in: 60 };
      }

      return {
        output: {
          rateReplyDetails: [
            {
              serviceType: "FEDEX_2_DAY",
              ratedShipmentDetails: [
                {
                  totalNetCharge: { amount: 20.1, currency: "USD" },
                },
              ],
            },
          ],
        },
      };
    });

    const auth = new FedexAuthManager(
      http,
      {
        baseUrl: "https://fedex.test",
        clientId: "fdx-id",
        clientSecret: "fdx-secret",
        timeoutMs: 5000,
      },
      now,
    );
    const carrier = new FedexCarrier(http, auth, {
      baseUrl: "https://fedex.test",
      timeoutMs: 5000,
    });

    await carrier.getRates(baseRequest);
    nowMs += 10_000;
    await carrier.getRates(baseRequest);

    const authCallsAfterReuse = http.postMock.mock.calls.filter((call) => String(call[0]).includes("/oauth/token")).length;
    expect(authCallsAfterReuse).toBe(1);

    nowMs += 35_000;
    await carrier.getRates(baseRequest);

    const authCallsAfterRefresh = http.postMock.mock.calls.filter((call) => String(call[0]).includes("/oauth/token")).length;
    expect(authCallsAfterRefresh).toBe(2);
  });

  test("maps 429 as structured rate limit error", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "fdx-token", expires_in: 3600 })
      .mockRejectedValueOnce(new HttpClientError("rate limited", 429, { message: "slow down" }));

    const auth = new FedexAuthManager(http, {
      baseUrl: "https://fedex.test",
      clientId: "fdx-id",
      clientSecret: "fdx-secret",
      timeoutMs: 5000,
    });
    const carrier = new FedexCarrier(http, auth, {
      baseUrl: "https://fedex.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "RATE_LIMITED",
      code: "FEDEX_RATE_LIMITED",
      statusCode: 429,
    });
  });

  test("fails with malformed response error for invalid FedEx payload", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "fdx-token", expires_in: 3600 })
      .mockResolvedValueOnce({ output: { unexpected: [] } });

    const auth = new FedexAuthManager(http, {
      baseUrl: "https://fedex.test",
      clientId: "fdx-id",
      clientSecret: "fdx-secret",
      timeoutMs: 5000,
    });
    const carrier = new FedexCarrier(http, auth, {
      baseUrl: "https://fedex.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "MALFORMED_RESPONSE",
      code: "FEDEX_RATE_BAD_PAYLOAD",
    });
  });

  test("maps timeout into structured timeout error", async () => {
    const http = new StubHttpClient();
    http.postMock
      .mockResolvedValueOnce({ access_token: "fdx-token", expires_in: 3600 })
      .mockRejectedValueOnce(new HttpClientError("timeout", undefined, undefined, true));

    const auth = new FedexAuthManager(http, {
      baseUrl: "https://fedex.test",
      clientId: "fdx-id",
      clientSecret: "fdx-secret",
      timeoutMs: 5000,
    });
    const carrier = new FedexCarrier(http, auth, {
      baseUrl: "https://fedex.test",
      timeoutMs: 5000,
    });

    await expect(carrier.getRates(baseRequest)).rejects.toMatchObject<Partial<CarrierError>>({
      type: "TIMEOUT_ERROR",
      code: "FEDEX_RATE_TIMEOUT",
      retryable: true,
    });
  });
});
