// Plain values for the server pages that hold the form. Kept out of the
// form's client module: a value exported from a "use client" file reaches a
// Server Component as a client reference, not as the value.

/**
 * The padding of the panel that holds the form. Below 400 px it is 4 px
 * thinner each side than a panel's usual 24 px, so the security check's wide
 * strip (300 px at least) fits from a 375 px screen [T7SEN, 18 Nov 2026].
 */
export const FORM_PANEL_PADDING = "p-5 min-[25rem]:p-6 sm:p-8";
