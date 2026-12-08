import { atDistance, predictPosition } from './core.js';

export function forecastTargets(route, checkpoints, race, base) {
  return [12, 24, 36].map(hours => {
    const km = predictPosition(route, race.km, hours, race.settings, checkpoints);
    return { hours, time: base + hours * 3600000, km, ...atDistance(route, km) };
  });
}

export function extractForecast(data, target) {
  const unavailable = { available: false, reason: 'No complete forecast for this hour.' };
  if (!data?.hourly || !Array.isArray(data.hourly.time)) return unavailable;
  const times = data.hourly.time;
  let index = -1, closest = Infinity;
  times.forEach((time, i) => {
    const difference = Math.abs(time * 1000 - target.time);
    if (difference < closest) { index = i; closest = difference; }
  });
  if (index < 0 || closest > 1800000) return unavailable;
  const columns = { temperature: 'temperature_2m', feels: 'apparent_temperature', rain: 'precipitation', wind: 'wind_speed_10m', gusts: 'wind_gusts_10m', code: 'weather_code', visibility: 'visibility', snow: 'snowfall' };
  const values = Object.fromEntries(Object.entries(columns).map(([name, key]) => [name, data.hourly[key]?.[index]]));
  if (!Object.values(values).every(Number.isFinite)) return unavailable;
  return { available: true, ...values, modelElevation: Number.isFinite(data.elevation) ? data.elevation : null, validTime: times[index] * 1000 };
}

export function validateSnapshot(input) {
  const validTime = time => Number.isFinite(time) && time >= Date.parse('2000-01-01') && time <= Date.parse('2100-01-01');
  if (!input || !validTime(input.fetched) || !['real-preview', 'real-race', 'simulation-preview', 'simulation-race'].includes(input.mode) ||
    !Array.isArray(input.cards) || input.cards.length !== 3) throw new Error('Invalid saved forecast.');
  input.cards.forEach((card, i) => {
    const target = card?.target, weather = card?.weather;
    if (!target || target.hours !== [12, 24, 36][i] || !validTime(target.time) || !Number.isFinite(target.km) || target.km < 0 ||
      !['lat', 'lon', 'ele'].every(key => Number.isFinite(target[key])) || typeof weather?.available !== 'boolean') throw new Error('Invalid saved forecast target.');
    if (weather.available && (!['temperature', 'feels', 'rain', 'wind', 'gusts', 'code', 'visibility', 'snow'].every(key => Number.isFinite(weather[key])) ||
      !validTime(weather.validTime) || weather.modelElevation !== null && !Number.isFinite(weather.modelElevation))) throw new Error('Invalid saved forecast reading.');
  });
  return input;
}

export function forecastAge(fetched, now) {
  const hours = (now - fetched) / 3600000;
  return hours > 12 ? 'Expired forecast' : hours > 3 ? 'Stale forecast' : 'Saved forecast';
}

export function weatherDescription(code) {
  if (code === 0) return 'Clear sky';
  if (code <= 3) return 'Cloud / partly cloudy';
  if (code <= 48) return 'Fog / freezing fog';
  if (code <= 57) return 'Drizzle / freezing drizzle';
  if (code <= 67) return 'Rain / freezing rain';
  if (code <= 77) return 'Snow / snow grains';
  if (code <= 82) return 'Rain showers';
  if (code <= 86) return 'Snow showers';
  return 'Thunderstorm risk';
}

export async function fetchForecasts(targets, signal) {
  const params = new URLSearchParams({
    latitude: targets.map(p => p.lat.toFixed(5)).join(','),
    longitude: targets.map(p => p.lon.toFixed(5)).join(','),
    hourly: 'temperature_2m,apparent_temperature,precipitation,wind_speed_10m,wind_gusts_10m,weather_code,visibility,snowfall',
    timezone: 'GMT', timeformat: 'unixtime', forecast_days: '7', wind_speed_unit: 'kmh',
  });
  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal, credentials: 'omit' });
  if (!response.ok) throw new Error(`Weather provider returned HTTP ${response.status}.`);
  const body = await response.json();
  if (!Array.isArray(body) || body.length !== targets.length) throw new Error('Weather provider returned an unexpected response.');
  return targets.map((target, i) => ({ target, weather: extractForecast(body[i], target) }));
}
