import { ulid } from "../../../../leadgen/ids";
import type { DynIssue } from "../registry";
import { DEFAULT_OFFER_SETTINGS, keyFromName, productPaymentFields, validateOfferDoc, type OfferDoc, type OfferPriceList, type OfferProduct } from "./model";

type OfferSummary = Required<Pick<OfferDoc, "id" | "name" | "provider" | "mode" | "status">> & { products: number };

// Product keys have already been resolved by identifyOffer when the write batch is built.
function settingsForStorage(doc: OfferDoc) {
  const byProduct = doc.products.flatMap(product => {
    const fields = productPaymentFields(product);
    return Object.keys(fields).length ? [[product.key!, fields] as const] : [];
  });
  return {
    ...doc.settings,
    payment_settings: doc.payment_settings,
    label_settings: doc.label_settings,
    product_payments: byProduct.length ? Object.fromEntries(byProduct) : undefined,
  };
}

export async function listProductOffers(db: D1Database): Promise<OfferSummary[]> {
  const { results } = await db.prepare(`
    SELECT o.public_id AS id, o.name, o.provider, o.mode, o.status, COUNT(p.id) AS products
    FROM leadgen_dyn_product_offers o
    LEFT JOIN leadgen_dyn_products p ON p.product_offer_id = o.id
    GROUP BY o.id ORDER BY o.name COLLATE NOCASE, o.id
  `).all<OfferSummary>();
  return results;
}

// The whole offer as one text: a Save reads it and its write checks it again. Binds the default settings.
const offerDocumentSql = `json_object(
      'id', o.public_id, 'name', o.name, 'provider', o.provider, 'mode', o.mode, 'status', o.status,
      'products', (SELECT json_group_array(json_object(
        'id', p.public_id, 'key', p.key, 'name', p.name, 'kind', p.kind,
        'addon', json(CASE WHEN p.addon THEN 'true' ELSE 'false' END),
        'regular_cents', p.regular_cents, 'first_cents', p.first_cents,
        'interval', json_object('unit', p.interval_unit, 'count', p.interval_count),
        'renews_into', p.renews_into_key, 'trial_days', p.trial_days, 'provider_ref', p.provider_ref,
        'labels', json(CASE WHEN json_valid(p.labels_json) THEN p.labels_json ELSE '[]' END)
      ) ORDER BY p.position, p.id) FROM leadgen_dyn_products p WHERE p.product_offer_id = o.id),
      'price_lists', (SELECT json_group_array(json_object(
        'id', l.public_id, 'key', l.key, 'name', l.name, 'kind', l.kind, 'label', l.label,
        'starts_at', CASE WHEN l.kind = 'sale' THEN l.starts_at END,
        'ends_at', CASE WHEN l.kind = 'sale' THEN l.ends_at END,
        'items', (SELECT json_group_array(json_object(
          'product', p.key, 'price_cents', i.price_cents, 'provider_ref', i.provider_ref
        ) ORDER BY i.rowid) FROM leadgen_dyn_price_list_items i
          JOIN leadgen_dyn_products p ON p.id = i.product_id AND p.product_offer_id = l.product_offer_id
          WHERE i.price_list_id = l.id)
      ) ORDER BY l.position, l.id) FROM leadgen_dyn_price_lists l WHERE l.product_offer_id = o.id),
      'codes', json_object(
        'from_link', json(CASE WHEN o.codes_from_link THEN 'true' ELSE 'false' END),
        'items', (SELECT json_group_array(json_object(
          'code', c.code, 'kind', c.kind, 'list', l.key
        ) ORDER BY c.rowid) FROM leadgen_dyn_codes c
          LEFT JOIN leadgen_dyn_price_lists l ON l.id = c.price_list_id AND l.product_offer_id = c.product_offer_id
          WHERE c.product_offer_id = o.id)
      ),
      'settings', json_patch(?, CASE WHEN json_valid(o.settings_json) THEN o.settings_json ELSE '{}' END)
    )`;

export async function readOfferSnapshot(db: D1Database, publicId: string) {
  // One snapshot keeps prices, provider references and settings from the same save.
  const row = await db.prepare(`
    SELECT ${offerDocumentSql} AS document, o.settings_json, o.updated_at FROM leadgen_dyn_product_offers o WHERE o.public_id = ?
  `).bind(JSON.stringify(DEFAULT_OFFER_SETTINGS), publicId).first<{ document: string; settings_json: string; updated_at: string }>();
  // Optional OfferDoc fields are absent on the wire and NULL in their columns.
  if (!row) return null;
  const doc: OfferDoc & { settings: ReturnType<typeof settingsForStorage> } =
    JSON.parse(row.document, (_key, value) => value === null ? undefined : value);
  if (!doc.settings?.payment_settings && !doc.settings?.label_settings && !doc.settings?.product_payments) {
    return { doc, storedSettings: row.settings_json, storedDocument: row.document, number: row.updated_at };
  }
  const { payment_settings, label_settings, product_payments, ...settings } = doc.settings;
  if (product_payments) {
    for (const product of doc.products) {
      if (product.key !== undefined && Object.hasOwn(product_payments, product.key)) {
        Object.assign(product, productPaymentFields(product_payments[product.key]!));
      }
    }
  }
  const offer: OfferDoc = {
    ...doc, settings,
    ...(payment_settings !== undefined && { payment_settings }),
    ...(label_settings !== undefined && { label_settings }),
  };
  return { doc: offer, storedSettings: row.settings_json, storedDocument: row.document, number: row.updated_at };
}

export type StoredOffer = { doc: OfferDoc; number: string };

export async function loadProductOffer(db: D1Database, publicId: string): Promise<OfferDoc | null> {
  return (await readOfferSnapshot(db, publicId))?.doc ?? null;
}

export class InvalidProductOffer extends Error {
  constructor(readonly issues: DynIssue[]) {
    super(issues[0]!.message);
  }
}

type ReadOptions = Parameters<typeof validateOfferDoc>[1];

function validated(value: unknown, options?: ReadOptions): OfferDoc {
  const { doc, issues } = validateOfferDoc(value, options);
  if (!doc) throw new InvalidProductOffer(issues);
  return doc;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

type CatalogRow = { id?: string; key?: string; name: string };

function validatedEdit(value: unknown, saved: OfferDoc, options?: ReadOptions): OfferDoc {
  if (!isRecord(value) || !Array.isArray(value.products) || !Array.isArray(value.price_lists)) return validated(value, options);
  const savedProducts = new Map(saved.products.map(p => [p.id, p]));
  const savedProductsByKey = new Map(saved.products.map(p => [p.key, p]));
  const savedLists = new Map(saved.price_lists.map(l => [l.id, l]));
  const removedKeys = new Set(saved.products.map(p => p.key));
  const products = value.products.map((row: unknown) => {
    if (!isRecord(row)) return row;
    const previous = typeof row.id === "string" ? savedProducts.get(row.id) : undefined;
    if (previous) removedKeys.delete(previous.key);
    if (typeof row.key === "string") removedKeys.delete(row.key);
    // A saved ID keeps its key. A row submitted without an ID can reuse a stable key.
    const inherited = previous ?? (typeof row.key === "string" && !row.key.startsWith("new_")
      ? savedProductsByKey.get(row.key) : undefined);
    const product = { ...row };
    if (previous && product.key === undefined) product.key = previous.key;
    for (const [key, field] of Object.entries(productPaymentFields(inherited ?? {}))) {
      if (product[key] === undefined) product[key] = field;
    }
    return product;
  });
  const price_lists = value.price_lists.map((row: unknown) => {
    if (!isRecord(row) || typeof row.id !== "string" || row.key !== undefined) return row;
    const previous = savedLists.get(row.id);
    return previous ? { ...row, key: previous.key } : row;
  });
  const input = {
    ...value, products, price_lists,
    payment_settings: value.payment_settings === undefined ? saved.payment_settings : value.payment_settings,
    label_settings: value.label_settings === undefined ? saved.label_settings : value.label_settings,
  };
  const { doc, issues } = validateOfferDoc(input, options);
  if (doc) return doc;
  if (!removedKeys.size) throw new InvalidProductOffer(issues);

  // Validate at submitted indices so the editor can locate every error.
  // Only a previously saved price can disappear with its removed product.
  const removedPricePaths = new Set<string>();
  const retainedLists = price_lists.map((row: unknown, listIndex: number) => {
    if (!isRecord(row) || typeof row.id !== "string") return row;
    const previous = savedLists.get(row.id);
    if (!previous || !Array.isArray(row.items)) return row;
    const stale = new Set(previous.items.filter(i => removedKeys.has(i.product)).map(i => i.product));
    const items = row.items.filter((item: unknown, itemIndex: number) => {
      if (!isRecord(item) || typeof item.product !== "string" || !stale.has(item.product)) return true;
      removedPricePaths.add(`price_lists[${listIndex}].items[${itemIndex}].product`);
      return false;
    });
    return { ...row, items };
  });
  const remainingIssues = issues.filter(issue => !removedPricePaths.has(issue.path));
  if (remainingIssues.length) throw new InvalidProductOffer(remainingIssues);
  return validated({ ...input, price_lists: retainedLists }, options);
}

function identifyRows<T extends CatalogRow>(
  rows: T[], previous: T[] | undefined, field: "products" | "price_lists", taken: Set<string>,
) {
  const byId = new Map(previous?.map(row => [row.id, row]));
  const keys = new Map<string, string>();
  const products = field === "products";
  const identified = rows.map((row, index) => {
    const saved = row.id === undefined ? undefined : byId.get(row.id);
    if (previous && row.id !== undefined && !saved) {
      throw new InvalidProductOffer([{
        path: `${field}[${index}].id`, code: "invalid_value",
        message: products ? "Choose a saved product from this offer." : "Choose a saved price list from this offer.",
      }]);
    }
    const key = saved?.key ?? (row.key && !row.key.startsWith("new_") ? row.key : keyFromName(row.name, taken));
    if (row.key !== undefined) keys.set(row.key, key);
    return { ...row, key, id: saved?.id ?? ((products ? "lgpi_" : "lgpr_") + ulid()) };
  });
  return { rows: identified, keys };
}

type OfferToWrite = OfferDoc & { id: string };

function identifyOffer(doc: OfferDoc, saved?: OfferDoc, options?: ReadOptions): OfferToWrite {
  const taken = new Set<string>();
  for (const row of [...(saved?.products ?? []), ...(saved?.price_lists ?? [])]) {
    if (row.key !== undefined) taken.add(row.key);
  }
  for (const row of [...doc.products, ...doc.price_lists]) {
    if (row.key !== undefined && !row.key.startsWith("new_")) taken.add(row.key);
  }
  const products = identifyRows(doc.products, saved?.products, "products", taken);
  const lists = identifyRows(doc.price_lists, saved?.price_lists, "price_lists", taken);
  const result = {
    ...doc, id: saved?.id ?? ("lgpo_" + ulid()), status: doc.status ?? saved?.status ?? "active",
    products: products.rows.map(p => ({
      ...p, renews_into: p.renews_into === undefined ? undefined : products.keys.get(p.renews_into),
    })),
    price_lists: lists.rows.map(l => ({
      ...l, items: l.items.map(i => ({ ...i, product: products.keys.get(i.product)! })),
    })),
    codes: {
      from_link: doc.codes.from_link,
      items: doc.codes.items.map(c => ({ ...c, list: c.list === undefined ? undefined : lists.keys.get(c.list) })),
    },
  };
  // An edited key is an alias for its saved row. Restoring it must not give
  // a different row the same key.
  if (saved) validated(result, options);
  return result;
}

const offerIdSql = "SELECT id FROM leadgen_dyn_product_offers WHERE public_id = ?";

function clearPricesAndCodes(db: D1Database, publicId: string, scope: string): D1PreparedStatement[] {
  return [
    db.prepare(`DELETE FROM leadgen_dyn_price_list_items WHERE price_list_id IN
      (SELECT id FROM leadgen_dyn_price_lists WHERE product_offer_id = (${scope}))`).bind(publicId),
    db.prepare(`DELETE FROM leadgen_dyn_codes WHERE product_offer_id = (${scope})`).bind(publicId),
  ];
}

async function writeOffer(db: D1Database, doc: OfferToWrite, settings = JSON.stringify(settingsForStorage(doc)),
  stored?: { storedSettings: string; storedDocument: string; number: string }): Promise<boolean> {
  const fromLink = Number(doc.codes.from_link);
  // Bound JSON arrays keep the number of bindings constant as the catalog grows.
  const products = JSON.stringify(doc.products);
  const lists = JSON.stringify(doc.price_lists);
  const creating = stored === undefined;
  const statements = [creating
    ? db.prepare(`INSERT INTO leadgen_dyn_product_offers
        (name, provider, mode, status, settings_json, codes_from_link, public_id) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(doc.name, doc.provider, doc.mode, doc.status, settings, fromLink, doc.id)
    // A changed snapshot yields NULL for the required settings column and rolls back
    // the batch. The caller then merges and validates against the newer offer. The snapshot is all this write
    // replaces: name, plans, price lists and codes too. updated_at is the offer's running number: up at every write.
    : db.prepare(`UPDATE leadgen_dyn_product_offers SET name = ?, provider = ?, mode = ?, status = ?,
        settings_json = (SELECT ? WHERE settings_json = ? AND updated_at = ? AND ? =
          (SELECT ${offerDocumentSql} FROM leadgen_dyn_product_offers o WHERE o.public_id = ?)), codes_from_link = ?,
        updated_at = MAX(datetime(updated_at, '+1 second'), datetime('now'))
        WHERE public_id = ?`)
      .bind(doc.name, doc.provider, doc.mode, doc.status, settings, stored.storedSettings, stored.number, stored.storedDocument,
        JSON.stringify(DEFAULT_OFFER_SETTINGS), doc.id, fromLink, doc.id)];
  if (!creating) {
    statements.push(...clearPricesAndCodes(db, doc.id, offerIdSql),
      db.prepare(`DELETE FROM leadgen_dyn_price_lists WHERE product_offer_id = (${offerIdSql})
        AND public_id NOT IN (SELECT value ->> 'id' FROM json_each(?))`).bind(doc.id, lists),
      db.prepare(`DELETE FROM leadgen_dyn_products WHERE product_offer_id = (${offerIdSql})
        AND public_id NOT IN (SELECT value ->> 'id' FROM json_each(?))`).bind(doc.id, products));
  }
  statements.push(
    db.prepare(`INSERT INTO leadgen_dyn_products
      (product_offer_id, public_id, key, name, kind, addon, regular_cents, first_cents, interval_unit,
       interval_count, renews_into_key, trial_days, provider_ref, labels_json, position)
      SELECT o.id, p.value ->> 'id', p.value ->> 'key', p.value ->> 'name', p.value ->> 'kind',
        p.value ->> 'addon', p.value ->> 'regular_cents', p.value ->> 'first_cents', p.value ->> '$.interval.unit',
        p.value ->> '$.interval.count', p.value ->> 'renews_into', p.value ->> 'trial_days',
        p.value ->> 'provider_ref', p.value -> 'labels', p.key
      FROM leadgen_dyn_product_offers o, json_each(?) p WHERE o.public_id = ?
      ON CONFLICT(public_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, addon = excluded.addon,
        regular_cents = excluded.regular_cents, first_cents = excluded.first_cents, interval_unit = excluded.interval_unit,
        interval_count = excluded.interval_count, renews_into_key = excluded.renews_into_key, trial_days = excluded.trial_days,
        provider_ref = excluded.provider_ref, labels_json = excluded.labels_json, position = excluded.position
      WHERE leadgen_dyn_products.product_offer_id = excluded.product_offer_id`).bind(products, doc.id),
    db.prepare(`INSERT INTO leadgen_dyn_price_lists
      (product_offer_id, public_id, key, name, kind, label, starts_at, ends_at, position)
      SELECT o.id, l.value ->> 'id', l.value ->> 'key', l.value ->> 'name', l.value ->> 'kind',
        l.value ->> 'label', l.value ->> 'starts_at', l.value ->> 'ends_at', l.key
      FROM leadgen_dyn_product_offers o, json_each(?) l WHERE o.public_id = ?
      ON CONFLICT(public_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, label = excluded.label,
        starts_at = excluded.starts_at, ends_at = excluded.ends_at, position = excluded.position
      WHERE leadgen_dyn_price_lists.product_offer_id = excluded.product_offer_id`).bind(lists, doc.id),
    db.prepare(`INSERT INTO leadgen_dyn_price_list_items (price_list_id, product_id, price_cents, provider_ref)
      SELECT l.id, p.id, i.value ->> 'price_cents', i.value ->> 'provider_ref'
      FROM json_each(?) draft JOIN leadgen_dyn_price_lists l ON l.public_id = draft.value ->> 'id'
      JOIN json_each(draft.value, '$.items') i
      JOIN leadgen_dyn_products p ON p.product_offer_id = l.product_offer_id AND p.key = i.value ->> 'product'
      WHERE l.product_offer_id = (${offerIdSql}) ORDER BY draft.key, i.key`).bind(lists, doc.id),
    db.prepare(`INSERT INTO leadgen_dyn_codes (product_offer_id, code, kind, price_list_id)
      SELECT o.id, c.value ->> 'code', c.value ->> 'kind', l.id
      FROM leadgen_dyn_product_offers o, json_each(?) c
      LEFT JOIN leadgen_dyn_price_lists l ON l.product_offer_id = o.id AND l.key = c.value ->> 'list'
      WHERE o.public_id = ? ORDER BY c.key`).bind(JSON.stringify(doc.codes.items), doc.id),
  );
  const [offer] = await db.batch(statements);
  return offer!.meta.changes > 0;
}

export async function createProductOffer(db: D1Database, value: unknown, publicId?: string): Promise<OfferDoc> {
  const doc = identifyOffer(validated(value));
  if (publicId) doc.id = publicId;
  await writeOffer(db, doc);
  return doc;
}

function catalogText({ name, provider, mode, status, products, price_lists, codes }: OfferDoc): string {
  // Product columns have a fixed storage order. Payment fields travel in settings_json.
  // Keep the order of rows and of the JSON values within each row.
  const rows = products.map(p => [
    p.id, p.key, p.name, p.kind, p.addon, p.regular_cents, p.first_cents, p.interval.unit, p.interval.count,
    p.renews_into, p.trial_days, p.provider_ref, p.labels,
  ]);
  return JSON.stringify([name, provider, mode, status, rows, price_lists, codes]);
}

// INT-M19 gate fix: R2-6 (c00a53be) reads the Save without the coupon rule; L9b-27 (200ef176) compares the bytes
// that would be stored, so a new key order inside a stored value (e.g. label_settings.static) is a change and writes.
function untouched(value: unknown, saved: { doc: OfferDoc; storedSettings: string }): boolean {
  try {
    const relaxed = { couponRule: false };
    const doc = identifyOffer(validatedEdit(value, saved.doc, relaxed), saved.doc, relaxed);
    return JSON.stringify(settingsForStorage(doc)) === saved.storedSettings && catalogText(doc) === catalogText(saved.doc);
  } catch (error) {
    if (error instanceof InvalidProductOffer) return false;
    throw error;
  }
}

// A Save repeated after a lost answer: is all of it stored already? Its new rows have no ID yet, so they are the stored
// rows at their places. A stored value the Save doesn't name is a difference: another window may have set it.
function alreadyStored(value: unknown, saved: { doc: OfferDoc; storedSettings: string }): boolean {
  const { doc } = saved;
  if (!isRecord(value) || (["payment_settings", "label_settings"] as const).some(k => value[k] === undefined && doc[k] !== undefined)) return false;
  const atSavedRows = (rows: unknown, stored: (OfferProduct | OfferPriceList)[]) => {
    if (!Array.isArray(rows) || rows.length !== stored.length) return null;
    const placed = rows.map((row: unknown, index) => {
      const previous = stored[index]!;
      if (!isRecord(row) || Object.keys(productPaymentFields(previous as OfferProduct)).some(k => row[k] === undefined)) return null;
      if (row.id !== undefined) return row;
      const named = typeof row.key === "string" && !row.key.startsWith("new_");
      return named && row.key !== previous.key ? null : { ...row, id: previous.id };
    });
    return placed.includes(null) ? null : placed;
  };
  const products = atSavedRows(value.products, doc.products);
  const price_lists = atSavedRows(value.price_lists, doc.price_lists);
  return products !== null && price_lists !== null && untouched({ ...value, products, price_lists }, saved);
}

// The rows a lost Save added are stored by now: the next Save from that page still sends them without their IDs.
function withStoredIds(value: unknown, lost: unknown, doc: OfferDoc): unknown {
  if (!isRecord(value) || !isRecord(lost)) return value;
  const named = (rows: unknown, sent: unknown, stored: { id?: string }[]) => {
    if (!Array.isArray(rows) || !Array.isArray(sent)) return rows;
    const ids = new Map(sent.map((row: unknown, index) => [isRecord(row) ? row.key : undefined, stored[index]?.id]));
    return rows.map((row: unknown) => isRecord(row) && row.id === undefined && row.key !== undefined && ids.has(row.key)
      ? { ...row, id: ids.get(row.key) } : row);
  };
  return { ...value, products: named(value.products, lost.products, doc.products),
    price_lists: named(value.price_lists, lost.price_lists, doc.price_lists) };
}

// `refuse` comes with a Save that names the version it was made from. It is asked about the offer as stored in every
// round, before anything is written, unless all that was sent is stored already. `lost` are the page's own earlier Saves
// that never got an answer: `own` says that one of them is exactly what is stored. Answers the offer with its number.
export async function saveProductOffer<Refused = never>(
  db: D1Database, publicId: string, value: unknown, refuse?: (stored: StoredOffer, own: boolean) => Promise<Refused | undefined>,
  lost: unknown[] = [],
): Promise<StoredOffer | Refused | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const saved = await readOfferSnapshot(db, publicId);
    if (!saved) return null;
    let edit = value;
    if (refuse) {
      if (alreadyStored(value, saved)) return saved;
      const own = lost.find(sent => alreadyStored(sent, saved));
      const refused = await refuse(saved, own !== undefined);
      if (refused !== undefined) return refused;
      if (own !== undefined) edit = withStoredIds(value, own, saved.doc);
    }
    // Open + Save with no edit writes nothing (and keeps updated_at): the editor never writes a value you did not change.
    // Checked before the save rules, so an untouched offer saved before a newer rule (the coupon rule) never errors.
    if (untouched(edit, saved)) return saved;
    const doc = identifyOffer(validatedEdit(edit, saved.doc), saved.doc);
    const settings = JSON.stringify(settingsForStorage(doc));
    try {
      return await writeOffer(db, doc, settings, saved) ? await readOfferSnapshot(db, publicId) : null;
    } catch (error) {
      const message = error instanceof Error ? `${error.message} ${error.cause ?? ""}` : String(error);
      if (!message.includes("NOT NULL constraint failed: leadgen_dyn_product_offers.settings_json")) throw error;
    }
  }
  throw new InvalidProductOffer([{
    path: "offer", code: "conflict", message: "The offer settings changed during this save. Please try again.",
  }]);
}

export async function duplicateProductOffer(db: D1Database, publicId: string): Promise<OfferDoc | null> {
  const saved = await loadProductOffer(db, publicId);
  if (!saved) return null;
  const copy = {
    ...saved, id: "lgpo_" + ulid(),
    name: Array.from(saved.name).slice(0, 73).join("").trimEnd() + " (copy)",
    products: saved.products.map(p => ({ ...p, id: "lgpi_" + ulid() })),
    price_lists: saved.price_lists.map(l => ({ ...l, id: "lgpr_" + ulid() })),
  };
  validated(copy);
  await writeOffer(db, copy);
  return copy;
}

export async function deleteProductOffer(db: D1Database, publicId: string): Promise<"deleted" | "missing" | "in_use"> {
  // Guard every delete inside the transaction. A newly attached auction must
  // protect both the offer and its prices, even if another editor is deleting it.
  const unusedOffer = `SELECT o.id FROM leadgen_dyn_product_offers o WHERE o.public_id = ? AND NOT EXISTS (
    SELECT 1 FROM leadgen_dyn_auction_members m JOIN leadgen_auctions a ON a.id = m.auction_id
    WHERE m.product_offer_id = o.id)`;
  const changes = await db.batch([
    ...clearPricesAndCodes(db, publicId, unusedOffer),
    db.prepare(`DELETE FROM leadgen_dyn_price_lists WHERE product_offer_id = (${unusedOffer})`).bind(publicId),
    db.prepare(`DELETE FROM leadgen_dyn_products WHERE product_offer_id = (${unusedOffer})`).bind(publicId),
    db.prepare(`DELETE FROM leadgen_dyn_auction_member_rules WHERE product_offer_id = (${unusedOffer})`).bind(publicId),
    db.prepare(`DELETE FROM leadgen_dyn_auction_members WHERE product_offer_id = (${unusedOffer})`).bind(publicId),
    db.prepare(`DELETE FROM leadgen_dyn_product_offers WHERE id = (${unusedOffer})`).bind(publicId),
  ]);
  if (changes.at(-1)!.meta.changes) return "deleted";
  return await db.prepare(offerIdSql).bind(publicId).first() ? "in_use" : "missing";
}
