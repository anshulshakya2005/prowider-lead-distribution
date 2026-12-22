import { ValidationError } from '@/domain/errors';
import type { ServiceCode, SubmitEnquiryInput, ValidatedEnquiryInput } from '@/domain/types';

export interface EnquiryValidationContext {
  raw: SubmitEnquiryInput;
  normalized: Partial<ValidatedEnquiryInput>;
}

/**
 * Chain of Responsibility Pattern:
 * Each handler validates and normalizes one specific enquiry field before forwarding to `next`.
 * Easy to extend (OCP) without modifying existing handlers.
 */
export abstract class AbstractEnquiryValidationHandler {
  private nextHandler: AbstractEnquiryValidationHandler | null = null;

  setNext(handler: AbstractEnquiryValidationHandler): AbstractEnquiryValidationHandler {
    this.nextHandler = handler;
    return handler;
  }

  handle(context: EnquiryValidationContext): ValidatedEnquiryInput {
    this.process(context);
    if (this.nextHandler) {
      return this.nextHandler.handle(context);
    }
    return context.normalized as ValidatedEnquiryInput;
  }

  protected abstract process(context: EnquiryValidationContext): void;
}

class CustomerNameHandler extends AbstractEnquiryValidationHandler {
  protected process(ctx: EnquiryValidationContext): void {
    const name = typeof ctx.raw.customerName === 'string' ? ctx.raw.customerName.trim() : '';
    if (name.length < 2 || name.length > 100) {
      throw new ValidationError(
        'Customer Name must be between 2 and 100 characters.',
        'customerName'
      );
    }
    ctx.normalized.customerName = name;
  }
}

class MobileNumberHandler extends AbstractEnquiryValidationHandler {
  protected process(ctx: EnquiryValidationContext): void {
    const rawMobile = typeof ctx.raw.mobileNumber === 'string' ? ctx.raw.mobileNumber : '';
    const digits = rawMobile.replace(/\D/g, '');
    // Normalize 10-digit Indian/global numbers (also tolerate leading country code +91 / 0)
    const normalized =
      digits.length === 12 && digits.startsWith('91')
        ? digits.slice(2)
        : digits.length === 11 && digits.startsWith('0')
          ? digits.slice(1)
          : digits;

    if (!/^\d{10}$/.test(normalized)) {
      throw new ValidationError(
        'Enter a valid 10-digit mobile number.',
        'mobileNumber'
      );
    }
    ctx.normalized.mobileNumber = normalized;
  }
}

class CityHandler extends AbstractEnquiryValidationHandler {
  protected process(ctx: EnquiryValidationContext): void {
    const city = typeof ctx.raw.city === 'string' ? ctx.raw.city.trim() : '';
    if (city.length < 2 || city.length > 80) {
      throw new ValidationError('City must be between 2 and 80 characters.', 'city');
    }
    ctx.normalized.city = city;
  }
}

const VALID_SERVICES: readonly ServiceCode[] = ['SERVICE_1', 'SERVICE_2', 'SERVICE_3'];

class ServiceSelectionHandler extends AbstractEnquiryValidationHandler {
  protected process(ctx: EnquiryValidationContext): void {
    const rawService = typeof ctx.raw.serviceCode === 'string' ? ctx.raw.serviceCode.trim() : '';
    if (!VALID_SERVICES.includes(rawService as ServiceCode)) {
      throw new ValidationError(
        'Please select a valid service (Service 1, Service 2, or Service 3).',
        'serviceCode'
      );
    }
    ctx.normalized.serviceCode = rawService as ServiceCode;
  }
}

class DescriptionHandler extends AbstractEnquiryValidationHandler {
  protected process(ctx: EnquiryValidationContext): void {
    const desc = typeof ctx.raw.description === 'string' ? ctx.raw.description.trim() : '';
    if (desc.length < 5 || desc.length > 1000) {
      throw new ValidationError(
        'Requirement description must be between 5 and 1000 characters.',
        'description'
      );
    }
    ctx.normalized.description = desc;
    ctx.normalized.simulateEmailFailure = Boolean(ctx.raw.simulateEmailFailure);
  }
}

export function buildEnquiryValidationChain(): AbstractEnquiryValidationHandler {
  const head = new CustomerNameHandler();
  head
    .setNext(new MobileNumberHandler())
    .setNext(new CityHandler())
    .setNext(new ServiceSelectionHandler())
    .setNext(new DescriptionHandler());
  return head;
}
