import { z } from 'zod'

import { sections } from './sections'
import { MAX_PRICE, isEmptySellPrice, normalizeDeals, priceUnits, roundPrice, type SellPrice } from './stock-price'

export const stockModeSchema = z.enum(['stock-in', 'stock-closing'])

export const catalogLocationOptions = ['Inside Coolroom', 'Outside Coolroom', 'Vegies'] as const
export const catalogSubLocationInsideOptions = ['Apples', 'Citrus', 'Asian', 'Melon', 'All Year', 'Seasonal', 'Stonefruit'] as const
export const catalogSubLocationOutsideOptions = ['Outside Coolroom'] as const
/** The big categories of vegies (the sections on the sheets). Others may be typed in the catalog. */
export const catalogSubLocationVegiesOptions = [
  'Leafy & Salad', 'Cabbage & Brassica', 'Stalks & Shoots', 'Beans & Peas', 'Fruiting Veg',
  'Capsicum & Chilli', 'Gourds, Pumpkin & Squash', 'Mushrooms', 'Root & Starchy',
  'Potato & Sweet Potato', 'Onion, Garlic & Ginger', 'Herbs, Leaf & Citrus',
] as const
// Note: catalogCategoryOptions is now fetched from the database via category-store.ts
// The schema validation for category is deferred to API routes where we have access to the database
export const catalogRowPositionOptions = ['left', 'right', 'single'] as const
export const catalogInnerUnitOptions = ['box', 'bag', 'punnet', 'piece', 'tray', 'bunch', 'pack', 'kg', 'g'] as const

const catalogTextSchema = z.string().trim()
const catalogInnerQuantitySchema = z.preprocess((value) => {
  if (value === null || value === undefined || value === '') return null
  if (typeof value === 'string') return Number(value)
  return value
}, z.number().nonnegative('Inner quantity must be zero or more').nullable())
const catalogInnerUnitSchema = z.preprocess((value) => (
  value === null || value === undefined || value === '' ? 'box' : value
), z.enum(catalogInnerUnitOptions))
/**
 * Price of one counted unit (one box, bag, ...), in dollars, to the cent. Left out = keep the
 * saved price; null or an empty string = clear it.
 */
const catalogPriceSchema = z.preprocess((value) => {
  if (value === undefined) return undefined
  if (value === null || value === '') return null
  if (typeof value === 'string') return Number(value.replace(/[$,\s]/g, ''))
  return value
}, z.number({ invalid_type_error: 'Price must be a number' })
  .finite()
  .nonnegative('Price must be zero or more')
  .max(MAX_PRICE, 'Price looks too high')
  .transform(roundPrice)
  .nullable()
  .optional())

/** A combo deal: qty for $total (2 for $9). Bad entries are dropped, the rest sorted by quantity. */
const priceDealsSchema = z.array(z.object({ qty: z.coerce.number(), total: z.coerce.number() })).max(20).transform(normalizeDeals)
const priceUnitSchema = z.enum(priceUnits)

/** A selling price as saved on Stock In lines. */
export const sellPriceSchema = z.object({
  price: z.number().nonnegative().nullable().default(null),
  unit: priceUnitSchema.default('ea'),
  deals: priceDealsSchema.default([]),
  pack_g: z.number().int().positive().max(99999).nullable().default(null),
})

export const catalogItemSchema = z.object({
  code: catalogTextSchema.min(1, 'Item code is required'),
  location: z.enum(catalogLocationOptions).default('Inside Coolroom'),
  sub_location: catalogTextSchema.min(1, 'Sub-location is required').default('Apples'),
  category: catalogTextSchema.min(1, 'Category is required').default('Apples'),
  product: catalogTextSchema.default(''),
  attribute: catalogTextSchema.default(''),
  origin: catalogTextSchema.default(''),
  inner_quantity: catalogInnerQuantitySchema.default(null),
  inner_unit: catalogInnerUnitSchema.default('box'),
  price: catalogPriceSchema,
  /** Sold by. Left out = keep the saved unit. */
  price_unit: priceUnitSchema.optional(),
  /** Combo deals. Left out = keep the saved deals; [] clears them. */
  price_deals: priceDealsSchema.optional(),
  /** Weight of a pack in grams (unit pack). Left out = keep the saved weight. */
  price_pack_g: z.number().int().positive().max(99999).nullable().optional(),
  official_name: catalogTextSchema.min(1, 'Official name is required'),
  stocklist_name: catalogTextSchema.min(1, 'Name on stocklist is required'),
  navigation_guide: catalogTextSchema.default(''),
  row_position: z.enum(catalogRowPositionOptions).default('single'),
  is_visible: z.boolean().default(true),
}).superRefine((value, context) => {
  // Vegies take any big category (the list above is only what the forms suggest).
  if (value.location === 'Vegies') return

  const validSubLocations: string[] = value.location === 'Outside Coolroom'
    ? [...catalogSubLocationOutsideOptions]
    : [...catalogSubLocationInsideOptions]

  if (!validSubLocations.includes(value.sub_location)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['sub_location'],
      message: value.location === 'Outside Coolroom'
        ? 'Outside Coolroom must use the Outside Coolroom sub-location.'
        : 'Select a valid sub-location for the chosen location.',
    })
  }
})

export const catalogEntrySchema = z.object({
  id: z.number(),
  code: z.string(),
  location: z.string(),
  sub_location: z.string(),
  category: z.string(),
  product: z.string(),
  attribute: z.string(),
  origin: z.string().default(''),
  inner_quantity: z.number().nullable().default(null),
  inner_unit: catalogInnerUnitSchema.default('box'),
  /** Normal price of one counted unit; null/absent when not set. */
  price: z.number().nullable().optional(),
  price_unit: priceUnitSchema.optional(),
  price_deals: priceDealsSchema.optional(),
  price_pack_g: z.number().int().positive().max(99999).nullable().optional(),
  /** Stock In: a counted catalog row's price on the delivery, and the catalog price it started from. */
  sell: sellPriceSchema.nullable().optional(),
  catalog_sell: sellPriceSchema.nullable().optional(),
  official_name: z.string(),
  stocklist_name: z.string(),
  navigation_guide: z.string(),
  // row_position parsed from guide
  row_position: z.enum(catalogRowPositionOptions).optional(),
  is_visible: z.boolean().default(true),
  /** Stock In only, when a catalog item is added to the delivery by hand. */
  special: z.boolean().optional(),
})

export const itemSchema = z.object({
  catalog_code: z.string().nullable().default(null),
  product_raw: z.string().min(1),
  
  // Populated from catalog if matched, otherwise left to AI inference
  location: z.string().default('Unknown'),
  sub_location: z.string().default('Unknown'),
  category: z.string().default('Unknown'),
  product: z.string().default('Unknown'),
  attribute: z.string().default(''),
  origin: z.string().default(''),
  inner_quantity: z.number().nullable().default(null),
  inner_unit: catalogInnerUnitSchema.default('box'),
  official_name: z.string().default('Unknown'),
  stocklist_name: z.string().optional(),
  navigation_guide: z.string().optional(),

  row_position: z.enum(['left', 'right', 'single']).default('single'),
  
  quantity_raw: z.string().nullable().default(null),
  quantity: z.number().nullable().default(null),
  quantity_conflict_flag: z.boolean().default(false),
  
  confidence: z.enum(['high', 'medium', 'low']).default('medium'),
  catalog_match_status: z.enum(['exact', 'fuzzy', 'unknown']).optional(),
  notes: z.string().nullable().default(null),
  /** Stock In: the item arrived on a special discount (BUSINESS_RULES.md §1b). */
  special: z.boolean().optional(),
  /** Stock In: the selling price on this delivery. */
  sell: sellPriceSchema.nullable().optional(),
  /** Stock In: the catalog price this row started from; a price different from it is a price change. */
  catalog_sell: sellPriceSchema.nullable().optional(),
})

export const parsedStockSchema = z.object({
  photo_id: z.string().min(1),
  mode: stockModeSchema.default('stock-in'),
  upload_date: z.string().datetime(),
  stock_date: z.string().date(),
  photo_url: z.string().url().nullable().default(null),
  total_items: z.number().nonnegative(),
  confidence_overall: z.enum(['high', 'medium', 'low']).default('medium'),
  items: z.array(itemSchema),
  /** Stock In only: an extra delivery adds to the day's main Stock In instead of replacing it. */
  extra_delivery: z.boolean().optional(),
})

export const warehouseStagingRecordSchema = z.object({
  photo_id: z.string().min(1),
  mode: stockModeSchema.default('stock-in'),
  validated: z.enum(['yes', 'no']).default('no'),
  upload_date: z.string().datetime(),
  stock_date: z.string().date(),
  photo_url: z.string().url().nullable().default(null),
  total_items: z.number().nonnegative(),
  confidence_overall: z.enum(['high', 'medium', 'low']).default('medium'),
  item_data: z.array(itemSchema),
})

export const unknownItemSchema = itemSchema
export const missingCatalogItemsSchema = catalogEntrySchema.array().default([])

export const saveToWarehouseEnvelopeSchema = z.object({
  data: parsedStockSchema,
  validated: z.enum(['yes', 'no']).optional(),
  unknown_items: unknownItemSchema.array().default([]),
  missing_catalog_items: missingCatalogItemsSchema,
  uid_generate: z.string().trim().optional(),
  /**
   * uid_generate was made on the phone for a record that may not exist yet: the first save
   * creates it with that id, a save sent again updates it (no second record).
   */
  new_record: z.boolean().optional(),
  /** Which section the record is for. Left out = worked out from the items (older clients: fruit). */
  section: z.enum(sections).optional(),
})

function catalogEntryToStagedItem(entry: CatalogEntry): StockItem {
  return {
    catalog_code: entry.code,
    product_raw: entry.stocklist_name || entry.official_name,
    location: entry.location,
    sub_location: entry.sub_location,
    category: entry.category,
    product: entry.product,
    attribute: entry.attribute,
    origin: entry.origin,
    inner_quantity: entry.inner_quantity,
    inner_unit: entry.inner_unit,
    official_name: entry.official_name,
    stocklist_name: entry.stocklist_name || null,
    navigation_guide: entry.navigation_guide || null,
    row_position: entry.row_position ?? 'single',
    quantity_raw: null,
    quantity: null,
    quantity_conflict_flag: false,
    confidence: 'high',
    catalog_match_status: 'unknown',
    notes: null,
    ...(entry.sell
      ? { sell: entry.sell }
      : entry.price != null || (entry.price_deals?.length ?? 0) > 0
        ? { sell: { price: entry.price ?? null, unit: entry.price_unit ?? 'ea', deals: entry.price_deals ?? [], pack_g: entry.price_pack_g ?? null } }
        : {}),
    ...(entry.catalog_sell ? { catalog_sell: entry.catalog_sell } : {}),
  }
}

export function buildWarehouseStagingRecord(input: {
  parsedData: ParsedStock
  validated?: 'yes' | 'no'
  unknownItems?: unknown[]
  missingCatalogItems?: unknown[]
  forcedValidated?: 'yes' | 'no'
}): WarehouseStagingRecord {
  const unknownItems = unknownItemSchema.array().default([]).parse(input.unknownItems)
  const missingCatalogItems = missingCatalogItemsSchema.parse(input.missingCatalogItems)

  const itemData = [
    ...input.parsedData.items,
    ...missingCatalogItems.map(catalogEntryToStagedItem),
    ...unknownItems,
  ]

  return warehouseStagingRecordSchema.parse({
    photo_id: input.parsedData.photo_id,
    mode: input.parsedData.mode,
    validated: input.forcedValidated ?? input.validated ?? 'no',
    upload_date: input.parsedData.upload_date,
    stock_date: input.parsedData.stock_date,
    photo_url: input.parsedData.photo_url,
    total_items: itemData.length,
    confidence_overall: input.parsedData.confidence_overall,
    item_data: itemData,
  })
}

export type CatalogEntry = z.infer<typeof catalogEntrySchema>
export type ParsedStock = z.infer<typeof parsedStockSchema>
export type StockItem = z.infer<typeof itemSchema>
export type WarehouseStagingRecord = z.infer<typeof warehouseStagingRecordSchema>
export type StockMode = z.infer<typeof stockModeSchema>
export type CatalogItem = z.infer<typeof catalogItemSchema>
export type SaveToWarehouseEnvelope = z.infer<typeof saveToWarehouseEnvelopeSchema>

/** The catalog item's selling price as a SellPrice. */
export function sellPriceOfCatalogItem(item: { price?: number | null; price_unit?: string; price_deals?: unknown; price_pack_g?: number | null }): SellPrice {
  const sell = sellPriceSchema.safeParse({ price: item.price ?? null, unit: item.price_unit ?? 'ea', deals: item.price_deals ?? [], pack_g: item.price_pack_g ?? null })
  return sell.success ? (sell.data as SellPrice) : { price: null, unit: 'ea', deals: [], pack_g: null }
}

export { isEmptySellPrice }
