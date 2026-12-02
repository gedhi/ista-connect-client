import test from 'node:test';
import assert from 'node:assert/strict';
import { IstaConnectClient, IstaConnectError } from '../src';
import { generateCodeChallenge, generateCodeVerifier } from '../src/pkce';

test('PKCE code_verifier and S256 code_challenge generation', () => {
  const verifier = generateCodeVerifier();
  const challenge = generateCodeChallenge(verifier);
  assert.ok(verifier.length >= 43);
  assert.ok(challenge.length >= 43);
  assert.ok(!challenge.includes('='));
  assert.ok(!challenge.includes('+'));
  assert.ok(!challenge.includes('/'));
});

test('Full OIDC PKCE login, getCurrentUser, and getDeviceConsumption flow', async () => {
  const calls: Array<{ url: string; method: string; cookie?: string }> = [];
  let capturedState = '';
  let capturedChallenge = '';

  const mockFetch: typeof globalThis.fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = init?.method ?? 'GET';
    const headers = new Headers(init?.headers);
    calls.push({ url, method, cookie: headers.get('cookie') ?? undefined });

    if (url.startsWith('https://login.ista.com/realms/iC/protocol/openid-connect/auth')) {
      const parsed = new URL(url);
      capturedState = parsed.searchParams.get('state') ?? '';
      capturedChallenge = parsed.searchParams.get('code_challenge') ?? '';
      assert.equal(parsed.searchParams.get('code_challenge_method'), 'S256');
      assert.equal(parsed.searchParams.get('response_mode'), 'fragment');

      return new Response(
        '<html><body><form id="kc-form-login" action="https://login.ista.com/realms/iC/login-actions/authenticate?session_code=abc&amp;execution=123" method="post"></form></body></html>',
        {
          status: 200,
          headers: {
            'Content-Type': 'text/html',
            'Set-Cookie': 'AUTH_SESSION_ID=sess-xyz; Path=/; HttpOnly',
          },
        }
      );
    }

    if (url.startsWith('https://login.ista.com/realms/iC/login-actions/authenticate')) {
      assert.equal(headers.get('cookie'), 'AUTH_SESSION_ID=sess-xyz');
      return new Response(null, {
        status: 302,
        headers: {
          Location: `https://istaconnect.com/welcome#state=${capturedState}&code=auth-code-999`,
        },
      });
    }

    if (url === 'https://login.ista.com/realms/iC/protocol/openid-connect/token') {
      const body = new URLSearchParams(String(init?.body ?? ''));
      assert.equal(body.get('grant_type'), 'authorization_code');
      assert.equal(body.get('code'), 'auth-code-999');
      const verifier = body.get('code_verifier') ?? '';
      assert.equal(generateCodeChallenge(verifier), capturedChallenge);

      return new Response(
        JSON.stringify({
          access_token: 'mock-access-token',
          refresh_token: 'mock-refresh-token',
          expires_in: 300,
          token_type: 'Bearer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://istaconnect.com/api/currentUser') {
      assert.equal(headers.get('authorization'), 'Bearer mock-access-token');
      return new Response(
        JSON.stringify({
          id: 1,
          uuid: '00000000000000000000000000000001',
          emailAddress: 'user@example.com',
          firstName: 'Mario',
          lastName: 'Rossi',
          country: 'IT',
          role: 'ROLE_USER',
          status: 'STATUS_ACTIVE',
          features: [{ featureName: 'CONSUMPTION_DAYS', enabled: true }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    if (url === 'https://istaconnect.com/api/user/00000000000000000000000000000001/consumption/devices/HEAT/DEVICE_UNIT/DAY') {
      return new Response(
        JSON.stringify({
          appliedNormalizeModes: [],
          multiplier: 1,
          dataSeriesType: 'CONSUMPTION_COMPLETE_DATA',
          unit: 'DEVICE_UNIT',
          min: 0,
          max: 5,
          meteringPoints: [
            { index: 0, serialNumber: '100000001', deviceType: 'HCA' },
            { index: 1, serialNumber: '100000002', deviceType: 'HCA' },
          ],
          values: {
            '2025-12-01': [
              { index: 0, value: 1.5, ratio: 0.3 },
              { index: 1, value: 3.5, ratio: 0.7 },
            ],
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }

    throw new Error(`Unexpected fetch call: ${method} ${url}`);
  };

  const client = new IstaConnectClient({ fetch: mockFetch });
  const tokens = await client.login('user@example.com', 'secret');
  assert.equal(tokens.accessToken, 'mock-access-token');
  assert.equal(tokens.refreshToken, 'mock-refresh-token');

  const user = await client.getCurrentUser();
  assert.equal(user.country, 'IT');

  const devices = await client.getDeviceConsumption({ granularity: 'DAY' });
  assert.equal(devices.meteringPoints.length, 2);
  assert.equal(devices.values['2025-12-01'][1].value, 3.5);
  assert.equal(calls.length, 5);
});

test('Detects 2FA challenge and throws descriptive IstaConnectError', async () => {
  const mockFetch: typeof globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('/protocol/openid-connect/auth')) {
      return new Response('<form action="https://login.ista.com/realms/iC/login-actions/authenticate"></form>', {
        status: 200,
      });
    }
    return new Response('<html><body>Enter your One-Time Password (OTP)</body></html>', {
      status: 200,
    });
  };

  const client = new IstaConnectClient({ fetch: mockFetch });
  await assert.rejects(
    () => client.login('user@example.com', 'secret'),
    (err: unknown) => err instanceof IstaConnectError && /2FA/i.test(err.message)
  );
});

test('Automatically refreshes expired token on 401', async () => {
  let apiAttempts = 0;
  const mockFetch: typeof globalThis.fetch = async (input, init) => {
    const url = String(input);
    if (url.endsWith('/protocol/openid-connect/token')) {
      return new Response(
        JSON.stringify({
          access_token: 'new-access-token',
          refresh_token: 'new-refresh-token',
          expires_in: 300,
          token_type: 'Bearer',
        }),
        { status: 200 }
      );
    }
    if (url.endsWith('/api/currentUser')) {
      apiAttempts += 1;
      const auth = new Headers(init?.headers).get('authorization');
      if (apiAttempts === 1) {
        assert.equal(auth, 'Bearer stale-token');
        return new Response('Unauthorized', { status: 401 });
      }
      assert.equal(auth, 'Bearer new-access-token');
      return new Response(
        JSON.stringify({
          id: 1,
          uuid: '00000000000000000000000000000001',
          emailAddress: 'user@example.com',
          firstName: null,
          lastName: null,
          country: 'IT',
          role: 'ROLE_USER',
          status: 'STATUS_ACTIVE',
          features: [],
        }),
        { status: 200 }
      );
    }
    throw new Error(`Unexpected URL: ${url}`);
  };

  const client = new IstaConnectClient({ fetch: mockFetch });
  client.setTokens({
    accessToken: 'stale-token',
    refreshToken: 'old-refresh-token',
    expiresAt: Date.now() + 60_000,
    tokenType: 'Bearer',
  });

  const user = await client.getCurrentUser();
  assert.equal(user.uuid, '00000000000000000000000000000001');
  assert.equal(apiAttempts, 2);
  assert.equal(client.getTokens()?.accessToken, 'new-access-token');
});
