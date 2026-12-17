import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { MeterReading } from './meter-reading.interface';
import { MeterReadingEntity } from './meter-reading.entity';
import { LatestReadingCache } from './latest-reading.cache';

// Service HTTP'yi bilmez: DTO yerine kendi sade filtre tipini kullanır.
export interface HistoryFilter {
  limit: number;
  from?: Date;
  to?: Date;
}

// getLatest'in sonucu: okumanın kendisi + nereden geldiği (controller bunu X-Cache başlığına yazar)
export interface LatestResult {
  reading: MeterReading;
  source: 'cache' | 'database';
}

@Injectable()
export class MetersService {
  // DI: Nest, MeterReadingEntity için hazır bir Repository verir (meters.module.ts → forFeature)
  constructor(
    @InjectRepository(MeterReadingEntity)
    private readonly readings: Repository<MeterReadingEntity>,
    private readonly cache: LatestReadingCache,
  ) {}

  // Kafka consumer'ı tarafından çağrılır. Yeni satır eklendiyse true, tekrar mesajsa false döner.
  async saveReading(reading: MeterReading): Promise<boolean> {
    // SQL karşılığı:
    //   INSERT INTO meter_readings (...) VALUES (...)
    //   ON CONFLICT DO NOTHING          ← (meter_id, recorded_at) zaten varsa hata verme, geç
    //   RETURNING id                    ← eklenen satırı geri döndür (eklenmediyse boş döner)
    const result = await this.readings
      .createQueryBuilder()
      .insert()
      .values({
        meterId: reading.meterId,
        voltage: reading.voltage,
        current: reading.current,
        powerKw: reading.powerKw,
        recordedAt: reading.timestamp,
      })
      .orIgnore() // = ON CONFLICT DO NOTHING → idempotent consumer
      .returning(['id'])
      .execute();

    const insertedRows = result.raw as unknown[];
    const inserted = insertedRows.length > 0;

    // Sıra önemli: ÖNCE veritabanı (asıl kaynak), SONRA cache.
    // Tekrar mesajsa (inserted = false) cache'e dokunmaya gerek yok.
    if (inserted) {
      await this.cache.setIfNewer(reading);
    }
    return inserted;
  }

  // ⭐ Cache-Aside (Lazy Loading) deseni
  async getLatest(meterId: string): Promise<LatestResult | null> {
    // 1) Önce cache'e bak
    const cached = await this.cache.get(meterId);
    if (cached) {
      return { reading: cached, source: 'cache' }; // HIT: veritabanına hiç gitmedik
    }

    // 2) MISS: veritabanından oku
    // SQL karşılığı: SELECT * FROM meter_readings WHERE meter_id = $1 ORDER BY recorded_at DESC LIMIT 1
    const row = await this.readings.findOne({
      where: { meterId },
      order: { recordedAt: 'DESC' },
    });
    if (!row) {
      return null;
    }

    // 3) Bulduğunu cache'e koy: bir sonraki istek HIT olsun
    const reading = toMeterReading(row);
    await this.cache.set(reading);
    return { reading, source: 'database' };
  }

  async getHistory(meterId: string, filter: HistoryFilter): Promise<MeterReading[]> {
    // QueryBuilder: SQL'e çok yakın, koşulları adım adım ekleyebiliyoruz.
    // :meterId gibi parametreler SQL injection'a karşı güvenlidir (değer asla SQL metnine yapıştırılmaz).
    const query = this.readings
      .createQueryBuilder('r')
      .where('r.meterId = :meterId', { meterId })
      .orderBy('r.recordedAt', 'DESC')
      .limit(filter.limit);

    if (filter.from) {
      query.andWhere('r.recordedAt >= :from', { from: filter.from });
    }
    if (filter.to) {
      query.andWhere('r.recordedAt <= :to', { to: filter.to });
    }

    const rows = await query.getMany();
    return rows.map(toMeterReading);
  }
}

// Entity'yi (veritabanı satırı) API'nin dışarıya verdiği şekle çevirir.
// id ve ingestedAt gibi iç detaylar dışarı sızmaz; tablo değişse bile API sözleşmesi bozulmaz.
function toMeterReading(row: MeterReadingEntity): MeterReading {
  return {
    meterId: row.meterId,
    voltage: row.voltage,
    current: row.current,
    powerKw: row.powerKw,
    timestamp: row.recordedAt,
  };
}
