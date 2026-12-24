// On GitHub, closing a single-process browser hangs until it is killed after 30 seconds.
export const browserArgs = process.env.GITHUB_ACTIONS === "true" ? [] : ["--single-process"];
