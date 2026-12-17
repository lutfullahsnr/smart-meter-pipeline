import { Inject, Injectable, Logger } from '@nestjs/common';
import { Redis } from 'ioredis';
import { REDIS_CLIENT } from '../redis/redis.module';
import type { MeterReading } from './meter-reading.interface';

// Sayaçlar 5 saniyede bir veri gönderiyor, yani canlı bir sayacın cache'i sürekli tazeleniyor.
// TTL ancak sayaç SUSARSA (arıza, iletişim kopması) devreye girer: 5 dk sonra anahtar silinir,
// API PostgreSQL'e düşer ve son bilinen okumayı oradan döner. Bellek de ölü sayaçlarla dolmaz.
const TTL_SECONDS = 300;

// Her sayacın "en son okuması" Redis'te tek bir anahtarda durur.
@Injectable()
export class LatestReadingCache {
  private readonly logger = new Logger(LatestReadingCache.name);

  constructor(@Inject(REDIS_CLIENT) private readonly redis: Redis) {}

  // Anahtar isimlendirme kuralı: "nesne:id:alan" → redis-cli'de KEYS meter:* ile bulunabilir
  private key(meterId: string): string {
    return `meter:${meterId}:latest`;
  }

  // null = cache'te yok (MISS) ya da Redis'e ulaşılamadı → çağıran PostgreSQL'e gitsin
  async get(meterId: string): Promise<MeterReading | null> {
    try {
      const raw = await this.redis.get(this.key(meterId)); // Redis: GET meter:METER-001:latest
      return raw ? deserialize(raw) : null;
    } catch (err) {
      this.logger.warn(`Cache okunamadı, DB'ye düşülüyor: ${(err as Error).message}`);
      return null;
    }
  }

  async set(reading: MeterReading): Promise<void> {
    try {
      // Redis: SET meter:METER-001:latest '{...json...}' EX 300   (EX = saniye cinsinden TTL)
      await this.redis.set(this.key(reading.meterId), JSON.stringify(reading), 'EX', TTL_SECONDS);
    } catch (err) {
      this.logger.warn(`Cache yazılamadı: ${(err as Error).message}`);
    }
  }

  // Consumer kullanır: sadece cache'teki okumadan DAHA YENİ ise üzerine yaz.
  // (Örn. eski bir mesaj tekrar işlenirse, cache'teki taze veriyi ezmesin.)
  async setIfNewer(reading: MeterReading): Promise<void> {
    const cached = await this.get(reading.meterId);
    if (cached && cached.timestamp.getTime() >= reading.timestamp.getTime()) {
      return;
    }
    // GET ile SET arasında başka biri araya girebilir mi? Bu projede hayır:
    // aynı sayacın mesajları aynı partition'dan, tek consumer tarafından SIRAYLA işleniyor (Adım 4).
    await this.set(reading);
  }
}

// JSON'da Date tipi yok: timestamp string olarak saklanır, okurken Date'e geri çevrilir.
function deserialize(raw: string): MeterReading {
  const parsed = JSON.parse(raw) as Omit<MeterReading, 'timestamp'> & { timestamp: string };
  return { ...parsed, timestamp: new Date(parsed.timestamp) };
}
