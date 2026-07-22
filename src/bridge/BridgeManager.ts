import { GuildBridge } from './GuildBridge';
import { WorkerManager } from './WorkerManager';
import { AppConfig } from '../config';

export class BridgeManager {
    private bridges = new Map<string, GuildBridge>();

    constructor(private workerManager: WorkerManager, private config: AppConfig) { }

    getBridge(guildId: string): GuildBridge | undefined {
        return this.bridges.get(guildId);
    }

    createBridge(guildId: string): GuildBridge {
        if (this.bridges.has(guildId)) {
            return this.bridges.get(guildId)!;
        }

        const newBridge = new GuildBridge(guildId, this.workerManager, this.config);
        this.bridges.set(guildId, newBridge);
        return newBridge;
    }

    deleteBridge(guildId: string) {
        const bridge = this.bridges.get(guildId);
        if (bridge) {
            bridge.destroy();
            this.bridges.delete(guildId);
        }
    }
}
