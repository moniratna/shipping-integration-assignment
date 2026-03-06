import { createServer, IncomingMessage, ServerResponse } from "node:http";
import { CarrierRateAdapter } from "../src/core/carriers/base/carrier";
import { FedexAuthManager } from "../src/core/carriers/fedex/fedexAuth";
import { FedexCarrier } from "../src/core/carriers/fedex/fedexCarrier";
import { UpsAuthManager } from "../src/core/carriers/ups/upsAuth";
import { UpsCarrier } from "../src/core/carriers/ups/upsCarrier";
import { CarrierError } from "../src/core/errors/carrierError";
import { RateService } from "../src/core/services/rateService";
import {
	AxiosHttpClient,
	HttpClient,
	HttpClientError,
} from "../src/infrastructure/httpClient";

const PORT = Number(process.env.PORT ?? 8080);
const API_USE_STUBS = process.env.API_USE_STUBS !== "false";
const HTTP_TIMEOUT_MS = Number(process.env.HTTP_TIMEOUT_MS ?? 10000);

class StubHttpClient implements HttpClient {
	async post<TResponse>(url: string): Promise<TResponse> {
		if (url.includes("/security/v1/oauth/token")) {
			return { access_token: "ups-mock-token", expires_in: 3600 } as TResponse;
		}

		if (url.includes("/api/rating/v1/rate")) {
			return {
				RateResponse: {
					RatedShipment: [
						{
							Service: { Code: "03" },
							TotalCharges: { MonetaryValue: "10.50", CurrencyCode: "USD" },
						},
						{
							Service: { Code: "02" },
							TotalCharges: { MonetaryValue: "25.20", CurrencyCode: "USD" },
						},
					],
				},
			} as TResponse;
		}

		if (url.endsWith("/oauth/token")) {
			return {
				access_token: "fedex-mock-token",
				expires_in: 3600,
			} as TResponse;
		}

		if (url.includes("/rate/v1/rates/quotes")) {
			return {
				output: {
					rateReplyDetails: [
						{
							serviceType: "FEDEX_GROUND",
							ratedShipmentDetails: [
								{
									shipmentRateDetail: {
										totalNetCharge: { amount: 14.75, currency: "USD" },
									},
								},
							],
						},
						{
							serviceType: "FEDEX_2_DAY",
							ratedShipmentDetails: [
								{
									totalNetCharge: { amount: 22.1, currency: "USD" },
								},
							],
						},
					],
				},
			} as TResponse;
		}

		throw new HttpClientError(`No stub configured for URL: ${url}`);
	}
}

async function parseJson(req: IncomingMessage): Promise<unknown> {
	const chunks: Buffer[] = [];

	for await (const chunk of req) {
		chunks.push(Buffer.from(chunk));
	}

	if (chunks.length === 0) {
		return {};
	}

	const body = Buffer.concat(chunks).toString("utf8");
	return JSON.parse(body);
}

function json(res: ServerResponse, status: number, payload: unknown): void {
	res.statusCode = status;
	res.setHeader("Content-Type", "application/json");
	res.setHeader("Access-Control-Allow-Origin", "*");
	res.end(JSON.stringify(payload, null, 2));
}

function buildCarriers(carrierIds: string[]): CarrierRateAdapter[] {
	const http = API_USE_STUBS
		? new StubHttpClient()
		: new AxiosHttpClient(HTTP_TIMEOUT_MS);
	const carriers: CarrierRateAdapter[] = [];

	if (carrierIds.includes("UPS")) {
		if (
			!API_USE_STUBS &&
			(!process.env.UPS_BASE_URL ||
				!process.env.UPS_CLIENT_ID ||
				!process.env.UPS_CLIENT_SECRET)
		) {
			throw new CarrierError(
				"VALIDATION_ERROR",
				"UPS_CONFIG_MISSING",
				"UPS env vars are required in live mode",
				"UPS",
			);
		}

		const upsAuth = new UpsAuthManager(http, {
			baseUrl: process.env.UPS_BASE_URL ?? "https://onlinetools.ups.com",
			clientId: process.env.UPS_CLIENT_ID ?? "mock-ups-id",
			clientSecret: process.env.UPS_CLIENT_SECRET ?? "mock-ups-secret",
			timeoutMs: HTTP_TIMEOUT_MS,
		});

		carriers.push(
			new UpsCarrier(http, upsAuth, {
				baseUrl: process.env.UPS_BASE_URL ?? "https://onlinetools.ups.com",
				timeoutMs: HTTP_TIMEOUT_MS,
			}),
		);
	}

	if (carrierIds.includes("FEDEX")) {
		if (
			!API_USE_STUBS &&
			(!process.env.FEDEX_BASE_URL ||
				!process.env.FEDEX_CLIENT_ID ||
				!process.env.FEDEX_CLIENT_SECRET)
		) {
			throw new CarrierError(
				"VALIDATION_ERROR",
				"FEDEX_CONFIG_MISSING",
				"FedEx env vars are required in live mode",
				"FEDEX",
			);
		}

		const fedexAuth = new FedexAuthManager(http, {
			baseUrl: process.env.FEDEX_BASE_URL ?? "https://apis.fedex.com",
			clientId: process.env.FEDEX_CLIENT_ID ?? "mock-fedex-id",
			clientSecret: process.env.FEDEX_CLIENT_SECRET ?? "mock-fedex-secret",
			timeoutMs: HTTP_TIMEOUT_MS,
		});

		carriers.push(
			new FedexCarrier(http, fedexAuth, {
				baseUrl: process.env.FEDEX_BASE_URL ?? "https://apis.fedex.com",
				timeoutMs: HTTP_TIMEOUT_MS,
			}),
		);
	}

	return carriers;
}

const server = createServer(async (req, res) => {
	if (req.method === "OPTIONS") {
		res.statusCode = 204;
		res.setHeader("Access-Control-Allow-Origin", "*");
		res.setHeader("Access-Control-Allow-Methods", "POST,GET,OPTIONS");
		res.setHeader("Access-Control-Allow-Headers", "Content-Type");
		res.end();
		return;
	}

	if (req.method === "GET" && req.url === "/health") {
		json(res, 200, { ok: true, mode: API_USE_STUBS ? "stub" : "live" });
		return;
	}

	if (req.method === "POST" && req.url === "/api/v1/rates/quote") {
		try {
			const body = (await parseJson(req)) as Record<string, unknown>;
			const carriers = Array.isArray(body.carriers)
				? (body.carriers.filter((v) => typeof v === "string") as string[])
				: ["UPS", "FEDEX"];

			const adapterList = buildCarriers(carriers);
			if (adapterList.length === 0) {
				json(res, 400, {
					error: {
						type: "VALIDATION_ERROR",
						code: "NO_CARRIERS_SELECTED",
						message: "Provide at least one carrier in carriers[]",
					},
				});
				return;
			}

			const service = new RateService(adapterList);
			const result = await service.shopRates(body as any);

			json(res, 200, {
				mode: API_USE_STUBS ? "stub" : "live",
				requestedCarriers: carriers,
				quotes: result,
			});
			return;
		} catch (error) {
			if (error instanceof SyntaxError) {
				json(res, 400, {
					error: {
						type: "VALIDATION_ERROR",
						code: "INVALID_JSON",
						message: "Request body must be valid JSON",
					},
				});
				return;
			}

			if (error instanceof CarrierError) {
				json(res, 400, {
					error: {
						type: error.type,
						code: error.code,
						message: error.message,
						carrier: error.carrier,
						statusCode: error.statusCode,
						retryable: error.retryable,
						details: error.details,
					},
				});
				return;
			}

			json(res, 500, {
				error: {
					type: "INTERNAL_ERROR",
					code: "UNEXPECTED",
					message: "Unexpected server error",
				},
			});
		}

		return;
	}

	json(res, 404, {
		error: {
			type: "NOT_FOUND",
			code: "ROUTE_NOT_FOUND",
			message: "Route not found",
		},
	});
});

server.listen(PORT, () => {
	console.log(`Postman API listening on http://localhost:${PORT}`);
	console.log(`Mode: ${API_USE_STUBS ? "stub" : "live"}`);
	console.log("POST /api/v1/rates/quote");
});
