// Entry point: `npm start` (runs this TypeScript file directly with Node's type stripping).

import { buildApp } from "./app.ts";
import { loadConfig } from "./config.ts";

const config = loadConfig();
const { app } = await buildApp(config);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    app.close().finally(() => process.exit(0));
  });
}

try {
  await app.listen({ host: config.host, port: config.port });
} catch (err) {
  if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") {
    console.error(
      [
        "",
        `ПОМИЛКА: порт ${config.port} уже зайнятий.`,
        "Найімовірніше, сервер Case Closed уже запущений в іншому вікні — сайт і так працює:",
        `  http://localhost:${config.port}`,
        "Щоб перезапустити, закрийте те вікно (або Ctrl+C у ньому) і запустіть start.cmd знову.",
        "Якщо вікна не видно, знайдіть процес і зупиніть його:",
        `  netstat -ano | findstr :${config.port}`,
        "  taskkill /PID <номер з останньої колонки> /F",
        "",
      ].join("\n"),
    );
    await app.close();
    process.exit(1);
  }
  throw err;
}
app.log.info(`Case Closed is running: http://localhost:${config.port}`);
app.log.info(`Share it with: cloudflared tunnel --url http://localhost:${config.port}`);
