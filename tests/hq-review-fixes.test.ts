import { describe, it, expect } from 'vitest';
import { sanitizeOrderForRole } from '../src/lib/order-sanitizer';

describe('sanitizeOrderForRole — Sales timeline wholesale protection', () => {
  it('excludes procurement quote and vendor payout events and scrubs sensitive metadata/changes', () => {
    const order = {
      id: 'ord-test-1',
      orderId: 'FUR-ORD-999001',
      status: 'DELIVERY_COMPLETED',
      procurementCost: 10000,
      vendorPayoutStatus: 'SETTLED',
      vendorPayoutRef: 'UTR123456',
      vendorPayoutAt: '2026-12-28T10:00:00.000Z',
      vendorPayoutNotes: 'Confidential note',
      vendorPayoutProofUrl: 'https://r2.example.com/payout.pdf',
      vendorId: 'vendor-1',
      vendor: {
        id: 'vendor-1',
        name: 'Test Kennel',
        phone: '9999999999',
        email: 'kennel@example.com',
        address: 'Chennai',
        kennelRegNumber: 'AWBI-1',
        bankAccountNumber: '123456789012',
        bankIfsc: 'HDFC0000001',
      },
      auditLogs: [
        {
          id: 'log-1',
          action: 'ORDER_CREATED',
          fromState: null,
          toState: 'ORDER_RECEIVED',
          timestamp: '2026-12-25T10:00:00.000Z',
          user: { name: 'Sales Rep', role: 'SALES' },
          metadata: JSON.stringify({ orderId: 'FUR-ORD-999001' }),
        },
        {
          id: 'log-2',
          action: 'ORDER_PROCUREMENT_PRICE_QUOTED',
          fromState: null,
          toState: '10000',
          timestamp: '2026-12-25T11:00:00.000Z',
          user: { name: 'Admin HQ', role: 'ADMIN' },
          metadata: JSON.stringify({ procurementCost: 10000 }),
        },
        {
          id: 'log-3',
          action: 'VENDOR_PAYOUT_SETTLED',
          fromState: 'ELIGIBLE_FOR_PAYOUT',
          toState: 'SETTLED',
          timestamp: '2026-12-26T12:00:00.000Z',
          user: { name: 'Admin HQ', role: 'ADMIN' },
          metadata: JSON.stringify({
            amount: 10000,
            ref: 'UTR123456',
            proofUrl: 'https://r2.example.com/payout.pdf',
            notes: 'Paid via IMPS',
          }),
        },
        {
          id: 'log-4',
          action: 'ORDER_ADMIN_OVERWRITTEN',
          fromState: 'READY_FOR_DELIVERY',
          toState: 'DELIVERY_COMPLETED',
          timestamp: '2026-12-27T12:00:00.000Z',
          user: { name: 'Admin HQ', role: 'ADMIN' },
          metadata: JSON.stringify({
            vendorPayoutStatus: 'SETTLED',
            amount: 10000,
            ref: 'UTR123456',
            proofUrl: 'https://r2.example.com/payout.pdf',
            notes: 'Private payout note',
            changesSummary: [
              'Customer payment status updated: PENDING -> PAID',
              'Breeder agreed payout updated to ₹10,000',
              'Breeder payout status updated: ELIGIBLE_FOR_PAYOUT -> SETTLED',
            ],
          }),
        },
      ],
    };

    const sanitized = sanitizeOrderForRole(order, 'SALES');

    expect(sanitized.procurementCost).toBeUndefined();
    expect(sanitized.vendorPayoutStatus).toBeUndefined();
    expect(sanitized.vendorPayoutRef).toBeUndefined();
    expect(sanitized.vendor.bankAccountNumber).toBeUndefined();

    const actions = sanitized.auditLogs.map((l: any) => l.action);
    expect(actions).toEqual(['ORDER_CREATED', 'ORDER_ADMIN_OVERWRITTEN']);

    const overwriteLog = sanitized.auditLogs.find((l: any) => l.action === 'ORDER_ADMIN_OVERWRITTEN');
    expect(overwriteLog.meta.vendorPayoutStatus).toBeUndefined();
    expect(overwriteLog.meta.amount).toBeUndefined();
    expect(overwriteLog.meta.ref).toBeUndefined();
    expect(overwriteLog.meta.proofUrl).toBeUndefined();
    expect(overwriteLog.meta.notes).toBeUndefined();
    expect(overwriteLog.meta.changesSummary).toEqual([
      'Customer payment status updated: PENDING -> PAID',
    ]);

    const adminSanitized = sanitizeOrderForRole(order, 'ADMIN');
    expect(adminSanitized.auditLogs.map((l: any) => l.action)).toContain(
      'ORDER_PROCUREMENT_PRICE_QUOTED'
    );
    expect(adminSanitized.auditLogs.map((l: any) => l.action)).toContain('VENDOR_PAYOUT_SETTLED');
  });
});
