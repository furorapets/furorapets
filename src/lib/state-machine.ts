import { PetStatus, OrderStatus } from '@/types';

export class InvalidStateTransitionError extends Error {
  constructor(entity: 'Pet' | 'Order', currentStatus: string, targetStatus: string) {
    super(`Invalid ${entity} status transition from '${currentStatus}' to '${targetStatus}'`);
    this.name = 'InvalidStateTransitionError';
  }
}

const PET_STATUS_SET = new Set<string>([
  'AVAILABLE',
  'RESERVED',
  'ASSIGNED_TO_ORDER',
  'PICKUP_PENDING',
  'IN_TRANSIT',
  'MEDICAL_PENDING',
  'MEDICAL_APPROVED',
  'MEDICAL_FAILED',
  'DELIVERED',
  'RETURNED',
  'UNAVAILABLE',
]);

const ORDER_STATUS_SET = new Set<string>([
  'ORDER_RECEIVED',
  'VENDOR_ASSIGNED',
  'VENDOR_ACCEPTED',
  'VENDOR_REJECTED',
  'PET_ASSIGNED',
  'AGENT_ASSIGNED',
  'PICKUP_ASSIGNED',
  'PICKUP_INSPECTION',
  'INSPECTION_FAILED',
  'PICKUP_ACCEPTED',
  'MEDICAL_CHECK',
  'MEDICAL_APPROVED',
  'MEDICAL_FAILED',
  'READY_FOR_DELIVERY',
  'DELIVERY_COMPLETED',
  'CANCELLED_REFUNDED',
]);

/**
 * Valid transitions map for Pet lifecycle
 */
export const VALID_PET_TRANSITIONS: Record<PetStatus, PetStatus[]> = {
  AVAILABLE: ['RESERVED', 'ASSIGNED_TO_ORDER', 'UNAVAILABLE'],
  RESERVED: ['AVAILABLE', 'ASSIGNED_TO_ORDER', 'UNAVAILABLE'],
  ASSIGNED_TO_ORDER: ['PICKUP_PENDING', 'RETURNED', 'AVAILABLE'], // can revert or mark returned if pickup fails early
  PICKUP_PENDING: ['IN_TRANSIT', 'RETURNED', 'AVAILABLE'],
  IN_TRANSIT: ['MEDICAL_PENDING', 'MEDICAL_FAILED', 'RETURNED'],
  MEDICAL_PENDING: ['MEDICAL_APPROVED', 'MEDICAL_FAILED', 'RETURNED'],
  MEDICAL_APPROVED: ['DELIVERED', 'RETURNED'],
  MEDICAL_FAILED: ['RETURNED', 'AVAILABLE', 'UNAVAILABLE'],
  DELIVERED: [], // Terminal state
  RETURNED: ['AVAILABLE', 'UNAVAILABLE'],
  UNAVAILABLE: ['AVAILABLE'],
};

/**
 * Valid transitions map for Order lifecycle (strictly mirrors Order Status Flow specification)
 * ORDER_RECEIVED -> VENDOR_ASSIGNED -> VENDOR_ACCEPTED -> PET_ASSIGNED -> PICKUP_ASSIGNED
 * -> PICKUP_INSPECTION -> PICKUP_ACCEPTED -> MEDICAL_CHECK -> MEDICAL_APPROVED -> READY_FOR_DELIVERY -> DELIVERY_COMPLETED
 */
export const VALID_ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  ORDER_RECEIVED: ['VENDOR_ASSIGNED', 'PET_ASSIGNED', 'CANCELLED_REFUNDED'],
  VENDOR_ASSIGNED: ['VENDOR_ACCEPTED', 'VENDOR_REJECTED', 'CANCELLED_REFUNDED'],
  VENDOR_REJECTED: ['VENDOR_ASSIGNED', 'CANCELLED_REFUNDED'],
  VENDOR_ACCEPTED: ['PET_ASSIGNED', 'CANCELLED_REFUNDED'],
  PET_ASSIGNED: ['PICKUP_ASSIGNED', 'CANCELLED_REFUNDED'],
  AGENT_ASSIGNED: ['PICKUP_ASSIGNED', 'PICKUP_INSPECTION', 'CANCELLED_REFUNDED'],
  PICKUP_ASSIGNED: ['PICKUP_INSPECTION', 'CANCELLED_REFUNDED'],
  PICKUP_INSPECTION: ['PICKUP_ACCEPTED', 'INSPECTION_FAILED'],
  INSPECTION_FAILED: ['VENDOR_ASSIGNED', 'PET_ASSIGNED', 'CANCELLED_REFUNDED'],
  PICKUP_ACCEPTED: ['MEDICAL_CHECK', 'CANCELLED_REFUNDED'],
  MEDICAL_CHECK: ['MEDICAL_APPROVED', 'MEDICAL_FAILED'],
  MEDICAL_FAILED: ['VENDOR_ASSIGNED', 'PET_ASSIGNED', 'CANCELLED_REFUNDED'],
  MEDICAL_APPROVED: ['READY_FOR_DELIVERY', 'CANCELLED_REFUNDED'],
  READY_FOR_DELIVERY: ['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED'],
  DELIVERY_COMPLETED: [], // Terminal state
  CANCELLED_REFUNDED: [], // Terminal state
};

/**
 * Validates whether a Pet status transition is permissible.
 * Rejects unknown status strings even for Admin.
 */
export function validatePetTransition(current: PetStatus, target: PetStatus, isAdmin = false): boolean {
  if (!PET_STATUS_SET.has(target)) {
    throw new InvalidStateTransitionError('Pet', current, target);
  }
  if (current === target) return true;
  if (isAdmin) return true; // Admin has explicit overwrite authority across valid statuses

  const allowed = VALID_PET_TRANSITIONS[current] || [];
  if (!allowed.includes(target)) {
    throw new InvalidStateTransitionError('Pet', current, target);
  }
  return true;
}

/**
 * Validates whether an Order status transition is permissible.
 * Rejects unknown status strings even for Admin.
 */
export function validateOrderTransition(current: OrderStatus, target: OrderStatus, isAdmin = false): boolean {
  if (!ORDER_STATUS_SET.has(target)) {
    throw new InvalidStateTransitionError('Order', current, target);
  }
  if (current === target) return true;
  if (isAdmin) return true; // Admin has manual intervention rights across valid statuses

  const allowed = VALID_ORDER_TRANSITIONS[current] || [];
  if (!allowed.includes(target)) {
    throw new InvalidStateTransitionError('Order', current, target);
  }
  return true;
}

/**
 * Audit actions visible to VENDOR (Breeder / Seller) accounts.
 * Strictly capped at pre-medical & medical outcomes; excludes all customer delivery, OTP, POD, sales notes, and refund actions.
 */
export const VENDOR_ALLOWED_AUDIT_ACTIONS = new Set<string>([
  'ORDER_CREATED',
  'VENDOR_ASSIGNED',
  'VENDOR_ORDER_ACCEPTED',
  'VENDOR_ORDER_DECLINED',
  'VENDOR_REJECTED',
  'ORDER_PET_LINKED_PERMANENT',
  'AGENT_ASSIGNMENT_ACCEPTED',
  'AGENT_ARRIVED_AT_KENNEL',
  'AGENT_ARRIVED_AT_CLINIC',
  'INSPECTION_PASSED',
  'INSPECTION_FAILED',
  'MEDICAL_EXAM_APPROVED',
  'MEDICAL_EXAM_FAILED',
  'PET_RETURNED_TO_BREEDER',
  'ORDER_REVERTED',
  'ORDER_REVERTED_TO_ORDER_RECEIVED',
  'ORDER_REVERTED_TO_VENDOR_ASSIGNED',
  'ORDER_REVERTED_TO_PET_ASSIGNED',
  'ORDER_PET_REASSIGNED_POST_FAILURE',
  'ORDER_VENDOR_REASSIGNED_POST_FAILURE',
  'VENDOR_PAYOUT_SETTLED',
]);

/**
 * Maps an OrderStatus to its synchronized PetStatus across workflow and overwrite transitions.
 */
export function mapOrderStatusToPetStatus(orderStatus: string, fallbackPetStatus?: string): string | null {
  switch (orderStatus) {
    case 'ORDER_RECEIVED':
      return 'AVAILABLE';
    case 'VENDOR_ASSIGNED':
    case 'VENDOR_ACCEPTED':
    case 'PET_ASSIGNED':
      return 'ASSIGNED_TO_ORDER';
    case 'AGENT_ASSIGNED':
    case 'PICKUP_ASSIGNED':
    case 'PICKUP_INSPECTION':
      return 'PICKUP_PENDING';
    case 'PICKUP_ACCEPTED':
    case 'MEDICAL_CHECK':
      return 'MEDICAL_PENDING';
    case 'MEDICAL_APPROVED':
    case 'READY_FOR_DELIVERY':
      return 'MEDICAL_APPROVED';
    case 'DELIVERY_COMPLETED':
      return 'DELIVERED';
    case 'INSPECTION_FAILED':
    case 'MEDICAL_FAILED':
      return 'RETURNED';
    case 'CANCELLED_REFUNDED':
      return fallbackPetStatus === 'RETURNED' ? 'RETURNED' : 'AVAILABLE';
    default:
      return null;
  }
}
