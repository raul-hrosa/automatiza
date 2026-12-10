import { applyDecorators } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiCookieAuth, ApiOkResponse, ApiQuery } from '@nestjs/swagger';
import { SESSION_COOKIE } from '@rhrosa/contracts';
import { z } from 'zod';

type SchemaObject = Extract<Parameters<typeof ApiBody>[0], { schema: unknown }>['schema'] &
  Record<string, unknown>;

/** Converte um schema Zod de @rhrosa/contracts em JSON Schema para o Swagger. */
function toSchema(schema: z.ZodType, io: 'input' | 'output'): SchemaObject {
  const json = z.toJSONSchema(schema, { io, unrepresentable: 'any' }) as Record<string, unknown>;
  delete json['$schema'];
  return json as SchemaObject;
}

/** Corpo da requisição descrito pelo schema de contrato. */
export const ApiZodBody = (schema: z.ZodType) => ApiBody({ schema: toSchema(schema, 'input') });

/** Resposta 200 descrita pelo schema de contrato. */
export const ApiZodOk = (schema: z.ZodType, description?: string) =>
  ApiOkResponse({ schema: toSchema(schema, 'output'), description });

/** Parâmetros de query de um z.object, todos opcionais na documentação. */
export function ApiZodQuery(schema: z.ZodObject) {
  const json = toSchema(schema, 'input') as {
    properties?: Record<string, SchemaObject>;
    required?: string[];
  };
  return applyDecorators(
    ...Object.entries(json.properties ?? {}).map(([name, property]) =>
      ApiQuery({ name, required: json.required?.includes(name) ?? false, schema: property }),
    ),
  );
}

/** Rota autenticada: cookie do painel ou Bearer. */
export const ApiPanelAuth = () => applyDecorators(ApiCookieAuth(SESSION_COOKIE), ApiBearerAuth());
