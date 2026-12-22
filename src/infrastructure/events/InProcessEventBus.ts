import { EventEmitter } from 'node:events';
import type { EventPublisher } from '@/domain/interfaces';
import type { DomainEvent } from '@/domain/types';

declare global {
  // eslint-disable-next-line no-var
  var __prowiderEventEmitter: EventEmitter | undefined;
}

const sharedEmitter = globalThis.__prowiderEventEmitter ?? new EventEmitter();
sharedEmitter.setMaxListeners(100);
globalThis.__prowiderEventEmitter = sharedEmitter;

const CHANNEL = 'prowider-domain-event';

export class InProcessEventBus implements EventPublisher {
  publish<T>(event: DomainEvent<T>): void {
    sharedEmitter.emit(CHANNEL, event);
  }

  subscribe(listener: (event: DomainEvent) => void): () => void {
    sharedEmitter.on(CHANNEL, listener);
    return () => {
      sharedEmitter.off(CHANNEL, listener);
    };
  }
}
