import {
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type RedisMemoryServer from 'redis-memory-server';

@Injectable()
export class EmbeddedRedisService implements OnApplicationShutdown {
  private readonly logger = new Logger(EmbeddedRedisService.name);
  private redisServer: RedisMemoryServer | undefined;

  async getConnection(
    configService: ConfigService,
  ): Promise<{ host: string; port: number }> {
    const useEmbeddedRedis =
      configService.get<string>('NODE_ENV') === 'development' ||
      configService.get<boolean>('USE_EMBEDDED_REDIS', false);

    if (!useEmbeddedRedis) {
      return {
        host: configService.get<string>('REDIS_HOST', '127.0.0.1'),
        port: configService.get<number>('REDIS_PORT', 6379),
      };
    }

    const { default: RedisMemoryServer } = await import(
      'redis-memory-server'
    );
    const redisServer = await RedisMemoryServer.create({
      instance: { ip: '127.0.0.1' },
      autoStart: true,
    });
    this.redisServer = redisServer;

    const host = await redisServer.getHost();
    const port = await redisServer.getPort();
    this.logger.log(`Embedded Redis started at ${host}:${port}`);

    return { host, port };
  }

  async onApplicationShutdown(): Promise<void> {
    if (this.redisServer) {
      await this.redisServer.stop();
      this.redisServer = undefined;
      this.logger.log('Embedded Redis stopped');
    }
  }
}

@Module({
  providers: [EmbeddedRedisService],
  exports: [EmbeddedRedisService],
})
export class EmbeddedRedisModule {}
