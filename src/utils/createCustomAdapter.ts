import { Client, GatewayDispatchEvents } from 'discord.js';
import { DiscordGatewayAdapterCreator, DiscordGatewayAdapterLibraryMethods } from '@discordjs/voice';

export function createCustomAdapter(client: Client): DiscordGatewayAdapterCreator {
    return (methods: DiscordGatewayAdapterLibraryMethods) => {
        const serverUpdateHandler = (payload: any) => {
            methods.onVoiceServerUpdate(payload);
        };

        const stateUpdateHandler = (payload: any) => {
            if (payload.user_id === client.user?.id) {
                methods.onVoiceStateUpdate(payload);
            }
        };

        client.ws.on(GatewayDispatchEvents.VoiceServerUpdate, serverUpdateHandler);
        client.ws.on(GatewayDispatchEvents.VoiceStateUpdate, stateUpdateHandler);

        return {
            sendPayload(data: any) {
                if (data.op === 4) {
                    const guildId = data.d.guild_id;
                    const guild = client.guilds.cache.get(guildId);
                    if (guild) {
                        guild.shard.send(data);
                        return true;
                    }
                }
                return false;
            },
            destroy() {
                client.ws.off(GatewayDispatchEvents.VoiceServerUpdate, serverUpdateHandler);
                client.ws.off(GatewayDispatchEvents.VoiceStateUpdate, stateUpdateHandler);
            }
        };
    };
}
