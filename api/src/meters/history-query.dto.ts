import { Type } from 'class-transformer';
import { IsDate, IsInt, IsOptional, Max, Min } from 'class-validator';

// GET /meters/:id/history?limit=5&from=2026-12-16T10:00:00Z&to=2026-12-16T11:00:00Z
// Decorator'ları yukarıdan aşağıya bir cümle gibi oku.
export class HistoryQueryDto {
  // "limit isteğe bağlıdır, sayıya çevrilir, tam sayı olmalı, en az 1, en fazla 100."
  @IsOptional()
  @Type(() => Number) // URL'den gelen "5" metnini 5 sayısına çevir
  @IsInt()
  @Min(1)
  @Max(100) // biri 1 milyon kayıt istemesin
  limit: number = 10; // gönderilmezse varsayılan 10

  // "from isteğe bağlıdır, tarihe çevrilir, geçerli bir tarih olmalı."
  @IsOptional()
  @Type(() => Date) // "2026-12-16T10:00:00Z" metnini → new Date("2026-12-16T10:00:00Z")
  @IsDate() // "dun" gibi bir metin → Invalid Date → 400 hatası
  from?: Date; // "?" = bu alan olmayabilir (tipi: Date | undefined)

  // "to isteğe bağlıdır, tarihe çevrilir, geçerli bir tarih olmalı."
  @IsOptional()
  @Type(() => Date)
  @IsDate()
  to?: Date;
}
