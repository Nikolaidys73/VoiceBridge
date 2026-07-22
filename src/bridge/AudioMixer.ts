import { Readable } from 'stream';
import { logger } from '../utils/logger';

export class AudioMixer {
    // Maps TargetChannelId -> Map of UserId -> Buffer Queue
    private targetQueues = new Map<string, Map<string, Buffer[]>>();
    private chunkSize = 3840;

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
        for (const [targetChannelId, queueMap] of this.targetQueues.entries()) {
            // Do not send audio back to the channel it originated from! (Anti-Echo)
            if (targetChannelId !== sourceChannelId) {
                if (!queueMap.has(userId)) {
                    queueMap.set(userId, []);
                }
                queueMap.get(userId)!.push(chunk);
            }
        }
    }

    removeChannel(channelId: string) {
        this.targetQueues.delete(channelId);
    }

    private mixTickForChannel(targetChannelId: string, stream: Readable) {
        const queueMap = this.targetQueues.get(targetChannelId);
        if (!queueMap) {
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
            // Push silence directly requested by the AudioPlayer to keep time aligned natively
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
