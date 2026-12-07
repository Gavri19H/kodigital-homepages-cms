import {
  createProductOffer, deleteProductOffer, duplicateProductOffer, InvalidProductOffer,
  listProductOffers, loadProductOffer, saveProductOffer,
} from "../../../../public/leadgen/dynamic/l8/store";
import type { AdminContext } from "../../offers-handlers";

function missingOffer(c: AdminContext): Response {
  return c.json({ error: "This product offer doesn't exist." }, 404);
}

export async function listOffersHandler(c: AdminContext): Promise<Response> {
  return c.json({ items: await listProductOffers(c.env.DB) });
}

export async function readOfferHandler(c: AdminContext): Promise<Response> {
  const doc = await loadProductOffer(c.env.DB, c.req.param("id")!);
  return doc ? c.json(doc) : missingOffer(c);
}

export async function writeOfferHandler(c: AdminContext): Promise<Response> {
  let input: unknown;
  try {
    input = await c.req.json();
  } catch {
    return c.json({ error: "Send the product offer as valid JSON." }, 400);
  }

  try {
    const id = c.req.param("id");
    if (id === undefined) return c.json(await createProductOffer(c.env.DB, input), 201);
    const doc = await saveProductOffer(c.env.DB, id, input);
    return doc ? c.json(doc) : missingOffer(c);
  } catch (error) {
    if (error instanceof InvalidProductOffer) return c.json({ error: error.message, issues: error.issues }, 400);
    throw error;
  }
}

export async function duplicateOfferHandler(c: AdminContext): Promise<Response> {
  try {
    const doc = await duplicateProductOffer(c.env.DB, c.req.param("id")!);
    return doc ? c.json(doc, 201) : missingOffer(c);
  } catch (error) {
    if (error instanceof InvalidProductOffer) return c.json({ error: error.message, issues: error.issues }, 400);
    throw error;
  }
}

export async function deleteOfferHandler(c: AdminContext): Promise<Response> {
  const result = await deleteProductOffer(c.env.DB, c.req.param("id")!);
  if (result === "missing") return missingOffer(c);
  if (result === "in_use") {
    return c.json({ error: "Remove this product offer from its auctions before deleting it.", reason: "in_use" }, 409);
  }
  return c.body(null, 204);
}
