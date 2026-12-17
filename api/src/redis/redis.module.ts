import { Inject, Logger, Module, OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';

// DI "token"u: Redis bizim yazdığımız bir sınıf değil, bu yüzden Nest'e onu bir isimle tanıtıyoruz.
// Kullanan yer: constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis)
export const REDIS_CLIENT = Symbol('REDIS_CLIENT');

@Module({
  providers: [
    {
      provide: REDIS_CLIENT,
      inject: [ConfigService],
      // useFactory: nesneyi biz oluşturuyoruz, Nest onu singleton olarak saklayıp dağıtıyor
      useFactory: (config: ConfigService): Redis => {
        const logger = new Logger('Redis');
        const client = new Redis({
          host: config.getOrThrow<string>('REDIS_HOST'),
          port: Number(config.getOrThrow<string>('REDIS_PORT')),
          // ⭐ Redis çökerse komutlar sırada BEKLEMESİN, hemen hata versin.
          // Cache bir hızlandırıcıdır; o yokken API yavaşlamamalı, doğrudan PostgreSQL'e düşmeli.
          enableOfflineQueue: false,
          maxRetriesPerRequest: 1,
        });
        client.on('ready', () => logger.log('Redis bağlantısı hazır'));
        // Bağlantı hatalarında message boş gelebiliyor; o zaman hata kodunu yaz (örn. ECONNREFUSED)
        client.on('error', (err: NodeJS.ErrnoException) =>
          logger.warn(`Redis hatası: ${err.message || err.code || 'bağlantı kurulamadı'}`),
        );
        return client;
      },
    },
  ],
  exports: [REDIS_CLIENT],
})
export class RedisModule implements OnApplicationShutdown {
  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  // Uygulama kapanırken bağlantıyı düzgünce kapat
  async onApplicationShutdown(): Promise<void> {
    await this.redis.quit();
  }
}
