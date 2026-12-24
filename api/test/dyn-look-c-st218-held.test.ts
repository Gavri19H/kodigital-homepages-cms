// Runs one case of dyn-look-p05-item-breaks that is held there by an environment value the trial tool can't set: -t "ST-218".
import { vi } from "vitest";
vi.hoisted(() => { process.env.P05_RUN_HELD = "1"; });
import "./dyn-look-p05-item-breaks.test";
