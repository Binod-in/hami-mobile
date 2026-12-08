import { useEffect, useState } from "react";

export type CityWeather = { tempC: number; label: string };

type CacheEntry = { at: number; value: CityWeather | null };
const cache = new Map<string, CacheEntry>();
const CACHE_MS = 10 * 60_000;

function wmoLabel(code: number): string {
  if (code === 0) return "Clear";
  if (code <= 3) return code === 1 ? "Mostly clear" : "Cloudy";
  if (code <= 48) return "Foggy";
  if (code <= 67) return "Rainy";
  if (code <= 77) return "Snowy";
  if (code <= 82) return "Showers";
  if (code <= 99) return "Stormy";
  return "";
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error(`weather ${response.status}`);
  return response.json() as Promise<unknown>;
}

/**
 * Best-effort current weather for a free-text city name (Open-Meteo, no key).
 * Returns null on any failure, unknown city, or timeout — callers omit
 * weather rather than showing anything stale or guessed.
 */
export async function getCityWeather(city: string | null | undefined): Promise<CityWeather | null> {
  const name = (city ?? "").trim();
  if (!name) return null;
  const key = name.toLowerCase();
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  try {
    const geo = (await fetchJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`)) as {
      results?: Array<{ latitude: number; longitude: number }>;
    };
    const place = geo.results?.[0];
    if (!place) {
      cache.set(key, { at: Date.now(), value: null });
      return null;
    }
    const forecast = (await fetchJson(
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,weather_code`,
    )) as { current?: { temperature_2m?: number; weather_code?: number } };
    const temp = forecast.current?.temperature_2m;
    const code = forecast.current?.weather_code;
    if (typeof temp !== "number" || typeof code !== "number") throw new Error("weather shape");
    const value: CityWeather = { tempC: Math.round(temp), label: wmoLabel(code) };
    cache.set(key, { at: Date.now(), value });
    return value;
  } catch {
    cache.set(key, { at: Date.now(), value: null });
    return null;
  }
}

/** Weather for two cities in parallel; each resolves independently to data or null. */
export function useCityWeather(cityA: string | null | undefined, cityB: string | null | undefined): { a: CityWeather | null; b: CityWeather | null } {
  const [a, setA] = useState<CityWeather | null>(null);
  const [b, setB] = useState<CityWeather | null>(null);
  useEffect(() => {
    let live = true;
    void getCityWeather(cityA).then((value) => {
      if (live) setA(value);
    });
    void getCityWeather(cityB).then((value) => {
      if (live) setB(value);
    });
    return () => {
      live = false;
    };
  }, [cityA, cityB]);
  return { a, b };
}
