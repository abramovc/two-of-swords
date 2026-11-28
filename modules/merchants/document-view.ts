export type MerchantDocument = {
  id: string;
  filename: string;
  author: string;
  uploadedAt: string;
  sizeBytes: number;
};
export type MerchantUploadRequest = {
  requestId: string;
  filename: string;
  sizeBytes: number;
  checksumSha256: string;
};
export type MerchantUploadResult =
  | { state: "saved"; document: MerchantDocument }
  | {
      state: "upload";
      attemptId: string;
      pathname: string;
      contentType: string;
    }
  | {
      state: "unconfirmed" | "denied" | "invalid" | "canceled";
      message: string;
    };
