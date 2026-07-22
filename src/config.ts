import configData from '../config.json';

export interface AppConfig {
    masterToken: string;
    workerTokens: string[];
    commanderRoleName: string;
    clientId: string;
    autoJoinChannelNames: string[];
}

export const config = configData as AppConfig;
