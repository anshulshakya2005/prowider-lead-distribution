import { randomUUID } from 'node:crypto';
import type { DomainEvent, DomainEventType } from '../types';

/**
 * Factory Pattern:
 * Constructs consistently shaped, timestamped domain events for the real-time SSE bus.
 */
export class DomainEventFactory {
  create<TPayload extends Record<string, unknown>>(
    type: DomainEventType,
    payload: TPayload
  ): DomainEvent<TPayload> {
    return {
      id: randomUUID(),
      type,
      timestamp: new Date().toISOString(),
      payload,
    };
  }
}
