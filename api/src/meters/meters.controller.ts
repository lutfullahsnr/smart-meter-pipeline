import { Controller, Get, NotFoundException, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { MetersService } from './meters.service';
import { HistoryQueryDto } from './history-query.dto'; // DTO bir SINIF → normal import (import type DEĞİL)
import type { MeterReading } from './meter-reading.interface'; // interface çalışma anında yok → "import type"

@Controller('meters') // tüm route'lar /meters ile başlar
export class MetersController {
  // DI burada: Nest, MetersService'i otomatik olarak veriyor
  constructor(private readonly metersService: MetersService) {}

  @Get(':id/latest') // GET /meters/:id/latest
  async getLatest(
    @Param('id') id: string,
    // passthrough: true → sadece başlık eklemek için Response'a eriş, cevabı yine Nest göndersin
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeterReading> {
    // await: veritabanı cevap verene kadar bekle (bu sırada Node başka istekleri işlemeye devam eder)
    const result = await this.metersService.getLatest(id);
    if (!result) {
      // Nest bunu otomatik olarak HTTP 404 cevabına çevirir
      throw new NotFoundException(`Meter ${id} has no readings`);
    }
    // Tarayıcıda F12 → Network → Headers kısmında görünür: X-Cache: HIT ya da MISS
    res.setHeader('X-Cache', result.source === 'cache' ? 'HIT' : 'MISS');
    return result.reading; // Nest bunu otomatik olarak JSON'a çevirir
  }

  @Get(':id/history') // GET /meters/:id/history?limit=&from=&to=
  getHistory(@Param('id') id: string, @Query() query: HistoryQueryDto): Promise<MeterReading[]> {
    // Buraya geldiysek ValidationPipe veriyi doğrulamış demektir.
    // Okuma yoksa boş liste [] döner. Bu bir hata değil, "sonuç yok" demek (HTTP 200).
    return this.metersService.getHistory(id, query);
  }
}
