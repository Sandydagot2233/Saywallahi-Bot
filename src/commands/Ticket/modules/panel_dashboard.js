import {
    ActionRowBuilder, ButtonBuilder, ButtonStyle, StringSelectMenuBuilder,
    RoleSelectMenuBuilder, ChannelSelectMenuBuilder, ChannelType,
    ModalBuilder, TextInputBuilder, TextInputStyle, ComponentType, MessageFlags,
} from 'discord.js';
import { createEmbed, successEmbed } from '../../../utils/embeds.js';
import { getColor } from '../../../config/bot.js';
import { getGuildConfig, setGuildConfig } from '../../../services/config/guildConfig.js';
import { InteractionHelper } from '../../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../../utils/errorHandler.js';
import { logger } from '../../../utils/logger.js';
import { listPanels, applyPanel, buildPanelMessage, isHexColor, isHttpsUrl, MAX_TICKET_PANELS } from '../../../utils/ticket/panels.js';

const SESSION_MS = 10 * 60 * 1000;

const panelKey = (p) => p.channelId;

function listEmbed(panels) {
    return createEmbed({
        title: 'Ticket Panels',
        description: `${panels.length} of ${MAX_TICKET_PANELS} panels. Pick one to edit its message, button label, category, staff role and ticket limit.`,
        color: getColor('info'),
    });
}

function detailEmbed(panel, config) {
    const none = '`Server default`';
    return createEmbed({
        title: 'Ticket Panel',
        color: getColor('info'),
        fields: [
            { name: 'Channel', value: `<#${panel.channelId}>`, inline: true },
            { name: 'Button Label', value: `\`${panel.buttonLabel || config.ticketButtonLabel || 'Create Ticket'}\``, inline: true },
            { name: 'Max Tickets/User', value: String(panel.maxTicketsPerUser || config.maxTicketsPerUser || 3), inline: true },
            { name: 'Ticket Category', value: panel.categoryId ? `<#${panel.categoryId}>` : none, inline: true },
            { name: 'Staff Role', value: panel.staffRoleId ? `<@&${panel.staffRoleId}>` : none, inline: true },
            { name: 'Button Emoji / Color', value: `${panel.buttonEmoji === 'none' ? 'none' : (panel.buttonEmoji || '📩')} / ${panel.buttonStyle || 'primary'}`, inline: true },
            { name: 'Title', value: `\`${panel.title || 'Support Tickets'}\``, inline: true },
            { name: 'Embed Color', value: panel.color ? `\`${panel.color}\`` : none, inline: true },
            { name: 'Image / Thumbnail / Footer', value: [panel.image ? 'image' : null, panel.thumbnail ? 'thumbnail' : null, panel.footer ? 'footer' : null].filter(Boolean).join(', ') || '`None`', inline: false },
            { name: 'Message', value: (panel.message || config.ticketPanelMessage || 'Click the button below to create a support ticket.').slice(0, 200), inline: false },
        ],
    });
}

function listComponents(panels, guild) {
    const menu = new StringSelectMenuBuilder()
        .setCustomId('ticket_panels_pick')
        .setPlaceholder('Choose a panel to edit')
        .addOptions(panels.map((p, i) => ({
            label: `Panel ${i + 1}${p.primary ? ' (main)' : ''}: #${guild.channels.cache.get(p.channelId)?.name || p.channelId}`.slice(0, 100),
            value: panelKey(p),
        })));
    return [new ActionRowBuilder().addComponents(menu)];
}

function detailComponents(panel) {
    return [
        new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder().setCustomId('ticket_panels_role').setPlaceholder('Set staff role for this panel').setMinValues(1).setMaxValues(1),
        ),
        new ActionRowBuilder().addComponents(
            new ChannelSelectMenuBuilder().setCustomId('ticket_panels_category').setPlaceholder('Set ticket category for this panel')
                .addChannelTypes(ChannelType.GuildCategory).setMinValues(1).setMaxValues(1),
        ),
        new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('ticket_panels_style').setPlaceholder('Button color')
                .addOptions([
                    { label: 'Blue', value: 'primary' },
                    { label: 'Grey', value: 'secondary' },
                    { label: 'Green', value: 'success' },
                    { label: 'Red', value: 'danger' },
                ]),
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('ticket_panels_label').setLabel('Button Label & Emoji').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('ticket_panels_look').setLabel('Customize Appearance').setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId('ticket_panels_edit').setLabel('Edit Message & Limit').setStyle(ButtonStyle.Primary),
        ),
        new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('ticket_panels_reset').setLabel('Reset to Defaults').setStyle(ButtonStyle.Secondary),
            ...(panel.primary ? [] : [new ButtonBuilder().setCustomId('ticket_panels_remove').setLabel('Remove Panel').setStyle(ButtonStyle.Danger)]),
            new ButtonBuilder().setCustomId('ticket_panels_back').setLabel('Back').setStyle(ButtonStyle.Secondary),
        ),
    ];
}

async function refreshLivePanel(guild, panel, config) {
    const channel = await guild.channels.fetch(panel.channelId).catch(() => null);
    const message = channel && panel.messageId ? await channel.messages.fetch(panel.messageId).catch(() => null) : null;
    if (!message) return false;
    await message.edit(buildPanelMessage(panel, { message: config.ticketPanelMessage, buttonLabel: config.ticketButtonLabel })).catch(() => {});
    return true;
}

export default {
    async execute(interaction, _config, client) {
        const guild = interaction.guild;
        const guildId = guild.id;
        let config = await getGuildConfig(client, guildId);
        let panels = listPanels(config);

        if (!panels.length) {
            return replyUserError(interaction, { type: ErrorTypes.CONFIGURATION, message: 'No ticket panels exist yet. Run `/ticket setup` first.' });
        }

        let selectedKey = null;
        const current = () => panels.find((p) => panelKey(p) === selectedKey);
        const reload = async () => { config = await getGuildConfig(client, guildId); panels = listPanels(config); };
        const save = async (panel) => {
            applyPanel(config, panel);
            await setGuildConfig(client, guildId, config);
            await refreshLivePanel(guild, panel, config);
        };
        const view = () => {
            const p = current();
            return p
                ? { embeds: [detailEmbed(p, config)], components: detailComponents(p) }
                : { embeds: [listEmbed(panels)], components: listComponents(panels, guild) };
        };

        await InteractionHelper.safeEditReply(interaction, view());
        const message = await interaction.fetchReply().catch(() => null);
        if (!message) return;

        const collector = message.createMessageComponentCollector({
            time: SESSION_MS,
            filter: (i) => i.user.id === interaction.user.id,
        });

        collector.on('collect', async (i) => {
            try {
                await reload();
                const id = i.customId;

                if (id === 'ticket_panels_pick') {
                    selectedKey = i.values[0];
                    if (!current()) selectedKey = null;
                    return await i.update(view());
                }
                if (id === 'ticket_panels_back') {
                    selectedKey = null;
                    return await i.update(view());
                }

                const panel = current();
                if (!panel) {
                    selectedKey = null;
                    return await i.update(view());
                }

                if (id === 'ticket_panels_role') {
                    panel.staffRoleId = i.values[0];
                    await save(panel);
                    return await i.update(view());
                }
                if (id === 'ticket_panels_category') {
                    panel.categoryId = i.values[0];
                    await save(panel);
                    return await i.update(view());
                }
                if (id === 'ticket_panels_style') {
                    panel.buttonStyle = i.values[0];
                    await save(panel);
                    return await i.update(view());
                }
                if (id === 'ticket_panels_look') {
                    const modalId = `ticket_panels_look_modal_${i.id}`;
                    const field = (cid, label, value, max) => new ActionRowBuilder().addComponents(
                        new TextInputBuilder().setCustomId(cid).setLabel(label).setStyle(TextInputStyle.Short)
                            .setRequired(false).setMaxLength(max).setValue(value || ''),
                    );
                    const modal = new ModalBuilder().setCustomId(modalId).setTitle('Customize Panel Appearance').addComponents(
                        field('title', 'Title (blank = Support Tickets)', panel.title, 256),
                        field('color', 'Embed color as hex, e.g. #5865F2', panel.color, 7),
                        field('image', 'Large image URL (https)', panel.image, 500),
                        field('thumbnail', 'Thumbnail URL (https)', panel.thumbnail, 500),
                        field('footer', 'Footer text', panel.footer, 200),
                    );
                    await i.showModal(modal);
                    const submitted = await i.awaitModalSubmit({ time: 5 * 60 * 1000, filter: (m) => m.customId === modalId && m.user.id === i.user.id }).catch(() => null);
                    if (!submitted) return;
                    const get = (k) => submitted.fields.getTextInputValue(k).trim();
                    const problems = [];
                    panel.title = get('title') || null;
                    panel.footer = get('footer') || null;
                    const color = get('color');
                    if (!color) panel.color = null; else if (isHexColor(color)) panel.color = `#${color.replace('#', '').toUpperCase()}`; else problems.push('color (use a hex code like #5865F2)');
                    for (const k of ['image', 'thumbnail']) {
                        const v = get(k);
                        if (!v) panel[k] = null; else if (isHttpsUrl(v)) panel[k] = v; else problems.push(`${k} (must start with https://)`);
                    }
                    await save(panel);
                    await submitted.update(view());
                    if (problems.length) await submitted.followUp({ content: `Saved the rest, but skipped: ${problems.join(', ')}.`, flags: MessageFlags.Ephemeral }).catch(() => {});
                    return;
                }
                if (id === 'ticket_panels_reset') {
                    panel.staffRoleId = null; panel.categoryId = null; panel.maxTicketsPerUser = null;
                    panel.buttonLabel = null; panel.message = null;
                    Object.assign(panel, { title: null, color: null, image: null, thumbnail: null, footer: null, buttonEmoji: null, buttonStyle: null });
                    if (panel.primary) { panel.staffRoleId = config.ticketStaffRoleId; panel.categoryId = config.ticketCategoryId; }
                    await save(panel);
                    return await i.update(view());
                }
                if (id === 'ticket_panels_remove') {
                    const channel = await guild.channels.fetch(panel.channelId).catch(() => null);
                    const msg = channel && panel.messageId ? await channel.messages.fetch(panel.messageId).catch(() => null) : null;
                    if (msg) await msg.delete().catch(() => {});
                    config.extraTicketPanels = (config.extraTicketPanels || []).filter((p) => p.channelId !== panel.channelId);
                    await setGuildConfig(client, guildId, config);
                    selectedKey = null;
                    await reload();
                    if (!panels.length) { collector.stop('empty'); return await i.update({ embeds: [successEmbed('Panel Removed', 'No panels left.')], components: [] }); }
                    return await i.update(view());
                }
                if (id === 'ticket_panels_label') {
                    const modalId = `ticket_panels_label_modal_${i.id}`;
                    const modal = new ModalBuilder().setCustomId(modalId).setTitle('Edit Button Label & Emoji').addComponents(
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder().setCustomId('label').setLabel('Button label').setStyle(TextInputStyle.Short)
                                .setRequired(true).setMaxLength(80)
                                .setValue(panel.buttonLabel || config.ticketButtonLabel || 'Create Ticket'),
                        ),
                        new ActionRowBuilder().addComponents(
                            new TextInputBuilder().setCustomId('emoji').setLabel('Button emoji (blank = default, "none" = no emoji)')
                                .setStyle(TextInputStyle.Short).setRequired(false).setMaxLength(60)
                                .setValue(panel.buttonEmoji || ''),
                        ),
                    );
                    await i.showModal(modal);
                    const submitted = await i.awaitModalSubmit({ time: 5 * 60 * 1000, filter: (m) => m.customId === modalId && m.user.id === i.user.id }).catch(() => null);
                    if (!submitted) return;
                    const label = submitted.fields.getTextInputValue('label').trim();
                    if (label) panel.buttonLabel = label;
                    panel.buttonEmoji = submitted.fields.getTextInputValue('emoji').trim() || null;
                    await save(panel);
                    return await submitted.update(view());
                }
                if (id === 'ticket_panels_edit') {
                    const modalId = `ticket_panels_modal_${i.id}`;
                    const field = (cid, label, style, value, required, max) => new ActionRowBuilder().addComponents(
                        new TextInputBuilder().setCustomId(cid).setLabel(label).setStyle(style).setRequired(required).setMaxLength(max).setValue(value || ''),
                    );
                    const modal = new ModalBuilder().setCustomId(modalId).setTitle('Edit Ticket Panel').addComponents(
                        field('message', 'Panel message', TextInputStyle.Paragraph, panel.message || config.ticketPanelMessage || '', false, 1000),
                        field('label', 'Button label', TextInputStyle.Short, panel.buttonLabel || config.ticketButtonLabel || '', false, 80),
                        field('max', 'Max open tickets per user (1-50)', TextInputStyle.Short, String(panel.maxTicketsPerUser || config.maxTicketsPerUser || 3), false, 2),
                    );
                    await i.showModal(modal);
                    const submitted = await i.awaitModalSubmit({ time: 5 * 60 * 1000, filter: (m) => m.customId === modalId && m.user.id === i.user.id }).catch(() => null);
                    if (!submitted) return;
                    const msg = submitted.fields.getTextInputValue('message').trim();
                    const label = submitted.fields.getTextInputValue('label').trim();
                    const max = parseInt(submitted.fields.getTextInputValue('max'), 10);
                    if (msg) panel.message = msg;
                    if (label) panel.buttonLabel = label;
                    if (Number.isInteger(max) && max >= 1 && max <= 50) panel.maxTicketsPerUser = max;
                    await save(panel);
                    return await submitted.update(view());
                }
            } catch (error) {
                logger.error('Ticket panel dashboard error', { error: error.message, guildId });
                if (!i.replied && !i.deferred) {
                    await i.reply({ content: 'Something went wrong editing that panel.', flags: MessageFlags.Ephemeral }).catch(() => {});
                }
            }
        });

        collector.on('end', () => {
            interaction.editReply({ components: [] }).catch(() => {});
        });
    },
};
