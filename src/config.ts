// Configuration and environment variables

export const DB_PATH = "dicom.sqlite";
export const STORAGE_PATH = "./dicom-files";
export const NIFTI_STORAGE_PATH = "./nifti-files";

export const DICOM_PORT = Number(process.env.DICOM_PORT) || 11112;
export const HTTP_PORT = Number(process.env.HTTP_PORT) || 3000;
export const AE_TITLE = process.env.AE_TITLE || "DICOM_SCP";
