# ista-connect-client

Unofficial TypeScript / Node.js client for the **ista Connect** portal (`https://istaconnect.com`), supporting Keycloak OpenID Connect (PKCE `S256`) authentication and consumption data retrieval per radiator/meter.

> **Tested on:** ista Connect Italy (`country: IT`). Because `istaconnect.com` is an international platform, it may also work in other countries using the same Keycloak realm (`login.ista.com/realms/iC`), depending on enabled country features.
>
> **Nota (IT):** Testato su ista Connect Italia (`country: IT`). Per la sincronizzazione automatica con username e password è necessario che l'autenticazione a due fattori (2FA) sia disabilitata sull'account.

> **Disclaimer:** This is an unofficial client for personal access to your own metering data. It is not affiliated with, endorsed by, or supported by *ista*. Portal endpoints and authentication flows may change without notice.

## Requirements

- **Node.js >= 20** (uses native `fetch` and `node:crypto`, zero runtime dependencies)
- **Two-Factor Authentication (2FA / OTP) must be disabled** on your ista Connect account for automated `login(username, password)` flows.
  - If you prefer to keep 2FA enabled, you can authenticate manually once and inject a `refreshToken` via `client.setTokens(...)` / `client.refresh()`, though a manual re-login will be required once the refresh token expires.

## Installation

```bash
npm install ista-connect-client
```

## Usage

```ts
import { IstaConnectClient } from 'ista-connect-client';

const client = new IstaConnectClient();

// 1. Authenticate (requires 2FA disabled)
await client.login(process.env.ISTA_USERNAME!, process.env.ISTA_PASSWORD!);

// 2. Fetch user profile & feature flags
const user = await client.getCurrentUser();
console.log('User UUID:', user.uuid, 'Country:', user.country);

// 3. Fetch daily per-device (radiator) consumption in DEVICE_UNIT
const dailyDevices = await client.getDeviceConsumption({
  consumptionType: 'HEAT',
  unit: 'DEVICE_UNIT',
  granularity: 'DAY',
});

console.log('Meters:', dailyDevices.meteringPoints);
console.log('Daily values:', dailyDevices.values);
```

## API

- `login(username, password): Promise<TokenSet>` — Performs Keycloak Authorization Code + PKCE (`S256`) login.
- `refresh(refreshToken?): Promise<TokenSet>` — Refreshes the access token using the stored or provided refresh token.
- `setTokens(tokens)` / `getTokens()` — Inject or inspect the current `TokenSet`.
- `getCurrentUser(): Promise<CurrentUser>` — Calls `GET /api/currentUser`.
- `getConsumption(options?): Promise<AggregateConsumptionResponse>` — Calls `GET /api/user/{uuid}/consumption/{type}/{unit}/{granularity}`.
- `getDeviceConsumption(options?): Promise<DeviceConsumptionResponse>` — Calls `GET /api/user/{uuid}/consumption/devices/{type}/{unit}/{granularity}`.

## Development & Tests

```bash
npm test
```

To run a live smoke test against your own account (without storing credentials in any file):

```bash
ISTA_USERNAME="your-email" ISTA_PASSWORD="your-password" node examples/live-check.mjs
```

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md) for guidelines.

## License

Source-Available, **personal non-commercial use only** — see [LICENSE](./LICENSE). Commercial use and redistribution in other applications require explicit written consent from the copyright holder.
