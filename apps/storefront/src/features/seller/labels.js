/** Plain-language labels for the seller application. The API uses the codes on the left. */
export const SELLER_TYPE_LABELS = {
  SHG: 'Self Help Group (SHG)',
  ARTISAN: 'Artisan or artisan group',
  HOME_ENTREPRENEUR: 'Home-based woman entrepreneur',
  COOPERATIVE: 'Cooperative or producer group',
  OTHER: 'Other',
};

export const STATUS_INFO = {
  DRAFT: { label: 'Draft', tone: 'neutral', text: 'Your application is not submitted yet. Complete each section below, then submit it for review.' },
  SUBMITTED: { label: 'Submitted', tone: 'gold', text: 'We have your application. A reviewer will pick it up soon. You cannot edit it while it waits.' },
  UNDER_REVIEW: { label: 'Under review', tone: 'gold', text: 'A reviewer is checking your application and documents.' },
  MORE_INFO_REQUIRED: { label: 'More information needed', tone: 'orange', text: 'The reviewer needs something from you. Read the note below, update your application and submit it again.' },
  APPROVED: { label: 'Approved', tone: 'green', text: 'Your application is approved. Your seller account is active.' },
  REJECTED: { label: 'Not approved', tone: 'pink', text: 'We could not approve this application. The reason is below.' },
  SUSPENDED: { label: 'Suspended', tone: 'pink', text: 'Your seller account is suspended. Please contact support about the reason below.' },
};

export const DOCUMENT_STATUS = {
  PENDING: { label: 'Waiting for review', tone: 'gold' },
  APPROVED: { label: 'Approved', tone: 'green' },
  REJECTED: { label: 'Needs replacing', tone: 'pink' },
};

export const PROFILE_FIELD_LABELS = {
  displayName: 'Group or enterprise name', legalName: 'Registered name (if different)', sellerType: 'Type', memberCount: 'Number of members',
  gstin: 'GSTIN (if you have one)', contactPerson: 'Contact person', contactPhone: 'Mobile number', contactEmail: 'E-mail',
  addressLine1: 'Address', addressLine2: 'Address line 2', city: 'Village, town or city', district: 'District', state: 'State', pincode: 'PIN code',
  shortBio: 'One-line summary', businessDescription: 'About your group or business', story: 'Your artisan story',
};

export const downloadBlob = (blob, filename) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
