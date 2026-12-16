import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

// Entity = TypeScript sınıfı ile veritabanı tablosu arasındaki eşleme.
// Tabloyu migration oluşturur; entity sadece "hangi alan hangi kolona denk geliyor" der.
@Entity({ name: 'meter_readings' })
@Unique('uq_meter_readings_meter_id_recorded_at', ['meterId', 'recordedAt'])
export class MeterReadingEntity {
  // BIGINT, JavaScript'in number tipine sığmayabilir; bu yüzden pg sürücüsü onu string olarak döner.
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'ALWAYS' })
  id: string;

  //       TypeScript adı (camelCase)  ↔  kolon adı (snake_case)
  @Column({ name: 'meter_id', type: 'varchar', length: 32 })
  meterId: string;

  @Column({ name: 'voltage_v', type: 'double precision' })
  voltage: number;

  @Column({ name: 'current_a', type: 'double precision' })
  current: number;

  @Column({ name: 'power_kw', type: 'double precision' })
  powerKw: number;

  @Column({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt: Date;

  @Column({ name: 'ingested_at', type: 'timestamptz', default: () => 'now()' })
  ingestedAt: Date;
}
