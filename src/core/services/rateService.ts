import { ZodError } from "zod";
import { CarrierRateAdapter } from "../carriers/base/carrier";
import { RateRequest, RateQuote } from "../domain/rate";
import { CarrierError } from "../errors/carrierError";
import { RateRequestSchema } from "../../validation/schemas";

export class RateService {
	constructor(private readonly carriers: CarrierRateAdapter[]) {}

	async shopRates(request: RateRequest): Promise<RateQuote[]> {
		try {
			RateRequestSchema.parse(request);
		} catch (error) {
			if (error instanceof ZodError) {
				throw new CarrierError(
					"VALIDATION_ERROR",
					"RATE_REQUEST_INVALID",
					"Rate request validation failed",
					"SYSTEM",
					undefined,
					error.flatten(),
					false,
				);
			}

			throw error;
		}

		const responses = await Promise.all(
			this.carriers.map((carrier) => carrier.getRates(request)),
		);
		console.log(responses);
		return responses.flat();
	}
}
