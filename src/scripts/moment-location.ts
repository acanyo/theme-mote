import { english, uiText } from "./i18n";
export interface MomentCoordinates {
  latitude: string;
  longitude: string;
}

export async function getMomentCoordinates(
  signal: AbortSignal,
): Promise<MomentCoordinates> {
  if (!window.isSecureContext || !navigator.geolocation) {
    throw new Error(uiText("当前页面无法使用定位，请手动填写位置和天气。", "Location is unavailable here. Enter location and weather manually."));
  }

  const { coords } = await new Promise<GeolocationPosition>(
    (resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        resolve,
        (error) =>
          reject(
            new Error(
              error.code === 1
                ? uiText("未获得定位权限，可以手动填写位置和天气。", "Location permission was not granted. Enter location and weather manually.")
                : uiText("定位失败，可以重试或手动填写。", "Could not locate you. Retry or enter manually."),
            ),
          ),
        { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 },
      );
    },
  );
  signal.throwIfAborted();

  return {
    latitude: coords.latitude.toFixed(2),
    longitude: coords.longitude.toFixed(2),
  };
}

export async function lookupMomentLocation(
  coords: MomentCoordinates,
  signal: AbortSignal,
): Promise<string> {
  const url = new URL(
    "https://api.bigdatacloud.net/data/reverse-geocode-client",
  );
  url.search = new URLSearchParams({
    ...coords,
    localityLanguage: english ? "en" : "zh",
  }).toString();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(uiText("查询城市失败", "Could not find city"));

  const { city, locality, principalSubdivision } = (await response.json()) as {
    city?: string;
    locality?: string;
    principalSubdivision?: string;
  };
  const place = [city, locality, principalSubdivision].find(
    (value) => typeof value === "string" && value.trim(),
  );
  if (!place) throw new Error(uiText("未查询到城市或地区", "No city or region found"));

  return place.trim().slice(0, 100);
}
