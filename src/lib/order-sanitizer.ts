import { generateQrAccessToken } from './qr-auth';
import { VENDOR_ALLOWED_AUDIT_ACTIONS } from './state-machine';
import { getRealEmail } from './email-utils';

export interface SanitizeOrderOptions {
  includeQrToken?: boolean;
}

function isHiddenFromSalesAuditAction(action: unknown): boolean {
  const normalized = String(action || '').toUpperCase();
  return (
    normalized === 'ORDER_PROCUREMENT_PRICE_QUOTED' ||
    normalized === 'VENDOR_PAYOUT_SETTLED' ||
    normalized.includes('PAYOUT') ||
    normalized.includes('PROCUREMENT')
  );
}

function isWholesaleChangeLine(entry: unknown): boolean {
  const lower = String(entry || '').toLowerCase();
  return (
    lower.includes('breeder agreed payout') ||
    lower.includes('breeder payout') ||
    lower.includes('vendor payout') ||
    lower.includes('procurement')
  );
}

function sanitizeSalesTimeline(auditLogs: any[] | undefined) {
  if (!Array.isArray(auditLogs)) return [];
  return auditLogs
    .filter((log: any) => !isHiddenFromSalesAuditAction(log?.action))
    .map((log: any) => {
      let parsedMeta: any = null;
      if (log.metadata) {
        try {
          const m = typeof log.metadata === 'string' ? JSON.parse(log.metadata) : log.metadata;
          if (m && typeof m === 'object') {
            const {
              procurementCost: _mpc,
              vendorPayoutStatus: _mvps,
              vendorPayoutRef: _mvpr,
              vendorPayoutAt: _mvpa,
              vendorPayoutNotes: _mvpn,
              vendorPayoutProofUrl: _mvppu,
              amount: _mamt,
              ref: _mref,
              proofUrl: _mpurl,
              notes: _mnotes,
              newQuote: _mnq,
              oldQuote: _moq,
              changes: rawChanges,
              changesSummary: rawChangesSummary,
              ...restMeta
            } = m;
            const cleaned: any = { ...restMeta };
            if (Array.isArray(rawChanges)) {
              cleaned.changes = rawChanges.filter((c: unknown) => !isWholesaleChangeLine(c));
            }
            if (Array.isArray(rawChangesSummary)) {
              cleaned.changesSummary = rawChangesSummary.filter(
                (c: unknown) => !isWholesaleChangeLine(c)
              );
            }
            parsedMeta = cleaned;
          }
        } catch {
          parsedMeta = null;
        }
      }
      return {
        id: log.id,
        action: log.action,
        fromState: log.fromState,
        toState: log.toState,
        timestamp: log.timestamp,
        actorName: log.user?.name || null,
        actorRole: log.user?.role || null,
        meta: parsedMeta,
      };
    });
}

function stripSensitiveVendorFields(vendor: any) {
  if (!vendor) return null;
  const {
    password: _pw,
    bankAccountNumber: _ban,
    bankAccountName: _banm,
    bankIfsc: _bi,
    bankName: _bn,
    bankDetailsDoc: _bdd,
    ...safeVendor
  } = vendor;
  return safeVendor;
}

/**
 * Strips credential/OTP hashes and filters fields, relations, documents, and audit trails by caller role.
 */
export function sanitizeOrderForRole(
  order: any,
  role: string,
  options: SanitizeOrderOptions = {}
) {
  if (!order) return order;
  const { deliveryOtpHash, ...restBase } = order;
  const hasActiveDeliveryOtp = Boolean(
    deliveryOtpHash &&
      order.deliveryOtpExpiresAt &&
      new Date(order.deliveryOtpExpiresAt).getTime() > Date.now()
  );

  const baseOrder: any = {
    ...restBase,
    customerEmail: getRealEmail(restBase.customerEmail) || getRealEmail(restBase.customer?.email),
    ...(restBase.customer
      ? { customer: { ...restBase.customer, email: getRealEmail(restBase.customer.email) } }
      : {}),
    hasActiveDeliveryOtp,
    vendor:
      role === 'ADMIN'
        ? order.vendor
          ? (() => {
              const { password: _pw, ...adminVendor } = order.vendor;
              return adminVendor;
            })()
          : null
        : stripSensitiveVendorFields(order.vendor),
  };

  if (role === 'SALES') {
    const {
      procurementCost: _pc,
      vendorPayoutRef: _vpr,
      vendorPayoutStatus: _vps,
      vendorPayoutAt: _vpa,
      vendorPayoutNotes: _vpn,
      vendorPayoutProofUrl: _vppu,
      vendor: _v,
      auditLogs: _aud,
      ...safeOrder
    } = baseOrder;

    return {
      ...safeOrder,
      ...(options.includeQrToken && order.pet?.petId
        ? { petQrToken: generateQrAccessToken(order.pet.petId, 'PET') }
        : {}),
      vendor:
        order.vendorId && _v
          ? {
              id: _v.id,
              name: _v.name,
              phone: _v.phone,
              email: _v.email,
              address: _v.address,
              kennelRegNumber: _v.kennelRegNumber,
            }
          : null,
      auditLogs: sanitizeSalesTimeline(_aud),
      documents: Array.isArray(order.documents)
        ? order.documents.filter((d: any) => d.visibility === 'CUSTOMER_VISIBLE' || d.visibility === 'INTERNAL_OPS')
        : [],
    };
  }

  if (role === 'DELIVERY_AGENT') {
    const {
      procurementCost: _pc,
      vendorPayoutStatus: _vps,
      vendorPayoutRef: _vpr,
      vendorPayoutAt: _vpa,
      vendorPayoutNotes: _vpn,
      vendorPayoutProofUrl: _vppu,
      refundAmount: _ra,
      refundRef: _rr,
      refundReason: _rs,
      refundProofUrl: _rpu,
      refundedAt: _rat,
      internalNotes: _in,
      vendor: _v,
      auditLogs: _aud,
      ...rest
    } = baseOrder;

    return {
      ...rest,
      ...(options.includeQrToken ? { qrAccessToken: generateQrAccessToken(order.orderId, 'RECORD') } : {}),
      vendor: _v
        ? {
            id: _v.id,
            name: _v.name,
            phone: _v.phone,
            address: _v.address,
            mapUrl: _v.mapUrl,
            secondaryAddress: _v.secondaryAddress,
            secondaryMapUrl: _v.secondaryMapUrl,
          }
        : null,
      documents: Array.isArray(order.documents)
        ? order.documents.filter((d: any) => d.visibility !== 'ADMIN_ONLY')
        : [],
    };
  }

  if (role === 'VENDOR') {
    const isMedicalDone = ['MEDICAL_APPROVED', 'READY_FOR_DELIVERY', 'DELIVERY_COMPLETED'].includes(
      order.status
    );
    const isAtMedical = ['PICKUP_ACCEPTED', 'MEDICAL_CHECK'].includes(order.status);

    const {
      customer: _cust,
      customerEmail: _ce,
      customerId: _cid,
      internalNotes: _in,
      totalAmount: _ta,
      advancePaid: _ap,
      paymentStatus: _ps,
      paymentMode: _pm,
      adCampaign: _ac,
      orderSource: _os,
      refundAmount: _ra,
      refundRef: _rr,
      refundReason: _rs,
      refundProofUrl: _rpu,
      refundedAt: _rat,
      certificate: _cert,
      deliveryRecord: _dr,
      createdByName: _cbn,
      createdByRole: _cbr,
      hasActiveDeliveryOtp: _hod,
      deliveryOtpExpiresAt: _dox,
      deliveryOtpVerifiedAt: _dov,
      auditLogs: _aud,
      ...restOrder
    } = baseOrder;

    const sanitizedDocs = Array.isArray(order.documents)
      ? order.documents.filter(
          (d: any) =>
            ![
              'DELIVERY_HANDOVER_PHOTO',
              'DELIVERY_SIGNED_REPORT',
              'DELIVERY_EXTRA_DOCUMENT',
              'DELIVERY_REPORT',
              'BALANCE_PAYMENT_PROOF',
              'CUSTOMER_REFUND_PROOF',
            ].includes(d.type) && d.visibility !== 'ADMIN_ONLY'
        )
      : [];

    const cappedStatus = isMedicalDone ? 'MEDICAL_APPROVED' : isAtMedical ? 'MEDICAL_CHECK' : order.status;

    return {
      ...restOrder,
      pet: order.pet
        ? {
            ...order.pet,
            status: ['READY_FOR_DELIVERY', 'IN_TRANSIT', 'DELIVERED'].includes(order.pet.status)
              ? 'MEDICAL_APPROVED'
              : order.pet.status,
          }
        : null,
      customerName: 'Furora Client (Protected)',
      customerContact: 'Furora Escrow Protected',
      deliveryAddress: 'Furora Partner Logistics Hub',
      certificate: null,
      deliveryRecord: null,
      deliveryDriverLat: null,
      deliveryDriverLng: null,
      estimatedDeliveryTime: null,
      documents: sanitizedDocs,
      auditLogs: Array.isArray(_aud)
        ? _aud.filter((log: any) => VENDOR_ALLOWED_AUDIT_ACTIONS.has(log.action))
        : undefined,
      status: cappedStatus,
      vendorLifecycleStatus: cappedStatus,
    };
  }

  if (role === 'CUSTOMER') {
    const {
      vendor: _v,
      vendorId: _vid,
      procurementCost: _pc,
      vendorPayoutStatus: _vps,
      vendorPayoutRef: _vpr,
      vendorPayoutAt: _vpa,
      vendorPayoutNotes: _vpn,
      vendorPayoutProofUrl: _vppu,
      internalNotes: _in,
      auditLogs: _aud,
      ...rest
    } = baseOrder;

    return {
      ...rest,
      ...(options.includeQrToken ? { qrAccessToken: generateQrAccessToken(order.orderId, 'RECORD') } : {}),
      documents: Array.isArray(order.documents)
        ? order.documents.filter((d: any) => d.visibility === 'CUSTOMER_VISIBLE')
        : [],
    };
  }

  return {
    ...baseOrder,
    ...(options.includeQrToken ? { qrAccessToken: generateQrAccessToken(order.orderId, 'RECORD') } : {}),
  };
}
