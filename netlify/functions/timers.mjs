// Scheduled job: checks every crane's on/off timers every 5 minutes.
import { runTimers } from "./lib/timers.mjs";

export default async () => {
  const log = await runTimers();
  if (log.length) console.log(log.join("\n"));
  return new Response("ok");
};

export const config = { schedule: "*/5 * * * *" };
