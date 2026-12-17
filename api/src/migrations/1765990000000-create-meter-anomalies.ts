import type { MigrationInterface, QueryRunner } from 'typeorm';

// İkinci migration: mevcut tabloya dokunmadan yeni tablo ekler.
// TypeORM `migrations` tablosuna bakar, ilki zaten çalışmış → sadece bunu çalıştırır.
export class CreateMeterAnomalies1765990000000 implements MigrationInterface {
  name = 'CreateMeterAnomalies1765990000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE meter_anomalies (
        id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        meter_id    VARCHAR(32)      NOT NULL,
        type        VARCHAR(20)      NOT NULL
                    CHECK (type IN ('OVERVOLTAGE', 'UNDERVOLTAGE', 'POWER_SPIKE')),
        value       DOUBLE PRECISION NOT NULL,   -- ölçülen değer (V ya da kW)
        threshold   DOUBLE PRECISION NOT NULL,   -- aşılan eşik
        recorded_at TIMESTAMPTZ      NOT NULL,   -- okumanın zamanı
        detected_at TIMESTAMPTZ      NOT NULL DEFAULT now(),

        -- Idempotency: aynı okumadan aynı anomali iki kez kaydedilmez.
        -- Ayrıca (meter_id, ...) ile başladığı için "bir sayacın anomalileri" sorgusunu da hızlandırır.
        CONSTRAINT uq_meter_anomalies_meter_time_type UNIQUE (meter_id, recorded_at, type)
      )
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE meter_anomalies`);
  }
}
