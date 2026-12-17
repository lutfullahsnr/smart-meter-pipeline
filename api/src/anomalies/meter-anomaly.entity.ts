import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';
import type { AnomalyType } from './anomaly-rules';

@Entity({ name: 'meter_anomalies' })
@Unique('uq_meter_anomalies_meter_time_type', ['meterId', 'recordedAt', 'type'])
export class MeterAnomalyEntity {
  @PrimaryGeneratedColumn('identity', { type: 'bigint', generatedIdentity: 'ALWAYS' })
  id: string;

  @Column({ name: 'meter_id', type: 'varchar', length: 32 })
  meterId: string;

  @Column({ type: 'varchar', length: 20 })
  type: AnomalyType;

  @Column({ type: 'double precision' })
  value: number;

  @Column({ type: 'double precision' })
  threshold: number;

  @Column({ name: 'recorded_at', type: 'timestamptz' })
  recordedAt: Date;

  @Column({ name: 'detected_at', type: 'timestamptz', default: () => 'now()' })
  detectedAt: Date;
}
