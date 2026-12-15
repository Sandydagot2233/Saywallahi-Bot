import { PermissionFlagsBits } from 'discord.js';
import { getGuildConfig, updateGuildConfig } from './config/guildConfig.js';
import { isProtectedCommand } from './commandAccessService.js';

/** Commands that can never be locked to roles, so an admin cannot lock themselves out of the panel. */
const ALWAYS_OPEN = new Set(['dashboard']);

function normalizeKey(commandName) {
  return String(commandName || '').toLowerCase().trim();
}

export function getCommandRoles(config, commandName) {
  const record = config?.commandRoles;
  if (!record || typeof record !== 'object') return [];
  const roles = record[normalizeKey(commandName)];
  return Array.isArray(roles) ? roles.map(String) : [];
}

/**
 * The roles that apply to a command key: its own list if it has one, otherwise
 * its parent command's list ("ticket setup" falls back to "ticket").
 */
export function getEffectiveCommandRoles(config, commandName) {
  const key = normalizeKey(commandName);
  const own = getCommandRoles(config, key);
  if (own.length) return own;
  const base = key.split(' ')[0];
  return base !== key ? getCommandRoles(config, base) : [];
}

export function isCommandRoleExempt(commandName) {
  const base = normalizeKey(commandName).split(' ')[0];
  return ALWAYS_OPEN.has(base) || isProtectedCommand(base);
}

/** True when the member holds one of the roles an admin granted this command. */
export function memberHasGrantedRole(config, commandName, member) {
  const roles = getEffectiveCommandRoles(config, commandName);
  if (!roles.length || !member?.roles?.cache) return false;
  return roles.some((id) => member.roles.cache.has(id));
}

/** When roles are set for a command, only those roles (and server admins/owner) may use it. */
export function memberCanUseCommand(config, commandName, member, guild = null) {
  if (isCommandRoleExempt(commandName)) return true;
  const roles = getEffectiveCommandRoles(config, commandName);
  if (!roles.length) return true;
  if (member?.permissions?.has?.(PermissionFlagsBits.Administrator)) return true;
  if (guild && member?.id && guild.ownerId === member.id) return true;
  return memberHasGrantedRole(config, commandName, member);
}

export async function setCommandRoles(client, guildId, commandName, roleIds) {
  const key = normalizeKey(commandName);
  const config = await getGuildConfig(client, guildId);
  const record = { ...(config.commandRoles || {}) };
  if (roleIds?.length) record[key] = [...new Set(roleIds.map(String))].slice(0, 25);
  else delete record[key];
  return updateGuildConfig(client, guildId, { commandRoles: record });
}
