# Shipping Integration Service (TypeScript)

A production-style shipping integration module that normalizes carrier rate shopping behind a clean internal API.

Current carrier support:

- UPS (implemented)
- FedEx (implemented)

Current operations:

- Rate shopping (implemented)

The code is structured so additional carriers (USPS, DHL) and operations (label purchase, tracking, address validation) can be added without rewriting existing integrations.

## Overview

This project wraps carrier APIs behind internal domain models and service interfaces so callers never depend on raw carrier payload shapes.

It implements:

- Carrier adapter architecture
- OAuth client-credentials token lifecycle (acquire, cache/reuse, refresh)
- Runtime validation of inputs and external payloads
- Structured error mapping for realistic failure modes
- Integration tests with stubbed HTTP responses
- A local API server for Postman testing (`postman-api/`)

## Evaluation Criteria Mapping

### 1) Architecture & Extensibility

What was done:

- `CarrierRateAdapter` interface defines a carrier contract.
- `RateService` orchestrates one or many carriers.
- UPS and FedEx live in separate modules and do not depend on each other.
- Carrier-specific auth, mapping, and transport concerns are separated.

Why this scales:

- Adding a new carrier means implementing the same adapter/auth/mapper pattern in a new folder.
- Adding a new operation (for example tracking) can follow the same composition model without changing existing rate code.

Key files:

- `src/core/carriers/base/carrier.ts`
- `src/core/services/rateService.ts`
- `src/core/carriers/ups/*`
- `src/core/carriers/fedex/*`

### 2) Types & Domain Modeling

What was done:

- Internal domain models (`RateRequest`, `RateQuote`, `Address`, `Parcel`) define stable business types.
- Carrier request/response shapes are mapped in dedicated mappers.
- Zod schemas validate inbound request models and external payloads at runtime.

Boundary clarity:

- Internal API shape is independent of UPS/FedEx response formats.
- Carrier mappers are the only place where external shapes are interpreted.

Key files:

- `src/core/domain/*.ts`
- `src/validation/schemas.ts`
- `src/core/carriers/ups/upsMapper.ts`
- `src/core/carriers/fedex/fedexMapper.ts`

### 3) Auth Implementation

What was done:

- UPS and FedEx each have auth managers implementing client-credentials flow.
- Tokens are cached with expiry skew and reused while valid.
- Expired tokens refresh automatically.
- In-flight deduping prevents duplicate token calls under concurrency.

Caller behavior:

- Callers use `RateService`/carrier adapters and never manually handle tokens.

Key files:

- `src/core/carriers/ups/upsAuth.ts`
- `src/core/carriers/fedex/fedexAuth.ts`

### 4) Error Handling

What was done:

- A structured `CarrierError` model with typed categories:
  - `VALIDATION_ERROR`
  - `AUTH_ERROR`
  - `RATE_LIMITED`
  - `UPSTREAM_ERROR`
  - `NETWORK_ERROR`
  - `MALFORMED_RESPONSE`
  - `TIMEOUT_ERROR`
- HTTP errors are converted into actionable carrier-specific errors.
- Timeout, 429, 401/403, malformed payloads, and unknown failures are explicitly handled.
- No swallowed exceptions.

Key files:

- `src/core/errors/carrierError.ts`
- `src/infrastructure/httpClient.ts`
- `src/core/carriers/ups/upsCarrier.ts`
- `src/core/carriers/fedex/fedexCarrier.ts`

### 5) Integration Tests

What was done:

- Integration-style tests use a stubbed HTTP layer to validate the full processing flow.
- Tests verify:
  - request payload generation
  - response parsing and normalization
  - token acquisition/reuse/refresh
  - error mapping for timeout, rate limit, malformed payloads

Test files:

- `src/tests/rate.test.ts` (UPS)
- `src/tests/fedex.test.ts` (FedEx)

### 6) Code Quality

What was done:

- Clear folder boundaries and naming per responsibility.
- Strict TypeScript settings.
- Minimal comments where behavior is not obvious.
- Composable services and dependency injection for testability.

## Project Structure

```text
src/
  config/
    env.ts
  core/
    carriers/
      base/
      ups/
      fedex/
    domain/
    errors/
    services/
  infrastructure/
    httpClient.ts
  tests/
  validation/
postman-api/
  server.ts
  README.md
```

## Configuration

Create `.env` from the example:

```bash
copy .env.example .env
```

Environment variables:

- `UPS_CLIENT_ID`
- `UPS_CLIENT_SECRET`
- `UPS_BASE_URL`
- `FEDEX_CLIENT_ID`
- `FEDEX_CLIENT_SECRET`
- `FEDEX_BASE_URL`
- `HTTP_TIMEOUT_MS`

## Run Instructions

### Install

```bash
cmd /c npm install
```

### Build

```bash
cmd /c npm run build
```

### Run tests

```bash
cmd /c npm test
```

### Run demo entrypoint (`src/index.ts`)

```bash
cmd /c npx ts-node src/index.ts
```

Notes:

- UPS is always wired in `index.ts`.
- FedEx is auto-wired if `FEDEX_*` env vars are present.

## Postman API (separate folder)

A standalone local API exists under `postman-api/`.

Start server:

```bash
cmd /c npm run dev:postman-api
```

Default mode is stub mode (`API_USE_STUBS=true`) so no live credentials are required.

Endpoints:

- `GET http://localhost:4010/health`
- `POST http://localhost:4010/api/v1/rates/quote`

Example request body:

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

Live mode (optional):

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

## Design Decisions

1. Keep internal domain model carrier-agnostic.
2. Push external API shape handling into carrier mappers.
3. Encapsulate OAuth lifecycle in auth managers.
4. Normalize all failures into structured errors.
5. Use dependency injection for HTTP so integration tests can stub transport cleanly.

## Deliverables

### 1) README with decisions, run steps, and improvements

This document covers architecture decisions, setup/run instructions, and improvement roadmap.

## What I Would Improve With More Time

1. Add operation interfaces beyond rating (labels, tracking, address validation).
2. Add retry/backoff and circuit-breaker policies for transient upstream errors.
3. Add request id / correlation id and structured logging (JSON logs).
4. Add OpenAPI spec and generated API client for the Postman server.
5. Add richer unit tests at mapper/auth layer and contract tests per carrier schema variant.
6. Add metrics (latency/error-rate by carrier and operation).
7. Add carrier capability discovery and dynamic routing policy (price/speed SLA preferences).
8. Containerize app and add CI pipeline for lint/test/build.

## License

MIT
