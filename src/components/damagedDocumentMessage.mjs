export const damagedDocumentMessage = "This file appears corrupted or incomplete. Please download a fresh copy from the original source, or ask the sender to resend it, then upload it again.";

export const damagedDocumentAlert = (file) => `“${file.name}” — ${damagedDocumentMessage}`;
