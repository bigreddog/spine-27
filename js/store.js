import { validateSettings } from './core.js';

export const RACE_KEY = 'spine27-race-v1';
export const MAP_KEY = 'spine27-map-v1';
export const WEATHER_KEY = 'spine27-weather-v1';
export const defaultSettings = { speed: 4, climbRate: 600, fatigue: 1.15, rest: 90, monitorRest: 10, units: 'km' };

export function initialRace() {
  return { km: 0, checks: [], corrections: {}, start: '2027-01-10T08:00:00.000Z', settings: { ...defaultSettings }, positionSource: 'Manual position · Edale start' };
}

export function correctedCheckpoints(checkpoints, corrections, totalKm) {
  const result = checkpoints.map(cp => corrections[cp.id] ? { ...cp, km: corrections[cp.id].km, corrected: true, correctionReason: corrections[cp.id].reason } : { ...cp });
  result.forEach((cp, i) => {
    if (!Number.isFinite(cp.km) || cp.km < 0 || cp.km > totalKm || (i > 0 && cp.km <= result[i - 1].km)) {
      throw new Error('Checkpoint correction has invalid distance or station order.');
    }
  });
  return result;
}

export function validateBackup(input, totalKm, checkpoints) {
  if (!input || input.version !== 1 || !input.race || typeof input.race !== 'object') throw new Error('Not a Spine 27 version 1 backup.');
  const race = input.race;
  if (!Number.isFinite(race.km) || race.km < 0 || race.km > totalKm) throw new Error('Invalid race distance.');
  const start = Date.parse(race.start);
  if (!Number.isFinite(start) || start < Date.parse('2026-01-01') || start > Date.parse('2030-01-01')) throw new Error('Invalid race start.');
  validateSettings(race.settings);
  if (!['km', 'mi'].includes(race.settings.units)) throw new Error('Invalid distance units.');
  const ids = new Set(checkpoints.map(cp => cp.id));
  if (!Array.isArray(race.checks) || race.checks.some(c => typeof c !== 'string')) throw new Error('Invalid routine checklist.');
  const corrections = {};
  for (const [id, correction] of Object.entries(race.corrections || {})) {
    if (!ids.has(id) || !correction || typeof correction.reason !== 'string' || !correction.reason.trim() || correction.reason.length > 200 ||
      checkpoints.find(cp => cp.id === id).type === 'start' || checkpoints.find(cp => cp.id === id).type === 'finish') throw new Error('Invalid checkpoint correction.');
    corrections[id] = { km: correction.km, reason: correction.reason };
  }
  correctedCheckpoints(checkpoints, corrections, totalKm);
  return { km: race.km, start: new Date(start).toISOString(), settings: { ...defaultSettings, ...Object.fromEntries(Object.keys(defaultSettings).map(k => [k, race.settings[k]])) }, checks: race.checks.slice(0, 20), corrections, positionSource: 'Restored / saved position · verify before following' };
}

export function readSaved(key) {
  const text = localStorage.getItem(key);
  return text === null ? null : JSON.parse(text);
}

export function saveValue(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}
