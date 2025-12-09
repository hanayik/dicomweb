// Configuration and environment variables

// Database paths - use TEST_DB_PATH env var for testing with isolated database
export const DB_PATH = process.env.TEST_DB_PATH || "dicom.sqlite";
export const STORAGE_PATH = process.env.TEST_STORAGE_PATH || "./dicom-files";
export const NIFTI_STORAGE_PATH = process.env.TEST_NIFTI_STORAGE_PATH || "./nifti-files";

export const DICOM_PORT = Number(process.env.DICOM_PORT) || 11112;
export const HTTP_PORT = Number(process.env.HTTP_PORT) || 3000;
export const AE_TITLE = process.env.AE_TITLE || "DICOM_SCP";
