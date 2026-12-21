/**
 * How many records the Stock In and Stock Close history lists show (newest first).
 * Staff only look back a few days; a long list made every load slow on a busy database.
 */
export const HISTORY_RECORDS_SHOWN = 7
