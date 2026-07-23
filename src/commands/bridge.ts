import { ChatInputCommandInteraction, SlashCommandBuilder, ChannelType, VoiceChannel, ActionRowBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder } from 'discord.js';
import { BridgeManager } from '../bridge/BridgeManager';
import { config } from '../config';
import { logger } from '../utils/logger';

export const data = new SlashCommandBuilder()
    .setName('bridge')
    .setDescription('Manage the voice bridge system')
    .addSubcommand(sub => sub.setName('start').setDescription('Initialize a voice bridge in this server'))
    .addSubcommand(sub => sub.setName('stop').setDescription('Stop the voice bridge and disconnect all bots'))
    .addSubcommand(sub => sub
        .setName('addchannel')
        .setDescription('Add a voice channel to the bridge')
        .addChannelOption(opt => opt
            .setName('channel')
            .setDescription('The voice channel to add')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildVoice)
        )
    )
    .addSubcommand(sub => sub
        .setName('removechannel')
        .setDescription('Remove a voice channel from the bridge')
        .addChannelOption(opt => opt
            .setName('channel')
            .setDescription('The voice channel to remove')
            .setRequired(true)
            .addChannelTypes(ChannelType.GuildVoice)
        )
    )
    .addSubcommand(sub => sub.setName('status').setDescription('Get current bridge status'))
    .addSubcommand(sub => sub.setName('control').setDescription('Open interactive control panel'));

export async function execute(interaction: ChatInputCommandInteraction, bridgeManager: BridgeManager) {
    const subCommand = interaction.options.getSubcommand();
    const guildId = interaction.guildId;

    if (!guildId) return;

    if (subCommand === 'start') {
        const bridge = bridgeManager.createBridge(guildId);

        // Auto-assign the user who started the bridge as the Commander
        bridge.mixer.commanderUserId = interaction.user.id;

        await interaction.deferReply();

        const guild = await interaction.client.guilds.fetch(guildId).catch(() => null);
        if (!guild) {
            await interaction.editReply('Error: No se pudo obtener la información del servidor.');
            return;
        }

        const attempted = [];

        for (const targetName of config.autoJoinChannelNames || []) {
            const channel = guild.channels.cache.find(c => c.name === targetName && c.type === ChannelType.GuildVoice);
            if (channel) {
                try {
                    const success = await bridge.addChannel(channel.id);
                    if (success) {
                        attempted.push(`✅ Unió a ${targetName}`);
                    } else {
                        attempted.push(`❌ Falló al unir ${targetName} (Sin trabajadores libres)`);
                    }
                } catch (err: any) {
                    attempted.push(`❌ Error en ${targetName} (${err.message})`);
                }
            } else {
                attempted.push(`⚠️ Canal no encontrado en este servidor: ${targetName}`);
            }
        }

        const message = attempted.length > 0
            ? `**Puente de Voz Habilitado**\n\n` + attempted.join('\n')
            : 'Bridge iniciado pero no hay canales por defecto configurados.';

        await interaction.editReply(message);
    }
    else if (subCommand === 'stop') {
        bridgeManager.deleteBridge(guildId);
        await interaction.reply({ content: 'Bridge session stopped. All bots have been disconnected from this server.', ephemeral: false });
    }
    else if (subCommand === 'addchannel') {
        const channel = interaction.options.getChannel('channel') as VoiceChannel;
        const bridge = bridgeManager.getBridge(guildId);

        if (!bridge) {
            await interaction.reply({ content: 'No active bridge for this server. Start one first with `/bridge start`.', ephemeral: true });
            return;
        }

        if (bridge.getBridgedChannels().includes(channel.id)) {
            await interaction.reply({ content: `Channel ${channel.name} is already bridged.`, ephemeral: true });
            return;
        }

        await interaction.deferReply();
        try {
            const success = await bridge.addChannel(channel.id);
            if (success) {
                await interaction.editReply(`Successfully added ${channel.name} to the bridge.`);
            } else {
                await interaction.editReply(`Failed to add ${channel.name}. Maybe no worker bots are available.`);
            }
        } catch (error: any) {
            logger.error(error);
            await interaction.editReply(`Error adding channel: ${error.message}`);
        }
    }
    else if (subCommand === 'removechannel') {
        const channel = interaction.options.getChannel('channel') as VoiceChannel;
        const bridge = bridgeManager.getBridge(guildId);

        if (!bridge) {
            await interaction.reply({ content: 'No active bridge for this server.', ephemeral: true });
            return;
        }

        bridge.removeChannel(channel.id);
        await interaction.reply({ content: `Removed ${channel.name} from the bridge.` });
    }
    else if (subCommand === 'status') {
        const bridge = bridgeManager.getBridge(guildId);
        if (!bridge) {
            await interaction.reply({ content: 'No active bridge for this server.', ephemeral: true });
            return;
        }

        const channels = bridge.getBridgedChannels();
        await interaction.reply({ content: `Bridge is active.\nBridged Channels: ${channels.map(id => `<#${id}>`).join(', ') || 'None'}` });
    }
    else if (subCommand === 'control') {
        const bridge = bridgeManager.getBridge(guildId);
        if (!bridge) {
            await interaction.reply({ content: 'No active bridge for this server.', ephemeral: true });
            return;
        }

        const embed = new EmbedBuilder()
            .setTitle('Bridge Control Panel 🎛️')
            .setDescription('Manage the current active bridge session.')
            .setColor('#2b2d31')
            .addFields([
                { name: 'Status', value: bridge.mixer.isPaused ? '⏸️ Paused' : '▶️ Active', inline: true },
                { name: 'Echo', value: bridge.mixer.echoEnabled ? '🟢 Enabled' : '🔴 Disabled', inline: true },
                { name: 'Commander Mode', value: bridge.mixer.commanderChannelId ? `📢 Active (<#${bridge.mixer.commanderChannelId}>)` : '❌ Disabled', inline: true },
                { name: 'Bridged Channels', value: bridge.getBridgedChannels().map(id => `<#${id}>`).join('\n') || 'None' }
            ]);

        const row = new ActionRowBuilder<ButtonBuilder>()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('btn_bridge_pause')
                    .setLabel(bridge.mixer.isPaused ? 'Resume' : 'Pause')
                    .setEmoji(bridge.mixer.isPaused ? '▶️' : '⏸️')
                    .setStyle(bridge.mixer.isPaused ? ButtonStyle.Success : ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('btn_bridge_echo')
                    .setLabel('Toggle Echo')
                    .setStyle(bridge.mixer.echoEnabled ? ButtonStyle.Primary : ButtonStyle.Secondary),
                new ButtonBuilder()
                    .setCustomId('btn_bridge_stop')
                    .setLabel('Disconnect All')
                    .setStyle(ButtonStyle.Danger),
            );

        // Setup commander mode if user is in a voice channel
        const member = await interaction.guild?.members.fetch(interaction.user.id);
        const voiceChannelId = member?.voice.channelId;
        const cmndRow = new ActionRowBuilder<ButtonBuilder>()
            .addComponents(
                new ButtonBuilder()
                    .setCustomId('btn_bridge_commander')
                    .setLabel('Reclamar Comandante / Desactivar')
                    .setStyle(ButtonStyle.Success)
                    .setDisabled(!voiceChannelId)
            );

        const volRow = new ActionRowBuilder<StringSelectMenuBuilder>()
            .addComponents(
                new StringSelectMenuBuilder()
                    .setCustomId('select_bridge_volume')
                    .setPlaceholder('Adjust volume for a channel...')
                    .addOptions(
                        bridge.getBridgedChannels().length > 0 ? bridge.getBridgedChannels().map((chId) => {
                            const currentVol = bridge.mixer.volumeMultipliers.get(chId) ?? 1.0;
                            const channelName = interaction.guild?.channels.cache.get(chId)?.name || 'Canal Desconocido';
                            return new StringSelectMenuOptionBuilder()
                                .setLabel(`🔊 ${channelName}`)
                                .setDescription(`Current volume: ${Math.round(currentVol * 100)}%`)
                                .setValue(chId)
                        }) : [new StringSelectMenuOptionBuilder().setLabel('No channels').setValue('none')]
                    )
                    .setDisabled(bridge.getBridgedChannels().length === 0)
            );

        await interaction.reply({ embeds: [embed], components: [row, cmndRow, volRow] });
    }
}
