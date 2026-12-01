import type { MomentCoordinates } from "./moment-location";

// WMO codes returned by the Open-Meteo Forecast API.
const descriptions: Record<number, string> = {
  0: "晴",
  1: "晴间多云",
  2: "多云",
  3: "阴",
  45: "雾",
  48: "雾凇",
  51: "小毛毛雨",
  53: "毛毛雨",
  55: "密集毛毛雨",
  56: "轻冻毛毛雨",
  57: "冻毛毛雨",
  61: "小雨",
  63: "中雨",
  65: "大雨",
  66: "轻冻雨",
  67: "冻雨",
  71: "小雪",
  73: "中雪",
  75: "大雪",
  77: "米雪",
  80: "小阵雨",
  81: "阵雨",
  82: "强阵雨",
  85: "小阵雪",
  86: "强阵雪",
  95: "雷雨",
  96: "雷雨伴冰雹",
  97: "强雷雨",
  99: "强雷雨伴冰雹",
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
  if (!response.ok) throw new Error("查询天气失败");

  const { current } = (await response.json()) as {
    current?: { temperature_2m?: number; weather_code?: number };
  };
  const temperature = current?.temperature_2m;
  const weather = descriptions[current?.weather_code ?? -1];
  if (temperature === undefined || !Number.isFinite(temperature) || !weather) {
    throw new Error("未查询到天气");
  }
  return `${weather} · ${Math.round(temperature)}°C`;
}
