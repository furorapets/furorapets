import prisma from './prisma';
import {
  sendCertificateExpiryAlertEmail,
  sendDualLifecycleStageEmail,
  sendVendorOrderAssignedEmail,
  sendAgentAssignmentEmail,
  sendOrderRevertedEmail,
  sendAdminOrderOverwriteAuditEmail,
} from './email';

export {
  type DocReviewEntry,
  type DocReviewMap,
  parseDocReviewStatus,
  getFlaggedDocKeys,
  getOtherDocKey,
  isExpiryDatePassed,
} from './doc-review';

export interface BreederCertStatusItem {
  key: string;
  label: string;
  number?: string | null;
  docUrl?: string | null;
  expiryDate?: string | null;
  expiryDay?: string | null;
  status: 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' | 'NO_EXPIRY';
  daysRemaining?: number | null;
}

export interface BreederComplianceSummary {
  hasExpiredCert: boolean;
  hasExpiringSoonCert: boolean;
  isAssignable: boolean;
  expiredCerts: Array<{ key: string; label: string; expiryDate: string; daysRemaining: number }>;
  expiringSoonCerts: Array<{ key: string; label: string; expiryDate: string; daysRemaining: number }>;
  certificates: BreederCertStatusItem[];
}

const APP_BASE_URL = (process.env.NEXT_PUBLIC_APP_URL || process.env.NEXTAUTH_URL || 'https://breeder.furora.in').replace(/\/+$/, '');

// Short in-memory sweep cooldown & active mutex so frequent GET requests never spam or block
let lastAlertSweepAt = 0;
let activeAlertSweepPromise: Promise<{ sent: number; checked: number }> | null = null;

/**
 * Returns YYYY-MM-DD in Asia/Kolkata for reliable calendar-day expiry checks.
 */
export function getIstDateString(input: Date | string = new Date()): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/**
 * Computes integer calendar days from today (IST) to expiry date.
 * Returns <= 0 when expiry date is today or in the past.
 */
export function getDaysUntilExpiry(expiryInput: Date | string | null | undefined): {
  valid: boolean;
  expiryDay: string;
  daysRemaining: number;
} {
  if (!expiryInput) {
    return { valid: false, expiryDay: '', daysRemaining: 0 };
  }
  // If ISO string already starts with YYYY-MM-DD, preserve its date part; else format in IST
  const rawStr = typeof expiryInput === 'string' ? expiryInput.trim() : '';
  let expiryDay = '';
  if (/^\d{4}-\d{2}-\d{2}/.test(rawStr)) {
    expiryDay = rawStr.slice(0, 10);
  } else {
    expiryDay = getIstDateString(expiryInput);
  }
  if (!expiryDay) {
    return { valid: false, expiryDay: '', daysRemaining: 0 };
  }

  const todayDay = getIstDateString(new Date());
  const [eY, eM, eD] = expiryDay.split('-').map(Number);
  const [tY, tM, tD] = todayDay.split('-').map(Number);
  const diffMs = Date.UTC(eY, eM - 1, eD) - Date.UTC(tY, tM - 1, tD);
  const daysRemaining = Math.round(diffMs / (1000 * 60 * 60 * 24));
  return { valid: true, expiryDay, daysRemaining };
}

function classifySingleCert(
  key: string,
  label: string,
  expiryValue: Date | string | null | undefined,
  docUrl?: string | null,
  number?: string | null
): BreederCertStatusItem {
  const { valid, expiryDay, daysRemaining } = getDaysUntilExpiry(expiryValue);
  if (!valid || !expiryDay) {
    return {
      key,
      label,
      number: number || null,
      docUrl: docUrl || null,
      expiryDate: null,
      expiryDay: null,
      status: 'NO_EXPIRY',
      daysRemaining: null,
    };
  }

  let status: 'VALID' | 'EXPIRING_SOON' | 'EXPIRED' = 'VALID';
  if (daysRemaining <= 0) {
    status = 'EXPIRED';
  } else if (daysRemaining <= 7) {
    status = 'EXPIRING_SOON';
  }

  return {
    key,
    label,
    number: number || null,
    docUrl: docUrl || null,
    expiryDate: expiryDay,
    expiryDay,
    status,
    daysRemaining,
  };
}

/**
 * Evaluates all breeder certificates (AWBI/Kennel Registration, KCI Certificate,
 * Municipal Trade License, and any Other Supporting Docs with expiry dates).
 */
export function evaluateBreederCompliance(vendor: any): BreederComplianceSummary {
  if (!vendor) {
    return {
      hasExpiredCert: false,
      hasExpiringSoonCert: false,
      isAssignable: false,
      expiredCerts: [],
      expiringSoonCerts: [],
      certificates: [],
    };
  }

  const certificates: BreederCertStatusItem[] = [
    classifySingleCert(
      'kennelReg',
      'AWBI / Kennel Registration Certificate',
      vendor.kennelRegExpiry,
      vendor.kennelRegDoc,
      vendor.kennelRegNumber
    ),
    classifySingleCert(
      'kciCert',
      'KCI Registration Certificate',
      vendor.kciExpiryDate,
      null,
      vendor.kennelRegNumber
    ),
    classifySingleCert(
      'tradeLicense',
      'Municipal / AWBI Trade License',
      vendor.tradeLicenseExpiry,
      vendor.tradeLicenseDoc
    ),
  ];

  // Parse otherDocs supporting documents for optional certificate expiries
  let otherList: any[] = [];
  try {
    if (Array.isArray(vendor.otherDocs)) otherList = vendor.otherDocs;
    else if (typeof vendor.otherDocs === 'string' && vendor.otherDocs.trim()) {
      const parsed = JSON.parse(vendor.otherDocs);
      if (Array.isArray(parsed)) otherList = parsed;
    }
  } catch {
    otherList = [];
  }

  otherList.forEach((doc, idx) => {
    const exp = doc?.expiryDate || doc?.expiresAt;
    const label = doc?.name || doc?.category || `Supporting Certificate #${idx + 1}`;
    const docUrl = doc?.url || doc?.fileUrl || null;
    if (exp || docUrl) {
      certificates.push(
        classifySingleCert(`other_${idx}`, label, exp, docUrl, doc?.certificateNumber || null)
      );
    }
  });

  const expiredCerts = certificates
    .filter((c) => c.status === 'EXPIRED' && c.expiryDate)
    .map((c) => ({
      key: c.key,
      label: c.label,
      expiryDate: c.expiryDate!,
      daysRemaining: c.daysRemaining ?? 0,
    }));

  const expiringSoonCerts = certificates
    .filter((c) => c.status === 'EXPIRING_SOON' && c.expiryDate)
    .map((c) => ({
      key: c.key,
      label: c.label,
      expiryDate: c.expiryDate!,
      daysRemaining: c.daysRemaining ?? 0,
    }));

  const hasExpiredCert = expiredCerts.length > 0;
  const hasExpiringSoonCert = expiringSoonCerts.length > 0;
  const isAssignable = vendor.onboardingStatus === 'APPROVED' && !hasExpiredCert;

  return {
    hasExpiredCert,
    hasExpiringSoonCert,
    isAssignable,
    expiredCerts,
    expiringSoonCerts,
    certificates,
  };
}

/**
 * Fetches all active HQ Admin email recipients for notifications.
 */
export async function getActiveAdminEmails(): Promise<string[]> {
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { email: true },
  });

  const set = new Set<string>();
  for (const a of admins) {
    const clean = (a.email || '').trim().toLowerCase();
    if (clean && clean.includes('@') && !clean.endsWith('@customer.furora.in')) {
      set.add(clean);
    }
  }

  const fallback = (process.env.ADMIN_ALERT_EMAIL || 'breeder@furora.in').trim().toLowerCase();
  if (fallback && fallback.includes('@')) {
    set.add(fallback);
  }

  return Array.from(set);
}

/**
 * Blocks assigning any order to an expired or non-approved breeder/seller.
 */
export async function assertBreederAssignable(vendorId: string) {
  const vendor = await prisma.user.findUnique({
    where: { id: vendorId },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      onboardingStatus: true,
      kennelRegNumber: true,
      kennelRegExpiry: true,
      kennelRegDoc: true,
      kciExpiryDate: true,
      tradeLicenseExpiry: true,
      tradeLicenseDoc: true,
      otherDocs: true,
    },
  });

  if (!vendor || vendor.role !== 'VENDOR') {
    throw new Error('Selected Breeder / Seller account was not found.');
  }
  if (vendor.onboardingStatus !== 'APPROVED') {
    throw new Error(`Breeder / Seller "${vendor.name}" is not approved (${vendor.onboardingStatus}).`);
  }

  const compliance = evaluateBreederCompliance(vendor);
  if (compliance.hasExpiredCert) {
    const summary = compliance.expiredCerts
      .map((c) => `${c.label} (expired ${c.expiryDate})`)
      .join(', ');
    throw new Error(
      `Cannot assign order to "${vendor.name}": Expired compliance certificate detected — ${summary}. Renew the certificate first.`
    );
  }

  return { vendor, compliance };
}

/**
 * Blocks a breeder/seller from accepting orders if any tracked certificate is expired.
 */
export async function assertBreederCanAccept(vendorId: string) {
  const vendor = await prisma.user.findUnique({
    where: { id: vendorId },
    select: {
      id: true,
      name: true,
      email: true,
      onboardingStatus: true,
      kennelRegNumber: true,
      kennelRegExpiry: true,
      kennelRegDoc: true,
      kciExpiryDate: true,
      tradeLicenseExpiry: true,
      tradeLicenseDoc: true,
      otherDocs: true,
    },
  });

  if (!vendor) throw new Error('Breeder / Seller profile not found');

  if (vendor.onboardingStatus !== 'APPROVED') {
    const err: any = new Error(
      vendor.onboardingStatus === 'PENDING'
        ? 'Your account or updated compliance document is pending manual review by Furora Admin HQ. Orders can be accepted once approved.'
        : vendor.onboardingStatus === 'CHANGES_REQUESTED'
        ? 'Admin HQ requested document updates. Please re-submit your flagged documents and wait for approval before accepting orders.'
        : `Account status (${vendor.onboardingStatus}) cannot accept orders.`
    );
    err.code = 'PENDING_APPROVAL';
    throw err;
  }

  const compliance = evaluateBreederCompliance(vendor);
  if (compliance.hasExpiredCert) {
    const summary = compliance.expiredCerts
      .map((c) => `${c.label} (expired ${c.expiryDate})`)
      .join(', ');
    const err: any = new Error(
      `Certificate Expired: ${summary}. Please update your new renewed certificate to continue accepting orders.`
    );
    err.code = 'CERT_EXPIRED';
    err.expiredCerts = compliance.expiredCerts;
    throw err;
  }

  return { vendor, compliance };
}

/**
 * Scans breeder certificates and dispatches idempotent email alerts to BOTH Admin and Breeder:
 * - 1 week (1 to 7 days) before expiry (`EXPIRING_SOON_7D`)
 * - On/after expiry date (`<= 0 days`, `EXPIRED`)
 */
export async function checkAndSendBreederExpiryAlerts(options?: {
  force?: boolean;
  vendorId?: string;
}): Promise<{ sent: number; checked: number }> {
  const nowMs = Date.now();
  if (!options?.force && !options?.vendorId && nowMs - lastAlertSweepAt < 60_000) {
    return { sent: 0, checked: 0 };
  }
  if (!options?.force && !options?.vendorId && activeAlertSweepPromise) {
    return activeAlertSweepPromise;
  }

  const run = async () => {
    try {
      const vendors = await prisma.user.findMany({
        where: {
          role: 'VENDOR',
          onboardingStatus: { in: ['APPROVED', 'PENDING', 'CHANGES_REQUESTED'] },
          ...(options?.vendorId ? { id: options.vendorId } : {}),
        },
        select: {
          id: true,
          name: true,
          email: true,
          onboardingStatus: true,
          kennelRegNumber: true,
          kennelRegExpiry: true,
          kennelRegDoc: true,
          kciExpiryDate: true,
          tradeLicenseExpiry: true,
          tradeLicenseDoc: true,
          otherDocs: true,
          certAlertLog: true,
        },
      });

      const adminEmails = await getActiveAdminEmails();
      let sentCount = 0;

      for (const v of vendors) {
        const compliance = evaluateBreederCompliance(v);
        let alertLog: Record<string, { pre7Target?: string; expiredTarget?: string }> = {};
        try {
          alertLog = v.certAlertLog ? JSON.parse(v.certAlertLog) : {};
          if (!alertLog || typeof alertLog !== 'object') alertLog = {};
        } catch {
          alertLog = {};
        }

        let logUpdated = false;
        const pendingDispatches: Array<{
          cert: BreederCertStatusItem;
          stage: 'EXPIRING_SOON_7D' | 'EXPIRED';
        }> = [];

        for (const cert of compliance.certificates) {
          if (!cert.expiryDay) continue;
          const entry = alertLog[cert.key] || {};

          if (cert.status === 'EXPIRED' && entry.expiredTarget !== cert.expiryDay) {
            alertLog[cert.key] = { ...entry, expiredTarget: cert.expiryDay };
            logUpdated = true;
            pendingDispatches.push({ cert, stage: 'EXPIRED' });
          } else if (cert.status === 'EXPIRING_SOON' && entry.pre7Target !== cert.expiryDay) {
            alertLog[cert.key] = { ...entry, pre7Target: cert.expiryDay };
            logUpdated = true;
            pendingDispatches.push({ cert, stage: 'EXPIRING_SOON_7D' });
          }
        }

        if (!logUpdated || pendingDispatches.length === 0) continue;

        // Claim the notification state atomically before sending to prevent duplicate spam
        await prisma.user.update({
          where: { id: v.id },
          data: { certAlertLog: JSON.stringify(alertLog) },
        });

        for (const item of pendingDispatches) {
          const emailJobs: Promise<any>[] = [];
          // 1. Notify Breeder
          if (v.email && v.email.includes('@')) {
            emailJobs.push(
              sendCertificateExpiryAlertEmail({
                to: v.email,
                recipientRole: 'BREEDER',
                breederName: v.name,
                breederEmail: v.email,
                certificateLabel: item.cert.label,
                registrationNumber: item.cert.number || v.kennelRegNumber,
                expiryDate: item.cert.expiryDay!,
                alertStage: item.stage,
                daysRemaining: item.cert.daysRemaining ?? 0,
                actionUrl: `${APP_BASE_URL}/vendor`,
              }).catch((e) => console.warn('[CERT_ALERT_BREEDER_EMAIL_ERR]:', e?.message))
            );
          }

          // 2. Notify All Admins in parallel
          for (const adminEmail of adminEmails) {
            emailJobs.push(
              sendCertificateExpiryAlertEmail({
                to: adminEmail,
                recipientRole: 'ADMIN',
                breederName: v.name,
                breederEmail: v.email,
                certificateLabel: item.cert.label,
                registrationNumber: item.cert.number || v.kennelRegNumber,
                expiryDate: item.cert.expiryDay!,
                alertStage: item.stage,
                daysRemaining: item.cert.daysRemaining ?? 0,
                actionUrl: `${APP_BASE_URL}/admin/vendors?q=${encodeURIComponent(v.name)}`,
              }).catch((e) => console.warn('[CERT_ALERT_ADMIN_EMAIL_ERR]:', e?.message))
            );
          }

          const results = await Promise.allSettled(emailJobs);
          sentCount += results.length;

          await prisma.auditLog.create({
            data: {
              userId: v.id,
              action:
                item.stage === 'EXPIRED'
                  ? 'BREEDER_CERT_EXPIRED_ALERT'
                  : 'BREEDER_CERT_EXPIRING_7D_ALERT',
              metadata: JSON.stringify({
                breederId: v.id,
                breederName: v.name,
                certificateKey: item.cert.key,
                certificateLabel: item.cert.label,
                expiryDate: item.cert.expiryDay,
                daysRemaining: item.cert.daysRemaining,
                notifiedAdmins: adminEmails,
                notifiedBreeder: v.email,
              }),
            },
          });
        }
      }

      if (!options?.vendorId) lastAlertSweepAt = Date.now();
      return { sent: sentCount, checked: vendors.length };
    } catch (err: any) {
      console.warn('[CERT_EXPIRY_SWEEP_ERR]:', err?.message || err);
      return { sent: 0, checked: 0 };
    }
  };

  if (!options?.force && !options?.vendorId) {
    activeAlertSweepPromise = run().finally(() => {
      activeAlertSweepPromise = null;
    });
    return activeAlertSweepPromise;
  }

  return run();
}

export interface OrderStageNotificationInput {
  orderId: string;
  stageTitle: string;
  stageBadge: string;
  accentColor?: 'emerald' | 'amber' | 'rose' | 'indigo' | 'blue';
  breedName: string;
  vendorId?: string | null;
  petIdLabel?: string | null;
  microchipNumber?: string | null;
  procurementCost?: number | null;
  agentName?: string | null;
  agentPhone?: string | null;
  clinicName?: string | null;
  doctorName?: string | null;
  notes?: string | null;
  timestamp?: Date | string;
}

/**
 * Dispatches stage confirmation emails to BOTH Admin HQ and the assigned Breeder/Seller.
 * Strictly avoids any customer details or customer QR links.
 */
export async function notifyAdminAndBreederStage(input: OrderStageNotificationInput) {
  try {
    let breederName = 'Unassigned Breeder / Seller';
    let breederEmail: string | null = null;

    if (input.vendorId) {
      const v = await prisma.user.findUnique({
        where: { id: input.vendorId },
        select: { name: true, email: true },
      });
      if (v) {
        breederName = v.name;
        if (v.email && v.email.includes('@')) breederEmail = v.email;
      }
    }

    const adminEmails = await getActiveAdminEmails();

    const jobs: Promise<any>[] = [];

    // Send to Breeder / Seller
    if (breederEmail) {
      jobs.push(
        sendDualLifecycleStageEmail({
          to: breederEmail,
          recipientRole: 'BREEDER',
          stageTitle: input.stageTitle,
          stageBadge: input.stageBadge,
          accentColor: input.accentColor,
          orderId: input.orderId,
          breedName: input.breedName,
          breederName,
          petIdLabel: input.petIdLabel,
          microchipNumber: input.microchipNumber,
          procurementCost: input.procurementCost,
          agentName: input.agentName,
          agentPhone: input.agentPhone,
          clinicName: input.clinicName,
          doctorName: input.doctorName,
          notes: input.notes,
          timestamp: input.timestamp,
          ctaUrl: `${APP_BASE_URL}/vendor/orders?q=${encodeURIComponent(input.orderId)}`,
          ctaLabel: 'View in Breeder Orders',
        }).catch((e) => console.warn('[STAGE_MAIL_BREEDER_ERR]:', e?.message))
      );
    }

    // Send confirmation to all Admins in parallel
    for (const adminEmail of adminEmails) {
      jobs.push(
        sendDualLifecycleStageEmail({
          to: adminEmail,
          recipientRole: 'ADMIN',
          stageTitle: input.stageTitle,
          stageBadge: input.stageBadge,
          accentColor: input.accentColor,
          orderId: input.orderId,
          breedName: input.breedName,
          breederName,
          petIdLabel: input.petIdLabel,
          microchipNumber: input.microchipNumber,
          procurementCost: input.procurementCost,
          agentName: input.agentName,
          agentPhone: input.agentPhone,
          clinicName: input.clinicName,
          doctorName: input.doctorName,
          notes: input.notes,
          timestamp: input.timestamp,
          ctaUrl: `${APP_BASE_URL}/admin/orders?q=${encodeURIComponent(input.orderId)}`,
          ctaLabel: 'Open in Admin Orders Dispatch',
        }).catch((e) => console.warn('[STAGE_MAIL_ADMIN_ERR]:', e?.message))
      );
    }

    await Promise.allSettled(jobs);
  } catch (err: any) {
    console.warn('[NOTIFY_ADMIN_BREEDER_ERR]:', err?.message || err);
  }
}

/**
 * Helper to email BOTH Breeder and Admin when an order is assigned to a breeder/seller.
 */
export async function notifyOrderAssignedDual(params: {
  vendorId: string;
  orderId: string;
  breedName: string;
  procurementCost?: number | null;
  preferredGender?: string | null;
  preferredColour?: string | null;
}) {
  const vendor = await prisma.user.findUnique({
    where: { id: params.vendorId },
    select: { id: true, name: true, email: true },
  });
  if (!vendor) return;

  const adminEmails = await getActiveAdminEmails();
  const assignJobs: Promise<any>[] = [];

  if (vendor.email && vendor.email.includes('@')) {
    assignJobs.push(
      sendVendorOrderAssignedEmail({
        vendorEmail: vendor.email,
        vendorName: vendor.name,
        orderId: params.orderId,
        breedName: params.breedName,
        procurementCost: params.procurementCost,
        preferredGender: params.preferredGender,
        preferredColour: params.preferredColour,
        orderUrl: `${APP_BASE_URL}/vendor/orders?q=${encodeURIComponent(params.orderId)}`,
      }).catch((e) => console.warn('[ASSIGN_MAIL_BREEDER_ERR]:', e?.message))
    );
  }

  for (const adminEmail of adminEmails) {
    assignJobs.push(
      sendDualLifecycleStageEmail({
        to: adminEmail,
        recipientRole: 'ADMIN',
        stageTitle: `Order Assigned to ${vendor.name}`,
        stageBadge: 'ORDER ASSIGNED',
        accentColor: 'indigo',
        orderId: params.orderId,
        breedName: params.breedName,
        breederName: vendor.name,
        procurementCost: params.procurementCost,
        notes: [
          params.preferredGender ? `Preferred Sex: ${params.preferredGender}` : null,
          params.preferredColour ? `Preferred Colour: ${params.preferredColour}` : null,
          'Awaiting manual acceptance & pet allocation by the Breeder / Seller.',
        ]
          .filter(Boolean)
          .join(' | '),
        ctaUrl: `${APP_BASE_URL}/admin/orders?q=${encodeURIComponent(params.orderId)}`,
        ctaLabel: 'Monitor Order in Admin Dispatch',
      }).catch((e) => console.warn('[ASSIGN_MAIL_ADMIN_ERR]:', e?.message))
    );
  }
  await Promise.allSettled(assignJobs);
}

/**
 * Notifies previous Breeder, previous Delivery Agent, and Admin(s) when Admin reverts an order.
 */
export async function notifyOrderReverted(params: {
  orderId: string;
  breedName: string;
  revertTargetLabel: string;
  reason?: string | null;
  previousVendorId?: string | null;
  previousAgentId?: string | null;
  notifyVendor?: boolean;
  notifyAgent?: boolean;
}) {
  try {
    if (params.notifyVendor && params.previousVendorId) {
      const prevVendor = await prisma.user.findUnique({
        where: { id: params.previousVendorId },
        select: { name: true, email: true },
      });
      if (prevVendor?.email?.includes('@')) {
        await sendOrderRevertedEmail({
          to: prevVendor.email,
          recipientName: prevVendor.name,
          recipientRole: 'BREEDER',
          orderId: params.orderId,
          breedName: params.breedName,
          revertTargetLabel: params.revertTargetLabel,
          reason: params.reason,
          actionUrl: `${APP_BASE_URL}/vendor/orders`,
        }).catch(() => {});
      }
    }

    if (params.notifyAgent && params.previousAgentId) {
      const prevAgent = await prisma.user.findUnique({
        where: { id: params.previousAgentId },
        select: { name: true, email: true },
      });
      if (prevAgent?.email?.includes('@')) {
        await sendOrderRevertedEmail({
          to: prevAgent.email,
          recipientName: prevAgent.name,
          recipientRole: 'AGENT',
          orderId: params.orderId,
          breedName: params.breedName,
          revertTargetLabel: params.revertTargetLabel,
          reason: params.reason,
          actionUrl: `${APP_BASE_URL}/agent/order`,
        }).catch(() => {});
      }
    }

    const adminEmails = await getActiveAdminEmails();
    await Promise.allSettled(
      adminEmails.map((adminEmail) =>
        sendOrderRevertedEmail({
          to: adminEmail,
          recipientName: 'Furora Admin HQ',
          recipientRole: 'ADMIN',
          orderId: params.orderId,
          breedName: params.breedName,
          revertTargetLabel: params.revertTargetLabel,
          reason: params.reason,
          actionUrl: `${APP_BASE_URL}/admin/orders?q=${encodeURIComponent(params.orderId)}`,
        }).catch(() => {})
      )
    );
  } catch (err: any) {
    console.warn('[NOTIFY_REVERT_ERR]:', err?.message || err);
  }
}

/**
 * Notifies newly assigned Delivery Agent (with full facility & clinic route) and recalls previous agent if reassigned.
 */
export async function notifyAgentDispatchChange(params: {
  orderId: string;
  breedName: string;
  petIdLabel?: string | null;
  newAgentId?: string | null;
  previousAgentId?: string | null;
  vendorName?: string | null;
  vendorAddress?: string | null;
  vendorMapUrl?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  clinicMapUrl?: string | null;
}) {
  try {
    if (params.previousAgentId && params.previousAgentId !== params.newAgentId) {
      const prevAgent = await prisma.user.findUnique({
        where: { id: params.previousAgentId },
        select: { name: true, email: true },
      });
      if (prevAgent?.email?.includes('@')) {
        await sendOrderRevertedEmail({
          to: prevAgent.email,
          recipientName: prevAgent.name,
          recipientRole: 'AGENT',
          orderId: params.orderId,
          breedName: params.breedName,
          revertTargetLabel: params.newAgentId ? 'Reassigned to Another Agent' : 'Unassigned by Admin',
          actionUrl: `${APP_BASE_URL}/agent/order`,
        }).catch(() => {});
      }
    }

    if (params.newAgentId && params.newAgentId !== params.previousAgentId) {
      const nextAgent = await prisma.user.findUnique({
        where: { id: params.newAgentId },
        select: { name: true, email: true },
      });
      if (nextAgent?.email?.includes('@')) {
        await sendAgentAssignmentEmail({
          agentEmail: nextAgent.email,
          agentName: nextAgent.name,
          orderId: params.orderId,
          breedName: params.breedName,
          petIdLabel: params.petIdLabel,
          breederName: params.vendorName,
          breederAddress: params.vendorAddress,
          breederMapUrl: params.vendorMapUrl,
          clinicName: params.clinicName,
          clinicAddress: params.clinicAddress,
          clinicMapUrl: params.clinicMapUrl,
          actionUrl: `${APP_BASE_URL}/agent/order`,
        }).catch(() => {});
      }
    }
  } catch (err: any) {
    console.warn('[NOTIFY_AGENT_CHANGE_ERR]:', err?.message || err);
  }
}

/**
 * Emails all HQ Admins confirming an Admin Overwrite action cleanly.
 */
export async function notifyAdminOrderOverwrite(params: {
  orderId: string;
  actorName: string;
  changesSummary: string[];
}) {
  if (!params.changesSummary.length) return;
  try {
    const adminEmails = await getActiveAdminEmails();
    await Promise.allSettled(
      adminEmails.map((adminEmail) =>
        sendAdminOrderOverwriteAuditEmail({
          to: adminEmail,
          orderId: params.orderId,
          actorName: params.actorName,
          changesSummary: params.changesSummary,
          actionUrl: `${APP_BASE_URL}/admin/orders?q=${encodeURIComponent(params.orderId)}`,
        }).catch(() => {})
      )
    );
  } catch (err: any) {
    console.warn('[NOTIFY_OVERWRITE_AUDIT_ERR]:', err?.message || err);
  }
}
