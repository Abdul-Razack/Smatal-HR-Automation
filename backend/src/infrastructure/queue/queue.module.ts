import { Global, Logger, Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import {
  EmbeddedRedisModule,
  EmbeddedRedisService,
} from './embedded-redis.service';

const logger = new Logger('BullMQ');
const redisRetryDelays = [250, 500, 1000, 2000, 5000];

@Global()
@Module({
  imports: [
    BullModule.forRootAsync({
      imports: [ConfigModule, EmbeddedRedisModule],
      useFactory: async (
        configService: ConfigService,
        embeddedRedis: EmbeddedRedisService,
      ) => {
        let retryLimitLogged = false;

        return {
          connection: {
            ...(await embeddedRedis.getConnection(configService)),
            maxRetriesPerRequest: null,
            enableReadyCheck: false,
            retryStrategy: (attempt: number) => {
              if (attempt > redisRetryDelays.length) {
                if (!retryLimitLogged) {
                  logger.error(
                    'Redis reconnect attempts exhausted; stopping automatic retries.',
                  );
                  retryLimitLogged = true;
                }
                return null;
              }

              return redisRetryDelays[attempt - 1];
            },
          },
          defaultJobOptions: {
            removeOnComplete: 100,
            removeOnFail: 500,
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 5000,
            },
          },
        };
      },
      inject: [ConfigService, EmbeddedRedisService],
    }),
    BullModule.registerQueue({
      name: 'automation.queue',
    }),
    BullModule.registerQueue({
      name: 'document.queue',
    }),
    BullModule.registerQueue({
      name: 'notification.queue',
    }),
    BullModule.registerQueue({
      name: 'audit.queue',
    }),
  ],
  exports: [BullModule],
})
export class QueueModule {}
