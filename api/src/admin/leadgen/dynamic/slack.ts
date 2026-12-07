import { postSpeedNotice } from "../../../edge/speed-alarms";
import type { Env } from "../../../env";

export async function postDynAlert(env: Env, text: string, context: Record<string, unknown>): Promise<boolean> {
  try {
    if (!env.SLACK_BOT_TOKEN || !env.SLACK_ALERT_CHANNEL) return false;
    const details = JSON.stringify(context, (key, value: unknown) =>
      /key|token|secret|password/i.test(key) ? "[redacted]" : value,
    );
    return await postSpeedNotice(env, `${text}\n${details}`);
  } catch {
    return false;
  }
}
