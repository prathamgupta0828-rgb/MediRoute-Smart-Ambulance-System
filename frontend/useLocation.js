import { useCallback, useEffect, useRef, useState } from "react";

const GEOCODE_URL = "https://api.bigdatacloud.net/data/reverse-geocode-client";

function getGeolocationError(status, error) {
  if (error?.code === 1) {
    return {
      status: "denied",
      message: "Location Permission Denied"
    };
  }
  if (error?.code === 2) {
    return {
      status: "unavailable",
      message: "Unable to Detect Location"
    };
  }
  if (error?.code === 3) {
    return {
      status: "timeout",
      message: "Location Request Timed Out"
    };
  }
  return {
    status,
    message: "Unable to Detect Location"
  };
}

function formatAddress(data) {
  return [
    data.street,
    data.locality,
    data.city,
    data.principalSubdivision,
    data.postcode,
    data.countryName
  ]
    .filter((value, index, values) =>
      value && values.indexOf(value) === index
    )
    .join(", ");
}

function formatCoordinates(latitude, longitude) {
  return `Latitude ${latitude.toFixed(5)}, Longitude ${longitude.toFixed(5)}`;
}

export function useLocation({
  enabled = true,
  autoDetect = true,
  watch = false
} = {}) {
  const [status, setStatus] = useState("idle");
  const [coordinates, setCoordinates] = useState(null);
  const [address, setAddress] = useState("");
  const [message, setMessage] = useState("");
  const [addressError, setAddressError] = useState("");
  const watchIdRef = useRef(null);
  const geocodeControllerRef = useRef(null);
  const latestPositionRef = useRef(null);

  const updatePosition = useCallback(async position => {
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    const accuracy = position.coords.accuracy;

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      setStatus("unavailable");
      setMessage("Unable to Detect Location");
      return;
    }

    const nextCoordinates = {
      latitude,
      longitude,
      accuracy: Number.isFinite(accuracy) ? accuracy : null
    };
    latestPositionRef.current = nextCoordinates;
    setCoordinates(nextCoordinates);
    setStatus("success");
    setMessage("Location Detected Successfully");
    setAddress("");
    setAddressError("");

    if (geocodeControllerRef.current) {
      geocodeControllerRef.current.abort();
    }
    const controller = new AbortController();
    geocodeControllerRef.current = controller;

    let readableAddress = "";
    try {
      const params = new URLSearchParams({
        latitude: String(latitude),
        longitude: String(longitude),
        localityLanguage: "en"
      });
      const response = await fetch(`${GEOCODE_URL}?${params}`, {
        signal: controller.signal
      });
      if (!response.ok) {
        throw new Error("Reverse geocoding request failed.");
      }

      const data = await response.json();
      readableAddress = formatAddress(data);
      if (readableAddress) {
        setAddress(readableAddress);
      } else {
        setAddressError("Address unavailable. Showing coordinates.");
      }
    } catch (error) {
      if (error.name !== "AbortError") {
        setAddressError("Address unavailable. Showing coordinates.");
      }
    }
    return {
      coordinates: nextCoordinates,
      address: readableAddress
    };
  }, []);

  const refresh = useCallback(() => {
    return new Promise((resolve, reject) => {
      if (!enabled) {
        reject(new Error("Location detection is not enabled."));
        return;
      }
      if (!("geolocation" in navigator)) {
        setStatus("unsupported");
        setMessage("Location Is Not Supported");
        setCoordinates(null);
        setAddress("");
        setAddressError("");
        reject(new Error("Location Is Not Supported"));
        return;
      }
      if (window.isSecureContext === false) {
        setStatus("unavailable");
        setMessage("Location requires HTTPS or localhost");
        setCoordinates(null);
        setAddress("");
        setAddressError("");
        reject(new Error("Location requires HTTPS or localhost"));
        return;
      }

      setStatus("detecting");
      setMessage("Detecting Location...");
      setAddressError("");
      navigator.geolocation.getCurrentPosition(
        async position => {
          const location = await updatePosition(position);
          resolve(location);
        },
        error => {
          const result = getGeolocationError("unavailable", error);
          setStatus(result.status);
          setMessage(result.message);
          setCoordinates(null);
          setAddress("");
          reject(new Error(result.message));
        },
        {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 30000
        }
      );
    });
  }, [enabled, updatePosition]);

  useEffect(() => {
    if (!enabled || !autoDetect) return undefined;
    refresh().catch(() => {});
    return undefined;
  }, [enabled, autoDetect, refresh]);

  useEffect(() => {
    if (!enabled || !watch || !("geolocation" in navigator)) {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return undefined;
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      updatePosition,
      error => {
        const result = getGeolocationError("unavailable", error);
        setStatus(result.status);
        setMessage(result.message);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000
      }
    );

    return () => {
      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [enabled, updatePosition, watch]);

  useEffect(() => () => {
    if (watchIdRef.current !== null && "geolocation" in navigator) {
      navigator.geolocation.clearWatch(watchIdRef.current);
    }
    if (geocodeControllerRef.current) {
      geocodeControllerRef.current.abort();
    }
  }, []);

  const retry = useCallback(() => {
    return refresh();
  }, [refresh]);

  const displayText = address || (
    coordinates
      ? formatCoordinates(coordinates.latitude, coordinates.longitude)
      : ""
  );

  return {
    status,
    message,
    coordinates,
    address,
    addressError,
    displayText,
    refresh: retry,
    latestPosition: latestPositionRef.current
  };
}
