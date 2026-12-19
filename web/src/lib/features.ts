/**
 * Feature flags. Survey (v1.2) found these unused / confusing for a small group,
 * so they are hidden but the code is kept so they can come back with one flip.
 */
export const FEATURES = {
  /** Style filter chips on the garage page, desktop sidebar and all-notes list (catalog filter stays). */
  garageStyleFilter: false,
  /** "Nhân bản gói" (POST /notes/:id/duplicate) menu item and buttons. */
  duplicateNote: false,
} as const;
