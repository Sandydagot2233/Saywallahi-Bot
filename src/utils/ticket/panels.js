import { ActionRowBuilder, ButtonBuilder, ButtonStyle } from 'discord.js';
import { createEmbed } from '../embeds.js';
import { getColor } from '../../config/bot.js';

export const MAX_TICKET_PANELS = 10;
const DEFAULT_MESSAGE = 'Click the button below to create a support ticket.';

/** Every panel in a guild as a uniform list. The first one is the original (top-level config) panel. */
export function listPanels(config) {
  const panels = [];
  if (config?.ticketPanelChannelId) {
    panels.push({
      primary: true,
      channelId: config.ticketPanelChannelId,
      messageId: config.ticketPanelMessageId || null,
      message: config.ticketPanelMessage || null,
      buttonLabel: config.ticketButtonLabel || null,
      categoryId: config.ticketCategoryId || null,
      staffRoleId: config.ticketStaffRoleId || null,
      maxTicketsPerUser: config.maxTicketsPerUser || null,
    });
  }
  for (const extra of config?.extraTicketPanels || []) {
    panels.push({ primary: false, ...extra });
  }
  return panels;
}

/** Writes a panel's editable fields back into the config. */
export function applyPanel(config, panel) {
  if (panel.primary) {
    config.ticketPanelMessage = panel.message;
    config.ticketButtonLabel = panel.buttonLabel;
    config.ticketCategoryId = panel.categoryId;
    config.ticketStaffRoleId = panel.staffRoleId;
    config.maxTicketsPerUser = panel.maxTicketsPerUser;
    return;
  }
  config.extraTicketPanels = (config.extraTicketPanels || []).map((p) =>
    p.channelId === panel.channelId
      ? { channelId: panel.channelId, messageId: panel.messageId, message: panel.message, buttonLabel: panel.buttonLabel, categoryId: panel.categoryId, staffRoleId: panel.staffRoleId, maxTicketsPerUser: panel.maxTicketsPerUser }
      : p,
  );
}

/** Settings a ticket opened from the given panel message should use. Unset panel values fall back to the server-wide ones. */
export function resolvePanelSettings(config, panelMessageId) {
  const extra = panelMessageId
    ? (config?.extraTicketPanels || []).find((p) => p.messageId === panelMessageId)
    : null;
  return {
    categoryId: extra?.categoryId || config?.ticketCategoryId || null,
    staffRoleId: extra?.staffRoleId || config?.ticketStaffRoleId || null,
    maxTicketsPerUser: extra?.maxTicketsPerUser || config?.maxTicketsPerUser || 3,
  };
}

export function buildPanelMessage(panel, fallback = {}) {
  return {
    embeds: [createEmbed({
      title: 'Support Tickets',
      description: panel.message || fallback.message || DEFAULT_MESSAGE,
      color: getColor('info'),
    })],
    components: [new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('create_ticket')
        .setLabel(panel.buttonLabel || fallback.buttonLabel || 'Create Ticket')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📩'),
    )],
  };
}
