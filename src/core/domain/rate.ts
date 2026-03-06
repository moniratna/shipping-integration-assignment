import { Address } from "./address";
import { Parcel } from "./package";

export type CarrierId = "UPS" | "FEDEX" | "USPS" | "DHL";

export interface RateRequest {
  origin: Address;
  destination: Address;
  parcel: Parcel;
  serviceLevel?: string;
}

export interface RateQuote {
  carrier: CarrierId;
  service: string;
  amount: number;
  currency: string;
  deliveryDays?: number;
}
