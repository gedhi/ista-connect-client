// Usage: ISTA_USERNAME="..." ISTA_PASSWORD="..." node examples/live-check.mjs
import { IstaConnectClient } from '../dist/src/index.js';

const username = process.env.ISTA_USERNAME;
const password = process.env.ISTA_PASSWORD;

if (!username || !password) {
  console.error('Missing ISTA_USERNAME or ISTA_PASSWORD environment variables.');
  process.exit(1);
}

const client = new IstaConnectClient();
await client.login(username, password);

const user = await client.getCurrentUser();
console.log('Authenticated user:', {
  country: user.country,
  role: user.role,
  status: user.status,
  features: user.countrySetting?.features ?? user.features,
});

const daily = await client.getDeviceConsumption({
  consumptionType: 'HEAT',
  unit: 'DEVICE_UNIT',
  granularity: 'DAY',
});

const dates = Object.keys(daily.values).sort();
console.log('Metering points count:', daily.meteringPoints.length);
console.log('Date range:', dates[0], '->', dates[dates.length - 1], `(${dates.length} days)`);
if (dates.length > 0) {
  const latestDate = dates[dates.length - 1];
  console.log(`Latest day (${latestDate}):`, daily.values[latestDate]);
}
