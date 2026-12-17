import { Controller, Get, Param, Query } from '@nestjs/common';
import { HistoryQueryDto } from '../meters/history-query.dto';
import { AnomaliesService, type MeterAnomaly } from './anomalies.service';

// Aynı /meters yolu altında, ama ayrı bir modülde: URL yapısı ile kod organizasyonu bağımsızdır.
@Controller('meters')
export class AnomaliesController {
  constructor(private readonly anomaliesService: AnomaliesService) {}

  @Get(':id/anomalies') // GET /meters/:id/anomalies?limit=&from=&to=
  getAnomalies(@Param('id') id: string, @Query() query: HistoryQueryDto): Promise<MeterAnomaly[]> {
    return this.anomaliesService.getAnomalies(id, query);
  }
}
