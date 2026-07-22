import { WorkerClient } from './WorkerClient';
import { AppConfig } from '../config';
import { logger } from '../utils/logger';

export class WorkerManager {
    private workers: WorkerClient[] = [];

    constructor(private config: AppConfig) { }

    async initialize() {
        if (!this.config.workerTokens || this.config.workerTokens.length === 0) {
            logger.warn('No worker tokens provided. Voice features requiring workers will not function.');
            return;
        }

        for (const token of this.config.workerTokens) {
            const worker = new WorkerClient();
            try {
                await worker.login(token);
                this.workers.push(worker);
                logger.info(`Worker logged in successfully: ${worker.user?.tag}`);
            } catch (err) {
                logger.error(`Failed to login worker with token ${token.substring(0, 10)}...:`, err);
            }
        }
        logger.info(`Total workers initialized: ${this.workers.length}`);
    }

    getFreeWorker(): WorkerClient | null {
        return this.workers.find(w => !w.isBusy) || null;
    }

    getWorkersCount() {
        return {
            total: this.workers.length,
            busy: this.workers.filter(w => w.isBusy).length,
            free: this.workers.filter(w => !w.isBusy).length
        };
    }
}
