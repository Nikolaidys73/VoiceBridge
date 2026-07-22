import { VoiceConnection, EndBehaviorType } from '@discordjs/voice';
import { GuildMember } from 'discord.js';
import * as prism from 'prism-media';
import { logger } from '../utils/logger';
import { WorkerClient } from './WorkerClient';

export type PCMPacketCallback = (userId: string, pcmData: Buffer) => void;

export class VoiceReceiver {
    private connection: VoiceConnection;
    private commanderRoleName: string;
    private onPCMPacket: PCMPacketCallback;
    private activeStreams: Map<string, any> = new Map();

    constructor(
        private worker: WorkerClient,
        commanderRoleName: string,
        onPCMPacket: PCMPacketCallback
    ) {
        if (!worker.voiceConnection) {
            throw new Error('Worker must have an active voice connection to receive voice');
        }
        this.connection = worker.voiceConnection;
        this.commanderRoleName = commanderRoleName;
        this.onPCMPacket = onPCMPacket;
        this.setupReceiver();
    }

    private setupReceiver() {
        this.connection.receiver.speaking.on('start', (userId) => {
            this.handleUserSpeaking(userId);
        });
    }

    private async handleUserSpeaking(userId: string) {
        try {
            // Check if user is a commander
            const guild = await this.worker.guilds.fetch(this.connection.joinConfig.guildId);
            const member = await guild.members.fetch(userId).catch(() => null);

            const targetRoleName = this.commanderRoleName.toLowerCase().trim();
            if (!member || !member.roles.cache.some(r => r.name.toLowerCase().trim() === targetRoleName)) {
                return; // User is not a commander or left
            }

            if (this.activeStreams.has(userId)) {
                return; // Already listening
            }

            logger.info(`🎤 [ALERTA] ¡Comandante ${member.user.tag} empezó a hablar en el canal!`);

            // create a stream for the user
            const receiverPath = this.connection.receiver.subscribe(userId, {
                end: {
                    behavior: EndBehaviorType.AfterSilence,
                    duration: 500, // wait 500ms of silence before destroying stream
                },
            });

            receiverPath.on('error', (err) => {
                // Ignore DAVE E2EE DecryptionFailed errors to prevent crashing
            });

            const opusDecoder = new prism.opus.Decoder({ rate: 48000, channels: 2, frameSize: 960 });

            opusDecoder.on('error', () => {
                // Ignore random bad Opus packets from Discord so it doesn't crash the Node process
            });

            receiverPath.pipe(opusDecoder);

            opusDecoder.on('data', (data: Buffer) => {
                this.onPCMPacket(userId, data);
            });

            this.activeStreams.set(userId, receiverPath);

            receiverPath.once('end', () => {
                logger.info(`🔇 Comandante ${member.user.tag} terminó de hablar.`);
                this.activeStreams.delete(userId);
            });

        } catch (error) {
            logger.error(`Error handling user speaking for ${userId}:`, error);
        }
    }

    public destroy() {
        this.activeStreams.forEach((stream) => stream.destroy());
        this.activeStreams.clear();
    }
}
