import { Client, GatewayIntentBits, REST, Routes } from 'discord.js';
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
    if (!interaction.isChatInputCommand()) return;

    if (interaction.commandName === 'bridge') {
        try {
            await bridgeCmd.execute(interaction, bridgeManager);
        } catch (err: any) {
            logger.error(`Error executing command:`, err);
            if (!interaction.replied && !interaction.deferred) {
                await interaction.reply({ content: `An error occurred: ${err.message}`, ephemeral: true });
            } else {
                await interaction.editReply(`An error occurred: ${err.message}`);
            }
        }
    }
});

masterClient.login(config.masterToken).catch(err => {
    logger.error('Failed to login Master Bot:', err);
});
