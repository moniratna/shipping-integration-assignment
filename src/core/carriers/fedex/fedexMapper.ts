import { z } from "zod";
import { RateRequest, RateQuote } from "../../domain/rate";
import { CarrierError } from "../../errors/carrierError";

const FedexMoneySchema = z.object({
  amount: z.number(),
  currency: z.string().length(3),
});

const FedexRatedShipmentDetailSchema = z.object({
  totalNetCharge: FedexMoneySchema.optional(),
  shipmentRateDetail: z
    .object({
      totalNetCharge: FedexMoneySchema,
    })
    .optional(),
});

const FedexRateReplyDetailSchema = z.object({
  serviceType: z.string(),
  ratedShipmentDetails: z.array(FedexRatedShipmentDetailSchema).min(1),
});

const FedexRateResponseSchema = z.object({
  output: z.object({
    rateReplyDetails: z.array(FedexRateReplyDetailSchema),
  }),
});

export function mapToFedexRequest(request: RateRequest): Record<string, unknown> {
  const requestedShipment: Record<string, unknown> = {
    shipper: {
      address: {
        postalCode: request.origin.postalCode,
        countryCode: request.origin.country,
      },
    },
    recipient: {
      address: {
        postalCode: request.destination.postalCode,
        countryCode: request.destination.country,
      },
    },
    pickupType: "DROPOFF_AT_FEDEX_LOCATION",
    rateRequestType: ["ACCOUNT"],
    requestedPackageLineItems: [
      {
        weight: {
          units: "LB",
          value: request.parcel.weight,
        },
        dimensions: {
          units: "IN",
          length: request.parcel.length,
          width: request.parcel.width,
          height: request.parcel.height,
        },
      },
    ],
  };

  if (request.serviceLevel) {
    requestedShipment.serviceType = request.serviceLevel;
  }

  return { requestedShipment };
}

export function mapFedexResponse(payload: unknown): RateQuote[] {
  const parsed = FedexRateResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new CarrierError(
      "MALFORMED_RESPONSE",
      "FEDEX_RATE_BAD_PAYLOAD",
      "FedEx rating response payload was malformed",
      "FEDEX",
      undefined,
      parsed.error.flatten(),
    );
  }

  return parsed.data.output.rateReplyDetails.map((detail) => {
    const firstRated = detail.ratedShipmentDetails[0];
    if (!firstRated) {
      throw new CarrierError(
        "MALFORMED_RESPONSE",
        "FEDEX_RATE_MISSING_DETAIL",
        "FedEx rating response did not include rated shipment details",
        "FEDEX",
      );
    }

    const charge = firstRated.totalNetCharge ?? firstRated.shipmentRateDetail?.totalNetCharge;

    if (!charge) {
      throw new CarrierError(
        "MALFORMED_RESPONSE",
        "FEDEX_RATE_MISSING_CHARGE",
        "FedEx rating response did not include total net charge",
        "FEDEX",
      );
    }

    return {
      carrier: "FEDEX",
      service: detail.serviceType,
      amount: charge.amount,
      currency: charge.currency,
    };
  });
}
