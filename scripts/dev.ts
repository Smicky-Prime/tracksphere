// Run the API and the Vite dev server together: `bun run dev`.
import { spawn } from "bun";

const api = spawn(["bun", "--watch", "server/index.ts"], { stdout: "inherit", stderr: "inherit", stdin: "inherit" });

const web = spawn(["bun", "node_modules/vite/bin/vite.js"], { stdout: "inherit", stderr: "inherit", stdin: "inherit" });

function stop() {
  try {
    api.kill();
  } catch {
    // ignore
  }
  try {
    web.kill();
  } catch {
    // ignore
  }
}

process.on("SIGINT", () => {
  stop();
  process.exit(0);
});
process.on("SIGTERM", () => {
  stop();
  process.exit(0);
});

await Promise.race([api.exited, web.exited]);
stop();
