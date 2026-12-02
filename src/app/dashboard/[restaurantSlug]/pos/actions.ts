"use server";

import * as operations from "@/lib/restaurant-pos-actions";

export async function createPosOrder(formData: FormData) {
  return operations.createPosOrder(formData);
}

export async function lookupPosCustomer(...args: Parameters<typeof operations.lookupPosCustomer>) {
  return operations.lookupPosCustomer(...args);
}

export async function claimPosCustomerOffer(...args: Parameters<typeof operations.claimPosCustomerOffer>) {
  return operations.claimPosCustomerOffer(...args);
}

export async function requestPosCustomerOtp(...args: Parameters<typeof operations.requestPosCustomerOtp>) {
  return operations.requestPosCustomerOtp(...args);
}

export async function verifyPosCustomerOtp(...args: Parameters<typeof operations.verifyPosCustomerOtp>) {
  return operations.verifyPosCustomerOtp(...args);
}

export async function registerPosCustomer(...args: Parameters<typeof operations.registerPosCustomer>) {
  return operations.registerPosCustomer(...args);
}

export async function settlePosPayment(...args: Parameters<typeof operations.settlePosPayment>) {
  return operations.settlePosPayment(...args);
}
