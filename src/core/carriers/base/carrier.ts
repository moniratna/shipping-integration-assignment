import { RateRequest, RateQuote } from "../../domain/rate";

export interface CarrierRateAdapter {
  readonly carrierId: string;
  getRates(request: RateRequest): Promise<RateQuote[]>;
}
