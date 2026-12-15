export const DEFAULT_TICKET_NAME_FORMAT = 'ticket-{number}';

/** Turns free text into a valid Discord text channel name (lowercase, dashes, max 100 chars). */
export function sanitizeChannelName(input) {
  return String(input || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}_-]/gu, '')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 100);
}

/** Fills {number} and {user} in a name format, then sanitizes it. Falls back to the default if nothing is left. */
export function formatTicketName(format, { number, username }) {
  const filled = String(format || DEFAULT_TICKET_NAME_FORMAT)
    .replaceAll('{number}', String(number))
    .replaceAll('{user}', String(username || 'user'));
  return sanitizeChannelName(filled) || `ticket-${number}`;
}
