// Compression at the edge can turn any strong response ETag into a weak one.
export function edgeResponse(reply: Response, mode: "weak" | "untouched" = "weak"): Response {
  const tag = reply.headers.get("ETag");
  if (mode === "weak" && tag?.startsWith('"')) reply.headers.set("ETag", "W/" + tag);
  return reply;
}
