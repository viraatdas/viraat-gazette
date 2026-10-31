// The ear on the front page: today's forecast from Open-Meteo (no key).

const CODES = [
  [[0], "Clear skies"],
  [[1], "Mostly sunny"],
  [[2], "Partly cloudy"],
  [[3], "Overcast"],
  [[45, 48], "Fog"],
  [[51, 53, 55, 56, 57], "Drizzle"],
  [[61, 63, 66, 80, 81], "Rain"],
  [[65, 67, 82], "Heavy rain"],
  [[71, 73, 75, 77, 85, 86], "Snow"],
  [[95, 96, 99], "Thunderstorms"],
];

function describe(code) {
  return CODES.find(([codes]) => codes.includes(code))?.[1] ?? "Mixed skies";
}

function clock(local) {
  // Open-Meteo returns local wall time without an offset, e.g. 2026-10-31T07:27.
  const [h, m] = local.split("T")[1].split(":").map(Number);
  const suffix = h >= 12 ? "p.m." : "a.m.";
  return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${suffix}`;
}

export async function fetchWeather({ latitude, longitude, place }, timeZone, date) {
  const url =
    `https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}` +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset" +
    `&temperature_unit=fahrenheit&timezone=${encodeURIComponent(timeZone)}&start_date=${date}&end_date=${date}`;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const d = (await res.json()).daily;
    return {
      place,
      summary: describe(d.weather_code[0]),
      high: Math.round(d.temperature_2m_max[0]),
      low: Math.round(d.temperature_2m_min[0]),
      rain: d.precipitation_probability_max?.[0] ?? null,
      sunrise: clock(d.sunrise[0]),
      sunset: clock(d.sunset[0]),
    };
  } catch (err) {
    console.warn(`  weather: ${err.message}`);
    return null;
  }
}
