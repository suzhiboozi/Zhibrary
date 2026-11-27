const API = "/api";

export async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API}${path}`, {
      ...options,
      credentials: "same-origin",
      signal: options.signal || AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json", ...options.headers },
    });
  } catch (error) {
    throw new Error(
      error.name === "TimeoutError"
        ? "The library took too long to respond. Please try again."
        : "Cannot reach the library. Check that the backend is running and try again.",
    );
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith("/auth/"))
      window.dispatchEvent(new Event("libris:session-expired"));
    throw new Error(
      data.message || `Request failed with status ${response.status}`,
    );
  }
  return data;
}
