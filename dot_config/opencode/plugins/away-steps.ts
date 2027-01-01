import type { Plugin } from "@opencode-ai/plugin";
import { execFile } from "child_process";

/**
 * away-steps — user-config steps-liberation trigger (no tracked firstmate/opencode material)
 *
 * The binary swap executor is ~/.local/bin/opencode-steps (chezmoi-managed,
 * dot_local/bin/executable_opencode-steps). It owns all logic:
 *   enter   raise agent.build.steps to the away cap while an /afk record stands
 *   restore return to the ordinary cap otherwise
 *   tick    enter-or-restore refresh (idempotent, self-correcting)
 *
 * Trigger contract (captain-approved plugin approach, 2026-12-31):
 * - event command.executed with name "afk"/"quiet" fires at the /afk moment →
 *   immediate tick (throttle bypassed)
 * - event session.idle → tick (last-chance reconciliation, e.g. return while
 *   idle)
 * - self-heal safety net: the /2 cron "opencode-steps tick" documented in
 *   the script header covers transitions the plugin cannot see (e.g. no
 *   session loaded when /afk is typed); every tick is idempotent.
 *
 * All failures are swallowed: a steps swap must never disrupt the session.
 */

const SCRIPT = `${process.env.HOME}/.local/bin/opencode-steps`;
const THROTTLE_MS = 10_000;

let lastRun = 0;
let inFlight = false;

function runTick(reason: string): void {
  const now = Date.now();
  if (inFlight || now - lastRun < THROTTLE_MS) return;
  lastRun = now;
  inFlight = true;
  execFile(
    SCRIPT,
    ["tick"],
    { timeout: 15_000 },
    (err, stdout, stderr) => {
      inFlight = false;
      if (err) {
        // Constant format string (interpolated values passed as args) so a
        // value can never be read as a format specifier.
        console.error("[away-steps] tick (%s) failed:", reason, err.message);
        return;
      }
      const out = `${stdout ?? ""}${stderr ?? ""}`.trim();
      if (out) console.log("[away-steps] tick (%s): %s", reason, out);
    },
  );
}

export const AwayStepsPlugin: Plugin = async () => {
  return {
    event: async (input: { event: { type: string; properties?: any } }) => {
      try {
        const ev = input?.event;
        if (!ev?.type) return;
        if (ev.type === "command.executed") {
          const name: string = ev.properties?.name ?? "";
          if (name === "afk" || name === "quiet") {
            // /afk and /quiet are the exact posture transitions — run
            // promptly, bypassing the throttle window so the swap is not
            // delayed.
            lastRun = 0;
            runTick(`command:${name}`);
          }
          return;
        }
        if (ev.type === "session.idle") runTick("session.idle");
      } catch (err) {
        console.error("[away-steps] event handler error:", err);
      }
    },
  };
};
