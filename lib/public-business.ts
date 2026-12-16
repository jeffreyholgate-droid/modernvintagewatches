/// <reference types="vite/client" />
import {checkBusinessProfile} from './business-profile.js';
import {enquiryOnly} from './release-mode.js';

// Explicit substitutions avoid bundling unrelated environment settings.
export const publicBusiness=checkBusinessProfile({
  VITE_MVW_SUPPORT_EMAIL:import.meta.env?.VITE_MVW_SUPPORT_EMAIL,
  VITE_MVW_PRIVACY_EMAIL:import.meta.env?.VITE_MVW_PRIVACY_EMAIL,
  VITE_MVW_EMAIL_PROVIDERS:import.meta.env?.VITE_MVW_EMAIL_PROVIDERS,
  VITE_MVW_ORDERS_EMAIL:enquiryOnly ? undefined : import.meta.env?.VITE_MVW_ORDERS_EMAIL,
  VITE_MVW_RETURNS_EMAIL:enquiryOnly ? undefined : import.meta.env?.VITE_MVW_RETURNS_EMAIL,
  VITE_MVW_SELLER_TYPE:import.meta.env?.VITE_MVW_SELLER_TYPE,
  VITE_MVW_SELLER_NAME:import.meta.env?.VITE_MVW_SELLER_NAME,
  VITE_MVW_BUSINESS_ADDRESS:import.meta.env?.VITE_MVW_BUSINESS_ADDRESS,
  VITE_MVW_RETURNS_ADDRESS:enquiryOnly ? undefined : import.meta.env?.VITE_MVW_RETURNS_ADDRESS,
  VITE_MVW_COMPANY_NUMBER:import.meta.env?.VITE_MVW_COMPANY_NUMBER,
  VITE_MVW_REGISTERED_IN:import.meta.env?.VITE_MVW_REGISTERED_IN,
  VITE_MVW_REGISTERED_OFFICE:import.meta.env?.VITE_MVW_REGISTERED_OFFICE,
},enquiryOnly ? 'enquiries' : 'trading');
