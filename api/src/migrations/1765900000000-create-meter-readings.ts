import type { MigrationInterface, QueryRunner } from 'typeorm';

// Migration = veritabanı şemasının "versiyon kontrolü".
// Her migration bir kez çalışır; TypeORM hangilerinin çalıştığını `migrations` tablosunda tutar.
export class CreateMeterReadings1765900000000 implements MigrationInterface {
  name = 'CreateMeterReadings1765900000000';

  // up: şemayı ileri taşır (tabloyu oluşturur)
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE meter_readings (
        id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        meter_id    VARCHAR(32)      NOT NULL,
        voltage_v   DOUBLE PRECISION NOT NULL,
        current_a   DOUBLE PRECISION NOT NULL,
        power_kw    DOUBLE PRECISION NOT NULL,
        recorded_at TIMESTAMPTZ      NOT NULL,              -- sayacın ölçüm anı (UTC)
        ingested_at TIMESTAMPTZ      NOT NULL DEFAULT now(), -- bizim sisteme giriş anı

        -- Aynı sayacın aynı andaki okuması iki kez kaydedilemez (Kafka mesajı tekrar gelirse).
        -- UNIQUE kısıtı arka planda (meter_id, recorded_at) üzerinde bir B-tree index oluşturur;
        -- "bir sayacın en son okumaları" sorgumuz da tam olarak bu index'i kullanır.
        CONSTRAINT uq_meter_readings_meter_id_recorded_at UNIQUE (meter_id, recorded_at)
      )
    `);
  }

  // down: up'ı geri alır (rollback)
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE meter_readings`);
  }
}
