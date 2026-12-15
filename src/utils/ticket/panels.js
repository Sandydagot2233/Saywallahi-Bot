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
      title: config.ticketPanelTitle || null,
      color: config.ticketPanelColor || null,
      image: config.ticketPanelImage || null,
      thumbnail: config.ticketPanelThumbnail || null,
      footer: config.ticketPanelFooter || null,
      buttonEmoji: config.ticketButtonEmoji || null,
      buttonStyle: config.ticketButtonStyle || null,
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
    config.ticketPanelTitle = panel.title || null;
    config.ticketPanelColor = panel.color || null;
    config.ticketPanelImage = panel.image || null;
    config.ticketPanelThumbnail = panel.thumbnail || null;
    config.ticketPanelFooter = panel.footer || null;
    config.ticketButtonEmoji = panel.buttonEmoji || null;
    config.ticketButtonStyle = panel.buttonStyle || null;
    return;
  }
  const { primary, ...rest } = panel;
  config.extraTicketPanels = (config.extraTicketPanels || []).map((p) =>
    p.channelId === panel.channelId ? { ...p, ...rest } : p,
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

export const BUTTON_STYLES = {
  primary: ButtonStyle.Primary,
  secondary: ButtonStyle.Secondary,
  success: ButtonStyle.Success,
  danger: ButtonStyle.Danger,
};

export const isHexColor = (v) => /^#?[0-9a-f]{6}$/i.test(String(v || '').trim());
export const isHttpsUrl = (v) => /^https:\/\/\S+$/i.test(String(v || '').trim());
const isEmoji = (v) => /^<a?:\w+:\d+>$/.test(v) || /^\p{Extended_Pictographic}/u.test(v);

export function buildPanelMessage(panel, fallback = {}) {
  const embed = createEmbed({
    title: panel.title || 'Support Tickets',
    description: panel.message || fallback.message || DEFAULT_MESSAGE,
    color: getColor('info'),
    footer: panel.footer ? { text: panel.footer } : null,
    thumbnail: isHttpsUrl(panel.thumbnail) ? panel.thumbnail : null,
    image: isHttpsUrl(panel.image) ? panel.image : null,
  });
  if (isHexColor(panel.color)) embed.setColor(`#${String(panel.color).trim().replace('#', '')}`);

  const button = new ButtonBuilder()
    .setCustomId('create_ticket')
    .setLabel(panel.buttonLabel || fallback.buttonLabel || 'Create Ticket')
    .setStyle(BUTTON_STYLES[panel.buttonStyle] || ButtonStyle.Primary);
  const emoji = panel.buttonEmoji === 'none' ? null : (panel.buttonEmoji && isEmoji(panel.buttonEmoji) ? panel.buttonEmoji : '📩');
  if (emoji) button.setEmoji(emoji);

  return { embeds: [embed], components: [new ActionRowBuilder().addComponents(button)] };
}
