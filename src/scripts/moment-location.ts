export interface MomentCoordinates {
  latitude: string;
  longitude: string;
}

export async function getMomentCoordinates(
  signal: AbortSignal,
): Promise<MomentCoordinates> {
  if (!window.isSecureContext || !navigator.geolocation) {
    throw new Error("当前页面无法使用定位，请手动填写位置和天气。");
  }

  const { coords } = await new Promise<GeolocationPosition>(
    (resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        resolve,
        (error) =>
          reject(
            new Error(
              error.code === 1
                ? "未获得定位权限，可以手动填写位置和天气。"
                : "定位失败，可以重试或手动填写。",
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
    localityLanguage: "zh",
  }).toString();
  const response = await fetch(url, {
    signal,
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error("查询城市失败");

  const { city, locality, principalSubdivision } = (await response.json()) as {
    city?: string;
    locality?: string;
    principalSubdivision?: string;
  };
  const place = [city, locality, principalSubdivision].find(
    (value) => typeof value === "string" && value.trim(),
  );
  if (!place) throw new Error("未查询到城市或地区");

  return place.trim().slice(0, 100);
}
