import { HttpStatus, type PipeTransform } from '@nestjs/common';
import { ERROR_CODES } from '@rhrosa/contracts';
import type { z } from 'zod';
import { AppError } from '../errors/app-error.js';

/**
 * Valida corpo, query ou parâmetro com um schema Zod de @rhrosa/contracts.
 * Uso: `@Body(new ZodValidationPipe(schema)) body: z.infer<typeof schema>`.
 * (O nestjs-zod ainda não suporta o Nest 12.)
 */
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.infer<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.infer<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new AppError(
      ERROR_CODES.VALIDATION_FAILED,
      'Dados inválidos',
      HttpStatus.BAD_REQUEST,
      result.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    );
  }
}
