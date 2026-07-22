import { AudioPlayer, createAudioPlayer, createAudioResource, StreamType, NoSubscriberBehavior, VoiceConnection } from '@discordjs/voice';
import { Readable } from 'stream';
import { logger } from '../utils/logger';

export class VoiceTransmitter {
    private player: AudioPlayer;

    constructor(pcmStream: Readable) {
        this.player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Play // Keep playing even if no one is subscribed temporarily
            }
        });

        // The stream from AudioMixer provides 16-bit PCM at 48kHz stereo
        const resource = createAudioResource(pcmStream, {
            inputType: StreamType.Raw,
            inlineVolume: false // Volume control adds overhead, we don't need it
        });

        this.player.play(resource);

        this.player.on('error', error => {
            logger.error('AudioPlayer error:', error);
        });
    }

    // Subscribe a voice connection to this transmitter's mix
    addSubscriber(connection: VoiceConnection) {
        connection.subscribe(this.player);
    }
}
