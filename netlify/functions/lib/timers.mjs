// On/off timers for jib lights, block letters and digital signs.
// Checked every 5 minutes by netlify/functions/timers.mjs
import { getData, getKey, setKey } from "./store.mjs";
import { applyLight } from "./tuya.mjs";

export const GROUPS = ["lights", "letters", "digital"];
export const DEFAULT_TZ = "Australia/Sydney";
const DAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

const toMins = (hhmm) => { const [h, m] = String(hhmm).split(":").map(Number); return h * 60 + m; };

// Local day (0=Sun) and minutes since midnight in the crane's time zone
export function localNow(tz = DEFAULT_TZ, date = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-AU", {
    timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((p) => [p.type, p.value]));
  return { day: DAY[parts.weekday], mins: Number(parts.hour) * 60 + Number(parts.minute) };
}

// Should this timer have things ON right now? Handles overnight (e.g. on 18:00, off 06:00).
// "days" are the days the ON time happens.
export function timerWantsOn(timer, { day, mins }) {
  const on = toMins(timer.on), off = toMins(timer.off);
  const days = timer.days || [];
  if (on === off) return false;
  if (on < off) return days.includes(day) && mins >= on && mins < off;
  return (days.includes(day) && mins >= on) || (days.includes((day + 6) % 7) && mins < off);
}

export function cleanTimer(b = {}) {
  const hhmm = (s, d) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(s || "") ? s : d);
  const days = [...new Set((Array.isArray(b.days) ? b.days : []).map(Number).filter((d) => d >= 0 && d <= 6))].sort();
  return { enabled: !!b.enabled, on: hhmm(b.on, "18:00"), off: hhmm(b.off, "23:00"), days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] };
}

export const getTimerState = async () => (await getKey("timer-state")) || {};
export const setTimerState = (s) => setKey("timer-state", s);

// Forget the last action so a changed timer is applied on the next check
export async function resetTimer(craneId, group) {
  const s = await getTimerState();
  delete s[`${craneId}:${group}`];
  await setTimerState(s);
}

// Run every few minutes. Only acts when a timer's wanted state CHANGES,
// so a client can still switch things manually in between.
export async function runTimers(date = new Date()) {
  const data = await getData();
  const state = await getTimerState();
  const log = [];
  for (const crane of data.cranes) {
    const now = localNow(crane.tz || DEFAULT_TZ, date);
    for (const group of GROUPS) {
      const t = crane.timers?.[group];
      const key = `${crane.id}:${group}`;
      if (!t?.enabled) { delete state[key]; continue; }
      const want = timerWantsOn(t, now);
      if (state[key] === want) continue;

      if (group === "digital") {
        // Screen power through VNNOX is added once the NovaCloud keys are set up.
        state[key] = want;
        log.push(`${crane.name} digital signs: ${want ? "on" : "off"} (waiting for sign connection)`);
        continue;
      }
      const devices = (group === "letters" ? crane.letters : crane.zones) || [];
      const results = await Promise.allSettled(devices.map((d) => applyLight(d.deviceId, { type: "power", on: want }, d)));
      const failed = results.filter((r) => r.status === "rejected");
      if (failed.length && failed.length === results.length) {
        log.push(`${crane.name} ${group}: FAILED – ${failed[0].reason.message}`); // retry next run
        continue;
      }
      state[key] = want;
      log.push(`${crane.name} ${group}: ${want ? "on" : "off"}${failed.length ? ` (${failed.length} didn't respond)` : ""}`);
    }
  }
  await setTimerState(state);
  return log;
}
