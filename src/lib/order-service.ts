import prisma from './prisma';
import { generateOrderId } from './id-generator';
import { logAudit } from './audit';
import { OrderStatus, PaymentStatus, PetStatus } from '@/types';
import { validateOrderTransition, validatePetTransition } from './state-machine';
import { getRealEmail, isSyntheticPlaceholderEmail } from './email-utils';

export class OrderPetLinkImmutableError extends Error {
  constructor(orderId: string, currentPetId: string) {
    super(`Permanent Link Violation: Order ${orderId} is permanently linked to Pet ${currentPetId}. Reassignment is strictly prohibited except via Medical-Failed resolution.`);
    this.name = 'OrderPetLinkImmutableError';
  }
}

export interface ResolveCustomerInput {
  customerId?: string | null;
  customerName: string;
  customerEmail?: string | null;
  customerContact: string;
  deliveryAddress: string;
}

/**
 * Resolves an existing CUSTOMER User record or creates one cleanly.
 * Guarantees orders are NEVER attached to Admin/Sales/Staff IDs as the customer.
 */
export async function resolveOrCreateCustomerAccount(input: ResolveCustomerInput) {
  const cleanName = (input.customerName || 'Customer').trim() || 'Customer';
  const cleanContact = (input.customerContact || '').trim();
  const explicitEmail = getRealEmail(input.customerEmail)?.toLowerCase() || '';
  const contactEmail = cleanContact.includes('@') ? getRealEmail(cleanContact)?.toLowerCase() || '' : '';
  const targetEmail = explicitEmail || contactEmail;

  // 1. Verify explicit customerId ONLY if that user actually has role === 'CUSTOMER'
  if (input.customerId) {
    const candidate = await prisma.user.findUnique({
      where: { id: input.customerId },
      select: { id: true, email: true, role: true },
    });
    if (candidate && candidate.role === 'CUSTOMER') {
      const realCandidateEmail = getRealEmail(candidate.email);
      if (targetEmail && isSyntheticPlaceholderEmail(candidate.email)) {
        const taken = await prisma.user.findUnique({ where: { email: targetEmail }, select: { id: true } });
        if (!taken) {
          await prisma.user.update({ where: { id: candidate.id }, data: { email: targetEmail } });
        }
      }
      return {
        customerId: candidate.id,
        customerEmail: targetEmail || realCandidateEmail || null,
      };
    }
  }

  // 2. Match existing CUSTOMER account by email or phone
  if (targetEmail) {
    const byEmail = await prisma.user.findFirst({
      where: { email: targetEmail, role: 'CUSTOMER' },
      select: { id: true, email: true },
    });
    if (byEmail) {
      return { customerId: byEmail.id, customerEmail: getRealEmail(byEmail.email) || targetEmail };
    }
  }

  if (cleanContact) {
    const byPhone = await prisma.user.findFirst({
      where: { phone: cleanContact, role: 'CUSTOMER' },
      select: { id: true, email: true },
    });
    if (byPhone) {
      if (targetEmail && isSyntheticPlaceholderEmail(byPhone.email)) {
        const taken = await prisma.user.findUnique({ where: { email: targetEmail }, select: { id: true } });
        if (!taken) {
          await prisma.user.update({ where: { id: byPhone.id }, data: { email: targetEmail } });
        }
      }
      return {
        customerId: byPhone.id,
        customerEmail: targetEmail || getRealEmail(byPhone.email) || null,
      };
    }
  }

  // 3. Create new dedicated CUSTOMER user record
  const customId = `usr_cust_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;

  // SQLite requires User.email NOT NULL UNIQUE; when no email is entered, store an internal
  // hidden DB key on User.email ONLY — NEVER on Order.customerEmail and NEVER exposed in APIs/UI.
  let finalEmail = targetEmail || `no-email.${customId}@customer.furora.in`;
  const existingEmailOwner = await prisma.user.findUnique({
    where: { email: finalEmail },
    select: { id: true, role: true },
  });
  if (existingEmailOwner) {
    if (existingEmailOwner.role === 'CUSTOMER') {
      return { customerId: existingEmailOwner.id, customerEmail: getRealEmail(finalEmail) };
    }
    finalEmail = `no-email.${customId}@customer.furora.in`;
  }

  const createdCustomer = await prisma.user.create({
    data: {
      id: customId,
      name: cleanName,
      email: finalEmail,
      role: 'CUSTOMER',
      phone: cleanContact || null,
      address: input.deliveryAddress ? input.deliveryAddress.trim() : null,
    },
    select: { id: true, email: true },
  });

  return {
    customerId: createdCustomer.id,
    // Strictly null when no email was provided — never copy a placeholder onto Order.customerEmail
    customerEmail: targetEmail || null,
  };
}

export interface CreateOrderInput {
  customerId: string;
  customerName: string;
  customerContact: string;
  deliveryAddress: string;
  categoryId: string;
  breedId: string;
  productOrPackage: string;
  paymentStatus?: PaymentStatus;
  orderSource?: string;
  adCampaign?: string;
  totalAmount?: number;
  advancePaid?: number;
  paymentMode?: string;
  petId?: string;
  createdById?: string | null;
  createdByName?: string | null;
  createdByRole?: string | null;
  customerEmail?: string | null;
}

export async function createOrder(input: CreateOrderInput) {
  // Validate breed
  const breed = await prisma.breed.findUnique({
    where: { id: input.breedId },
  });

  if (!breed || !breed.active) {
    throw new Error('Selected breed is inactive or unavailable for ordering');
  }

  const orderId = await generateOrderId();

  if (input.petId) {
    const order = await prisma.$transaction(async (tx) => {
      const pet = await tx.pet.findFirst({
        where: { OR: [{ id: input.petId }, { petId: input.petId }] },
      });

      if (!pet) {
        throw new Error('Pet not found');
      }

      if (pet.status !== 'AVAILABLE') {
        throw new Error(`Pet ${pet.petId} is already booked or reserved. Double booking is strictly prohibited.`);
      }

      await tx.pet.update({
        where: { id: pet.id },
        data: { status: 'ASSIGNED_TO_ORDER' },
      });

      const o = await tx.order.create({
        data: {
          orderId,
          customerId: input.customerId,
          customerName: input.customerName,
          customerContact: input.customerContact,
          deliveryAddress: input.deliveryAddress,
          categoryId: input.categoryId,
          breedId: input.breedId,
          productOrPackage: input.productOrPackage,
          paymentStatus: input.paymentStatus || 'PAID', // Defaults to PAID via simulated checkout
          orderSource: input.orderSource || 'WEBSITE',
          adCampaign: input.adCampaign || null,
          totalAmount: input.totalAmount !== undefined ? input.totalAmount : null,
          advancePaid: input.advancePaid !== undefined ? input.advancePaid : null,
          paymentMode: input.paymentMode || 'FULL_PREPAID',
          status: 'PET_ASSIGNED',
          petId: pet.id,
          vendorId: pet.vendorId || null,
          createdById: input.createdById || null,
          createdByName: input.createdByName || null,
          createdByRole: input.createdByRole || null,
          customerEmail: input.customerEmail || null,
        },
        include: {
          category: true,
          breed: true,
          customer: { select: { id: true, name: true, email: true } },
          pet: true,
          vendor: { select: { id: true, name: true, email: true } },
        },
      });

      return o;
    });

    await logAudit({
      orderId: order.id,
      userId: input.createdById || input.customerId,
      action: 'ORDER_CREATED',
      fromState: null,
      toState: 'PET_ASSIGNED',
      metadata: {
        orderId: order.orderId,
        package: input.productOrPackage,
        petId: input.petId,
        createdByRole: input.createdByRole,
        createdByName: input.createdByName,
      },
    });

    return order;
  }

  const order = await prisma.order.create({
    data: {
      orderId,
      customerId: input.customerId,
      customerName: input.customerName,
      customerContact: input.customerContact,
      deliveryAddress: input.deliveryAddress,
      categoryId: input.categoryId,
      breedId: input.breedId,
      productOrPackage: input.productOrPackage,
      paymentStatus: input.paymentStatus || 'PAID', // Defaults to PAID via simulated checkout
      orderSource: input.orderSource || 'WEBSITE',
      adCampaign: input.adCampaign || null,
      totalAmount: input.totalAmount !== undefined ? input.totalAmount : null,
      advancePaid: input.advancePaid !== undefined ? input.advancePaid : null,
      paymentMode: input.paymentMode || 'FULL_PREPAID',
      createdById: input.createdById || null,
      createdByName: input.createdByName || null,
      createdByRole: input.createdByRole || null,
      customerEmail: input.customerEmail || null,
      status: 'ORDER_RECEIVED',
    },
    include: {
      category: true,
      breed: true,
      customer: { select: { id: true, name: true, email: true } },
    },
  });

  await logAudit({
    orderId: order.id,
    userId: input.createdById || input.customerId,
    action: 'ORDER_CREATED',
    fromState: null,
    toState: 'ORDER_RECEIVED',
    metadata: {
      orderId: order.orderId,
      package: input.productOrPackage,
      createdByRole: input.createdByRole,
      createdByName: input.createdByName,
    },
  });

  return order;
}

/**
 * Links a Pet to an Order permanently (PRD §5 Module F & §6 Rule 2).
 * Reassignment only permitted from MEDICAL_FAILED or INSPECTION_FAILED (or explicit medical replacement).
 */
export async function linkPetToOrder(
  orderIdOrDbId: string,
  petIdOrDbId: string,
  actorId: string,
  isFailureReassignment = false
) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: orderIdOrDbId }, { orderId: orderIdOrDbId }] },
    include: { pet: true },
  });

  if (!order) throw new Error('Order not found');

  const pet = await prisma.pet.findFirst({
    where: { OR: [{ id: petIdOrDbId }, { petId: petIdOrDbId }] },
  });

  if (!pet) throw new Error('Pet not found');

  const inFailureRecovery = ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(order.status);

  // Enforce Permanent Link Rule (PRD §6.2)
  if (order.petId && order.petId !== pet.id) {
    if (!isFailureReassignment && !inFailureRecovery) {
      throw new OrderPetLinkImmutableError(order.orderId, order.pet?.petId || order.petId);
    }
  }

  // Strictly forbid linking a pet that is already ASSIGNED/RETURNED/DELIVERED (no double booking)
  if (pet.status !== 'AVAILABLE' && !(order.petId === pet.id && pet.status === 'ASSIGNED_TO_ORDER')) {
    throw new Error(`Pet ${pet.petId} is currently '${pet.status}' and unavailable for assignment. Double booking is strictly prohibited.`);
  }

  if (order.vendorId && pet.vendorId && pet.vendorId !== order.vendorId && !isFailureReassignment && !inFailureRecovery) {
    throw new Error('Selected pet belongs to a different breeder than the one assigned to this order.');
  }

  // Link pet and transition statuses atomically (re-verifying BOTH Order and Pet inside transaction)
  const updatedOrder = await prisma.$transaction(async (tx) => {
    const txOrder = await tx.order.findUnique({ where: { id: order.id } });
    if (!txOrder) throw new Error('Order not found');
    if (['DELIVERY_COMPLETED', 'CANCELLED_REFUNDED', 'VENDOR_REJECTED'].includes(txOrder.status)) {
      throw new Error(`Cannot allocate pet to order in status '${txOrder.status}'.`);
    }
    if (txOrder.petId && txOrder.petId !== pet.id && !isFailureReassignment && !['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(txOrder.status)) {
      throw new OrderPetLinkImmutableError(txOrder.orderId, txOrder.petId);
    }

    const txPet = await tx.pet.findUnique({ where: { id: pet.id } });
    if (!txPet) throw new Error('Pet not found');
    if (txPet.status !== 'AVAILABLE' && !(txOrder.petId === txPet.id && txPet.status === 'ASSIGNED_TO_ORDER')) {
      throw new Error(`Pet ${txPet.petId} is already booked or reserved ('${txPet.status}'). Double booking is strictly prohibited.`);
    }

    // Release previous failed pet if replacing an attached pet
    if (txOrder.petId && txOrder.petId !== txPet.id) {
      await tx.pet.update({
        where: { id: txOrder.petId },
        data: {
          status: ['MEDICAL_FAILED', 'INSPECTION_FAILED'].includes(txOrder.status) ? 'RETURNED' : 'AVAILABLE',
        },
      });
    }

    // 1. Update pet to ASSIGNED_TO_ORDER
    await tx.pet.update({
      where: { id: txPet.id },
      data: { status: 'ASSIGNED_TO_ORDER' },
    });

    // 2. Link pet to order and advance status to PET_ASSIGNED
    const o = await tx.order.update({
      where: { id: txOrder.id },
      data: {
        petId: txPet.id,
        vendorId: txPet.vendorId || txOrder.vendorId,
        vendorAccepted: txOrder.vendorAccepted || Boolean(txPet.vendorId && txPet.vendorId === txOrder.vendorId),
        status: 'PET_ASSIGNED',
      },
      include: {
        pet: true,
        vendor: { select: { id: true, name: true, email: true, phone: true, address: true } },
        category: true,
        breed: true,
      },
    });

    return o;
  });

  await logAudit({
    orderId: order.id,
    userId: actorId,
    action: isFailureReassignment || inFailureRecovery ? 'ORDER_PET_REASSIGNED_POST_FAILURE' : 'ORDER_PET_LINKED_PERMANENT',
    fromState: order.status,
    toState: 'PET_ASSIGNED',
    metadata: {
      orderId: order.orderId,
      petId: pet.petId,
      permanent: true,
    },
  });

  return updatedOrder;
}
