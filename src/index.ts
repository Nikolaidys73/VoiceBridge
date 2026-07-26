import { Client, GatewayIntentBits, REST, Routes, ActivityType } from 'discord.js';
import { config } from './config';
import { WorkerManager } from './bridge/WorkerManager';
import { BridgeManager } from './bridge/BridgeManager';
import * as bridgeCmd from './commands/bridge';
import { logger } from './utils/logger';

const masterClient = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildVoiceStates
    ]
});

const workerManager = new WorkerManager(config);
const bridgeManager = new BridgeManager(workerManager, config);

masterClient.once('ready', async () => {
    logger.info(`Master Bot logged in as ${masterClient.user?.tag}`);

    // Set a clearly visible status to debug Railway deployments
    masterClient.user?.setActivity("Test Railway Update v2.1", { type: ActivityType.Playing });

    // Initialize workers
    await workerManager.initialize();

    // Register slash commands (Global for simplicity, use Guild for instant sync)
    const rest = new REST({ version: '10' }).setToken(config.masterToken);
    try {
        logger.info('Started refreshing application (/) commands.');
        await rest.put(
            Routes.applicationCommands(config.clientId),
            { body: [bridgeCmd.data.toJSON()] }
        );
        logger.info('Successfully reloaded application (/) commands.');
    } catch (error) {
        logger.error('Error registering commands', error);
    }
});

masterClient.on('interactionCreate', async (interaction) => {
    try {
        if (interaction.isButton()) {
            const guildId = interaction.guildId;
            if (!guildId) return;

            const bridge = bridgeManager.getBridge(guildId);
            if (!bridge) {
                await interaction.reply({ content: 'No active bridge for this server.', ephemeral: true });
                return;
            }

            const customId = interaction.customId;

            if (customId === 'btn_bridge_pause') {
                bridge.mixer.isPaused = !bridge.mixer.isPaused;
                await interaction.reply({ content: bridge.mixer.isPaused ? 'Bridge paused ⏸️' : 'Bridge resumed ▶️', ephemeral: true });
            } else if (customId === 'btn_bridge_echo') {
                bridge.mixer.echoEnabled = !bridge.mixer.echoEnabled;
                await interaction.reply({ content: bridge.mixer.echoEnabled ? 'Echo enabled 🟢' : 'Echo disabled 🔴', ephemeral: true });
            } else if (customId === 'btn_bridge_stop') {
                bridgeManager.deleteBridge(guildId);
                await interaction.reply({ content: 'Bridge stopped and all workers disconnected.', ephemeral: true });
            } else if (customId === 'btn_bridge_commander') {
                const member = await interaction.guild?.members.fetch(interaction.user.id);
                const voiceChannelId = member?.voice.channelId;

                if (!voiceChannelId) {
                    await interaction.reply({ content: 'You are not in a voice channel.', ephemeral: true });
                    return;
                }

                if (bridge.mixer.commanderChannelId === voiceChannelId && bridge.mixer.commanderUserId === interaction.user.id) {
                    bridge.mixer.commanderChannelId = null;
                    bridge.mixer.commanderUserId = null;
                    await interaction.reply({ content: 'Commander Mode completely disabled ❌', ephemeral: true });
                } else {
                    bridge.mixer.commanderChannelId = voiceChannelId;
                    bridge.mixer.commanderUserId = interaction.user.id;
                    await interaction.reply({ content: `Commander Mode activated for <@${interaction.user.id}> in <#${voiceChannelId}> 📢 (Auto-Ducking ENABLED)`, ephemeral: true });
                }
            }
        } else if (interaction.isStringSelectMenu()) {
            if (interaction.customId === 'select_bridge_volume') {
                const targetChannelId = interaction.values[0];
                if (targetChannelId === 'none') {
                    await interaction.reply({ content: 'Nothing to change.', ephemeral: true });
                    return;
                }

                const guildId = interaction.guildId;
                if (!guildId) return;
                const bridge = bridgeManager.getBridge(guildId);
                if (!bridge) return;

                let current = bridge.mixer.volumeMultipliers.get(targetChannelId) ?? 1.0;
                let next = 1.0;
                if (current === 1.0) next = 0.5;
                else if (current === 0.5) next = 2.0;
                else if (current === 2.0) next = 1.0;

                bridge.mixer.volumeMultipliers.set(targetChannelId, next);

                await interaction.reply({ content: `Volume of channel <#${targetChannelId}> changed to ${next * 100}%`, ephemeral: true });
            }
        } else if (interaction.isChatInputCommand()) {
            if (interaction.commandName === 'bridge') {
                await bridgeCmd.execute(interaction, bridgeManager);
            }
        }
    } catch (err: any) {
        logger.error(`Error handling interaction:`, err);
        if (interaction.isRepliable()) {
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({ content: `An error occurred: ${err.message}`, ephemeral: true }).catch(logger.error);
            } else {
                await interaction.editReply({ content: `An error occurred: ${err.message}` }).catch(logger.error);
            }
        }
    }
});

masterClient.login(config.masterToken).catch(err => {
    logger.error('Failed to login Master Bot:', err);
});
