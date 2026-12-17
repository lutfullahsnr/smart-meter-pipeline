import { Module } from '@nestjs/common';
import { AnomaliesModule } from '../anomalies/anomalies.module';
import { MetersModule } from '../meters/meters.module';
import { TelemetryConsumer } from './telemetry.consumer';

@Module({
  // Consumer iki servise ihtiyaç duyuyor: MetersService (kaydet) ve AnomaliesService (kontrol et).
  // İkisi de kendi modüllerinde "exports" edildiği için burada import etmek yeterli.
  imports: [MetersModule, AnomaliesModule],
  providers: [TelemetryConsumer],
})
export class TelemetryModule {}
