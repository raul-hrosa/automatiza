import { HttpException, HttpStatus } from '@nestjs/common';
import { Prisma } from '@rhrosa/database';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../src/common/errors/app-error.js';
import { mapException } from '../src/common/errors/all-exceptions.filter.js';
import { ZodValidationPipe } from '../src/common/validation/zod-validation.pipe.js';
import { parseEnv } from '../src/config/env.js';

describe('mapException', () => {
  it('mantém código e detalhes de AppError', () => {
    const m = mapException(new AppError('SLOT_UNAVAILABLE', 'Horário ocupado', 409, { slot: 'x' }));
    expect(m).toEqual({
      status: 409,
      body: {
        error: { code: 'SLOT_UNAVAILABLE', message: 'Horário ocupado', details: { slot: 'x' } },
      },
    });
  });

  it('traduz HttpException pelo status', () => {
    expect(mapException(new HttpException('x', HttpStatus.FORBIDDEN)).body.error.code).toBe(
      'FORBIDDEN',
    );
  });

  it('traduz P2025 do Prisma em 404', () => {
    const err = new Prisma.PrismaClientKnownRequestError('não achou', {
      code: 'P2025',
      clientVersion: 'x',
    });
    expect(mapException(err).status).toBe(404);
  });

  it('esconde a mensagem de erros inesperados', () => {
    const m = mapException(new Error('senha=123 vazou'));
    expect(m.status).toBe(500);
    expect(JSON.stringify(m.body)).not.toContain('senha');
  });
});

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.object({ name: z.string().min(2) }));

  it('devolve o valor validado', () => {
    expect(pipe.transform({ name: 'Ana', extra: 1 })).toEqual({ name: 'Ana' });
  });

  it('rejeita com VALIDATION_FAILED e o caminho do campo', () => {
    try {
      pipe.transform({ name: 'A' });
      expect.unreachable();
    } catch (e) {
      const m = mapException(e);
      expect(m.status).toBe(400);
      expect(m.body.error.code).toBe('VALIDATION_FAILED');
      expect(m.body.error.details).toEqual([{ path: 'name', message: expect.any(String) }]);
    }
  });
});

describe('parseEnv', () => {
  const base = {
    DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
    JWT_SECRET: 'a'.repeat(32),
    SIMULATOR_JWT_SECRET: 'b'.repeat(32),
  };

  it('aplica padrões', () => {
    expect(parseEnv(base)).toMatchObject({ API_PORT: 3001, LOG_LEVEL: 'info' });
  });

  it('falha com mensagem clara quando o segredo é curto', () => {
    expect(() => parseEnv({ ...base, JWT_SECRET: 'curto' })).toThrow(/JWT_SECRET/);
  });
});
