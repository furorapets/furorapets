import prisma from './prisma';
import { generateOrderId } from './id-generator';
import { logAudit } from './audit';
import { OrderStatus, PaymentStatus, PetStatus } from '@/types';
import { validateOrderTransition, validatePetTransition } from './state-machine';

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
  const explicitEmail = input.customerEmail?.trim().toLowerCase() || '';
  const contactEmail = cleanContact.includes('@') ? cleanContact.toLowerCase() : '';
  const targetEmail = explicitEmail || contactEmail;

  // 1. Verify explicit customerId ONLY if that user actually has role === 'CUSTOMER'
  if (input.customerId) {
    const candidate = await prisma.user.findUnique({
      where: { id: input.customerId },
      select: { id: true, email: true, role: true },
    });
    if (candidate && candidate.role === 'CUSTOMER') {
      return {
        customerId: candidate.id,
        customerEmail: targetEmail || candidate.email,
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
      return { customerId: byEmail.id, customerEmail: byEmail.email };
    }
  }

  if (cleanContact) {
    const byPhone = await prisma.user.findFirst({
      where: { phone: cleanContact, role: 'CUSTOMER' },
      select: { id: true, email: true },
    });
    if (byPhone) {
      return {
        customerId: byPhone.id,
        customerEmail: targetEmail || byPhone.email,
      };
    }
  }

  // 3. Create new dedicated CUSTOMER user record
  const customId = `usr_cust_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
  const digits = cleanContact.replace(/[^0-9]/g, '');
  const slug = cleanName.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'client';

  // Ensure email uniqueness even if an internal staff email shares the contact address
  let finalEmail = targetEmail || `${slug}.${digits.slice(-6) || customId.slice(-5)}@customer.furora.in`;
  const existingEmailOwner = await prisma.user.findUnique({
    where: { email: finalEmail },
    select: { id: true, role: true },
  });
  if (existingEmailOwner) {
    if (existingEmailOwner.role === 'CUSTOMER') {
      return { customerId: existingEmailOwner.id, customerEmail: finalEmail };
    }
    finalEmail = `${slug}.${digits.slice(-6) || customId.slice(-5)}@customer.furora.in`;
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
    customerEmail: targetEmail || createdCustomer.email,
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
 * Link is permanent once set. Reassignment only allowed if order status is MEDICAL_FAILED.
 */
export async function linkPetToOrder(orderIdOrDbId: string, petIdOrDbId: string, actorId: string, isMedicalReassignment = false) {
  const order = await prisma.order.findFirst({
    where: { OR: [{ id: orderIdOrDbId }, { orderId: orderIdOrDbId }] },
    include: { pet: true },
  });

  if (!order) throw new Error('Order not found');

  const pet = await prisma.pet.findFirst({
    where: { OR: [{ id: petIdOrDbId }, { petId: petIdOrDbId }] },
  });

  if (!pet) throw new Error('Pet not found');

  // Enforce Permanent Link Rule (PRD §6.2)
  if (order.petId && order.petId !== pet.id) {
    if (!isMedicalReassignment && order.status !== 'MEDICAL_FAILED') {
      throw new OrderPetLinkImmutableError(order.orderId, order.pet?.petId || order.petId);
    }
  }

  // Atomic availability check: verify pet.status === 'AVAILABLE' (or order.status === 'MEDICAL_FAILED' for reassignment)
  const isReassignment = isMedicalReassignment || order.status === 'MEDICAL_FAILED';
  if (!isReassignment && pet.status !== 'AVAILABLE') {
    throw new Error(`Pet ${pet.petId} is already booked or reserved. Double booking is strictly prohibited.`);
  }

  // Link pet and transition statuses
  const updatedOrder = await prisma.$transaction(async (tx) => {
    // Atomic check inside transaction to prevent concurrent race conditions
    const txPet = await tx.pet.findUnique({
      where: { id: pet.id },
    });
    if (!txPet) throw new Error('Pet not found');
    if (!isReassignment && txPet.status !== 'AVAILABLE') {
      throw new Error(`Pet ${txPet.petId} is already booked or reserved. Double booking is strictly prohibited.`);
    }

    // 1. Update pet to ASSIGNED_TO_ORDER
    await tx.pet.update({
      where: { id: pet.id },
      data: { status: 'ASSIGNED_TO_ORDER' },
    });

    // 2. Link pet to order and advance status
    const o = await tx.order.update({
      where: { id: order.id },
      data: {
        petId: pet.id,
        vendorId: pet.vendorId || order.vendorId,
        status: 'PET_ASSIGNED',
      },
      include: {
        pet: true,
        vendor: true,
        category: true,
        breed: true,
      },
    });

    return o;
  });

  await logAudit({
    orderId: order.id,
    userId: actorId,
    action: isMedicalReassignment ? 'ORDER_PET_REASSIGNED_POST_MEDICAL' : 'ORDER_PET_LINKED_PERMANENT',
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
