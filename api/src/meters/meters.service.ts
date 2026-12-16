import { Injectable } from '@nestjs/common';
import type { MeterReading } from './meter-reading.interface';

@Injectable() // "Bu sınıf DI ile başkalarına verilebilir" demek
export class MetersService {
  // Sahte veri: Adım 3'te PostgreSQL ile değişecek
  private readonly readings: MeterReading[] = [
    { meterId: 'METER-001', voltage: 229.8, current: 5.1, powerKw: 1.17, timestamp: new Date('2026-12-16T10:00:00Z') },
    { meterId: 'METER-001', voltage: 231.2, current: 5.4, powerKw: 1.25, timestamp: new Date('2026-12-16T10:00:05Z') },
    { meterId: 'METER-002', voltage: 228.0, current: 3.0, powerKw: 0.68, timestamp: new Date('2026-12-16T10:00:00Z') },
    { meterId: 'METER-001', voltage: 230.5, current: 5.2, powerKw: 1.2, timestamp: new Date('2026-12-16T10:00:10Z') },
  ];

  getHistory(meterId: string, limit: number): MeterReading[] {
    return this.readings
      // 1) Sadece bu sayaca ait okumaları al
      .filter((r) => r.meterId === meterId)
      // 2) En yeniden en eskiye sırala (b - a = azalan sıra)
      .sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime())
      // 3) İlk `limit` tanesini al
      .slice(0, limit);
  }

  getLatest(meterId: string): MeterReading | undefined {
    const readings = this.getHistory(meterId, 1);
    if (readings.length > 0) {
      return readings[0];
    }
    return undefined;
  }
}
