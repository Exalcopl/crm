import { cronJobs } from "convex/server";
import { api, internal } from "./_generated/api";

const crons = cronJobs();

crons.daily(
  "archive-old-tasks",
  { hourUTC: 1, minuteUTC: 0 },
  api.tasks.archiveOldTasks,
);

crons.interval(
  "sync-order-emails-imap",
  { minutes: 2 },
  internal.orderEmails.syncInboxImap,
);

crons.interval(
  "sync-pz-emails-imap",
  { minutes: 2 },
  internal.pzEmails.syncPzInboxImap,
);

export default crons;

