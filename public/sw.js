/* TrackSphere background alerts.
 *
 * Push messages carry no payload. The worker wakes, reads the commands the API
 * has queued for this account, and shows one high-priority notification per
 * command. Tapping a notification opens (or focuses) the tracking page, where
 * the queued command actually runs: browsers never expose the torch, audio or
 * the operating system lock to a worker.
 */

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const COPY = {
  alarm: {
    title: "Loud alarm requested",
    body: "Open TrackSphere to play the alarm at full volume.",
  },
  torch: {
    title: "Torch requested",
    body: "Open TrackSphere to switch the flashlight on.",
  },
  torch_off: {
    title: "Turn the torch off",
    body: "Open TrackSphere to stop the flashlight.",
  },
  lock: {
    title: "This device was locked",
    body: "Open TrackSphere to show the lock screen and enter the code.",
  },
};

async function pending() {
  try {
    const response = await fetch("/api/push/pending", {
      credentials: "include",
      cache: "no-store",
      headers: { accept: "application/json" },
    });
    if (!response.ok) return [];
    const data = await response.json();
    return Array.isArray(data.commands) ? data.commands : [];
  } catch {
    return [];
  }
}

async function deliver() {
  const commands = await pending();
  if (commands.length === 0) {
    await self.registration.showNotification("TrackSphere", {
      body: "New activity on a tracked device. Open the dashboard to see it.",
      tag: "ts-generic",
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      data: { url: "/" },
    });
    return;
  }
  for (const command of commands.slice(0, 3)) {
    const copy = COPY[command.kind] || {
      title: "Device command",
      body: "Open TrackSphere to handle it.",
    };
    await self.registration.showNotification(copy.title, {
      body: `${command.deviceName || "Your device"} — ${copy.body}`,
      tag: `ts-command-${command.id}`,
      renotify: true,
      requireInteraction: true,
      vibrate: [700, 300, 700, 300, 700, 300, 900],
      icon: "/favicon.svg",
      badge: "/favicon.svg",
      data: {
        url: `/connect?command=${encodeURIComponent(command.id)}`,
        deviceId: command.deviceId,
        kind: command.kind,
      },
    });
  }
}

self.addEventListener("push", (event) => {
  event.waitUntil(deliver());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = data.url || "/connect";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      for (const client of windows) {
        if (client.url.includes("/connect")) {
          await client.focus();
          client.postMessage({ type: "ts-command", url: target });
          return;
        }
      }
      await self.clients.openWindow(target);
    })(),
  );
});
