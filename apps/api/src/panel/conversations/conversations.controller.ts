import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import {
  conversationDetailSchema,
  conversationPageSchema,
  conversationStateSchema,
  conversationSummarySchema,
  listConversationsQuerySchema,
  listMessagesQuerySchema,
  messageListSchema,
  sendMessageRequestSchema,
  sendMessageResponseSchema,
  setModeRequestSchema,
  type ListConversationsQuery,
  type ListMessagesQuery,
  type SendMessageRequest,
  type SetModeRequest,
} from '@rhrosa/contracts';
import { CurrentAuth } from '../../auth/auth.decorators.js';
import type { AuthInfo } from '../../auth/auth.types.js';
import { ApiPanelAuth, ApiZodBody, ApiZodOk, ApiZodQuery } from '../../common/openapi.js';
import { IdPipe } from '../../common/validation/id.pipe.js';
import { ZodValidationPipe } from '../../common/validation/zod-validation.pipe.js';
import { ConversationsService } from './conversations.service.js';

@ApiTags('conversations')
@ApiPanelAuth()
@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista paginada de conversas',
    description:
      'Filtros status e mode; última mensagem mais recente primeiro; cursor = nextCursor.',
  })
  @ApiZodQuery(listConversationsQuerySchema)
  @ApiZodOk(conversationPageSchema)
  list(@Query(new ZodValidationPipe(listConversationsQuerySchema)) query: ListConversationsQuery) {
    return this.conversations.list(query);
  }

  @Get('summary')
  @ApiOperation({
    summary: 'Contadores para a barra lateral',
    description: 'Conversas abertas e aguardando humano (OPEN + HUMAN). Leve, para polling.',
  })
  @ApiZodOk(conversationSummarySchema)
  summary() {
    return this.conversations.summary();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Detalhe: contato, execução atual e agendamentos do contato' })
  @ApiZodOk(conversationDetailSchema)
  detail(@Param('id', IdPipe) id: string) {
    return this.conversations.detail(id);
  }

  @Get(':id/messages')
  @ApiOperation({
    summary: 'Histórico de mensagens (polling)',
    description: 'Ordem crescente. Com `after` (id de mensagem), só as posteriores.',
  })
  @ApiZodQuery(listMessagesQuerySchema)
  @ApiZodOk(messageListSchema)
  messages(
    @Param('id', IdPipe) id: string,
    @Query(new ZodValidationPipe(listMessagesQuerySchema)) query: ListMessagesQuery,
  ) {
    return this.conversations.messages(id, query);
  }

  @Post(':id/messages')
  @ApiOperation({
    summary: 'Atendente envia texto',
    description:
      'Se a conversa estiver em BOT, passa para HUMAN e grava "Atendimento assumido por {nome}". ' +
      'Conversa encerrada: 409 CONFLICT. WhatsApp fora da janela de 24h: 409 WINDOW_CLOSED.',
  })
  @ApiZodBody(sendMessageRequestSchema)
  @ApiZodOk(sendMessageResponseSchema)
  send(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(sendMessageRequestSchema)) body: SendMessageRequest,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.conversations.send(id, body.text, auth);
  }

  @Patch(':id/mode')
  @ApiOperation({
    summary: 'Assume (HUMAN) ou devolve ao bot (BOT)',
    description: 'Devolver cancela a execução, começa outra no menu e o bot reenvia o menu.',
  })
  @ApiZodBody(setModeRequestSchema)
  @ApiZodOk(conversationStateSchema)
  setMode(
    @Param('id', IdPipe) id: string,
    @Body(new ZodValidationPipe(setModeRequestSchema)) body: SetModeRequest,
    @CurrentAuth() auth: AuthInfo,
  ) {
    return this.conversations.setMode(id, body.mode, auth);
  }

  @Patch(':id/close')
  @ApiOperation({ summary: 'Encerra a conversa e cancela a execução' })
  @ApiZodOk(conversationStateSchema)
  close(@Param('id', IdPipe) id: string, @CurrentAuth() auth: AuthInfo) {
    return this.conversations.close(id, auth);
  }
}
