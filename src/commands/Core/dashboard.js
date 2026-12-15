import {
    SlashCommandBuilder, PermissionFlagsBits, MessageFlags, ActionRowBuilder, ButtonBuilder, ButtonStyle,
    StringSelectMenuBuilder, RoleSelectMenuBuilder,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { getColor } from '../../config/bot.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { getGuildConfig } from '../../services/config/guildConfig.js';
import {
    buildCommandRegistry, isCommandEnabledInConfig, isProtectedCommand, enableCommand, disableCommand,
} from '../../services/commandAccessService.js';
import { getCommandRoles, setCommandRoles, isCommandRoleExempt } from '../../services/commandRoleService.js';
import { logger } from '../../utils/logger.js';

import ticketDashboard from '../Ticket/modules/ticket_dashboard.js';
import ticketPanels from '../Ticket/modules/panel_dashboard.js';
import loggingDashboard from '../Logging/modules/logging_dashboard.js';
import levelDashboard from '../Leveling/modules/level_dashboard.js';
import economyDashboard from '../Economy/modules/economy_dashboard.js';
import verificationDashboard from '../Verification/modules/verification_dashboard.js';

const SESSION_MS = 10 * 60 * 1000;
const PAGE_SIZE = 25;

const SYSTEMS = {
    dash_tickets: { label: 'Tickets', run: ticketDashboard, fallback: '/ticket dashboard' },
    dash_panels: { label: 'Ticket Panels', run: ticketPanels, fallback: '/ticket panels' },
    dash_logging: { label: 'Logging', run: loggingDashboard, fallback: '/logging dashboard' },
    dash_leveling: { label: 'Leveling', run: levelDashboard, fallback: '/level dashboard' },
    dash_economy: { label: 'Economy', run: economyDashboard, fallback: '/economy dashboard' },
    dash_verification: { label: 'Verification', run: verificationDashboard, fallback: '/verification dashboard' },
};

function hubView() {
    const embed = createEmbed({
        title: 'Server Dashboard',
        description: 'Control the bot from one place.\n\n**Command Permissions** sets which roles can use each command and turns commands on or off. The other buttons open that system\'s own dashboard.',
        color: getColor('info'),
    });
    const btn = (id, label, style = ButtonStyle.Secondary) => new ButtonBuilder().setCustomId(id).setLabel(label).setStyle(style);
    return {
        embeds: [embed],
        components: [
            new ActionRowBuilder().addComponents(
                btn('dash_perms', 'Command Permissions', ButtonStyle.Primary),
                btn('dash_tickets', 'Tickets'), btn('dash_panels', 'Ticket Panels'),
                btn('dash_logging', 'Logging'), btn('dash_leveling', 'Leveling'),
            ),
            new ActionRowBuilder().addComponents(btn('dash_economy', 'Economy'), btn('dash_verification', 'Verification')),
        ],
    };
}

function permsListView(client, state) {
    const registry = [...buildCommandRegistry(client).values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
    const rows = [];
    rows.push(new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder().setCustomId('perm_category').setPlaceholder('Choose a category')
            .addOptions(registry.slice(0, 25).map((c) => ({
                label: `${c.displayName}`.slice(0, 100), value: c.key, default: c.key === state.category,
            }))),
    ));

    let description = 'Pick a category, then a command.';
    const cat = registry.find((c) => c.key === state.category);
    if (cat) {
        const commands = cat.commands;
        const pages = Math.max(1, Math.ceil(commands.length / PAGE_SIZE));
        state.page = Math.min(state.page, pages - 1);
        const slice = commands.slice(state.page * PAGE_SIZE, (state.page + 1) * PAGE_SIZE);
        rows.push(new ActionRowBuilder().addComponents(
            new StringSelectMenuBuilder().setCustomId('perm_command').setPlaceholder('Choose a command')
                .addOptions(slice.map((c) => ({ label: `/${c.name}`.slice(0, 100), value: c.name.slice(0, 100), description: c.description?.slice(0, 100) }))),
        ));
        description = `**${cat.displayName}**: ${commands.length} commands (page ${state.page + 1}/${pages}).`;
        if (pages > 1) {
            rows.push(new ActionRowBuilder().addComponents(
                new ButtonBuilder().setCustomId('perm_prev').setLabel('Previous').setStyle(ButtonStyle.Secondary).setDisabled(state.page === 0),
                new ButtonBuilder().setCustomId('perm_next').setLabel('Next').setStyle(ButtonStyle.Secondary).setDisabled(state.page >= pages - 1),
            ));
        }
    }
    rows.push(new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('dash_home').setLabel('Back').setStyle(ButtonStyle.Secondary)));
    return { embeds: [createEmbed({ title: 'Command Permissions', description, color: getColor('info') })], components: rows };
}

function commandView(command, config) {
    const roles = getCommandRoles(config, command.name);
    const exempt = isCommandRoleExempt(command.name);
    const enabled = isCommandEnabledInConfig(config, command.name, command.categoryFolder);
    const protectedCmd = command.protected || isProtectedCommand(command.name.split(' ')[0]);
    const embed = createEmbed({
        title: `/${command.name}`,
        description: command.description || '',
        color: getColor('info'),
        fields: [
            { name: 'Status', value: enabled ? 'Enabled' : 'Disabled', inline: true },
            { name: 'Who can use it', value: exempt ? 'Everyone with access (cannot be restricted)' : roles.length ? roles.map((r) => `<@&${r}>`).join(' ') + '\n(plus server admins)' : 'Default: everyone who normally has access', inline: false },
        ],
    });
    const rows = [];
    if (!exempt) {
        rows.push(new ActionRowBuilder().addComponents(
            new RoleSelectMenuBuilder().setCustomId('perm_roles').setPlaceholder('Pick the roles allowed to use this command')
                .setMinValues(1).setMaxValues(25),
        ));
    }
    rows.push(new ActionRowBuilder().addComponents(
        ...(exempt ? [] : [new ButtonBuilder().setCustomId('perm_clear').setLabel('Allow Everyone (clear roles)').setStyle(ButtonStyle.Secondary).setDisabled(!roles.length)]),
        ...(protectedCmd ? [] : [new ButtonBuilder().setCustomId('perm_toggle').setLabel(enabled ? 'Disable Command' : 'Enable Command').setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success)]),
        new ButtonBuilder().setCustomId('perm_back').setLabel('Back').setStyle(ButtonStyle.Secondary),
    ));
    return { embeds: [embed], components: rows };
}

export default {
    data: new SlashCommandBuilder()
        .setName('dashboard')
        .setDescription('Open the server dashboard: command permissions and all system dashboards')
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false),
    category: 'Core',

    async execute(interaction, _config, client) {
        const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
        if (!deferred) return;
        if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
            return InteractionHelper.safeEditReply(interaction, { content: 'You need the **Manage Server** permission to use the dashboard.' });
        }

        const guildId = interaction.guildId;
        const state = { screen: 'hub', category: null, page: 0, command: null };
        let config = await getGuildConfig(client, guildId);

        const findCommand = () => {
            for (const cat of buildCommandRegistry(client).values()) {
                const c = cat.commands.find((x) => x.name === state.command);
                if (c) return { ...c, categoryFolder: cat.folder };
            }
            return null;
        };
        const view = () => {
            if (state.screen === 'perms') return permsListView(client, state);
            if (state.screen === 'command') {
                const c = findCommand();
                if (c) return commandView(c, config);
                state.screen = 'perms';
                return permsListView(client, state);
            }
            return hubView();
        };

        await InteractionHelper.safeEditReply(interaction, view());
        const message = await interaction.fetchReply().catch(() => null);
        if (!message) return;

        const collector = message.createMessageComponentCollector({ time: SESSION_MS, filter: (i) => i.user.id === interaction.user.id });
        collector.on('collect', async (i) => {
            try {
                config = await getGuildConfig(client, guildId);
                const id = i.customId;

                if (SYSTEMS[id]) {
                    const system = SYSTEMS[id];
                    await i.deferReply({ flags: MessageFlags.Ephemeral });
                    try {
                        await system.run.execute(i, config, client);
                    } catch (error) {
                        logger.warn(`Dashboard hub could not open ${system.label}`, { error: error.message });
                        await i.editReply({ content: `Could not open ${system.label} here. Run \`${system.fallback}\` instead.` }).catch(() => {});
                    }
                    return;
                }

                if (id === 'dash_home') { state.screen = 'hub'; return await i.update(view()); }
                if (id === 'dash_perms') { state.screen = 'perms'; return await i.update(view()); }
                if (id === 'perm_category') { state.category = i.values[0]; state.page = 0; state.screen = 'perms'; return await i.update(view()); }
                if (id === 'perm_prev') { state.page = Math.max(0, state.page - 1); return await i.update(view()); }
                if (id === 'perm_next') { state.page += 1; return await i.update(view()); }
                if (id === 'perm_command') { state.command = i.values[0]; state.screen = 'command'; return await i.update(view()); }
                if (id === 'perm_back') { state.screen = 'perms'; return await i.update(view()); }

                if (id === 'perm_roles') {
                    await setCommandRoles(client, guildId, state.command, i.values);
                    config = await getGuildConfig(client, guildId);
                    return await i.update(view());
                }
                if (id === 'perm_clear') {
                    await setCommandRoles(client, guildId, state.command, []);
                    config = await getGuildConfig(client, guildId);
                    return await i.update(view());
                }
                if (id === 'perm_toggle') {
                    const c = findCommand();
                    if (c) {
                        const enabled = isCommandEnabledInConfig(config, c.name, c.categoryFolder);
                        const ctx = { userId: i.user.id };
                        if (enabled) await disableCommand(client, guildId, c.name, ctx); else await enableCommand(client, guildId, c.name, ctx);
                    }
                    config = await getGuildConfig(client, guildId);
                    return await i.update(view());
                }
            } catch (error) {
                logger.error('Dashboard hub error', { error: error.message, guildId });
                if (!i.replied && !i.deferred) {
                    await i.reply({ content: `Something went wrong: ${error.message}`, flags: MessageFlags.Ephemeral }).catch(() => {});
                }
            }
        });
        collector.on('end', () => { interaction.editReply({ components: [] }).catch(() => {}); });
    },
};
