import { eventLinkErrors } from "../lib/event-results";
import authRouter from "./auth";
import { callbackSession, checkOrigin, requireUser } from "../middlewares/require-user";
import { Router, type IRouter } from "express";
import devicesRouter from "./devices";
import googleCalendarRouter from "./google-calendar";
import healthRouter from "./health";
import runsRouter from "./runs";
import liftSessionsRouter from "./lift-sessions";
import dashboardRouter from "./dashboard";
import stravaRouter from "./strava";
import templatesRouter from "./templates";
import prsRouter from "./prs";
import goalsRouter from "./goals";
import eventsRouter from "./events";
import calendarRouter from "./calendar";
import planLinksRouter from "./plan-links";
import planSharingRouter from "./plan-sharing";
import plansRouter from "./plans";
import profileRouter from "./profile";
import trainingActivitiesRouter from "./training-activities";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
router.use((req, res, next) => {
  if (req.method === "GET" && ["/strava/callback", "/devices/coros/callback", "/google-calendar/callback"].includes(req.path)) {
    return callbackSession(req, res, next);
  }
  return requireUser(req, res, next);
});
router.use(checkOrigin);
router.use(devicesRouter);
router.use("/google-calendar", googleCalendarRouter);
router.use(runsRouter);
router.use(liftSessionsRouter);
router.use(dashboardRouter);
router.use(stravaRouter);
router.use(templatesRouter);
router.use(prsRouter);
router.use(goalsRouter);
router.use(eventsRouter);
router.use(calendarRouter);
router.use(plansRouter);
router.use(planLinksRouter);
router.use(planSharingRouter);
router.use(profileRouter);
router.use(trainingActivitiesRouter);
router.use(eventLinkErrors);

export default router;
