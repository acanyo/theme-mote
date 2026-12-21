import { uiText } from "./i18n";
import type { MomentCoordinates } from "./moment-location";

// WMO codes returned by the Open-Meteo Forecast API.
const descriptions: Record<number, string> = {
  0: uiText("晴", "Clear"),
  1: uiText("晴间多云", "Mostly clear"),
  2: uiText("多云", "Partly cloudy"),
  3: uiText("阴", "Overcast"),
  45: uiText("雾", "Fog"),
  48: uiText("雾凇", "Rime fog"),
  51: uiText("小毛毛雨", "Light drizzle"),
  53: uiText("毛毛雨", "Drizzle"),
  55: uiText("密集毛毛雨", "Heavy drizzle"),
  56: uiText("轻冻毛毛雨", "Light freezing drizzle"),
  57: uiText("冻毛毛雨", "Freezing drizzle"),
  61: uiText("小雨", "Light rain"),
  63: uiText("中雨", "Rain"),
  65: uiText("大雨", "Heavy rain"),
  66: uiText("轻冻雨", "Light freezing rain"),
  67: uiText("冻雨", "Freezing rain"),
  71: uiText("小雪", "Light snow"),
  73: uiText("中雪", "Snow"),
  75: uiText("大雪", "Heavy snow"),
  77: uiText("米雪", "Snow grains"),
  80: uiText("小阵雨", "Light showers"),
  81: uiText("阵雨", "Showers"),
  82: uiText("强阵雨", "Heavy showers"),
  85: uiText("小阵雪", "Snow showers"),
  86: uiText("强阵雪", "Heavy snow showers"),
  95: uiText("雷雨", "Thunderstorm"),
  96: uiText("雷雨伴冰雹", "Thunderstorm with hail"),
  97: uiText("强雷雨", "Severe thunderstorm"),
  99: uiText("强雷雨伴冰雹", "Severe thunderstorm with hail"),
};

export async function lookupMomentWeather(
  coords: MomentCoordinates,
  signal: AbortSignal,
): Promise<string> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    ...coords,
    current: "temperature_2m,weather_code",
    temperature_unit: "celsius",
  }).toString();

  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(uiText("查询天气失败", "Weather lookup failed"));

  const { current } = (await response.json()) as {
    current?: { temperature_2m?: number; weather_code?: number };
  };
  const temperature = current?.temperature_2m;
  const weather = descriptions[current?.weather_code ?? -1];
  if (temperature === undefined || !Number.isFinite(temperature) || !weather) {
    throw new Error(uiText("未查询到天气", "No forecast available"));
  }
  return `${weather} · ${Math.round(temperature)}°C`;
}
