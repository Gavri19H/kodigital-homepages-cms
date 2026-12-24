import admin from "../../src/admin/router";

// A Variables save names the version it was made from (X-L1-Revision, WORK-24DEC item 15). For a test about something else,
// this admin reads the tab first, as the Variables tab does, and sends what it read. A save that sets the header is sent as it
// is, and so is one from a page's own script (they all set credentials): a script that forgets the header has to stay red.
const HEADER = "X-L1-Revision";
const request = async (...args: Parameters<typeof admin.request>) => {
  const [url, init, ...rest] = args;
  if (typeof url !== "string" || (init as { credentials?: string } | undefined)?.credentials !== undefined || init?.method !== "PUT" || !/\/dyn\/l1\/variables(\?|$)/.test(url)) return admin.request(...args);
  const headers = new Headers(init.headers);
  if (!headers.has(HEADER)) {
    const revision = (await admin.request(url, {}, ...rest)).headers.get(HEADER);
    if (revision) headers.set(HEADER, revision);
  }
  return admin.request(url, { ...init, headers }, ...rest);
};
export default new Proxy(admin, { get: (target, key) => key === "request" ? request : Reflect.get(target, key, target) });
