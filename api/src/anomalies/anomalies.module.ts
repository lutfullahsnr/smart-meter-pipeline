import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AnomaliesController } from './anomalies.controller';
import { AnomaliesService } from './anomalies.service';
import { MeterAnomalyEntity } from './meter-anomaly.entity';

@Module({
  imports: [TypeOrmModule.forFeature([MeterAnomalyEntity])],
  controllers: [AnomaliesController],
  providers: [AnomaliesService],
  exports: [AnomaliesService], // TelemetryModule (consumer) kullanacak
})
export class AnomaliesModule {}
