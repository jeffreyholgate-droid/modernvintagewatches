/// <reference types="vite/client" />
// The enquiry build is a standalone catalogue. It never opens a checkout or
// needs an API token. Local development and the protected sandbox keep their UI.
export const enquiryOnly = import.meta.env?.MODE === 'enquiries' || import.meta.env?.VITE_MVW_ENQUIRY_ONLY === '1';
