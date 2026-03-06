# Postman Test API

This folder contains a standalone local API server for trying the shipping integration in Postman.

## Start server

From project root:

```bash
cmd /c npm run dev:postman-api
```

Default runs in `stub` mode (no real UPS/FedEx credentials needed).

## Modes

- `stub` mode (default): returns realistic stub responses for UPS and FedEx.
- `live` mode: calls real carrier APIs.

To run in live mode:

```bash
set API_USE_STUBS=false
set UPS_CLIENT_ID=...
set UPS_CLIENT_SECRET=...
set UPS_BASE_URL=https://onlinetools.ups.com
set FEDEX_CLIENT_ID=...
set FEDEX_CLIENT_SECRET=...
set FEDEX_BASE_URL=https://apis.fedex.com
cmd /c npm run dev:postman-api
```

## Endpoints

- `GET /health`
- `POST /api/v1/rates/quote`

## Postman request example

URL:

```text
http://localhost:4010/api/v1/rates/quote
```

Method: `POST`
Headers:

- `Content-Type: application/json`

Body (raw JSON):

```json
{
  "carriers": ["UPS", "FEDEX"],
  "origin": {
    "street1": "123 Main St",
    "city": "New York",
    "state": "NY",
    "postalCode": "10001",
    "country": "US"
  },
  "destination": {
    "street1": "456 Broad St",
    "city": "Los Angeles",
    "state": "CA",
    "postalCode": "90001",
    "country": "US"
  },
  "parcel": {
    "weight": 2,
    "length": 10,
    "width": 10,
    "height": 10
  }
}
```

Expected response in stub mode:

- HTTP `200`
- `quotes` array with normalized UPS and FedEx rates.

## Notes

- If validation fails, API returns structured `error` object.
- If `carriers` is omitted, both UPS and FEDEX are used by default.
