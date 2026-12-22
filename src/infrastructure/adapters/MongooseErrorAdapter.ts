import {
  ConcurrencyConflictError,
  DomainError,
  DuplicateAssignmentError,
  DuplicateEnquiryError,
  DuplicateWebhookEventError,
  ValidationError,
} from '@/domain/errors';

interface MongoLikeError {
  code?: number;
  name?: string;
  message?: string;
  keyPattern?: Record<string, unknown>;
  keyValue?: Record<string, unknown>;
  errorLabels?: string[];
}

/**
 * Adapter Pattern:
 * Translates low-level MongoDB/Mongoose error shapes into domain exceptions.
 */
export class MongooseErrorAdapter {
  static isTransientTransactionError(error: unknown): boolean {
    const err = error as MongoLikeError | undefined;
    if (!err) return false;
    if (err.code === 112) return true; // WriteConflict
    if (Array.isArray(err.errorLabels) && err.errorLabels.includes('TransientTransactionError')) {
      return true;
    }
    return false;
  }

  static toDomainError(error: unknown): Error {
    if (error instanceof DomainError) {
      return error;
    }

    const err = error as MongoLikeError | undefined;
    if (!err) {
      return new Error('Unexpected database error');
    }

    if (err.code === 11000) {
      const keyPattern = err.keyPattern ?? {};
      const keyValue = err.keyValue ?? {};

      if ('mobileNumber' in keyPattern && 'serviceCode' in keyPattern) {
        return new DuplicateEnquiryError(
          String(keyValue.mobileNumber ?? 'unknown'),
          String(keyValue.serviceCode ?? 'unknown')
        );
      }

      if ('leadId' in keyPattern && 'providerCode' in keyPattern) {
        return new DuplicateAssignmentError(
          String(keyValue.leadId ?? 'unknown'),
          String(keyValue.providerCode ?? 'unknown')
        );
      }

      if ('eventId' in keyPattern) {
        return new DuplicateWebhookEventError(String(keyValue.eventId ?? 'unknown'));
      }

      return new ConcurrencyConflictError('Duplicate unique key violation.');
    }

    if (this.isTransientTransactionError(err)) {
      return new ConcurrencyConflictError();
    }

    if (err.name === 'ValidationError') {
      return new ValidationError(err.message ?? 'Database schema validation failed.');
    }

    return err instanceof Error ? err : new Error(String(err));
  }
}
