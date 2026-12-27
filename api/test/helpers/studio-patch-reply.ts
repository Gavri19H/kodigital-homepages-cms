import { expect, vi } from "vitest";

// The inspector confirms a PATCH against the returned section and revision.
export function studioPatchReply(publicId: string, request: RequestInit, problems: object[] = []) {
  const columns = JSON.parse(String(request.body));
  return Response.json({ ...columns, public_id: publicId, content_json: JSON.parse(columns.content_json), problems },
    { headers: { ETag: '"saved"' } });
}

// The VM has no navigation. Listen to the same acknowledgement the editor uses.
export async function saveInStudio(studio: { on(name: string, notify: () => void): void },
  button: { click(): void }, wait?: { timeout: number; interval?: number }) {
  const saved = vi.fn();
  studio.on("saved", saved);
  button.click();
  await vi.waitFor(() => expect(saved).toHaveBeenCalledOnce(), wait);
}
