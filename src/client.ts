import {
  generateCodeChallenge,
  generateCodeVerifier,
  generateRandomToken,
} from './pkce';
import {
  AggregateConsumptionResponse,
  ConsumptionQueryOptions,
  CurrentUser,
  DeviceConsumptionResponse,
  IstaConnectClientOptions,
  TokenSet,
} from './types';

const DEFAULT_BASE_URL = 'https://istaconnect.com';
const DEFAULT_AUTH_BASE_URL = 'https://login.ista.com/realms/iC';
const DEFAULT_CLIENT_ID = 'ista-connect-frontend';

export class IstaConnectError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number
  ) {
    super(message);
    this.name = 'IstaConnectError';
  }
}

/**
 * Unofficial client for the ista Connect portal (Keycloak OIDC + PKCE + REST API).
 * Note: Automated login requires 2FA/OTP to be disabled on the account.
 */
export class IstaConnectClient {
  private readonly baseUrl: string;
  private readonly authBaseUrl: string;
  private readonly clientId: string;
  private readonly fetchFn: typeof globalThis.fetch;

  private tokens: TokenSet | null = null;
  private cachedUserUuid: string | null = null;

  constructor(options: IstaConnectClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.authBaseUrl = (options.authBaseUrl ?? DEFAULT_AUTH_BASE_URL).replace(/\/+$/, '');
    this.clientId = options.clientId ?? DEFAULT_CLIENT_ID;
    this.fetchFn = options.fetch ?? globalThis.fetch;
  }

  /**
   * Injects an existing TokenSet (e.g. restored from a persisted refresh token).
   */
  setTokens(tokens: TokenSet): void {
    this.tokens = { ...tokens };
  }

  /**
   * Returns a copy of the current TokenSet, or null if not authenticated.
   */
  getTokens(): TokenSet | null {
    return this.tokens ? { ...this.tokens } : null;
  }

  /**
   * Authenticates against Keycloak OIDC using Authorization Code + PKCE (S256).
   */
  async login(username: string, password: string): Promise<TokenSet> {
    if (!username || !password) {
      throw new IstaConnectError('Username and password are required');
    }

    const codeVerifier = generateCodeVerifier();
    const codeChallenge = generateCodeChallenge(codeVerifier);
    const state = generateRandomToken();
    const nonce = generateRandomToken();
    const redirectUri = `${this.baseUrl}/welcome`;

    const authParams = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: redirectUri,
      state,
      response_mode: 'fragment',
      response_type: 'code',
      scope: 'openid',
      nonce,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    const authUrl = `${this.authBaseUrl}/protocol/openid-connect/auth?${authParams.toString()}`;
    const cookieJar = new Map<string, string>();

    const authRes = await this.fetchFn(authUrl, {
      method: 'GET',
      redirect: 'manual',
    });
    this.collectCookies(authRes.headers, cookieJar);

    if (!authRes.ok) {
      throw new IstaConnectError(`Failed to load login page (HTTP ${authRes.status})`, authRes.status);
    }

    const html = await authRes.text();
    const formAction = this.extractFormAction(html);
    if (!formAction) {
      throw new IstaConnectError('Could not locate Keycloak login form action in auth response');
    }

    const formBody = new URLSearchParams({
      username,
      password,
      credentialId: '',
    });

    const loginRes = await this.fetchFn(formAction, {
      method: 'POST',
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(cookieJar.size > 0 ? { Cookie: this.formatCookies(cookieJar) } : {}),
      },
      body: formBody.toString(),
    });
    this.collectCookies(loginRes.headers, cookieJar);

    const location = loginRes.headers.get('location');
    if (loginRes.status < 300 || loginRes.status >= 400 || !location) {
      const bodyText = await loginRes.text().catch(() => '');
      if (/otp|totp|two-factor|2fa|verification code/i.test(bodyText)) {
        throw new IstaConnectError(
          'Two-factor authentication (2FA) is enabled on this account; disable 2FA for automated login',
          loginRes.status
        );
      }
      throw new IstaConnectError(
        `Authentication failed (HTTP ${loginRes.status}): check credentials`,
        loginRes.status
      );
    }

    const { code, returnedState } = this.extractCodeFromRedirect(location);
    if (returnedState && returnedState !== state) {
      throw new IstaConnectError('OIDC state mismatch during login redirect');
    }

    const tokenRes = await this.requestToken({
      grant_type: 'authorization_code',
      client_id: this.clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
    });

    this.tokens = tokenRes;
    this.cachedUserUuid = null;
    return this.getTokens()!;
  }

  /**
   * Refreshes the access token using the current or provided refresh token.
   */
  async refresh(refreshToken?: string): Promise<TokenSet> {
    const tokenToUse = refreshToken ?? this.tokens?.refreshToken;
    if (!tokenToUse) {
      throw new IstaConnectError('No refresh token available');
    }

    const tokenRes = await this.requestToken({
      grant_type: 'refresh_token',
      client_id: this.clientId,
      refresh_token: tokenToUse,
    });

    this.tokens = tokenRes;
    return this.getTokens()!;
  }

  /**
   * Fetches the authenticated user's profile and feature flags.
   */
  async getCurrentUser(): Promise<CurrentUser> {
    const user = await this.apiGet<CurrentUser>('/api/currentUser');
    this.cachedUserUuid = user.uuid;
    return user;
  }

  /**
   * Fetches aggregated consumption for the property.
   */
  async getConsumption(options: ConsumptionQueryOptions = {}): Promise<AggregateConsumptionResponse> {
    const uuid = await this.resolveUserUuid(options.userUuid);
    const type = options.consumptionType ?? 'HEAT';
    const unit = options.unit ?? 'DEVICE_UNIT';
    const granularity = options.granularity ?? 'DAY';

    return this.apiGet<AggregateConsumptionResponse>(
      `/api/user/${encodeURIComponent(uuid)}/consumption/${encodeURIComponent(type)}/${encodeURIComponent(unit)}/${granularity}`
    );
  }

  /**
   * Fetches per-device (radiator/meter) consumption series.
   */
  async getDeviceConsumption(options: ConsumptionQueryOptions = {}): Promise<DeviceConsumptionResponse> {
    const uuid = await this.resolveUserUuid(options.userUuid);
    const type = options.consumptionType ?? 'HEAT';
    const unit = options.unit ?? 'DEVICE_UNIT';
    const granularity = options.granularity ?? 'DAY';

    return this.apiGet<DeviceConsumptionResponse>(
      `/api/user/${encodeURIComponent(uuid)}/consumption/devices/${encodeURIComponent(type)}/${encodeURIComponent(unit)}/${granularity}`
    );
  }

  private async resolveUserUuid(explicitUuid?: string): Promise<string> {
    if (explicitUuid) return explicitUuid;
    if (this.cachedUserUuid) return this.cachedUserUuid;
    const user = await this.getCurrentUser();
    return user.uuid;
  }

  private async apiGet<T>(path: string, retryOnUnauthorized = true): Promise<T> {
    if (!this.tokens) {
      throw new IstaConnectError('Not authenticated; call login() or setTokens() first');
    }

    if (this.tokens.expiresAt <= Date.now() + 5_000 && this.tokens.refreshToken) {
      await this.refresh();
    }

    const res = await this.fetchFn(`${this.baseUrl}${path}`, {
      method: 'GET',
      headers: {
        Authorization: `${this.tokens.tokenType} ${this.tokens.accessToken}`,
        Accept: 'application/json, text/plain, */*',
      },
    });

    if (res.status === 401 && retryOnUnauthorized && this.tokens.refreshToken) {
      await this.refresh();
      return this.apiGet<T>(path, false);
    }

    if (!res.ok) {
      throw new IstaConnectError(`API request failed: GET ${path} (HTTP ${res.status})`, res.status);
    }

    return (await res.json()) as T;
  }

  private async requestToken(params: Record<string, string>): Promise<TokenSet> {
    const tokenUrl = `${this.authBaseUrl}/protocol/openid-connect/token`;
    const res = await this.fetchFn(tokenUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams(params).toString(),
    });

    if (!res.ok) {
      throw new IstaConnectError(`OIDC token exchange failed (HTTP ${res.status})`, res.status);
    }

    const data = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      token_type?: string;
    };

    if (!data.access_token) {
      throw new IstaConnectError('OIDC token response did not contain access_token');
    }

    const expiresInSec = typeof data.expires_in === 'number' ? data.expires_in : 300;
    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token,
      expiresAt: Date.now() + expiresInSec * 1000,
      tokenType: data.token_type ?? 'Bearer',
    };
  }

  private extractFormAction(html: string): string | null {
    const match = html.match(/<form[^>]*\baction=["']([^"']+)["']/i);
    if (!match) return null;
    return match[1].replace(/&amp;/g, '&');
  }

  private extractCodeFromRedirect(location: string): { code: string; returnedState: string | null } {
    const parsed = new URL(location, this.baseUrl);
    const fragment = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
    const fragmentParams = new URLSearchParams(fragment);
    const code = fragmentParams.get('code') ?? parsed.searchParams.get('code');
    const returnedState = fragmentParams.get('state') ?? parsed.searchParams.get('state');

    if (!code) {
      const error = fragmentParams.get('error') ?? parsed.searchParams.get('error');
      throw new IstaConnectError(
        error ? `OIDC redirect returned error: ${error}` : 'Authorization code missing from redirect'
      );
    }

    return { code, returnedState };
  }

  private collectCookies(headers: Headers, jar: Map<string, string>): void {
    const rawCookies =
      typeof (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : headers.get('set-cookie')
          ? [headers.get('set-cookie')!]
          : [];

    for (const entry of rawCookies) {
      const pair = entry.split(';')[0];
      const eqIdx = pair.indexOf('=');
      if (eqIdx > 0) {
        const name = pair.slice(0, eqIdx).trim();
        const value = pair.slice(eqIdx + 1).trim();
        jar.set(name, value);
      }
    }
  }

  private formatCookies(jar: Map<string, string>): string {
    return Array.from(jar.entries())
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }
}
