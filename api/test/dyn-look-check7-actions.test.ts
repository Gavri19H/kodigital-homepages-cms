import { vi } from "vitest";
import { check7Suite } from "./helpers/dyn-look-check7-suite";

vi.mock("./helpers/dyn-look-check7-pages", async () =>
  (await import("./helpers/dyn-redirect-fixture")).redirectPages());

check7Suite("actions");
