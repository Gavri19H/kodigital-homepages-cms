import { registerAnswersMedia } from "./answers-media";
import { registerBinary } from "./binary";
import { registerMulti } from "./multi";

export function register(): void {
  registerMulti();
  registerAnswersMedia();
  registerBinary();
}
