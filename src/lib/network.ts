// Network helpers. Uses the browser Network Information API where the browser exposes it.
export type NetworkInfo = {
  label: string;
  effectiveType: string | null;
  connType: string | null;
  downlinkMbps: number | null;
  rttMs: number | null;
  saveData: boolean | null;
};

function generationOf(value: string | null | undefined): string {
  if (!value) return "Unknown";
  const v = value.toLowerCase();
  if (v.includes("5g")) return "5G";
  if (v.includes("4g")) return "4G";
  if (v.includes("3g")) return "3G";
  if (v.includes("2g")) return "2G";
  return "Unknown";
}

export function normalizeNetworkLabel(raw: string | null | undefined): string {
  if (!raw) return "Unknown";
  const v = raw.trim().toLowerCase();
  if (!v || v === "unknown") return "Unknown";
  if (v === "none" || v === "offline") return "Offline";
  if (v === "wifi" || v === "wi-fi") return "Wi-Fi";
  if (v === "ethernet") return "Ethernet";
  if (v === "bluetooth") return "Bluetooth";
  if (v === "wimax") return "WiMAX";
  const gen = generationOf(v);
  if (gen !== "Unknown") return gen;
  if (v === "cellular" || v === "cell") return "Cellular";
  return raw.trim();
}

export function readNetworkInfo(): NetworkInfo {
  const empty: NetworkInfo = { label: "Unknown", effectiveType: null, connType: null, downlinkMbps: null, rttMs: null, saveData: null };
  if (typeof navigator === "undefined") return empty;
  if (navigator.onLine === false) return { ...empty, label: "Offline" };
  const nav: any = navigator;
  const conn = nav.connection || nav.mozConnection || nav.webkitConnection || null;
  const connType = typeof conn?.type === "string" && conn.type ? String(conn.type).toLowerCase() : null;
  const effectiveType =
    typeof conn?.effectiveType === "string" && conn.effectiveType ? String(conn.effectiveType).toLowerCase() : null;
  const downlinkMbps = typeof conn?.downlink === "number" && Number.isFinite(conn.downlink) ? conn.downlink : null;
  const rttMs = typeof conn?.rtt === "number" && Number.isFinite(conn.rtt) ? conn.rtt : null;
  const saveData = typeof conn?.saveData === "boolean" ? conn.saveData : null;

  let label = "Unknown";
  if (connType === "wifi") label = "Wi-Fi";
  else if (connType === "ethernet") label = "Ethernet";
  else if (connType === "wimax") label = "WiMAX";
  else if (connType === "bluetooth") label = "Bluetooth";
  else if (connType === "none") label = "Offline";
  else if (connType === "cellular" || connType === "cell") label = generationOf(effectiveType);
  else if (connType) {
    const gen = generationOf(connType);
    label = gen !== "Unknown" ? gen : "Online";
  }
  if (label === "Unknown" && effectiveType) label = generationOf(effectiveType);
  if (label === "Unknown") label = "Online";
  return { label, effectiveType, connType, downlinkMbps, rttMs, saveData };
}

export function networkDetail(d: {
  networkDownlink?: number | null;
  networkRtt?: number | null;
  networkSaveData?: boolean | null;
}): string {
  const parts: string[] = [];
  if (d.networkDownlink !== null && d.networkDownlink !== undefined) parts.push(`${d.networkDownlink} Mbps`);
  if (d.networkRtt !== null && d.networkRtt !== undefined) parts.push(`${Math.round(d.networkRtt)} ms`);
  if (d.networkSaveData) parts.push("Data saver");
  return parts.join(" · ");
}
