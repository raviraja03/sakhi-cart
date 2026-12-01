/** "Sunehri Dhaaga Collective" -> "SD": up to two initials, for avatar placeholders. */
export const initials = (name) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
