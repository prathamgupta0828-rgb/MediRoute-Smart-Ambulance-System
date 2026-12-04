const API_URL = import.meta.env.VITE_API_URL ||
  "/api";

export async function apiRequest(path, options = {}) {
  const token = localStorage.getItem("mediroute_token");

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      method: options.method || "GET",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(options.body
        ? { body: JSON.stringify(options.body) }
        : {})
    });
  } catch (error) {
    throw new Error("Cannot reach the MediRoute server. Please check that the backend is running.");
  }

  const contentType = response.headers.get("content-type") || "";
  let data;

  try {
    data = contentType.includes("application/json")
      ? await response.json()
      : await response.text();
  } catch {
    data = null;
  }

  if (!response.ok) {
    if (typeof data === "string" && data.trim()) {
      throw new Error(data);
    }
    throw new Error(data?.message || "Something went wrong");
  }

  return typeof data === "object" && data !== null ? data : {};
}
