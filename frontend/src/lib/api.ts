export interface User { id: string; username: string; email: string; role: string; is_active: boolean }
export interface ServerItem {
  id: string;
  name: string;
  ip_address: string | null;
  status: "ONLINE" | "WARNING" | "OFFLINE";
  api_key?: string;
  cpu_threshold: number;
  ram_threshold: number;
  disk_threshold: number;
  ssh_host_pinned?: boolean;
  last_seen_at: string | null;
  created_at: string;
}
export interface MetricPoint { time: string; cpu_percent: number; cpu_cores: number; ram_percent: number; ram_used_bytes: number; ram_total_bytes: number; disk_percent?: number | null; disk_used_bytes?: number | null; disk_total_bytes?: number | null; disk_read_bytes_per_sec?: number | null; disk_write_bytes_per_sec?: number | null; network_sent_bytes_per_sec?: number | null; network_recv_bytes_per_sec?: number | null; uptime_seconds?: number | null; load_1m?: number | null; load_5m?: number | null; load_15m?: number | null }
export interface AlertLogItem { id: number; server_id: string; alert_type: string; severity: string; message: string; triggered_at: string; resolved_at: string | null }

export interface SSHProbeResult {
  ip_address: string;
  ssh_port: number;
  algorithm: string;
  fingerprint_sha256: string;
  public_key: string;
}

export interface SSHProvisionPayload {
  name: string;
  ip_address: string;
  ssh_port: number;
  ssh_username: string;
  ssh_password: string;
  trusted_public_key: string;
  api_base_url?: string;
  interval_seconds?: number;
  server_id?: string;
}

export interface SSHProvisionResult {
  server: ServerItem;
  service_mode: string;
  ssh_host_pinned: boolean;
  telemetry_verified: boolean;
  ingest_url: string;
}

export interface EnrollCommandResult {
  server_id: string;
  expires_at: string;
  ingest_url: string;
  linux_command: string;
  windows_command: string;
  is_loopback_warning: boolean;
}

export function getApiBaseUrl(): string {
  if (typeof window === "undefined") {
    return process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api/v1";
  }
  const configured = process.env.NEXT_PUBLIC_API_URL;
  if (!configured) {
    return `${window.location.protocol}//${window.location.hostname}:8000/api/v1`;
  }
  try {
    return new URL(configured, window.location.origin).href.replace(/\/+$/, "");
  } catch {
    return configured.replace(/\/+$/, "");
  }
}

export function logoutUser() {
  localStorage.removeItem("np_token");
  localStorage.removeItem("np_user");
}

export function getAuthSession(): { token: string | null; user: User | null; mode: "live" } {
  if (typeof window === "undefined") return { token: null, user: null, mode: "live" };
  try {
    return { token: localStorage.getItem("np_token"), user: JSON.parse(localStorage.getItem("np_user") || "null"), mode: "live" };
  } catch {
    logoutUser();
    return { token: null, user: null, mode: "live" };
  }
}

class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const base = getApiBaseUrl();
  const token = getAuthSession().token;
  const response = await fetch(base + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), ...init.headers },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    if (response.status === 401 && token) {
      logoutUser();
      window.location.assign("/login");
    }
    throw new ApiError(typeof body.detail === "string" ? body.detail : `Permintaan gagal (${response.status})`, response.status);
  }
  return response.status === 204 ? undefined as T : response.json();
}

export async function loginApi(username: string, password: string) {
  const result = await request<{ access_token: string; user: User }>("/auth/login", { method: "POST", body: JSON.stringify({ username, password }) });
  localStorage.setItem("np_token", result.access_token);
  localStorage.setItem("np_user", JSON.stringify(result.user));
  return result;
}
export const registerApi = (username: string, email: string, password: string) => request<User>("/auth/register", { method: "POST", body: JSON.stringify({ username, email, password }) });
export const fetchServers = () => request<ServerItem[]>("/servers");
export const createServerApi = (name: string, ip_address: string) => request<ServerItem>("/servers", { method: "POST", body: JSON.stringify({ name, ip_address: ip_address || null }) });
export const updateServerThresholdsApi = (id: string, thresholds: { cpu_threshold: number; ram_threshold: number; disk_threshold: number }) => request<ServerItem>(`/servers/${encodeURIComponent(id)}/thresholds`, { method: "PATCH", body: JSON.stringify(thresholds) });
export const deleteServerApi = (id: string) => request<void>(`/servers/${encodeURIComponent(id)}`, { method: "DELETE" });
export const fetchAlertLogs = (id?: string) => request<AlertLogItem[]>(`/alerts/logs${id ? `?server_id=${encodeURIComponent(id)}` : ""}`);
export async function fetchServerMetrics(id: string) {
  const path = `/metrics/${encodeURIComponent(id)}`;
  const [latest, history] = await Promise.all([
    request<MetricPoint>(`${path}/latest`).catch(error => {
      if (error instanceof ApiError && error.status === 404) return null;
      throw error;
    }),
    request<{ data: MetricPoint[] }>(`${path}/history`),
  ]);
  return { latest, history: history.data };
}

export const probeSshHostApi = (ip_address: string, ssh_port = 22) =>
  request<SSHProbeResult>("/onboarding/ssh/probe", {
    method: "POST",
    body: JSON.stringify({ ip_address, ssh_port }),
  });

export const provisionViaSshApi = (payload: SSHProvisionPayload) =>
  request<SSHProvisionResult>("/onboarding/ssh/provision", {
    method: "POST",
    body: JSON.stringify(payload),
  });

export const createEnrollTokenApi = (serverId: string, api_base_url?: string) =>
  request<EnrollCommandResult>(`/onboarding/servers/${encodeURIComponent(serverId)}/enroll-token`, {
    method: "POST",
    body: JSON.stringify({ api_base_url: api_base_url || null }),
  });
