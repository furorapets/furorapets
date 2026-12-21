import nodemailer, { type Transporter } from 'nodemailer';
import QRCode from 'qrcode';
import { appendQrToken } from './qr-auth';

export interface EmailAttachment {
  filename: string;
  content: Buffer | string;
  contentType?: string;
  encoding?: string;
  cid?: string;
}

export interface EmailPayload {
  to: string;
  subject: string;
  html: string;
  text?: string;
  attachments?: EmailAttachment[];
}

const DEFAULT_SMTP_HOST = 'smtp.hostinger.com';
const DEFAULT_SMTP_PORT = 465;
const DEFAULT_SMTP_USER = 'breeder@furora.in';
const DEFAULT_SMTP_PASS = 'Breeder@1234..';
const DEFAULT_SMTP_FROM = 'Furora Partner Network <breeder@furora.in>';

function getSmtpConfig() {
  const isTestEnv = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
  const host = (process.env.SMTP_HOST || '').trim();
  const user = (process.env.SMTP_USER || '').trim();
  const pass = process.env.SMTP_PASS || '';
  const port = parseInt(process.env.SMTP_PORT || String(DEFAULT_SMTP_PORT), 10) || DEFAULT_SMTP_PORT;
  const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
  const from = (process.env.SMTP_FROM || '').trim();

  if (isTestEnv) {
    return {
      host,
      port,
      secure,
      user,
      pass,
      from: from || `Furora Partner Network <${user || DEFAULT_SMTP_USER}>`,
    };
  }

  return {
    host: host || DEFAULT_SMTP_HOST,
    port,
    secure,
    user: user || DEFAULT_SMTP_USER,
    pass: pass && !pass.includes('your_') ? pass : DEFAULT_SMTP_PASS,
    from: from || DEFAULT_SMTP_FROM,
  };
}

/**
 * Checks whether SMTP email credentials are configured.
 */
export function isEmailConfigured(): boolean {
  const { host, user, pass } = getSmtpConfig();
  return Boolean(host && user && pass);
}

let cachedTransporter: Transporter | null = null;
let cachedTransporterKey = '';

/**
 * Returns a pooled Nodemailer transporter using Hostinger SMTP with strict network timeouts.
 */
export function getEmailTransporter() {
  const { host, port, secure, user, pass } = getSmtpConfig();
  const key = `${host}:${port}:${secure}:${user}:${pass}`;

  if (!cachedTransporter || cachedTransporterKey !== key) {
    if (cachedTransporter && typeof cachedTransporter.close === 'function') {
      try { cachedTransporter.close(); } catch {}
    }
    cachedTransporter = nodemailer.createTransport({
      host,
      port,
      secure, // true for 465, false for 587
      pool: true,
      maxConnections: 5,
      maxMessages: 100,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 15000,
      auth: {
        user,
        pass,
      },
    });
    cachedTransporterKey = key;
  }

  return cachedTransporter;
}

function isSyntheticPlaceholderEmail(email: string): boolean {
  const clean = email.trim().toLowerCase();
  if (!clean || !clean.includes('@')) return true;
  if (clean.endsWith('.local')) return true;
  if (clean.endsWith('@customer.furora.in')) return true;
  if (/^customer_wc_.*@furora\.in$/.test(clean)) return true;
  return false;
}

/**
 * Sends an email via Hostinger SMTP.
 */
export async function sendEmail(payload: EmailPayload): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    if (isSyntheticPlaceholderEmail(payload.to)) {
      return { success: false, error: 'Skipped synthetic placeholder email address' };
    }
    if (!isEmailConfigured()) {
      return { success: false, error: 'SMTP credentials not configured' };
    }
    const transporter = getEmailTransporter();
    const { from } = getSmtpConfig();

    const info = await transporter.sendMail({
      from,
      to: payload.to,
      subject: payload.subject,
      html: payload.html,
      text: payload.text || payload.html.replace(/<[^>]*>/g, ''),
      ...(payload.attachments && payload.attachments.length > 0 ? { attachments: payload.attachments } : {}),
    });

    console.log(`[SMTP] Email sent successfully to ${payload.to}: ${info.messageId}`);
    return { success: true, messageId: info.messageId };
  } catch (error: any) {
    console.error(`[SMTP] Failed to send email to ${payload.to}:`, error.message);
    return { success: false, error: error.message };
  }
}

/**
 * 1. Sent to Breeder / Vendor when their onboarding application is received.
 */
export async function sendVendorWelcomeEmail(vendorEmail: string, vendorName: string) {
  const subject = `Welcome to Furora — Partner Application Received for ${vendorName}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #0f172a; padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px; letter-spacing: 0.5px;">FURORA</h1>
        <p style="color: #94a3b8; margin: 4px 0 0; font-size: 13px;">Verified Ethical Breeder & Kennel Network</p>
      </div>
      <div style="padding: 32px 24px;">
        <h2 style="color: #1e293b; font-size: 18px; margin-top: 0;">Application Received, ${vendorName}!</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Thank you for applying to join Furora's verified breeder network. Your kennel details and compliance documents (KCI/AWBI registration, government ID, trade license, and bank proof) have been securely logged.
        </p>
        <div style="background: #f8fafc; border-left: 4px solid #3b82f6; padding: 14px 16px; margin: 20px 0; border-radius: 0 8px 8px 0;">
          <strong style="color: #1e293b; font-size: 13px;">What happens next?</strong>
          <p style="color: #64748b; font-size: 13px; margin: 4px 0 0;">
            Our compliance team verifies all AWBI codes and credentials within 24–48 hours. If any document requires clarification or renewal, you will receive an update email with a direct resubmission link.
          </p>
        </div>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Once verified, your dedicated Breeder Dashboard will be activated to list available pets and fulfill orders nationwide.
        </p>
      </div>
      <div style="background: #f1f5f9; padding: 16px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 12px; margin: 0;">
          Furora Partner Desk &bull; breeder@furora.in &bull; Chennai HQ
        </p>
      </div>
    </div>
  `;
  return sendEmail({ to: vendorEmail, subject, html });
}

export async function sendAdminNewBreederSubmissionEmail(params: {
  adminEmails: string[];
  vendorName: string;
  vendorEmail: string;
  phone?: string | null;
  city?: string | null;
  kennelRegNumber?: string | null;
  uploadedDocsCount: number;
  hasOptionalVetMou: boolean;
}) {
  const {
    adminEmails,
    vendorName,
    vendorEmail,
    phone,
    city,
    kennelRegNumber,
    uploadedDocsCount,
    hasOptionalVetMou,
  } = params;
  if (!adminEmails.length) return { success: true };

  const subject = `[Furora Admin] New Breeder Compliance Submission Ready for Review — ${vendorName}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #0f172a; padding: 20px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">FURORA COMPLIANCE DESK</h1>
        <p style="color: #94a3b8; margin: 4px 0 0; font-size: 12px;">Breeder Application Submitted for Admin Verification</p>
      </div>
      <div style="padding: 24px;">
        <h2 style="color: #1e293b; font-size: 17px; margin-top: 0;">${vendorName} is Ready for Review</h2>
        <p style="color: #475569; font-size: 13px; line-height: 1.6;">
          A breeder applicant has uploaded their mandatory compliance documents and submitted their kennel profile for Admin verification.
        </p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin: 16px 0; font-size: 13px; color: #334155;">
          <div><strong>Kennel / Seller:</strong> ${vendorName}</div>
          <div><strong>Email:</strong> ${vendorEmail}</div>
          ${phone ? `<div><strong>Mobile:</strong> ${phone}</div>` : ''}
          ${city ? `<div><strong>Location:</strong> ${city}</div>` : ''}
          ${kennelRegNumber ? `<div><strong>KCI / AWBI Reg No.:</strong> ${kennelRegNumber}</div>` : ''}
          <div><strong>Mandatory Compliance Docs:</strong> ${uploadedDocsCount}/4 uploaded</div>
          <div><strong>Vet Clinic MoU (Optional):</strong> ${hasOptionalVetMou ? 'Uploaded' : 'Not provided'}</div>
        </div>
        <p style="color: #475569; font-size: 13px;">
          Please open <strong>Admin &rarr; Breeders / Sellers &rarr; Review</strong> to inspect the uploaded certificates and bank proof before approving or requesting changes.
        </p>
      </div>
    </div>
  `;

  let anyOk = false;
  for (const to of adminEmails) {
    const res = await sendEmail({ to, subject, html });
    if (res.success) anyOk = true;
  }
  return { success: anyOk };
}

export interface VendorApprovalEmailOptions {
  vendorEmail: string;
  vendorName: string;
  phone?: string | null;
  username?: string | null;
  tempPassword?: string | null;
  loginUrl?: string;
  attachmentBuffer?: Buffer;
  pdfPassword?: string;
}

/**
 * 2. Sent when Admin approves the Vendor's onboarding application.
 * Delivers the login portal link, username, and temporary password directly in the email body,
 * and attaches the optional encrypted PDF dossier.
 */
export async function sendVendorApprovalEmail(
  optionsOrEmail: string | VendorApprovalEmailOptions,
  legacyName?: string
) {
  let vendorEmail: string;
  let vendorName: string;
  let phone: string | null = null;
  let username: string | null = null;
  let tempPassword: string | null = null;
  let loginUrl = 'https://breeder.furora.in/login';
  let attachmentBuffer: Buffer | undefined;
  let pdfPassword = '';

  if (typeof optionsOrEmail === 'string') {
    vendorEmail = optionsOrEmail;
    vendorName = legacyName || 'Verified Partner';
  } else {
    vendorEmail = optionsOrEmail.vendorEmail;
    vendorName = optionsOrEmail.vendorName;
    phone = optionsOrEmail.phone || null;
    username = optionsOrEmail.username || null;
    tempPassword = optionsOrEmail.tempPassword || null;
    if (optionsOrEmail.loginUrl) loginUrl = optionsOrEmail.loginUrl;
    attachmentBuffer = optionsOrEmail.attachmentBuffer;
    pdfPassword = optionsOrEmail.pdfPassword || phone?.replace(/[^0-9]/g, '').slice(-10) || '';
  }

  const subject = `Congratulations! Your Kennel Has Been Approved on Furora 🎉 [Access Credentials Inside]`;
  const safeFileName = `Furora_Breeder_Credentials_${vendorName.replace(/[^a-zA-Z0-9]/g, '_')}.pdf`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 620px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06);">
      <!-- Header -->
      <div style="background: #0f172a; padding: 28px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 1px;">FURORA</h1>
        <p style="color: #10b981; margin: 6px 0 0; font-size: 13px; font-weight: 700;">Verified Ethical Breeder & Kennel Partner Network</p>
      </div>

      <div style="padding: 36px 28px;">
        <!-- Status Badge -->
        <div style="text-align: center; margin-bottom: 24px;">
          <span style="display: inline-block; background: #ecfdf5; color: #047857; border: 1px solid #a7f3d0; border-radius: 9999px; padding: 7px 20px; font-weight: 800; font-size: 13px; letter-spacing: 0.3px;">
            ✓ COMPLIANCE VERIFIED & APPROVED
          </span>
        </div>

        <h2 style="color: #0f172a; font-size: 20px; font-weight: 800; margin: 0 0 14px; text-align: center;">
          Welcome Aboard, ${vendorName}!
        </h2>

        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 16px;">
          We are pleased to inform you that your kennel compliance documents and AWBI/KCI registration have been verified and approved by Furora Admin HQ.
        </p>

        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 24px;">
          Your dedicated <strong>Breeder Logistics & Inventory Portal</strong> is now active. You can log in, add companion animals, and accept assigned orders.
        </p>

        <!-- ACCOUNT CREDENTIALS DIRECT DISPLAY (HIGHLIGHTED CARD) -->
        <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 14px; padding: 22px; margin: 0 0 24px;">
          <div style="display: flex; align-items: center; margin-bottom: 14px;">
            <span style="font-size: 18px; margin-right: 8px;">🔑</span>
            <strong style="color: #14532d; font-size: 15px; font-weight: 800;">
              Your Account Access Credentials
            </strong>
          </div>
          
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 12px; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #166534; font-weight: 600; width: 140px;">Login Portal URL:</td>
              <td style="padding: 6px 0;">
                <a href="${loginUrl}" style="color: #0f172a; font-weight: bold; text-decoration: underline;">
                  ${loginUrl}
                </a>
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #166534; font-weight: 600;">Login Email:</td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 15px; font-weight: 800; color: #0f172a;">
                ${vendorEmail}
              </td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #166534; font-weight: 600;">Password:</td>
              <td style="padding: 6px 0; font-family: monospace; font-size: 15px; font-weight: 800; color: #047857;">
                ${tempPassword || 'Registered password'}
              </td>
            </tr>
          </table>

          <p style="color: #15803d; font-size: 12px; line-height: 1.5; margin: 0;">
            <strong>Security Reminder:</strong> You can change your password anytime using the "Change Password" button in your dashboard.
          </p>
        </div>

        ${attachmentBuffer ? `
        <!-- Optional PDF Dossier Note -->
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 14px; margin-bottom: 24px; font-size: 12px; color: #92400e;">
          <strong>🔒 Attached PDF Dossier:</strong> A permanent copy of your onboarding accreditation certificate has been attached (${safeFileName}). The unlock password is your 10-digit mobile number: <strong>${pdfPassword || 'Your mobile number'}</strong>.
        </div>
        ` : ''}

        <!-- Login Portal Call to Action -->
        <div style="text-align: center; margin: 28px 0;">
          <a href="${loginUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 14px 34px; border-radius: 10px; font-weight: 800; font-size: 14px; display: inline-block; letter-spacing: 0.3px; box-shadow: 0 4px 12px rgba(15,23,42,0.15);">
            Open Breeder Logistics Portal &rarr;
          </a>
        </div>

        <div style="border-top: 1px solid #f1f5f9; padding-top: 20px; text-align: left;">
          <p style="color: #64748b; font-size: 12px; line-height: 1.6; margin: 0;">
            If you need help accessing your account, reply directly to this email or reach us at <a href="mailto:breeder@furora.in" style="color: #3b82f6; font-weight: 600;">breeder@furora.in</a>.
          </p>
        </div>
      </div>

      <!-- Footer -->
      <div style="background: #f8fafc; padding: 18px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Furora Partner Network &bull; <a href="mailto:breeder@furora.in" style="color: #64748b; text-decoration: underline;">breeder@furora.in</a> &bull; Chennai HQ
        </p>
      </div>
    </div>
  `;

  const attachments = attachmentBuffer
    ? [
        {
          filename: safeFileName,
          content: attachmentBuffer,
          contentType: 'application/pdf',
        },
      ]
    : undefined;

  return sendEmail({
    to: vendorEmail,
    subject,
    html,
    attachments,
  });
}

/**
 * 3. Sent when Admin flags specific documents and requests vendor to update/resubmit.
 * Direct action URL goes to https://breeder.furora.in/partner/onboard?email=...&resume=true
 */
export async function sendVendorDocumentUpdateEmail(vendorEmail: string, vendorName: string, adminNotes: string) {
  const subject = `Action Required: Please Update Compliance Documents for ${vendorName}`;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://breeder.furora.in';
  const resumeUrl = `${appUrl}/partner/onboard?email=${encodeURIComponent(vendorEmail)}&resume=true`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden;">
      <div style="background: #0f172a; padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px; letter-spacing: 0.5px;">FURORA</h1>
        <p style="color: #f59e0b; margin: 4px 0 0; font-size: 13px; font-weight: bold;">Document Update Required</p>
      </div>
      <div style="padding: 32px 24px;">
        <h2 style="color: #1e293b; font-size: 18px; margin-top: 0;">Action Required on Your Application, ${vendorName}</h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          Our compliance team has reviewed your onboarding application. To complete verification and activate your breeder dashboard, please update the flagged document(s) below:
        </p>
        
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; padding: 16px; margin: 20px 0; border-radius: 4px;">
          <strong style="color: #92400e; font-size: 13px;">Admin Feedback & Required Updates:</strong>
          <p style="color: #78350f; font-size: 14px; margin: 8px 0 0; white-space: pre-wrap; line-height: 1.5;">${adminNotes}</p>
        </div>

        <p style="color: #475569; font-size: 14px; line-height: 1.6;">
          You do not need to re-enter all details. Only the flagged documents are marked for re-upload. Click below to open your secure resubmission wizard:
        </p>

        <div style="text-align: center; margin: 28px 0;">
          <a href="${resumeUrl}" style="background: #f59e0b; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 8px; font-weight: bold; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(245,158,11,0.25);">
            Update & Resubmit Documents &rarr;
          </a>
          <p style="color: #94a3b8; font-size: 11px; margin: 8px 0 0;">
            ${resumeUrl}
          </p>
        </div>
      </div>
      <div style="background: #f1f5f9; padding: 16px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 12px; margin: 0;">
          Furora Compliance Team &bull; breeder@furora.in
        </p>
      </div>
    </div>
  `;
  return sendEmail({ to: vendorEmail, subject, html });
}

export interface CustomerOrderEmailOptions {
  customerEmail: string;
  customerName: string;
  orderId: string;
  breedName?: string | null;
  preferredGender?: string | null;
  preferredColour?: string | null;
  deliveryAddress?: string | null;
  totalAmount?: number | null;
  liveTrackUrl?: string;
}

/**
 * 4. Sent to Customer when an order is created by Sales, Webhook, or Customer Booking.
 */
export async function sendCustomerOrderConfirmationEmail(options: CustomerOrderEmailOptions) {
  const {
    customerEmail,
    customerName,
    orderId,
    breedName = 'Companion Pet',
    preferredGender,
    preferredColour,
    deliveryAddress = 'Doorstep Delivery',
    totalAmount,
    liveTrackUrl = `https://breeder.furora.in/track?orderId=${encodeURIComponent(options.orderId)}`,
  } = options;

  const subject = `Your Furora Companion Order #${orderId} is Confirmed! 🐾 [Track Live]`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06);">
      <!-- Header -->
      <div style="background: #0f172a; padding: 28px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 1px;">FURORA</h1>
        <p style="color: #f59e0b; margin: 6px 0 0; font-size: 13px; font-weight: 700;">Verified Ethical Breeder & Canine Logistics Network</p>
      </div>

      <div style="padding: 32px 24px;">
        <div style="text-align: center; margin-bottom: 20px;">
          <span style="display: inline-block; background: #f0fdf4; color: #166534; border: 1px solid #bbf7d0; border-radius: 9999px; padding: 6px 18px; font-weight: 800; font-size: 12px; letter-spacing: 0.3px;">
            ✓ ORDER PLACED & LOGGED
          </span>
        </div>

        <h2 style="color: #0f172a; font-size: 20px; font-weight: 800; margin: 0 0 10px; text-align: center;">
          Thank You, ${customerName}!
        </h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6; text-align: center; margin: 0 0 24px;">
          Your companion booking has been received. Furora's veterinary logistics team is coordinating with verified breeders and accredited animal health clinics to prepare your companion.
        </p>

        <!-- Order Summary Card -->
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin-bottom: 24px;">
          <h3 style="color: #0f172a; font-size: 14px; font-weight: 800; margin: 0 0 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;">
            Booking Details • #${orderId}
          </h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Breed:</td>
              <td style="padding: 6px 0; font-weight: 800; color: #0f172a;">${breedName}</td>
            </tr>
            ${preferredGender ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Preferred Gender:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${preferredGender}</td>
            </tr>
            ` : ''}
            ${preferredColour ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Color Preference:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${preferredColour}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Delivery Destination:</td>
              <td style="padding: 6px 0; color: #0f172a;">${deliveryAddress}</td>
            </tr>
            ${totalAmount ? `
            <tr>
              <td style="padding: 8px 0; color: #64748b; font-weight: 600; border-top: 1px dashed #cbd5e1;">Booking Total:</td>
              <td style="padding: 8px 0; font-weight: 800; color: #059669; font-size: 16px; border-top: 1px dashed #cbd5e1;">₹${totalAmount.toLocaleString('en-IN')}</td>
            </tr>
            ` : ''}
          </table>
        </div>

        <!-- 3-Stage Furora Journey Notice -->
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 12px; padding: 16px; margin-bottom: 24px; font-size: 12px; color: #92400e;">
          <strong style="display: block; margin-bottom: 6px; font-size: 13px;">🐾 What Happens Next in the Furora Journey:</strong>
          <ol style="margin: 0; padding-left: 20px; line-height: 1.6;">
            <li><strong>Breeder Verification & Pickup:</strong> Our logistics agent collects your pet from the verified kennel facility.</li>
            <li><strong>Comprehensive Medical Check:</strong> A certified veterinary clinic performs a thorough 18-point health checkup.</li>
            <li><strong>Climate-Controlled Delivery:</strong> Safe doorstep handover with physical medical certificate & health booklet.</li>
          </ol>
        </div>

        <!-- Live Tracking CTA -->
        <div style="text-align: center; margin: 28px 0;">
          <a href="${liveTrackUrl}" style="background: #f59e0b; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-weight: 800; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(245,158,11,0.3);">
            Track Companion Journey Live &rarr;
          </a>
          <p style="color: #94a3b8; font-size: 11px; margin: 8px 0 0;">
            ${liveTrackUrl}
          </p>
        </div>
      </div>

      <!-- Footer -->
      <div style="background: #f8fafc; padding: 18px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Furora Customer Care &bull; care@furora.in &bull; +91 98765 43210
        </p>
      </div>
    </div>
  `;

  return sendEmail({ to: customerEmail, subject, html });
}

export interface VendorOrderAssignedEmailOptions {
  vendorEmail: string;
  vendorName: string;
  orderId: string;
  breedName?: string | null;
  procurementCost?: number | null;
  preferredGender?: string | null;
  preferredColour?: string | null;
  orderUrl?: string;
}

/**
 * 5. Sent to Vendor when Admin assigns an order with agreed procurement payout.
 */
export async function sendVendorOrderAssignedEmail(options: VendorOrderAssignedEmailOptions) {
  const {
    vendorEmail,
    vendorName,
    orderId,
    breedName = 'Companion Animal',
    procurementCost,
    preferredGender,
    preferredColour,
    orderUrl = 'https://breeder.furora.in/vendor/orders',
  } = options;

  const subject = `New Order #${orderId} Assigned: ${breedName} — Please Accept or Decline in Vendor Portal`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.06);">
      <div style="background: #0f172a; padding: 26px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: 1px;">FURORA</h1>
        <p style="color: #f59e0b; margin: 6px 0 0; font-size: 13px; font-weight: 700;">Partner Order Assignment</p>
      </div>

      <div style="padding: 32px 24px;">
        <h2 style="color: #0f172a; font-size: 19px; font-weight: 800; margin: 0 0 10px;">
          New Order Assigned to ${vendorName}
        </h2>
        <p style="color: #475569; font-size: 14px; line-height: 1.6; margin: 0 0 20px;">
          Furora Admin HQ has assigned a new customer order to your kennel. Please review the customer requirements and agreed procurement payout, then log into your Vendor Portal to <strong>Accept</strong> or <strong>Decline</strong> the order.
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 20px; margin-bottom: 22px;">
          <h3 style="color: #0f172a; font-size: 14px; font-weight: 800; margin: 0 0 12px; border-bottom: 1px solid #e2e8f0; padding-bottom: 8px;">
            Order Assignment Details • #${orderId}
          </h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Requested Breed:</td>
              <td style="padding: 6px 0; font-weight: 800; color: #0f172a;">${breedName}</td>
            </tr>
            ${preferredGender ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Preferred Gender:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${preferredGender}</td>
            </tr>
            ` : ''}
            ${preferredColour ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Preferred Colour:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${preferredColour}</td>
            </tr>
            ` : ''}
            ${procurementCost ? `
            <tr>
              <td style="padding: 8px 0; color: #64748b; font-weight: 600; border-top: 1px dashed #cbd5e1;">Agreed Vendor Payout:</td>
              <td style="padding: 8px 0; font-weight: 800; color: #059669; font-size: 17px; border-top: 1px dashed #cbd5e1;">₹${procurementCost.toLocaleString('en-IN')}</td>
            </tr>
            ` : ''}
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0;">
          <a href="${orderUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 14px 32px; border-radius: 10px; font-weight: 800; font-size: 14px; display: inline-block; box-shadow: 0 4px 12px rgba(15,23,42,0.2);">
            Review & Accept Order in Vendor Portal &rarr;
          </a>
        </div>
      </div>

      <div style="background: #f8fafc; padding: 16px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Furora Partner Desk &bull; breeder@furora.in
        </p>
      </div>
    </div>
  `;

  return sendEmail({ to: vendorEmail, subject, html });
}

export interface VendorPayoutSettledEmailOptions {
  vendorEmail: string;
  vendorName: string;
  orderId: string;
  petId?: string | null;
  breedName?: string;
  payoutAmount: number;
  paymentRef: string;
  settledAt?: Date | string;
  bankAccountMasked?: string | null;
  bankName?: string | null;
  payoutProofUrl?: string | null;
}

export async function sendVendorPayoutSettledEmail(options: VendorPayoutSettledEmailOptions) {
  const {
    vendorEmail,
    vendorName,
    orderId,
    petId,
    breedName = 'Companion Animal',
    payoutAmount,
    paymentRef,
    settledAt = new Date(),
    bankAccountMasked,
    bankName,
    payoutProofUrl,
  } = options;

  const subject = `Payment Settled: ₹${payoutAmount.toLocaleString('en-IN')} Disbursed for Order ${orderId} [Ref: ${paymentRef}]`;
  const appUrl = (process.env.NEXTAUTH_URL || 'https://breeder.furora.in').replace(/\/+$/, '');
  const portalUrl = `${appUrl}/vendor/orders?q=${encodeURIComponent(orderId)}`;
  const dateFormatted = new Date(settledAt).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 600px; margin: 0 auto; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 20px rgba(0,0,0,0.06);">
      <div style="background: linear-gradient(135deg, #064e3b 0%, #047857 100%); padding: 32px 24px; text-align: center;">
        <span style="display: inline-block; background: rgba(255,255,255,0.2); color: #ecfdf5; font-size: 11px; font-weight: 800; padding: 4px 12px; border-radius: 9999px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 12px;">
          ✓ Official Disbursal Advice
        </span>
        <h1 style="color: #ffffff; font-size: 24px; font-weight: 800; margin: 0 0 6px 0;">Procurement Payout Settled</h1>
        <p style="color: #a7f3d0; font-size: 14px; margin: 0;">Furora Breeder Partner Financial Settlement</p>
      </div>

      <div style="padding: 32px 24px;">
        <p style="font-size: 15px; color: #334155; margin-top: 0;">
          Dear <strong>${vendorName}</strong>,
        </p>
        <p style="font-size: 14px; color: #475569; line-height: 1.6;">
          We are pleased to confirm that the procurement payout for order <strong>${orderId}</strong> has been successfully processed and transferred to your registered bank account.
        </p>

        <!-- Payout Highlight Card -->
        <div style="background: #f0fdf4; border: 1.5px solid #86efac; border-radius: 14px; padding: 20px; text-align: center; margin: 24px 0;">
          <span style="color: #166534; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em;">Total Amount Disbursed</span>
          <div style="font-size: 32px; font-weight: 900; color: #15803d; margin: 6px 0;">₹${payoutAmount.toLocaleString('en-IN')}</div>
          <span style="display: inline-block; background: #dcfce7; color: #14532d; font-size: 11px; font-weight: 800; padding: 3px 10px; border-radius: 6px;">
            Bank UTR: ${paymentRef}
          </span>
        </div>

        <!-- Transaction Details Table -->
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <h3 style="font-size: 13px; font-weight: 800; color: #0f172a; margin: 0 0 12px 0; text-transform: uppercase; letter-spacing: 0.04em;">Settlement Summary</h3>
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Order ID:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${orderId}</td>
            </tr>
            ${petId ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Delivered Pet ID:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${petId}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Breed / Package:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${breedName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Settlement Date:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${dateFormatted}</td>
            </tr>
            ${bankName || bankAccountMasked ? `
            <tr>
              <td style="padding: 6px 0; color: #64748b; font-weight: 600;">Deposited Account:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${bankName || 'Bank'} (${bankAccountMasked || 'Registered A/C'})</td>
            </tr>
            ` : ''}
          </table>
        </div>

        <div style="text-align: center; margin: 28px 0;">
          <a href="${portalUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 13px 28px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
            View Settlement Voucher in Vendor Portal &rarr;
          </a>
          ${payoutProofUrl ? `
          <a href="${payoutProofUrl}" style="background: #047857; color: #ffffff; text-decoration: none; padding: 13px 24px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block; margin: 4px;">
            View Payment Receipt &rarr;
          </a>
          ` : ''}
        </div>
      </div>

      <div style="background: #f8fafc; padding: 16px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Furora Partner Financial Services &bull; breeder@furora.in
        </p>
      </div>
    </div>
  `;

  return sendEmail({ to: vendorEmail, subject, html });
}

export interface StaffAccountEmailParams {
  email: string;
  name: string;
  role: string;
  password?: string;
  assignedHub?: string | null;
  twoFactorEnabled?: boolean;
  isPasswordReset?: boolean;
}

/**
 * Send welcome or credential-reset email using Email & Password for Staff, Vendors, Delivery Agents, or Customers.
 */
export async function sendStaffAccountCreatedEmail({
  email,
  name,
  role,
  password,
  assignedHub,
  twoFactorEnabled,
  isPasswordReset,
}: StaffAccountEmailParams) {
  const baseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    'https://breeder.furora.in';
  const loginUrl = `${baseUrl}/login`;
  const settingsUrl = `${baseUrl}/settings`;

  const roleLabels: Record<string, string> = {
    ADMIN: 'Root Administrator',
    SALES: 'Sales Team Executive',
    DELIVERY_AGENT: 'Delivery & Logistics Agent',
    VENDOR: 'Partner Breeder / Kennel',
    CUSTOMER: 'Customer Account',
  };
  const roleLabel = roleLabels[role] || role;

  const subject = isPasswordReset
    ? `Furora Portal — Your Password Has Been Updated`
    : `Welcome to Furora — Your ${roleLabel} Account Credentials`;

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #0f172a, #334155); padding: 28px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px;">Furora Operations Portal</h1>
        <p style="color: #cbd5e1; margin: 8px 0 0; font-size: 13px;">
          ${isPasswordReset ? 'Account Security & Credential Update' : 'Your Account Has Been Provisioned'}
        </p>
      </div>

      <div style="padding: 28px 24px; color: #334155; line-height: 1.6;">
        <p style="font-size: 15px; margin-top: 0;">Hello <strong>${name}</strong>,</p>
        <p style="font-size: 14px;">
          ${
            isPasswordReset
              ? `An administrator has reset your Furora login password for your <strong>${roleLabel}</strong> account.`
              : `Your <strong>${roleLabel}</strong> account on Furora has been created. Always sign in using your <strong>Email Address</strong> and Password below.`
          }
        </p>

        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 18px; margin: 20px 0;">
          <p style="margin: 0 0 10px 0; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: #64748b; font-weight: bold;">
            Encrypted Access Details
          </p>
          <p style="margin: 6px 0; font-size: 14px;">
            <span style="color: #64748b;">Login Email:</span>
            <strong style="color: #0f172a; font-family: monospace;">${email}</strong>
          </p>
          ${
            password
              ? `<p style="margin: 6px 0; font-size: 14px;">
                  <span style="color: #64748b;">Password:</span>
                  <strong style="color: #b45309; background: #fef3c7; padding: 3px 8px; border-radius: 6px; font-family: monospace;">${password}</strong>
                </p>`
              : ''
          }
          <p style="margin: 6px 0; font-size: 13px;">
            <span style="color: #64748b;">Assigned Role:</span>
            <strong style="color: #0f172a;">${roleLabel}</strong>
          </p>
          ${
            assignedHub
              ? `<p style="margin: 6px 0; font-size: 13px;">
                  <span style="color: #64748b;">Assigned Hub / Zone:</span>
                  <strong style="color: #0f172a;">${assignedHub}</strong>
                </p>`
              : ''
          }
          <p style="margin: 6px 0; font-size: 13px;">
            <span style="color: #64748b;">2-Factor Verification:</span>
            <strong style="color: ${twoFactorEnabled ? '#15803d' : '#475569'};">
              ${twoFactorEnabled ? 'Enabled (Email OTP required on login)' : 'Optional (Enable anytime in Settings)'}
            </strong>
          </p>
        </div>

        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 10px; padding: 14px; margin: 18px 0; font-size: 12.5px; color: #065f46;">
          <strong>Security Recommendation:</strong> Your password is encrypted in our database using salted cryptographic hashing. Please log in and update your password anytime from the <strong>Settings</strong> tab at the bottom of your dashboard sidebar (<a href="${settingsUrl}" style="color: #047857;">${settingsUrl}</a>).
        </div>

        <div style="text-align: center; margin: 28px 0;">
          <a href="${loginUrl}" style="background: #2563eb; color: #ffffff; text-decoration: none; padding: 13px 28px; border-radius: 10px; font-weight: bold; font-size: 14px; display: inline-block;">
            Sign In to Furora Portal &rarr;
          </a>
        </div>
      </div>

      <div style="background: #f8fafc; padding: 16px 24px; text-align: center; border-top: 1px solid #e2e8f0;">
        <p style="color: #94a3b8; font-size: 11px; margin: 0;">
          Furora Security &amp; Access Control &bull; breeder@furora.in
        </p>
      </div>
    </div>
  `;

  return sendEmail({ to: email, subject, html });
}

/**
 * Send 6-digit Email OTP verification code for 2-Factor Login.
 */
export async function sendLoginTwoFactorOtpEmail(
  email: string,
  name: string,
  otpCode: string
) {
  const subject = `${otpCode} is your Furora 2-Factor Verification Code`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; padding: 24px; text-align: center;">
        <h2 style="color: #ffffff; margin: 0; font-size: 20px;">2-Factor Security Verification</h2>
        <p style="color: #94a3b8; margin: 6px 0 0; font-size: 12px;">Furora Encrypted Login Protection</p>
      </div>
      <div style="padding: 28px 24px; color: #334155;">
        <p style="margin-top: 0; font-size: 14px;">Hello <strong>${name || email}</strong>,</p>
        <p style="font-size: 14px;">A sign-in attempt with your email and password requires 2-factor verification. Enter the 6-digit code below:</p>
        <div style="background: #f1f5f9; border: 2px dashed #94a3b8; border-radius: 12px; padding: 20px; text-align: center; margin: 22px 0;">
          <span style="font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #0f172a; font-family: monospace;">${otpCode}</span>
        </div>
        <p style="font-size: 12px; color: #64748b;">
          This verification code expires in <strong>10 minutes</strong>. If you did not attempt to log in, immediately change your password in Furora Settings.
        </p>
      </div>
    </div>
  `;
  return sendEmail({ to: email, subject, html });
}

/**
 * Notify a user when their password or 2FA settings are changed.
 */
export async function sendPasswordUpdatedNotificationEmail(
  email: string,
  name: string,
  actionSummary: string
) {
  const subject = `Furora Security Alert — ${actionSummary}`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 14px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; padding: 20px 24px;">
        <h2 style="color: #ffffff; margin: 0; font-size: 18px;">Furora Account Security Update</h2>
      </div>
      <div style="padding: 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${name || email}</strong>,</p>
        <p>This confirmation confirms that the following security action was completed on your Furora account (<strong>${email}</strong>):</p>
        <div style="background: #f8fafc; border-left: 4px solid #2563eb; padding: 12px 16px; border-radius: 6px; margin: 16px 0; font-weight: bold; color: #0f172a;">
          ${actionSummary}
        </div>
        <p style="font-size: 12.5px; color: #64748b;">
          Timestamp: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST. If this wasn't you, contact Root Admin immediately.
        </p>
      </div>
    </div>
  `;
  return sendEmail({ to: email, subject, html });
}

/**
 * Furora-branded customer email when a refund is issued after inspection/medical failure or cancellation.
 * Strictly white-label (never discloses vendor/kennel identity).
 */
export async function sendCustomerOrderRefundEmail(params: {
  customerEmail: string;
  customerName: string;
  orderId: string;
  breedName: string;
  refundAmount: number;
  refundRef?: string | null;
  refundReason?: string | null;
}) {
  const { customerEmail, customerName, orderId, breedName, refundAmount, refundRef, refundReason } = params;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://breeder.furora.in').replace(/\/+$/, '');
  const trackUrl = appendQrToken(`${baseUrl}/records/${encodeURIComponent(orderId)}`, orderId, 'RECORD');

  const subject = `Furora Order ${orderId} — Refund Confirmation`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; padding: 26px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px;">Furora Companion Care</h1>
        <p style="color: #cbd5e1; margin: 6px 0 0; font-size: 13px;">Customer Refund Processed</p>
      </div>
      <div style="padding: 28px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${customerName}</strong>,</p>
        <p>Your refund for order <strong style="font-family: monospace;">${orderId}</strong> (${breedName}) has been processed by our Furora Support team.</p>
        <div style="background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 12px; padding: 18px; margin: 18px 0;">
          <p style="margin: 4px 0;"><strong>Refund Amount:</strong> ₹${Number(refundAmount || 0).toLocaleString('en-IN')}</p>
          ${refundRef ? `<p style="margin: 4px 0;"><strong>Reference / UTR:</strong> <span style="font-family: monospace;">${refundRef}</span></p>` : ''}
          ${refundReason ? `<p style="margin: 4px 0;"><strong>Reason:</strong> ${refundReason}</p>` : ''}
          <p style="margin: 4px 0;"><strong>Status:</strong> REFUNDED</p>
        </div>
        <div style="text-align: center; margin: 24px 0;">
          <a href="${trackUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: bold; font-size: 13px; display: inline-block;">
            View Order Record &rarr;
          </a>
        </div>
      </div>
      <div style="background: #f8fafc; padding: 14px 24px; text-align: center; border-top: 1px solid #e2e8f0; color: #94a3b8; font-size: 11px;">
        Furora Care &amp; Customer Experience &bull; breeder@furora.in
      </div>
    </div>
  `;
  return sendEmail({ to: customerEmail, subject, html });
}

/**
 * Furora-branded customer email when a replacement pet is allocated to their order.
 * Strictly white-label (never discloses vendor/kennel details).
 */
export async function sendCustomerPetReassignedEmail(params: {
  customerEmail: string;
  customerName: string;
  orderId: string;
  breedName: string;
  petIdLabel?: string | null;
}) {
  const { customerEmail, customerName, orderId, breedName, petIdLabel } = params;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://breeder.furora.in').replace(/\/+$/, '');
  const trackUrl = appendQrToken(`${baseUrl}/records/${encodeURIComponent(orderId)}`, orderId, 'RECORD');

  const subject = `Furora Order ${orderId} — New Companion Match Updated`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 26px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px;">Furora Companion Care</h1>
        <p style="color: #d1fae5; margin: 6px 0 0; font-size: 13px;">Fresh Quality-Verified Companion Allocation</p>
      </div>
      <div style="padding: 28px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${customerName}</strong>,</p>
        <p>To uphold Furora&rsquo;s 100% veterinary &amp; physical health guarantee for order <strong style="font-family: monospace;">${orderId}</strong> (${breedName}), our team has allocated a fresh verified companion match${petIdLabel ? ` (Ref: <strong style="font-family: monospace;">${petIdLabel}</strong>)` : ''}.</p>
        <p>Your order is moving smoothly through our certified clinical check and transit pipeline. Track real-time photos, clinic screening, and delivery specialist details anytime:</p>
        <div style="text-align: center; margin: 24px 0;">
          <a href="${trackUrl}" style="background: #047857; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 10px; font-weight: bold; font-size: 13px; display: inline-block;">
            Track Live Pet Journey &rarr;
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to: customerEmail, subject, html });
}

export interface CertificateExpiryAlertEmailOptions {
  to: string;
  recipientRole: 'BREEDER' | 'ADMIN';
  breederName: string;
  breederEmail: string;
  certificateLabel: string;
  registrationNumber?: string | null;
  expiryDate: string;
  alertStage: 'EXPIRING_SOON_7D' | 'EXPIRED';
  daysRemaining: number;
  actionUrl: string;
}

/**
 * Sent 7 days before certificate expiry AND on expiry date to both Breeder/Seller and Admin.
 */
export async function sendCertificateExpiryAlertEmail(options: CertificateExpiryAlertEmailOptions) {
  const {
    to,
    recipientRole,
    breederName,
    breederEmail,
    certificateLabel,
    registrationNumber,
    expiryDate,
    alertStage,
    daysRemaining,
    actionUrl,
  } = options;

  const isExpired = alertStage === 'EXPIRED';
  const formattedExp = new Date(expiryDate).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const subject = isExpired
    ? `[EXPIRED] ${certificateLabel} Expired for ${breederName} — Orders Paused Until Renewed`
    : `[EXPIRING SOON] ${certificateLabel} Expires in ${daysRemaining} Day(s) — ${breederName}`;

  const headerGrad = isExpired
    ? 'linear-gradient(135deg, #881337, #be123c)'
    : 'linear-gradient(135deg, #b45309, #d97706)';
  const pillBg = isExpired ? '#ffe4e6' : '#fef3c7';
  const pillText = isExpired ? '#9f1239' : '#92400e';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: ${headerGrad}; padding: 26px 24px; text-align: center;">
        <span style="display: inline-block; background: rgba(255,255,255,0.2); color: #ffffff; font-size: 11px; font-weight: 800; padding: 4px 12px; border-radius: 9999px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 10px;">
          ${isExpired ? 'Certificate Expired • Action Required' : `Expiring in ${daysRemaining} Day(s)`}
        </span>
        <h1 style="color: #ffffff; margin: 0; font-size: 21px; font-weight: 800;">
          ${isExpired ? 'Compliance Certificate Expired' : '1-Week Certificate Renewal Notice'}
        </h1>
        <p style="color: rgba(255,255,255,0.9); margin: 6px 0 0; font-size: 13px;">
          Furora Breeder &amp; Seller Compliance Desk
        </p>
      </div>

      <div style="padding: 28px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">
          ${recipientRole === 'ADMIN' ? 'Hello <strong>Furora Admin HQ</strong>,' : `Dear <strong>${breederName}</strong>,`}
        </p>
        <p>
          ${isExpired
            ? recipientRole === 'ADMIN'
              ? `The <strong>${certificateLabel}</strong> for breeder/seller <strong>${breederName}</strong> (${breederEmail}) expired on <strong>${formattedExp}</strong>. Order assignment and order acceptance are automatically blocked until the renewed certificate is uploaded.`
              : `Your <strong>${certificateLabel}</strong> expired on <strong>${formattedExp}</strong>. Your kennel cannot be assigned or accept new orders until you upload your renewed certificate and new expiry date.`
            : recipientRole === 'ADMIN'
              ? `The <strong>${certificateLabel}</strong> for breeder/seller <strong>${breederName}</strong> (${breederEmail}) will expire in <strong>${daysRemaining} day(s)</strong> on <strong>${formattedExp}</strong>.`
              : `Your <strong>${certificateLabel}</strong> will expire in <strong>${daysRemaining} day(s)</strong> on <strong>${formattedExp}</strong>. Please renew early to avoid disruption to order assignments.`}
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 18px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Breeder / Seller:</td>
              <td style="padding: 5px 0; font-weight: 800; color: #0f172a;">${breederName}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Certificate:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">${certificateLabel}</td>
            </tr>
            ${registrationNumber ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Registration #:</td>
              <td style="padding: 5px 0; font-family: monospace; font-weight: 700; color: #0f172a;">${registrationNumber}</td>
            </tr>
            ` : ''}
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Expiry Date:</td>
              <td style="padding: 5px 0;">
                <span style="display: inline-block; padding: 2px 8px; border-radius: 6px; background: ${pillBg}; color: ${pillText}; font-weight: 800; font-size: 12px;">
                  ${formattedExp} (${isExpired ? 'EXPIRED' : `${daysRemaining}d left`})
                </span>
              </td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; margin: 24px 0;">
          <a href="${actionUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block;">
            ${recipientRole === 'ADMIN' ? 'Manage Breeder Certificates &rarr;' : 'Update Renewed Certificate &rarr;'}
          </a>
        </div>
      </div>
    </div>
  `;

  return sendEmail({ to, subject, html });
}

export interface CertificateRenewedEmailOptions {
  to: string;
  recipientRole: 'BREEDER' | 'ADMIN';
  breederName: string;
  updatedByRole: string;
  renewedItems: Array<{ label: string; expiryDate?: string | null; docUrl?: string | null }>;
  actionUrl: string;
}

/**
 * Confirmation sent to both Admin and Breeder when compliance certificates or expiry dates are updated/renewed.
 */
export async function sendCertificateRenewedEmail(options: CertificateRenewedEmailOptions) {
  const { to, recipientRole, breederName, updatedByRole, renewedItems, actionUrl } = options;
  const subject = `Certificate Updated for ${breederName} — Compliance Active`;
  const rowsHtml = renewedItems
    .map((item) => {
      const expText = item.expiryDate
        ? new Date(item.expiryDate).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
        : 'Updated';
      return `
        <tr>
          <td style="padding: 6px 0; color: #334155; font-weight: 700;">${item.label}</td>
          <td style="padding: 6px 0; color: #047857; font-weight: 700;">Valid until ${expText}</td>
        </tr>
      `;
    })
    .join('');

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800;">Renewed Certificate Recorded</h1>
        <p style="color: #d1fae5; margin: 5px 0 0; font-size: 12px;">Updated by ${updatedByRole}</p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">
          ${recipientRole === 'ADMIN' ? 'Hello <strong>Furora Admin HQ</strong>,' : `Dear <strong>${breederName}</strong>,`}
        </p>
        <p>The updated compliance certificate details for <strong>${breederName}</strong> have been saved cleanly.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 14px; margin: 16px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            ${rowsHtml}
          </table>
        </div>
        <div style="text-align: center; margin: 22px 0;">
          <a href="${actionUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block;">
            ${recipientRole === 'ADMIN' ? 'Open Breeder Dossier &rarr;' : 'Return to Breeder Portal &rarr;'}
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to, subject, html });
}

export interface DualLifecycleStageEmailOptions {
  to: string;
  recipientRole: 'ADMIN' | 'BREEDER';
  stageTitle: string;
  stageBadge: string;
  accentColor?: 'emerald' | 'amber' | 'rose' | 'indigo' | 'blue';
  orderId: string;
  breedName: string;
  breederName: string;
  petIdLabel?: string | null;
  microchipNumber?: string | null;
  procurementCost?: number | null;
  agentName?: string | null;
  agentPhone?: string | null;
  clinicName?: string | null;
  doctorName?: string | null;
  notes?: string | null;
  timestamp?: Date | string;
  ctaUrl: string;
  ctaLabel: string;
}

/**
 * Dual notification template sent to BOTH Admin and Breeder/Seller for every lifecycle milestone
 * up to the Vet Clinic Medical Area. Strictly omits all customer PII and customer QR links.
 */
export async function sendDualLifecycleStageEmail(options: DualLifecycleStageEmailOptions) {
  const {
    to,
    recipientRole,
    stageTitle,
    stageBadge,
    accentColor = 'indigo',
    orderId,
    breedName,
    breederName,
    petIdLabel,
    microchipNumber,
    procurementCost,
    agentName,
    agentPhone,
    clinicName,
    doctorName,
    notes,
    timestamp = new Date(),
    ctaUrl,
    ctaLabel,
  } = options;

  const gradients: Record<string, string> = {
    emerald: 'linear-gradient(135deg, #065f46, #047857)',
    amber: 'linear-gradient(135deg, #b45309, #d97706)',
    rose: 'linear-gradient(135deg, #9f1239, #e11d48)',
    indigo: 'linear-gradient(135deg, #312e81, #4f46e5)',
    blue: 'linear-gradient(135deg, #0f172a, #1e293b)',
  };

  const formattedTime = new Date(timestamp).toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  });

  const subject = `[${stageBadge}] Order ${orderId} (${breedName}) — ${stageTitle}`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: ${gradients[accentColor] || gradients.indigo}; padding: 24px; text-align: center;">
        <span style="display: inline-block; background: rgba(255,255,255,0.18); color: #ffffff; font-size: 11px; font-weight: 800; padding: 4px 12px; border-radius: 9999px; letter-spacing: 0.05em; text-transform: uppercase; margin-bottom: 8px;">
          ${stageBadge}
        </span>
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800;">${stageTitle}</h1>
        <p style="color: rgba(255,255,255,0.88); margin: 5px 0 0; font-size: 12px;">
          Order #${orderId} &bull; ${formattedTime} IST
        </p>
      </div>

      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">
          ${recipientRole === 'ADMIN' ? 'Hello <strong>Furora Admin HQ</strong>,' : `Dear <strong>${breederName}</strong>,`}
        </p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 16px 0;">
          <table style="width: 100%; border-collapse: collapse; font-size: 13px;">
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Order ID:</td>
              <td style="padding: 5px 0; font-family: monospace; font-weight: 800; color: #0f172a;">${orderId}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Breeder / Seller:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">${breederName}</td>
            </tr>
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Breed:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">${breedName}</td>
            </tr>
            ${petIdLabel ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Allocated Pet ID:</td>
              <td style="padding: 5px 0; font-family: monospace; font-weight: 700; color: #0f172a;">${petIdLabel}${microchipNumber ? ` (Chip: ${microchipNumber})` : ''}</td>
            </tr>
            ` : ''}
            ${procurementCost ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Discussed Payout:</td>
              <td style="padding: 5px 0; font-weight: 800; color: #059669;">₹${Number(procurementCost).toLocaleString('en-IN')}</td>
            </tr>
            ` : ''}
            ${agentName ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Pickup Agent:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">${agentName}${agentPhone ? ` (${agentPhone})` : ''}</td>
            </tr>
            ` : ''}
            ${clinicName ? `
            <tr>
              <td style="padding: 5px 0; color: #64748b; font-weight: 600;">Vet Clinic Area:</td>
              <td style="padding: 5px 0; font-weight: 700; color: #0f172a;">${clinicName}${doctorName ? ` — ${doctorName}` : ''}</td>
            </tr>
            ` : ''}
          </table>
          ${notes ? `
          <div style="margin-top: 12px; padding-top: 10px; border-top: 1px dashed #cbd5e1; font-size: 13px; color: #1e293b;">
            <strong>Remarks / Outcome Notes:</strong> ${notes}
          </div>
          ` : ''}
        </div>

        <div style="text-align: center; margin: 22px 0;">
          <a href="${ctaUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block;">
            ${ctaLabel} &rarr;
          </a>
        </div>
      </div>

      <div style="background: #f8fafc; padding: 14px 24px; text-align: center; border-top: 1px solid #e2e8f0; color: #94a3b8; font-size: 11px;">
        Furora Operations &amp; Breeder Partner Network &bull; breeder@furora.in
      </div>
    </div>
  `;

  return sendEmail({ to, subject, html });
}

/**
 * Sent to Delivery Agent when Admin assigns or updates a pickup/delivery order.
 */
export async function sendAgentAssignmentEmail(params: {
  agentEmail: string;
  agentName: string;
  orderId: string;
  breedName: string;
  petIdLabel?: string | null;
  breederName?: string | null;
  breederAddress?: string | null;
  breederMapUrl?: string | null;
  clinicName?: string | null;
  clinicAddress?: string | null;
  clinicMapUrl?: string | null;
  actionUrl: string;
}) {
  const {
    agentEmail,
    agentName,
    orderId,
    breedName,
    petIdLabel,
    breederName,
    breederAddress,
    breederMapUrl,
    clinicName,
    clinicAddress,
    clinicMapUrl,
    actionUrl,
  } = params;

  const subject = `[DISPATCH] Pickup Assigned: Order #${orderId} (${breedName})`;
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #0f172a, #1e3a8a); padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800;">Field Pickup Dispatch Assigned</h1>
        <p style="color: #93c5fd; margin: 5px 0 0; font-size: 12px;">Order #${orderId} &bull; ${breedName}</p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${agentName}</strong>,</p>
        <p>Furora Admin HQ has assigned order <strong style="font-family: monospace;">${orderId}</strong>${petIdLabel ? ` (Pet: <strong>${petIdLabel}</strong>)` : ''} to your active field route.</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 16px 0; font-size: 13px;">
          ${breederName ? `<p style="margin: 4px 0;"><strong>Pickup Breeder / Seller:</strong> ${breederName}${breederAddress ? ` — ${breederAddress}` : ''}</p>` : ''}
          ${breederMapUrl ? `<p style="margin: 4px 0;"><a href="${breederMapUrl}" style="color: #2563eb; font-weight: bold;">Open Breeder Location Map &rarr;</a></p>` : ''}
          ${clinicName ? `<p style="margin: 8px 0 4px;"><strong>Assigned Vet Clinic:</strong> ${clinicName}${clinicAddress ? ` — ${clinicAddress}` : ''}</p>` : ''}
          ${clinicMapUrl ? `<p style="margin: 4px 0;"><a href="${clinicMapUrl}" style="color: #059669; font-weight: bold;">Open Vet Clinic Map &rarr;</a></p>` : ''}
        </div>
        <div style="text-align: center; margin: 22px 0;">
          <a href="${actionUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block;">
            Open Operations Portal &rarr;
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to: agentEmail, subject, html });
}

/**
 * Sent to Breeder, Delivery Agent, or Admin when an order assignment or stage is reverted by Admin.
 */
export async function sendOrderRevertedEmail(params: {
  to: string;
  recipientName: string;
  recipientRole: 'BREEDER' | 'AGENT' | 'ADMIN';
  orderId: string;
  breedName: string;
  revertTargetLabel: string;
  reason?: string | null;
  actionUrl: string;
}) {
  const { to, recipientName, recipientRole, orderId, breedName, revertTargetLabel, reason, actionUrl } = params;
  const subject = `[REVERTED] Order #${orderId} (${breedName}) — Reverted by Admin HQ`;
  const roleCopy =
    recipientRole === 'BREEDER'
      ? `Order <strong>${orderId}</strong> has been reverted by Furora Admin HQ (Target Stage: <strong>${revertTargetLabel}</strong>). Any previously held pet reservation has been updated accordingly.`
      : recipientRole === 'AGENT'
      ? `Your pickup/delivery dispatch assignment for order <strong>${orderId}</strong> has been recalled/reverted by Furora Admin HQ (Target Stage: <strong>${revertTargetLabel}</strong>). Please do not proceed to pickup unless reassigned.`
      : `Admin HQ reverted order <strong>${orderId}</strong> (${breedName}) to <strong>${revertTargetLabel}</strong> and synced all linked accounts.`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #9f1239, #be123c); padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: 800;">Order Assignment Reverted</h1>
        <p style="color: #fecdd3; margin: 5px 0 0; font-size: 12px;">Order #${orderId} &bull; ${breedName}</p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${recipientName}</strong>,</p>
        <p>${roleCopy}</p>
        ${reason ? `<div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 10px; padding: 12px; font-size: 13px; color: #881337;"><strong>Reason / Note:</strong> ${reason}</div>` : ''}
        <div style="text-align: center; margin: 22px 0;">
          <a href="${actionUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-weight: 800; font-size: 13px; display: inline-block;">
            View Updated Portal &rarr;
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to, subject, html });
}

/**
 * White-label Furora email to Customer when Admin updates customer payment status or advance amount.
 */
export async function sendCustomerPaymentUpdateEmail(params: {
  customerEmail: string;
  customerName: string;
  orderId: string;
  breedName: string;
  paymentStatus: string;
  paymentMode?: string | null;
  advancePaid?: number | null;
}) {
  const { customerEmail, customerName, orderId, breedName, paymentStatus, paymentMode, advancePaid } = params;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://breeder.furora.in').replace(/\/+$/, '');
  const subject = `Furora Order #${orderId} — Payment Details Updated (${paymentStatus})`;
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; padding: 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px;">Furora Companion Care</h1>
        <p style="color: #93c5fd; margin: 5px 0 0; font-size: 12px;">Order &amp; Payment Confirmation Update</p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Hello <strong>${customerName}</strong>,</p>
        <p>Your payment details for order <strong style="font-family: monospace;">${orderId}</strong> (${breedName}) have been updated by Furora Billing HQ:</p>
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; padding: 16px; margin: 16px 0; font-size: 13px;">
          <p style="margin: 4px 0;"><strong>Payment Status:</strong> ${paymentStatus}</p>
          ${paymentMode ? `<p style="margin: 4px 0;"><strong>Payment Mode:</strong> ${paymentMode.replace(/_/g, ' ')}</p>` : ''}
          ${advancePaid !== undefined && advancePaid !== null ? `<p style="margin: 4px 0;"><strong>Recorded Amount:</strong> ₹${Number(advancePaid).toLocaleString('en-IN')}</p>` : ''}
        </div>
        <div style="text-align: center; margin: 22px 0;">
          <a href="${appendQrToken(`${baseUrl}/records/${encodeURIComponent(orderId)}`, orderId, 'RECORD')}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 11px 24px; border-radius: 10px; font-weight: bold; font-size: 13px; display: inline-block;">
            View Live Order Record &rarr;
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to: customerEmail, subject, html });
}

/**
 * White-label Furora email to Customer when delivery is completed with embedded QR pass (zero breeder info).
 */
export async function sendCustomerDeliveryCompletedEmail(params: {
  customerEmail: string;
  customerName: string;
  orderId: string;
  breedName: string;
  petIdLabel?: string | null;
  sex?: string | null;
  colour?: string | null;
  microchipNumber?: string | null;
  clinicName?: string | null;
  doctorName?: string | null;
  agentName?: string | null;
  deliveredAtLabel?: string | null;
}) {
  const {
    customerEmail,
    customerName,
    orderId,
    breedName,
    petIdLabel,
    sex,
    colour,
    microchipNumber,
    clinicName,
    doctorName,
    agentName,
    deliveredAtLabel,
  } = params;
  const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || 'https://breeder.furora.in').replace(/\/+$/, '');
  const recordUrl = appendQrToken(`${baseUrl}/records/${encodeURIComponent(orderId)}`, orderId, 'RECORD');
  const subject = `Delivered! Welcome Home Your ${breedName} — Order #${orderId} Digital QR Pass`;

  let qrAttachment: EmailAttachment | null = null;
  try {
    const qrBuffer = await QRCode.toBuffer(recordUrl, {
      width: 260,
      margin: 2,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    qrAttachment = {
      filename: `Furora-QR-Pass-${orderId}.png`,
      content: qrBuffer,
      contentType: 'image/png',
      cid: 'furora-customer-qr',
    };
  } catch {
    qrAttachment = null;
  }

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: linear-gradient(135deg, #065f46, #047857); padding: 26px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 22px;">Handover Completed!</h1>
        <p style="color: #d1fae5; margin: 6px 0 0; font-size: 13px;">Furora Certified Digital Provenance &amp; Veterinary QR Pass</p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">Dear <strong>${customerName}</strong>,</p>
        <p>Congratulations! Your companion handover for order <strong style="font-family: monospace;">${orderId}</strong>${petIdLabel ? ` (Pet Ref: <strong style="font-family: monospace;">${petIdLabel}</strong>)` : ''} has been verified and completed.</p>

        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 14px; padding: 16px 18px; margin: 18px 0; font-size: 13px;">
          <p style="margin: 0 0 8px; font-weight: 800; color: #0f172a; text-transform: uppercase; font-size: 11px; letter-spacing: 0.6px;">Furora Companion &amp; Care Dossier</p>
          <p style="margin: 4px 0;"><strong>Breed:</strong> ${breedName}</p>
          ${petIdLabel ? `<p style="margin: 4px 0;"><strong>Furora Pet ID:</strong> <span style="font-family: monospace;">${petIdLabel}</span></p>` : ''}
          ${sex || colour ? `<p style="margin: 4px 0;"><strong>Profile:</strong> ${[sex, colour].filter(Boolean).join(' • ')}</p>` : ''}
          ${microchipNumber ? `<p style="margin: 4px 0;"><strong>Microchip No:</strong> <span style="font-family: monospace;">${microchipNumber}</span></p>` : ''}
          ${clinicName ? `<p style="margin: 4px 0;"><strong>Vet Clearance Clinic:</strong> ${clinicName}${doctorName ? ` (${doctorName})` : ''}</p>` : ''}
          ${agentName ? `<p style="margin: 4px 0;"><strong>Furora Delivery Executive:</strong> ${agentName}</p>` : ''}
          ${deliveredAtLabel ? `<p style="margin: 4px 0;"><strong>Delivered On:</strong> ${deliveredAtLabel}</p>` : ''}
        </div>

        ${
          qrAttachment
            ? `
        <div style="background: #ecfdf5; border: 2px solid #a7f3d0; border-radius: 14px; padding: 20px; text-align: center; margin: 20px 0;">
          <p style="margin: 0 0 10px; font-weight: 800; color: #065f46; font-size: 12px; text-transform: uppercase; letter-spacing: 0.8px;">Private Customer Provenance QR Pass</p>
          <img src="cid:furora-customer-qr" alt="Furora Digital Pet QR Pass" width="190" height="190" style="display: block; margin: 0 auto 10px; border-radius: 10px; border: 4px solid #ffffff; background: #ffffff;" />
          <p style="margin: 0; font-size: 12px; color: #047857;">Scan this secure QR code anytime to open your pet&apos;s verified medical certificates, clinic clearances, and signed handover photos.</p>
        </div>`
            : ''
        }

        <div style="text-align: center; margin: 24px 0;">
          <a href="${recordUrl}" style="background: #047857; color: #ffffff; text-decoration: none; padding: 12px 26px; border-radius: 10px; font-weight: bold; font-size: 13px; display: inline-block;">
            Open Digital Health Certificate &amp; Records &rarr;
          </a>
        </div>
        <p style="font-size: 11px; color: #64748b; text-align: center; margin-bottom: 0;">
          Security Notice: This QR pass link contains your unique verification signature. Share only with family members or veterinarians you trust.
        </p>
      </div>
    </div>
  `;
  return sendEmail({
    to: customerEmail,
    subject,
    html,
    ...(qrAttachment ? { attachments: [qrAttachment] } : {}),
  });
}

/**
 * Sends a 6-digit Doorstep Delivery Verification OTP to BOTH Customer Email AND HQ Admin Fallback Emails.
 */
export async function sendDeliveryHandoverOtpEmail(params: {
  to: string;
  recipientRole: 'CUSTOMER' | 'ADMIN';
  customerName: string;
  orderId: string;
  breedName: string;
  petIdLabel?: string | null;
  otp: string;
  agentName?: string | null;
  deliveryAddress?: string | null;
}) {
  const {
    to,
    recipientRole,
    customerName,
    orderId,
    breedName,
    petIdLabel,
    otp,
    agentName,
    deliveryAddress,
  } = params;

  const isCustomer = recipientRole === 'CUSTOMER';
  const subject = isCustomer
    ? `Furora Delivery OTP ${otp} — Confirm Companion Handover for Order #${orderId}`
    : `[HQ ADMIN FALLBACK] Delivery Handover OTP ${otp} — Order #${orderId} (${customerName})`;

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 580px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: ${isCustomer ? '#0f172a' : '#7c2d12'}; padding: 22px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 20px;">Furora Doorstep Handover OTP</h1>
        <p style="color: ${isCustomer ? '#93c5fd' : '#fed7aa'}; margin: 5px 0 0; font-size: 12px;">
          ${isCustomer ? 'Customer Verification Code for Pet Receipt' : 'Admin HQ Safety Copy — Customer Delivery Confirmation'}
        </p>
      </div>
      <div style="padding: 26px 24px; color: #334155; font-size: 14px; line-height: 1.6;">
        <p style="margin-top: 0;">${isCustomer ? `Hello <strong>${customerName}</strong>,` : '<strong>HQ Admin Safety Notification:</strong>'}</p>
        <p>
          ${
            isCustomer
              ? `Your Furora Delivery Executive${agentName ? ` (<strong>${agentName}</strong>)` : ''} has arrived with your <strong>${breedName}</strong> for order <strong style="font-family: monospace;">${orderId}</strong>.`
              : `A doorstep handover OTP was triggered for customer <strong>${customerName}</strong> on order <strong style="font-family: monospace;">${orderId}</strong> (${breedName}${petIdLabel ? `, Pet Ref: ${petIdLabel}` : ''}). Use this fallback code if the customer does not have live email access during handover.`
          }
        </p>
        <div style="background: #f8fafc; border: 2px dashed #0f172a; border-radius: 14px; padding: 18px; text-align: center; margin: 20px 0;">
          <p style="margin: 0 0 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #64748b; font-weight: 700;">6-Digit Handover Verification OTP (Valid 30 Mins)</p>
          <p style="margin: 0; font-size: 34px; font-weight: 900; letter-spacing: 8px; color: #0f172a; font-family: monospace;">${otp}</p>
        </div>
        <div style="background: #fffbeb; border: 1px solid #fde68a; border-radius: 10px; padding: 12px 14px; font-size: 12px; color: #92400e;">
          ${
            isCustomer
              ? '<strong>Safety Reminder:</strong> Only share this OTP with the Furora Delivery Agent after inspecting your companion and signing the handover document.'
              : `<strong>Delivery Address:</strong> ${deliveryAddress || 'Recorded on order'}${agentName ? ` &bull; <strong>Agent:</strong> ${agentName}` : ''}`
          }
        </div>
      </div>
    </div>
  `;

  return sendEmail({ to, subject, html });
}

/**
 * Audit notification email to HQ Admin(s) summarizing an Admin Overwrite action.
 */
export async function sendAdminOrderOverwriteAuditEmail(params: {
  to: string;
  orderId: string;
  actorName: string;
  changesSummary: string[];
  actionUrl: string;
}) {
  const { to, orderId, actorName, changesSummary, actionUrl } = params;
  const subject = `[ADMIN OVERWRITE] Order #${orderId} Updated by ${actorName}`;
  const itemsHtml = changesSummary.map((line) => `<li style="margin: 4px 0;">${line}</li>`).join('');
  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden; background: #ffffff;">
      <div style="background: #0f172a; padding: 20px 24px; text-align: center;">
        <h1 style="color: #ffffff; margin: 0; font-size: 18px; font-weight: 800;">Admin Overwrite Confirmation</h1>
        <p style="color: #fcd34d; margin: 4px 0 0; font-size: 12px;">Order #${orderId} &bull; Actor: ${actorName}</p>
      </div>
      <div style="padding: 24px; color: #334155; font-size: 13px; line-height: 1.6;">
        <p style="margin-top: 0;">The following Admin Overwrite updates were saved and synchronized across linked accounts:</p>
        <ul style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px 18px 14px 28px; margin: 14px 0;">
          ${itemsHtml || '<li>Order details updated cleanly.</li>'}
        </ul>
        <div style="text-align: center; margin-top: 20px;">
          <a href="${actionUrl}" style="background: #0f172a; color: #ffffff; text-decoration: none; padding: 10px 22px; border-radius: 10px; font-weight: bold; font-size: 12px; display: inline-block;">
            Inspect Order in Admin HQ &rarr;
          </a>
        </div>
      </div>
    </div>
  `;
  return sendEmail({ to, subject, html });
}
