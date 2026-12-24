import express, { type Express, type ErrorRequestHandler } from "express";
import cookieParser from "cookie-parser";
import pinoHttp from "pino-http";
import router from "./routes";
import { logger } from "./lib/logger";

const app: Express = express();
// Only accept forwarded IPs from the explicit addresses of the app proxy.
if (process.env.UFT_TRUSTED_PROXIES) app.set("trust proxy", process.env.UFT_TRUSTED_PROXIES);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);
// All browser traffic goes through the same-origin app proxy.
app.use(cookieParser());
app.use("/api", (_req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});
// Parse only normalized recording uploads with the larger limit. Never echo
// a malformed payload or send the readings to an error handler that logs it.
const uploadError: ErrorRequestHandler = (error, _req, res, _next) => {
  res.status(error.status === 413 ? 413 : 400).json({ error: "Check the activity recording and its size." });
};
app.post("/api/devices/recordings/:kind/:id/file", express.json({ limit: "1mb" }), uploadError);
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use("/api", router);

export default app;
