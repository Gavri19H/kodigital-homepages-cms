// T355.1: colours, each choice from the press to the visitor and back, and saved before.
import { SETTINGS, WIDTHS, rows } from "./helpers/dyn-t355-1";
for (const width of WIDTHS) for (const i of [0,1]) rows(SETTINGS[i]!, width);
