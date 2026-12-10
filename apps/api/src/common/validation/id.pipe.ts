import { HttpStatus, type PipeTransform } from '@nestjs/common';
import { ERROR_CODES } from '@rhrosa/contracts';
import { AppError } from '../errors/app-error.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Id de rota: um valor que não é UUID responde 404, como um id que não existe. */
export class IdPipe implements PipeTransform<string, string> {
  transform(value: string): string {
    if (!UUID.test(value)) {
      throw new AppError(ERROR_CODES.NOT_FOUND, 'Registro não encontrado', HttpStatus.NOT_FOUND);
    }
    return value;
  }
}

export const notFound = (what = 'Registro') =>
  new AppError(ERROR_CODES.NOT_FOUND, `${what} não encontrado`, HttpStatus.NOT_FOUND);
