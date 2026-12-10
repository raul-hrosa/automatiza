import { HttpStatus } from '@nestjs/common';
import type { ErrorCode } from '@rhrosa/contracts';

/** Erro de negócio com código estável para o frontend (spec 7, formato de erro). */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly status: HttpStatus = HttpStatus.BAD_REQUEST,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}
