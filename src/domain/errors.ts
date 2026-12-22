export abstract class DomainError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  protected constructor(message: string, statusCode: number, code: string) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
  }
}

export class ValidationError extends DomainError {
  public readonly field?: string;

  constructor(message: string, field?: string) {
    super(message, 400, 'VALIDATION_ERROR');
    this.field = field;
  }
}

export class DuplicateEnquiryError extends DomainError {
  constructor(mobileNumber: string, serviceCode: string) {
    super(
      `An enquiry already exists for mobile number ${mobileNumber} and ${serviceCode.replace('_', ' ')}.`,
      409,
      'DUPLICATE_ENQUIRY'
    );
  }
}

export class DuplicateAssignmentError extends DomainError {
  constructor(leadId: string, providerCode: string) {
    super(
      `Provider ${providerCode} is already assigned to lead ${leadId}.`,
      409,
      'DUPLICATE_ASSIGNMENT'
    );
  }
}

export class QuotaExceededError extends DomainError {
  constructor(providerCode: string) {
    super(
      `Provider ${providerCode} has reached the monthly lead quota limit.`,
      409,
      'QUOTA_EXCEEDED'
    );
  }
}

export class ConcurrencyConflictError extends DomainError {
  constructor(message = 'Concurrent database update conflict. Please retry.') {
    super(message, 409, 'CONCURRENCY_CONFLICT');
  }
}

export class NotFoundError extends DomainError {
  constructor(entity: string, identifier: string) {
    super(`${entity} "${identifier}" was not found.`, 404, 'NOT_FOUND');
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = 'Authentication required to perform this action.') {
    super(message, 401, 'UNAUTHORIZED');
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = 'You do not have permission to perform this action.') {
    super(message, 403, 'FORBIDDEN');
  }
}

export class InvalidWebhookSignatureError extends DomainError {
  constructor(message = 'Invalid or missing webhook signature.') {
    super(message, 401, 'INVALID_WEBHOOK_SIGNATURE');
  }
}

export class DuplicateWebhookEventError extends DomainError {
  public readonly eventId: string;

  constructor(eventId: string) {
    super(`Webhook event "${eventId}" has already been processed.`, 409, 'DUPLICATE_WEBHOOK_EVENT');
    this.eventId = eventId;
  }
}
