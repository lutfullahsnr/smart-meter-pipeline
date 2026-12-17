import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { MeterReading } from '../meters/meter-reading.interface';
import type { HistoryFilter } from '../meters/meters.service';
import { detectAnomalies, type AnomalyType } from './anomaly-rules';
import { MeterAnomalyEntity } from './meter-anomaly.entity';

// API'nin dışarıya verdiği şekil (entity'yi doğrudan döndürmüyoruz, Adım 3'teki kural)
export interface MeterAnomaly {
  meterId: string;
  type: AnomalyType;
  value: number;
  threshold: number;
  timestamp: Date;
}

@Injectable()
export class AnomaliesService {
  private readonly logger = new Logger(AnomaliesService.name);

  constructor(
    @InjectRepository(MeterAnomalyEntity)
    private readonly anomalies: Repository<MeterAnomalyEntity>,
  ) {}

  // Consumer her geçerli okuma için çağırır.
  async checkAndRecord(reading: MeterReading): Promise<void> {
    const detected = detectAnomalies(reading);

    for (const anomaly of detected) {
      // INSERT ... ON CONFLICT DO NOTHING RETURNING id → tekrar mesajda yeni satır oluşmaz
      const result = await this.anomalies
        .createQueryBuilder()
        .insert()
        .values({
          meterId: reading.meterId,
          type: anomaly.type,
          value: anomaly.value,
          threshold: anomaly.threshold,
          recordedAt: reading.timestamp,
        })
        .orIgnore()
        .returning(['id'])
        .execute();

      // Sadece İLK kez kaydedildiğinde alarm logla (tekrar mesajda aynı alarm iki kez çalmasın)
      if ((result.raw as unknown[]).length > 0) {
        this.logger.warn(
          `⚠️  ${anomaly.type} ${reading.meterId}: ${anomaly.value} (eşik ${anomaly.threshold}) @ ${reading.timestamp.toISOString()}`,
        );
      }
    }
  }

  async getAnomalies(meterId: string, filter: HistoryFilter): Promise<MeterAnomaly[]> {
    const query = this.anomalies
      .createQueryBuilder('a')
      .where('a.meterId = :meterId', { meterId })
      .orderBy('a.recordedAt', 'DESC')
      .limit(filter.limit);
    if (filter.from) query.andWhere('a.recordedAt >= :from', { from: filter.from });
    if (filter.to) query.andWhere('a.recordedAt <= :to', { to: filter.to });

    const rows = await query.getMany();
    return rows.map((r) => ({
      meterId: r.meterId,
      type: r.type,
      value: r.value,
      threshold: r.threshold,
      timestamp: r.recordedAt,
    }));
  }
}
