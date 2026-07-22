import { Client, GatewayIntentBits } from 'discord.js';
import { joinVoiceChannel, VoiceConnection, VoiceConnectionStatus, entersState } from '@discordjs/voice';
import { logger } from '../utils/logger';

export class WorkerClient extends Client {
    public isBusy: boolean = false;
    public currentChannelId: string | null = null;
    public voiceConnection: VoiceConnection | null = null;

    constructor() {
        super({
            intents: [
                GatewayIntentBits.Guilds,
                GatewayIntentBits.GuildVoiceStates
            ]
        });
    }

    async joinChannel(channelId: string, guildId: string, voiceAdapterCreator: any): Promise<VoiceConnection> {
        this.isBusy = true;
        this.currentChannelId = channelId;

        this.voiceConnection = joinVoiceChannel({
            channelId,
            guildId,
            adapterCreator: voiceAdapterCreator,
            group: this.user?.id || 'worker',
            selfDeaf: false,
            selfMute: false
        });

        this.voiceConnection.on('stateChange', (oldState, newState) => {
            logger.debug(`Worker [${this.user?.tag}] connection state changed from ${oldState.status} to ${newState.status}`);
        });
        this.voiceConnection.on('error', (error) => {
            logger.error(`Worker [${this.user?.tag}] Voice error:`, error);
        });
        this.voiceConnection.on('debug', (message) => {
            logger.debug(`Worker [${this.user?.tag}] Voice internals: ${message}`);
        });

        try {
            await entersState(this.voiceConnection, VoiceConnectionStatus.Ready, 20_000);
            logger.info(`Worker [${this.user?.tag}] joined channel ${channelId}`);
            return this.voiceConnection;
        } catch (error) {
            this.voiceConnection.destroy();
            this.isBusy = false;
            this.currentChannelId = null;
            throw error;
        }
    }

    leaveChannel() {
        if (this.voiceConnection) {
            this.voiceConnection.destroy();
            this.voiceConnection = null;
        }
        this.isBusy = false;
        this.currentChannelId = null;
        logger.info(`Worker [${this.user?.tag}] left the channel and is now free.`);
    }
}
