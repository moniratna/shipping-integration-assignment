import { z } from "zod";
import { RateRequest, RateQuote } from "../../domain/rate";
import { CarrierError } from "../../errors/carrierError";

const UpsRatedShipmentSchema = z.object({
  Service: z.object({
    Code: z.string(),
  }),
  TotalCharges: z.object({
    MonetaryValue: z.string(),
    CurrencyCode: z.string().length(3),
  }),
  GuaranteedDelivery: z
    .object({
      BusinessDaysInTransit: z.string().optional(),
    })
    .optional(),
});

const UpsRateResponseSchema = z.object({
  RateResponse: z.object({
    RatedShipment: z.union([UpsRatedShipmentSchema, z.array(UpsRatedShipmentSchema)]),
  }),
});

export function mapToUpsRequest(request: RateRequest): Record<string, unknown> {
  const shipment: Record<string, unknown> = {
    Shipper: {
      Address: {
        PostalCode: request.origin.postalCode,
        CountryCode: request.origin.country,
      },
    },
    ShipTo: {
      Address: {
        PostalCode: request.destination.postalCode,
        CountryCode: request.destination.country,
      },
    },
    Package: {
      PackagingType: { Code: "02" },
      Dimensions: {
        UnitOfMeasurement: { Code: "IN" },
        Length: request.parcel.length.toString(),
        Width: request.parcel.width.toString(),
        Height: request.parcel.height.toString(),
      },
      PackageWeight: {
        UnitOfMeasurement: { Code: "LBS" },
        Weight: request.parcel.weight.toString(),
      },
    },
  };

  if (request.serviceLevel) {
    shipment.Service = { Code: request.serviceLevel };
  }

  return {
    RateRequest: {
      Request: {
        RequestOption: "Rate",
      },
      Shipment: shipment,
    },
  };
}

export function mapUpsResponse(payload: unknown): RateQuote[] {
  const parsed = UpsRateResponseSchema.safeParse(payload);

  if (!parsed.success) {
    throw new CarrierError(
      "MALFORMED_RESPONSE",
      "UPS_RATE_BAD_PAYLOAD",
      "UPS rating response payload was malformed",
      "UPS",
      undefined,
      parsed.error.flatten(),
    );
  }

  const shipments = Array.isArray(parsed.data.RateResponse.RatedShipment)
    ? parsed.data.RateResponse.RatedShipment
    : [parsed.data.RateResponse.RatedShipment];

  return shipments.map((shipment) => {
    const quote: RateQuote = {
      carrier: "UPS",
      service: shipment.Service.Code,
      amount: Number(shipment.TotalCharges.MonetaryValue),
      currency: shipment.TotalCharges.CurrencyCode,
    };

    if (shipment.GuaranteedDelivery?.BusinessDaysInTransit) {
      quote.deliveryDays = Number(shipment.GuaranteedDelivery.BusinessDaysInTransit);
    }

    return quote;
  });
}
