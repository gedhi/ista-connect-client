export type ConsumptionType = 'HEAT' | 'WATER' | (string & {});
export type ConsumptionUnit = 'DEVICE_UNIT' | 'KWH' | 'M3' | (string & {});
export type Granularity = 'DAY' | 'MONTH' | 'YEAR';

export interface IstaConnectClientOptions {
  /** Base URL of the ista Connect web portal (default: https://istaconnect.com) */
  baseUrl?: string;
  /** Keycloak realm auth base URL (default: https://login.ista.com/realms/iC) */
  authBaseUrl?: string;
  /** OIDC client ID (default: ista-connect-frontend) */
  clientId?: string;
  /** Optional custom fetch implementation (useful for testing or proxies) */
  fetch?: typeof globalThis.fetch;
}

export interface TokenSet {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
  tokenType: string;
}

export interface FeatureFlag {
  featureName: string;
  enabled: boolean;
}

export interface CurrentUser {
  id: number;
  uuid: string;
  emailAddress: string | null;
  firstName: string | null;
  lastName: string | null;
  country: string;
  role: string;
  status: string;
  features: FeatureFlag[];
  countrySetting?: {
    country: string;
    features: FeatureFlag[];
  };
}

export interface MeteringPoint {
  index: number;
  serialNumber: string;
  deviceType: string;
}

export interface DeviceConsumptionValue {
  index: number;
  value: number;
  ratio: number;
}

export interface DeviceConsumptionResponse {
  appliedNormalizeModes: string[];
  multiplier: number;
  dataSeriesType: string;
  unit: ConsumptionUnit;
  min: number;
  max: number;
  meteringPoints: MeteringPoint[];
  /** Map of ISO date (YYYY-MM-DD) to per-device consumption entries */
  values: Record<string, DeviceConsumptionValue[]>;
}

export interface AggregateConsumptionResponse {
  [consumptionType: string]: Array<{
    unit: ConsumptionUnit;
    values: Record<string, number>;
    primary: boolean;
  }>;
}

export interface ConsumptionQueryOptions {
  /** User UUID from getCurrentUser(). If omitted, getCurrentUser() is called automatically. */
  userUuid?: string;
  consumptionType?: ConsumptionType;
  unit?: ConsumptionUnit;
  granularity?: Granularity;
}
