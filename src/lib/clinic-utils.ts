export interface ClinicDocItem {
  id: string;
  name: string;
  category?: string;
  url: string;
  fileSize?: number;
  uploadedAt?: string;
}

export function parseClinicDocuments(raw: any): ClinicDocItem[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}
