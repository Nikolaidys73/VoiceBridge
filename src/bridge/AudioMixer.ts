import { Readable } from 'stream';
import { logger } from '../utils/logger';

export class AudioMixer {
    // Maps TargetChannelId -> Map of UserId -> Buffer Queue
    private targetQueues = new Map<string, Map<string, Buffer[]>>();
    private chunkSize = 3840;

    // Feature toggles
    public isPaused: boolean = false;
    public echoEnabled: boolean = false;
    public commanderChannelId: string | null = null;
    public commanderUserId: string | null = null;
    public useNoiseGate: boolean = true;
    public volumeMultipliers = new Map<string, number>();

    private lastCommanderSpeakTime = 0;

    constructor() {
        logger.info('AudioMixer stream initialized.');
    }

    start() { }
    stop() { }

    createChannelStream(targetChannelId: string): Readable {
        this.targetQueues.set(targetChannelId, new Map<string, Buffer[]>());

        const self = this;
        const stream = new Readable({
            read() {
                self.mixTickForChannel(targetChannelId, stream);
            }
        });
        return stream;
    }

    addPCMChunk(userId: string, sourceChannelId: string, chunk: Buffer) {
        if (this.isPaused) return;

        // Commander mode logic
        if (this.commanderChannelId !== null && this.commanderChannelId !== sourceChannelId) {
            // In commander mode, only the commander's channel voice is distributed. 
            return;
        }

        // Noise gate logic
        if (this.useNoiseGate) {
            let maxAmp = 0;
            for (let i = 0; i < chunk.length; i += 2) {
                const sample = Math.abs(chunk.readInt16LE(i));
                if (sample > maxAmp) maxAmp = sample;
            }
            if (maxAmp < 500) { // threshold for background noise
                return;
            }
        }

        // Commander tracking & Ducking logic
        if (userId === this.commanderUserId) {
            this.lastCommanderSpeakTime = Date.now();
        }

        const isDucking = Date.now() - this.lastCommanderSpeakTime < 1500; // ducking release time of 1.5s
        let duckMultiplier = 1.0;

        // If ducking is active, and this is NOT the commander speaking, lower the volume to 25%
        if (isDucking && userId !== this.commanderUserId) {
            duckMultiplier = 0.25;
        }

        // Apply volume before queuing
        let vol = (this.volumeMultipliers.get(sourceChannelId) ?? 1.0) * duckMultiplier;

        let finalChunk = chunk;
        if (vol !== 1.0) {
            finalChunk = Buffer.alloc(chunk.length);
            for (let i = 0; i < chunk.length; i += 2) {
                let sample = chunk.readInt16LE(i) * vol;
                if (sample > 32767) sample = 32767;
                else if (sample < -32768) sample = -32768;
                finalChunk.writeInt16LE(sample, i);
            }
        }

        for (const [targetChannelId, queueMap] of this.targetQueues.entries()) {
            if (this.echoEnabled || targetChannelId !== sourceChannelId) {
                if (!queueMap.has(userId)) {
                    queueMap.set(userId, []);
                }
                queueMap.get(userId)!.push(finalChunk);
            }
        }
    }

    removeChannel(channelId: string) {
        this.targetQueues.delete(channelId);
    }

    private mixTickForChannel(targetChannelId: string, stream: Readable) {
        const queueMap = this.targetQueues.get(targetChannelId);
        if (!queueMap || this.isPaused) {
            stream.push(Buffer.alloc(this.chunkSize));
            return;
        }

        const chunksToMix: Buffer[] = [];

        for (const [userId, bufferQueue] of queueMap.entries()) {
            if (bufferQueue.length > 0) {
                chunksToMix.push(bufferQueue.shift()!);
            }
        }

        if (chunksToMix.length === 0) {
            stream.push(Buffer.alloc(this.chunkSize));
            return;
        }

        if (chunksToMix.length === 1) {
            stream.push(chunksToMix[0]);
            return;
        }

        const mixedChunk = Buffer.alloc(this.chunkSize);
        for (let i = 0; i < this.chunkSize; i += 2) {
            let sum = 0;
            for (const chunk of chunksToMix) {
                if (i < chunk.length) {
                    sum += chunk.readInt16LE(i);
                }
            }
            if (sum > 32767) sum = 32767;
            else if (sum < -32768) sum = -32768;
            mixedChunk.writeInt16LE(sum, i);
        }

        stream.push(mixedChunk);
    }
}
