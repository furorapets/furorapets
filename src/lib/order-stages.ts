export type StageBucket =
  | 'ALL'
  | 'ACTIVE'
  | 'AWAITING_PICKUP'
  | 'AT_CLINIC'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'NEEDS_ATTENTION';

export type OrderStageCardKey = Exclude<StageBucket, 'ALL' | 'ACTIVE'>;

export const AWAITING_PICKUP_STATUSES = new Set([
  'ORDER_RECEIVED',
  'VENDOR_ASSIGNED',
  'VENDOR_ACCEPTED',
  'PET_ASSIGNED',
  'PICKUP_ASSIGNED',
  'PICKUP_INSPECTION',
  'PICKUP_INSPECTION_PENDING',
  'CHANGES_REQUESTED',
]);

export const AT_CLINIC_STATUSES = new Set([
  'PICKUP_ACCEPTED',
  'IN_TRANSIT',
  'MEDICAL_PENDING',
  'MEDICAL_CHECK',
]);

export const OUT_FOR_DELIVERY_STATUSES = new Set([
  'MEDICAL_APPROVED',
  'READY_FOR_DELIVERY',
]);

export const NEEDS_ATTENTION_STATUSES = new Set([
  'VENDOR_REJECTED',
  'INSPECTION_FAILED',
  'MEDICAL_FAILED',
]);

export const PICKED_UP_STATUSES = new Set([
  'PICKUP_ACCEPTED',
  'IN_TRANSIT',
  'MEDICAL_PENDING',
  'MEDICAL_CHECK',
  'MEDICAL_APPROVED',
  'MEDICAL_FAILED',
  'READY_FOR_DELIVERY',
  'DELIVERY_COMPLETED',
  'INSPECTION_PASSED',
]);

export function getOrderStageBucket(status: string): OrderStageCardKey | null {
  if (AWAITING_PICKUP_STATUSES.has(status)) return 'AWAITING_PICKUP';
  if (AT_CLINIC_STATUSES.has(status)) return 'AT_CLINIC';
  if (OUT_FOR_DELIVERY_STATUSES.has(status)) return 'OUT_FOR_DELIVERY';
  if (status === 'DELIVERY_COMPLETED') return 'DELIVERED';
  if (NEEDS_ATTENTION_STATUSES.has(status)) return 'NEEDS_ATTENTION';
  return null;
}

export function isActiveOrder(status: string): boolean {
  return status !== 'DELIVERY_COMPLETED' && status !== 'CANCELLED_REFUNDED';
}

export function isReadyForAgentDispatch(order: {
  status: string;
  petId?: string | null;
  agentId?: string | null;
  vendorId?: string | null;
  vendorAccepted?: boolean | null;
}): boolean {
  const atAssignStage =
    order.status === 'PET_ASSIGNED' ||
    (order.status === 'VENDOR_ACCEPTED' && Boolean(order.petId));
  if (!atAssignStage || order.agentId) return false;
  if (order.vendorId && !order.vendorAccepted) return false;
  return true;
}

export function isReadyForBreederPayout(order: {
  status: string;
  vendorId?: string | null;
  vendorPayoutStatus?: string | null;
}): boolean {
  if (!order.vendorId) return false;
  if (order.vendorPayoutStatus === 'SETTLED') return false;
  if (order.status === 'CANCELLED_REFUNDED') return false;
  return (
    ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(order.status) ||
    order.vendorPayoutStatus === 'ELIGIBLE_FOR_PAYOUT' ||
    order.vendorPayoutStatus === 'APPROVED_FOR_PAYOUT'
  );
}

export function getOrderStatusMeta(
  status: string,
  order?: {
    vendorId?: string | null;
    vendorAccepted?: boolean | null;
    estimatedDeliveryTime?: string | null;
  } | null
): { text: string; bg: string; label: string } {
  const isEnRoute =
    status === 'PICKUP_ASSIGNED' &&
    order?.estimatedDeliveryTime === 'EN_ROUTE_TO_BREEDER';
  const isAtKennel =
    status === 'PICKUP_INSPECTION' ||
    order?.estimatedDeliveryTime === 'ARRIVED_AT_KENNEL';

  const config: Record<string, { text: string; bg: string; label: string }> = {
    DELIVERY_COMPLETED: { text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200/80', label: 'Delivered' },
    INSPECTION_PASSED: { text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200/80', label: 'Pickup passed' },
    MEDICAL_APPROVED: { text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200/80', label: 'Medical cleared' },
    CANCELLED_REFUNDED: { text: 'text-slate-600', bg: 'bg-slate-100 border-slate-200', label: 'Refunded' },
    INSPECTION_FAILED: { text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200/80', label: 'Check failed' },
    MEDICAL_FAILED: { text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200/80', label: 'Medical failed' },
    VENDOR_REJECTED: { text: 'text-rose-700', bg: 'bg-rose-50 border-rose-200/80', label: 'Breeder declined' },
    ORDER_RECEIVED: { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Order received' },
    PICKUP_ASSIGNED: {
      text: 'text-amber-800',
      bg: 'bg-amber-50 border-amber-200/80',
      label: isEnRoute ? 'Agent en route' : 'Awaiting pickup',
    },
    PICKUP_INSPECTION: {
      text: 'text-amber-800',
      bg: 'bg-amber-50 border-amber-200/80',
      label: isAtKennel ? 'At kennel' : 'Pickup check',
    },
    PICKUP_ACCEPTED: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'Picked up' },
    PICKUP_INSPECTION_PENDING: { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Awaiting pickup' },
    MEDICAL_PENDING: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'Medical pending' },
    MEDICAL_CHECK: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'At clinic' },
    CHANGES_REQUESTED: { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Changes requested' },
    PET_ASSIGNED:
      order?.vendorId && !order?.vendorAccepted
        ? { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Awaiting breeder' }
        : { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Awaiting pickup' },
    IN_TRANSIT: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'In transit' },
    READY_FOR_DELIVERY: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'Out for delivery' },
    VENDOR_ASSIGNED: { text: 'text-amber-800', bg: 'bg-amber-50 border-amber-200/80', label: 'Breeder assigned' },
    VENDOR_ACCEPTED: { text: 'text-blue-700', bg: 'bg-blue-50 border-blue-200/80', label: 'Breeder accepted' },
  };

  return (
    config[status] || {
      text: 'text-slate-700',
      bg: 'bg-slate-100 border-slate-200',
      label: status.replace(/_/g, ' ').toLowerCase().replace(/^\w/, (c) => c.toUpperCase()),
    }
  );
}

export function getOverviewNextStep(order: {
  status: string;
  petId?: string | null;
  agentId?: string | null;
  vendorId?: string | null;
  vendorAccepted?: boolean | null;
  vendorPayoutStatus?: string | null;
}): { label: string; toneClass: string } {
  if (order.status === 'INSPECTION_FAILED' || order.status === 'MEDICAL_FAILED') {
    return { label: 'Review report', toneClass: 'text-rose-600 hover:text-rose-800' };
  }
  if (order.status === 'VENDOR_REJECTED') {
    return { label: 'Reassign breeder', toneClass: 'text-rose-600 hover:text-rose-800' };
  }
  if (order.status === 'ORDER_RECEIVED' && !order.petId) {
    return { label: 'Assign breeder', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (order.status === 'VENDOR_ASSIGNED') {
    return { label: 'Awaiting breeder', toneClass: 'text-amber-700 hover:text-amber-900' };
  }
  if (order.status === 'VENDOR_ACCEPTED' && !order.petId && !order.agentId) {
    return { label: 'Allocate pet', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (isReadyForAgentDispatch(order)) {
    return { label: 'Assign agent', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (
    (order.status === 'PET_ASSIGNED' || (order.status === 'VENDOR_ACCEPTED' && Boolean(order.petId))) &&
    !order.agentId &&
    order.vendorId &&
    !order.vendorAccepted
  ) {
    return { label: 'Awaiting breeder', toneClass: 'text-amber-700 hover:text-amber-900' };
  }
  if (order.status === 'PICKUP_ASSIGNED' || order.status === 'PICKUP_INSPECTION_PENDING') {
    return { label: 'Confirm pickup', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (order.status === 'PICKUP_INSPECTION') {
    return { label: 'View pickup', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (
    order.status === 'PICKUP_ACCEPTED' ||
    order.status === 'IN_TRANSIT' ||
    order.status === 'MEDICAL_PENDING' ||
    order.status === 'MEDICAL_CHECK'
  ) {
    return { label: 'Review checks', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  if (order.status === 'MEDICAL_APPROVED' || order.status === 'READY_FOR_DELIVERY') {
    return { label: 'Track delivery', toneClass: 'text-blue-600 hover:text-blue-800' };
  }
  return { label: 'View order', toneClass: 'text-blue-600 hover:text-blue-800' };
}
