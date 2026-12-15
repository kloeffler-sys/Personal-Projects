import app from "./app";
import { logger } from "./lib/logger";

const port = Number(process.env.PORT ?? 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("Invalid PORT");
}

const host = process.env.REPL_ID || process.env.REPLIT_DEPLOYMENT ? "0.0.0.0" : "127.0.0.1";
app.listen(port, host, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }

  logger.info({ port }, "Server listening");
});
