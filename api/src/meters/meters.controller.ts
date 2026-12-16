import { Controller, Get, NotFoundException, Param, Query } from '@nestjs/common';
import { MetersService } from './meters.service';
import { HistoryQueryDto } from './history-query.dto'; // DTO bir SINIF → normal import (import type DEĞİL)
import type { MeterReading } from './meter-reading.interface'; // interface çalışma anında yok → "import type"

@Controller('meters') // tüm route'lar /meters ile başlar
export class MetersController {
  // DI burada: Nest, MetersService'i otomatik olarak veriyor
  constructor(private readonly metersService: MetersService) {}

  @Get(':id/latest') // GET /meters/:id/latest
  getLatest(@Param('id') id: string): MeterReading {
    const reading = this.metersService.getLatest(id);
    if (!reading) {
      // Nest bunu otomatik olarak HTTP 404 cevabına çevirir
      throw new NotFoundException(`Meter ${id} has no readings`);
    }
    return reading; // Nest bunu otomatik olarak JSON'a çevirir
  }

  @Get(':id/history')
  getHistory(@Param('id') id: string, @Query() query: HistoryQueryDto): MeterReading[] {
    // Buraya geldiysek ValidationPipe veriyi doğrulamış demektir: query.limit kesinlikle 1-100 arası bir sayı.
    // Okuma yoksa boş liste [] döner. Bu bir hata değil, "sonuç yok" demek (HTTP 200).
    return this.metersService.getHistory(id, query.limit);
}
}
