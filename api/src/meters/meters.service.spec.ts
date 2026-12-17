import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { LatestReadingCache } from './latest-reading.cache';
import { MeterReadingEntity } from './meter-reading.entity';
import type { MeterReading } from './meter-reading.interface';
import { MetersService } from './meters.service';

const READING: MeterReading = {
  meterId: 'METER-005',
  voltage: 231,
  current: 4,
  powerKw: 0.924,
  timestamp: new Date('2026-12-17T10:00:00Z'),
};

const ROW = {
  id: '42',
  meterId: 'METER-005',
  voltage: 231,
  current: 4,
  powerKw: 0.924,
  recordedAt: new Date('2026-12-17T10:00:00Z'),
  ingestedAt: new Date('2026-12-17T10:00:01Z'),
} as MeterReadingEntity;

describe('MetersService', () => {
  let service: MetersService;

  // Sahte (mock) bağımlılıklar: gerçek PostgreSQL ve Redis yerine geçer.
  // jest.fn() → çağrılıp çağrılmadığını ve hangi argümanla çağrıldığını kaydeden boş fonksiyon.
  const cache = { get: jest.fn(), set: jest.fn(), setIfNewer: jest.fn() };
  const repository = { findOne: jest.fn(), createQueryBuilder: jest.fn() };

  beforeEach(async () => {
    jest.resetAllMocks();

    // ⭐ DI'ın test gücü: Nest'e "MetersService'i kur, ama bağımlılık olarak bu sahteleri ver" diyoruz.
    const moduleRef = await Test.createTestingModule({
      providers: [
        MetersService,
        { provide: LatestReadingCache, useValue: cache },
        { provide: getRepositoryToken(MeterReadingEntity), useValue: repository },
      ],
    }).compile();

    service = moduleRef.get(MetersService);
  });

  describe('getLatest (Cache-Aside)', () => {
    it('HIT: cache doluysa veritabanına HİÇ gitmez', async () => {
      cache.get.mockResolvedValue(READING);

      const result = await service.getLatest('METER-005');

      expect(result).toEqual({ reading: READING, source: 'cache' });
      expect(repository.findOne).not.toHaveBeenCalled();
    });

    it('MISS: veritabanından okur ve sonucu cache\'e yazar', async () => {
      cache.get.mockResolvedValue(null);
      repository.findOne.mockResolvedValue(ROW);

      const result = await service.getLatest('METER-005');

      expect(result).toEqual({ reading: READING, source: 'database' });
      expect(cache.set).toHaveBeenCalledWith(READING); // bir sonraki istek HIT olsun
    });

    it('sayaç hiç yoksa null döner ve cache\'e boş değer yazmaz', async () => {
      cache.get.mockResolvedValue(null);
      repository.findOne.mockResolvedValue(null);

      expect(await service.getLatest('METER-999')).toBeNull();
      expect(cache.set).not.toHaveBeenCalled();
    });
  });

  describe('saveReading', () => {
    // createQueryBuilder().insert().values().orIgnore().returning().execute() zincirini taklit eder
    function mockInsertReturning(rawRows: unknown[]): void {
      const chain = {
        insert: () => chain,
        values: () => chain,
        orIgnore: () => chain,
        returning: () => chain,
        execute: jest.fn().mockResolvedValue({ raw: rawRows }),
      };
      repository.createQueryBuilder.mockReturnValue(chain);
    }

    it('yeni satır eklendiyse cache\'i günceller', async () => {
      mockInsertReturning([{ id: '1' }]);

      expect(await service.saveReading(READING)).toBe(true);
      expect(cache.setIfNewer).toHaveBeenCalledWith(READING);
    });

    it('tekrar mesajda (ON CONFLICT) cache\'e dokunmaz', async () => {
      mockInsertReturning([]); // RETURNING boş → satır eklenmedi

      expect(await service.saveReading(READING)).toBe(false);
      expect(cache.setIfNewer).not.toHaveBeenCalled();
    });
  });
});
