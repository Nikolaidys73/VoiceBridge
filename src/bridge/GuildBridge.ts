import { AudioMixer } from './AudioMixer';
import { VoiceReceiver } from './VoiceReceiver';
import { VoiceTransmitter } from './VoiceTransmitter';
import { WorkerClient } from './WorkerClient';
import { WorkerManager } from './WorkerManager';
import { AppConfig } from '../config';
import { logger } from '../utils/logger';

export class GuildBridge {
    public readonly guildId: string;
    private manager: WorkerManager;
    private config: AppConfig;

    private channelWorkers = new Map<string, WorkerClient>();
    private receivers = new Map<string, VoiceReceiver>();

    private transmitters = new Map<string, VoiceTransmitter>();
    private mixer: AudioMixer;

    constructor(guildId: string, manager: WorkerManager, config: AppConfig) {
        this.guildId = guildId;
        this.manager = manager;
        this.config = config;

        this.mixer = new AudioMixer();
        this.mixer.start();
        logger.info(`GuildBridge initialized for guild ${guildId}`);
    }

    async addChannel(channelId: string): Promise<boolean> {
        if (this.channelWorkers.has(channelId)) return false;

        const worker = this.manager.getFreeWorker();
        if (!worker) {
            logger.warn(`No free workers available to bridge channel ${channelId}`);
            throw new Error("No available workers for the bridge.");
        }

        try {
            const workerGuild = worker.guilds.cache.get(this.guildId);
            if (!workerGuild) throw new Error("Worker cannot see the guild!");
            const connection = await worker.joinChannel(channelId, this.guildId, workerGuild.voiceAdapterCreator);

            // Set up Receiver
            const receiver = new VoiceReceiver(
                worker,
                this.config.commanderRoleName,
                (userId, pcmData) => this.mixer.addPCMChunk(userId, channelId, pcmData)
            );

            // Set up Transmitter for THIS channel specifically
            const channelStream = this.mixer.createChannelStream(channelId);
            const transmitter = new VoiceTransmitter(channelStream);
            transmitter.addSubscriber(connection);

            this.transmitters.set(channelId, transmitter);

            this.channelWorkers.set(channelId, worker);
            this.receivers.set(channelId, receiver);

            logger.info(`Added channel ${channelId} to GuildBridge in guild ${this.guildId}`);
            return true;
        } catch (error) {
            logger.error(`Failed to add channel ${channelId} to bridge:`, error);
            return false;
        }
    }

    removeChannel(channelId: string) {
        const worker = this.channelWorkers.get(channelId);
        const receiver = this.receivers.get(channelId);
        const transmitter = this.transmitters.get(channelId);

        if (receiver) {
            receiver.destroy();
            this.receivers.delete(channelId);
        }

        if (transmitter) {
            this.transmitters.delete(channelId);
            this.mixer.removeChannel(channelId);
        }

        if (worker) {
            worker.leaveChannel();
            this.channelWorkers.delete(channelId);
            logger.info(`Removed channel ${channelId} from GuildBridge in guild ${this.guildId}`);
        }
    }

    getBridgedChannels(): string[] {
        return Array.from(this.channelWorkers.keys());
    }

    destroy() {
        for (const channelId of this.channelWorkers.keys()) {
            this.removeChannel(channelId);
        }
        this.mixer.stop();
        logger.info(`GuildBridge destroyed for guild ${this.guildId}`);
    }
}
