/* ==========================================================================
   MP GAME HUB 2.0 — CLIENTE DA API (/api/hub/* e /api/admin/*)
   ========================================================================== */

const CLIENT_ID_KEY = "mp_game_hub_client_id_v1";
const ADMIN_KEY_SESSION = "mp_game_hub_admin_key_v1";
const MY_DEVICE_KEY = "mp_game_hub_my_device_v2";

export function getClientId() {
  let id = localStorage.getItem(CLIENT_ID_KEY);
  if (!id) {
    id = `cli_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
    localStorage.setItem(CLIENT_ID_KEY, id);
  }
  return id;
}

export function getAdminKey() {
  return sessionStorage.getItem(ADMIN_KEY_SESSION) || "";
}

export function setAdminKey(k) {
  if (k) sessionStorage.setItem(ADMIN_KEY_SESSION, k.trim());
  else sessionStorage.removeItem(ADMIN_KEY_SESSION);
}

export function loadMyDevice() {
  try {
    return JSON.parse(localStorage.getItem(MY_DEVICE_KEY) || "null");
  } catch {
    return null;
  }
}

export function saveMyDevice(device) {
  if (device) localStorage.setItem(MY_DEVICE_KEY, JSON.stringify(device));
  else localStorage.removeItem(MY_DEVICE_KEY);
}

export function showToast(message, isError = false) {
  const existing = document.querySelector(".hub-toast");
  if (existing) existing.remove();
  const el = document.createElement("div");
  el.className = "hub-toast";
  if (isError) el.style.borderColor = "var(--error-red)";
  el.textContent = message;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 3800);
}

export async function apiFetch(url, { method = "GET", body = null, admin = false } = {}) {
  const headers = {};
  if (body !== null) headers["Content-Type"] = "application/json";
  if (admin && getAdminKey()) headers["x-admin-key"] = getAdminKey();
  const res = await fetch(url, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Erro HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

// Cache em memória de referência (SoCs, aparelhos, emuladores, drivers)
const mem = {
  reference: null,
  emulators: null,
  drivers: null,
};

export async function getReference(force = false) {
  if (!force && mem.reference) return mem.reference;
  mem.reference = await apiFetch("/api/hub/reference");
  return mem.reference;
}

export async function getEmulators(force = false) {
  if (!force && mem.emulators) return mem.emulators;
  mem.emulators = await apiFetch("/api/hub/emulators");
  return mem.emulators;
}

export async function getDrivers(force = false) {
  if (!force && mem.drivers) return mem.drivers;
  mem.drivers = await apiFetch("/api/hub/drivers");
  return mem.drivers;
}

export function invalidateHubCache() {
  mem.reference = null;
  mem.emulators = null;
  mem.drivers = null;
}

export function formatIsoDate(iso) {
  if (!iso) return "Não informado";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "short", year: "numeric" });
}
