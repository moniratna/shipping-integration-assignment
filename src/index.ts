import { loadEnv } from "./config/env";
import { FedexAuthManager } from "./core/carriers/fedex/fedexAuth";
import { FedexCarrier } from "./core/carriers/fedex/fedexCarrier";
import { CarrierRateAdapter } from "./core/carriers/base/carrier";
import { UpsAuthManager } from "./core/carriers/ups/upsAuth";
import { UpsCarrier } from "./core/carriers/ups/upsCarrier";
import { RateService } from "./core/services/rateService";
import { AxiosHttpClient } from "./infrastructure/httpClient";

async function run(): Promise<void> {
  const env = loadEnv();
  const http = new AxiosHttpClient(env.HTTP_TIMEOUT_MS);
  const upsAuth = new UpsAuthManager(http, {
    baseUrl: env.UPS_BASE_URL,
    clientId: env.UPS_CLIENT_ID,
    clientSecret: env.UPS_CLIENT_SECRET,
    timeoutMs: env.HTTP_TIMEOUT_MS,
  });

  const upsCarrier = new UpsCarrier(http, upsAuth, {
    baseUrl: env.UPS_BASE_URL,
    timeoutMs: env.HTTP_TIMEOUT_MS,
  });

  const carriers: CarrierRateAdapter[] = [upsCarrier];

  if (env.FEDEX_BASE_URL && env.FEDEX_CLIENT_ID && env.FEDEX_CLIENT_SECRET) {
    const fedexAuth = new FedexAuthManager(http, {
      baseUrl: env.FEDEX_BASE_URL,
      clientId: env.FEDEX_CLIENT_ID,
      clientSecret: env.FEDEX_CLIENT_SECRET,
      timeoutMs: env.HTTP_TIMEOUT_MS,
    });

    carriers.push(
      new FedexCarrier(http, fedexAuth, {
        baseUrl: env.FEDEX_BASE_URL,
        timeoutMs: env.HTTP_TIMEOUT_MS,
      }),
    );
  }

  const service = new RateService(carriers);

  const rates = await service.shopRates({
    origin: {
      street1: "123 Example St",
      city: "New York",
      state: "NY",
      postalCode: "10001",
      country: "US",
    },
    destination: {
      street1: "456 Destination Ave",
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
  });

  console.log(rates);
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
