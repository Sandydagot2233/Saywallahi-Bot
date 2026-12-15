import { SlashCommandBuilder, MessageFlags } from 'discord.js';
import { successEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getTicketPermissionContext } from '../../utils/ticket/ticketPermissions.js';
import { sanitizeChannelName } from '../../utils/ticket/ticketNames.js';
import { PRIORITY_MAP } from '../../utils/helpers.js';

export default {
    data: new SlashCommandBuilder()
        .setName("rename")
        .setDescription("Renames the current support ticket.")
        .addStringOption((option) =>
            option
                .setName("name")
                .setDescription("The new ticket name (e.g. billing-issue).")
                .setRequired(true)
                .setMaxLength(100),
        )
        .setDMPermission(false),
    category: "Ticket",

    async execute(interaction, guildConfig, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) return;

        const permissionContext = await getTicketPermissionContext({ client, interaction });
        if (!permissionContext.ticketData) {
            return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'This command can only be used in a valid ticket channel.' });
        }
        if (!permissionContext.canManageTicket) {
            return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the `Manage Channels` permission or the configured `Ticket Staff Role` to rename a ticket.' });
        }

        const cleanName = sanitizeChannelName(interaction.options.getString("name"));
        if (!cleanName) {
            return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'That name has no usable letters or numbers. Try something like `billing-issue`.' });
        }

        const priorityEmoji = PRIORITY_MAP[permissionContext.ticketData.priority]?.emoji;
        const newName = priorityEmoji && permissionContext.ticketData.priority !== 'none' ? `${priorityEmoji} ${cleanName}` : cleanName;

        try {
            await interaction.channel.setName(newName);
        } catch (error) {
            logger.warn('Ticket rename failed', { error: error.message, channelId: interaction.channel.id });
            return await replyUserError(interaction, { type: ErrorTypes.UNKNOWN, message: 'Could not rename this ticket. Discord only allows two renames per channel every 10 minutes, and the bot needs the Manage Channels permission.' });
        }

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [successEmbed("Ticket Renamed", `This ticket is now **${newName}**.`)],
        });

        logger.info('Ticket renamed', {
            userId: interaction.user.id,
            channelId: interaction.channel.id,
            guildId: interaction.guildId,
            newName,
            commandName: 'rename'
        });
    },
};
