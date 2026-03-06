import { z } from "zod";

const AddressSchema = z.object({
  name: z.string().min(1).optional(),
  street1: z.string().min(1),
  city: z.string().min(1),
  state: z.string().min(1),
  postalCode: z.string().min(1),
  country: z.string().length(2),
});

const ParcelSchema = z.object({
  weight: z.number().positive(),
  length: z.number().positive(),
  width: z.number().positive(),
  height: z.number().positive(),
});

export const RateRequestSchema = z.object({
  origin: AddressSchema,
  destination: AddressSchema,
  parcel: ParcelSchema,
  serviceLevel: z.string().min(1).optional(),
});

export const RateQuoteSchema = z.object({
  carrier: z.enum(["UPS", "FEDEX", "USPS", "DHL"]),
  service: z.string().min(1),
  amount: z.number().nonnegative(),
  currency: z.string().length(3),
  deliveryDays: z.number().int().positive().optional(),
});

export type RateRequestInput = z.infer<typeof RateRequestSchema>;
