// T365.3 line 1. Fixture writers, like the editor, first read the revision
// they intend to replace. Browser requests and raw router tests pass through unchanged.
export async function fixtureRevision(method: string, path: string, read: () => Response | Promise<Response>) {
  if (method !== "PUT" || !path.includes("/dyn/l1/variables?")) return {};
  const revision = (await read()).headers.get("X-L1-Revision");
  return revision ? { "X-L1-Revision": revision } : {};
}
